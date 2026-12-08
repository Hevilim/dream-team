import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown,
  ImagePlus,
  MessagesSquare,
  Search,
  Sparkles,
  UsersRound,
  WifiOff,
} from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  flattenMessages,
  isApiError,
  qk,
  setActiveChatProject,
  setChatViewer,
  toastError,
  useAiUsage,
  useClosePoll,
  useDeleteMessage,
  useEditMessage,
  useMarkChatRead,
  usePinMessage,
  usePinnedMessages,
  useProjectMembers,
  useProjectMessages,
  useSendMessage,
  useSummarizeChat,
  useToggleReaction,
  useVotePoll,
  writePollToCache,
  type FileItem,
  type Message,
  type Poll,
  type UserPublic,
} from '@/api';
import {
  AvatarStack,
  Button,
  EmptyState,
  ErrorState,
  IconButton,
  LoadingRegion,
  SearchInput,
  Sheet,
  Skeleton,
  Spinner,
  toast,
  Tooltip,
  useConfirm,
} from '@/components/ui';
import { cn } from '@/lib/cn';
import { useOnlineUserIds, useRealtimeStatus } from '@/realtime';
import { useCurrentUser } from '@/stores/auth';
import './chat/chat.css';
import { DaySeparator, MessageRow, PendingRow, UnreadDivider } from './chat/ChatTimeline';
import { ChatSearchResults } from './chat/ChatSearch';
import { Composer, type ComposerHandle, type ComposerSendInput } from './chat/Composer';
import { ChatActionsContext, type ChatActions } from './chat/context';
import { MessageSheet } from './chat/MessageSheet';
import { PinnedBar, PinnedSheet } from './chat/Pinned';
import { PollDialog } from './chat/PollDialog';
import { PresenceList } from './chat/PresenceList';
import { SummarySheet } from './chat/SummarySheet';
import { SystemLine } from './chat/SystemLine';
import { buildTimeline, findFirstUnread, type PendingMessage } from './chat/timeline';
import { TypingIndicator, useTypingState } from './chat/Typing';
import { copyText } from './collab/text';
import { useFillHeight } from './collab/useFillHeight';
import { FilePreview } from './files/FilePreview';
import { useProjectContext } from './ProjectLayout';

/** Closer than this to the end counts as "reading the latest messages". */
const BOTTOM_THRESHOLD = 96;
const LOAD_OLDER_THRESHOLD = 240;
/** Jumping to an old message loads at most this many older pages (50 messages each). */
const MAX_JUMP_PAGES = 20;
let tempSeq = 0;

function ChatSkeleton() {
  const rows = ['w-56', 'w-40', 'w-64', 'w-48', 'w-36', 'w-60'];
  return (
    <LoadingRegion className="flex flex-col gap-3 p-4 sm:p-5">
      {rows.map((w, i) => (
        <div key={i} className={cn('flex items-end gap-2', i % 3 === 2 && 'flex-row-reverse')}>
          {i % 3 !== 2 && <Skeleton className="size-8 rounded-full" />}
          <Skeleton className={cn('h-9 max-w-[70%] rounded-2xl', w)} />
        </div>
      ))}
    </LoadingRegion>
  );
}

export default function ProjectChatPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { project, canManage } = useProjectContext();
  const me = useCurrentUser();
  const myId = me?.id;
  const confirm = useConfirm();

  const query = useProjectMessages(project.id);
  const send = useSendMessage(project.id);
  const edit = useEditMessage(project.id);
  const remove = useDeleteMessage(project.id);
  const react = useToggleReaction(project.id);
  const pin = usePinMessage();
  const pinned = usePinnedMessages(project.id);
  const vote = useVotePoll(project.id);
  const closePollMutation = useClosePoll();
  const markRead = useMarkChatRead(project.id);
  const members = useProjectMembers(project.id);
  const onlineIds = useOnlineUserIds(project.id);
  const socket = useRealtimeStatus();
  const usage = useAiUsage();
  const summarize = useSummarizeChat(project.id);
  const typing = useTypingState(project.id, myId);

  const [pending, setPending] = useState<PendingMessage[]>([]);
  const [unseen, setUnseen] = useState(0);
  const [awayFromBottom, setAwayFromBottom] = useState(false);
  const [membersOpen, setMembersOpen] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [editing, setEditing] = useState<Message | null>(null);
  const [sheetMessage, setSheetMessage] = useState<Message | null>(null);
  const [pollOpen, setPollOpen] = useState(false);
  const [pinnedOpen, setPinnedOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQ, setSearchQ] = useState('');
  const [preview, setPreview] = useState<{ files: FileItem[]; id: string | null }>({ files: [], id: null });
  const [dragging, setDragging] = useState(false);
  const [jumping, setJumping] = useState<number | null>(null);
  const [firstUnreadId, setFirstUnreadId] = useState<string | null>(null);

  const pendingRef = useRef(pending);
  pendingRef.current = pending;
  const composerRef = useRef<ComposerHandle>(null);
  const paneRef = useFillHeight<HTMLDivElement>(320);
  const scrollRef = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const prevHeight = useRef(0);
  const prevFirstId = useRef<string | undefined>(undefined);
  const prevLastId = useRef<string | undefined>(undefined);
  const initialised = useRef(false);
  /** Unread count when the chat was opened; fixes where the "New messages" divider goes. */
  const initialUnread = useRef(project.unread_messages ?? 0);
  const lastReadSent = useRef<string | null>(null);
  const readTimer = useRef<number | undefined>(undefined);

  const messages = useMemo(() => flattenMessages(query.data), [query.data]);
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const timeline = useMemo(
    () => buildTimeline(messages, pending, myId, firstUnreadId),
    [messages, pending, myId, firstUnreadId],
  );
  const onlineSet = useMemo(() => new Set(onlineIds), [onlineIds]);
  const onlineMembers = useMemo(
    () => (members.data ?? []).filter((m) => onlineSet.has(m.user.id)).map((m) => m.user),
    [members.data, onlineSet],
  );
  const otherMembers = useMemo<UserPublic[]>(
    () => (members.data ?? []).map((m) => m.user).filter((u) => u.id !== myId),
    [members.data, myId],
  );

  /* ---- this chat is open: counters, viewer id ---------------------- */

  useEffect(() => {
    setChatViewer(myId ?? null);
  }, [myId]);

  useEffect(() => {
    setActiveChatProject(project.id);
    return () => {
      setActiveChatProject(null);
      window.clearTimeout(readTimer.current);
      // Messages that arrived while the tab was hidden are still unread on the server.
      const last = messagesRef.current[messagesRef.current.length - 1];
      if (last && last.id !== lastReadSent.current) {
        void qc.invalidateQueries({ queryKey: qk.projects.info(project.id) });
        void qc.invalidateQueries({ queryKey: qk.projects.lists() });
      }
    };
  }, [project.id, qc]);

  const markReadMutate = markRead.mutate;
  /** Tell the server I have seen the newest message (tab visible, scrolled to the end). */
  const maybeMarkRead = useCallback(() => {
    window.clearTimeout(readTimer.current);
    readTimer.current = window.setTimeout(() => {
      const last = messagesRef.current[messagesRef.current.length - 1];
      if (!last || last.id === lastReadSent.current) return;
      if (document.visibilityState !== 'visible' || !atBottom.current) return;
      lastReadSent.current = last.id;
      markReadMutate(last.id, {
        onError: () => {
          lastReadSent.current = null;
        },
      });
    }, 400);
  }, [markReadMutate]);

  useEffect(() => {
    const onVisible = () => maybeMarkRead();
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [maybeMarkRead]);

  /* ---- scrolling ---------------------------------------------------- */

  const scrollToBottom = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    atBottom.current = true;
    setUnseen(0);
    setAwayFromBottom(false);
    maybeMarkRead();
  }, [maybeMarkRead]);

  const { hasNextPage, isFetchingNextPage, fetchNextPage } = query;
  const loadOlder = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage) void fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    atBottom.current = distance < BOTTOM_THRESHOLD;
    if (atBottom.current) {
      setUnseen(0);
      maybeMarkRead();
    }
    setAwayFromBottom(distance > 480);
    if (el.scrollTop < LOAD_OLDER_THRESHOLD && jumping === null) loadOlder();
  };

  // Keep the viewport stable when history is prepended; follow new messages at the bottom.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const firstId = messages[0]?.id;
    const last = messages[messages.length - 1];

    if (!initialised.current) {
      if (query.data) {
        initialised.current = true;
        const unreadId = findFirstUnread(messages, initialUnread.current, myId);
        if (unreadId) {
          setFirstUnreadId(unreadId);
          // The divider renders on the next pass: put it near the top of the view then.
          requestAnimationFrame(() => {
            const divider = el.querySelector<HTMLElement>('[data-unread-divider]');
            if (divider) {
              el.scrollTop = Math.max(0, divider.offsetTop - 48);
              const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
              atBottom.current = distance < BOTTOM_THRESHOLD;
              setAwayFromBottom(distance > 480);
            } else el.scrollTop = el.scrollHeight;
            maybeMarkRead();
          });
        } else {
          el.scrollTop = el.scrollHeight;
          maybeMarkRead();
        }
      }
    } else if (prevFirstId.current && firstId && firstId !== prevFirstId.current) {
      // Older page arrived above: shift by the height that was added.
      el.scrollTop += el.scrollHeight - prevHeight.current;
    } else if (last && last.id !== prevLastId.current) {
      if ((last.sender.id === myId && last.kind === 'user') || atBottom.current) {
        el.scrollTop = el.scrollHeight;
        atBottom.current = true;
      } else if (last.kind !== 'system') setUnseen((n) => n + 1);
      maybeMarkRead();
    } else if (atBottom.current) {
      el.scrollTop = el.scrollHeight;
    }

    prevFirstId.current = firstId;
    prevLastId.current = last?.id;
    prevHeight.current = el.scrollHeight;
  }, [messages, pending, query.data, myId, maybeMarkRead]);

  // A short first page may not fill the pane: fetch more without waiting for a scroll.
  useEffect(() => {
    const el = scrollRef.current;
    if (el && initialised.current && el.scrollHeight <= el.clientHeight + LOAD_OLDER_THRESHOLD)
      loadOlder();
  }, [messages, loadOlder]);

  // The pane shrinks when the phone keyboard opens: stay pinned to the latest message.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      if (atBottom.current) el.scrollTop = el.scrollHeight;
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const keepPinned = useCallback(() => {
    const el = scrollRef.current;
    if (el && atBottom.current) el.scrollTop = el.scrollHeight;
  }, []);

  /* ---- jump to a message (replies, pins, search) ------------------- */

  const flash = (id: string): boolean => {
    const el = scrollRef.current?.querySelector<HTMLElement>(`[data-message-id="${id}"]`);
    if (!el) return false;
    el.scrollIntoView({ block: 'center' });
    el.classList.remove('chat-flash');
    void el.offsetWidth;
    el.classList.add('chat-flash');
    window.setTimeout(() => el.classList.remove('chat-flash'), 1700);
    return true;
  };
  const flashRef = useRef(flash);
  flashRef.current = flash;
  const queryRef = useRef(query);
  queryRef.current = query;

  const jumpTo = useCallback(
    async (id: string) => {
      if (flashRef.current(id)) return;
      if (!messagesRef.current.length) return;
      setJumping(0);
      let found = false;
      try {
        for (let page = 0; page < MAX_JUMP_PAGES; page++) {
          if (!queryRef.current.hasNextPage) break;
          const res = await queryRef.current.fetchNextPage();
          const all = flattenMessages(res.data);
          setJumping(all.length);
          if (all.some((m) => m.id === id)) {
            found = true;
            break;
          }
          if (!res.hasNextPage) break;
        }
      } catch (err) {
        toastError(err);
      } finally {
        setJumping(null);
      }
      if (found) requestAnimationFrame(() => requestAnimationFrame(() => flashRef.current(id)));
      else toast.info(t('chat:jump.notFound'));
    },
    [t],
  );

  /* ---- sending ------------------------------------------------------ */

  const sendMutate = send.mutate;
  const deliver = useCallback(
    (item: PendingMessage) => {
      sendMutate(
        {
          body: item.body,
          reply_to_id: item.replyTo?.id,
          mention_ids: item.mentionIds.length ? item.mentionIds : undefined,
          attachment_ids: item.attachments.length ? item.attachments.map((f) => f.id) : undefined,
        },
        {
          onSuccess: () => setPending((list) => list.filter((p) => p.tempId !== item.tempId)),
          onError: () =>
            setPending((list) =>
              list.map((p) => (p.tempId === item.tempId ? { ...p, status: 'failed' } : p)),
            ),
        },
      );
    },
    [sendMutate],
  );

  const replyRef = useRef(replyTo);
  replyRef.current = replyTo;
  const onSend = useCallback(
    ({ body, mentionIds, attachments }: ComposerSendInput) => {
      const reply = replyRef.current;
      const item: PendingMessage = {
        tempId: `tmp-${++tempSeq}`,
        body,
        createdAt: new Date().toISOString(),
        status: 'sending',
        replyTo: reply ? { id: reply.id, sender: reply.sender, excerpt: reply.body.slice(0, 140) } : null,
        mentionIds,
        attachments,
      };
      atBottom.current = true;
      setReplyTo(null);
      setPending((list) => [...list, item]);
      deliver(item);
    },
    [deliver],
  );

  const onRetry = useCallback(
    (tempId: string) => {
      const item = pendingRef.current.find((p) => p.tempId === tempId);
      if (!item || item.status !== 'failed') return;
      setPending((list) =>
        list.map((p) => (p.tempId === tempId ? { ...p, status: 'sending' } : p)),
      );
      deliver(item);
    },
    [deliver],
  );
  const onDiscard = useCallback(
    (tempId: string) => setPending((list) => list.filter((p) => p.tempId !== tempId)),
    [],
  );

  const editMutate = edit.mutate;
  const onEdit = useCallback(
    (message: Message, body: string) =>
      editMutate({ id: message.id, body }, { onError: (err) => toastError(err) }),
    [editMutate],
  );

  const onEditLast = useCallback(() => {
    const list = messagesRef.current;
    for (let i = list.length - 1; i >= 0; i--) {
      const m = list[i] as Message;
      if (m.kind === 'user' && m.sender.id === myId && !m.poll && m.body.trim()) {
        setReplyTo(null);
        setEditing(m);
        flashRef.current(m.id);
        return true;
      }
    }
    return false;
  }, [myId]);

  /* ---- message actions (stable, shared through context) ------------ */

  const removeMutateAsync = remove.mutateAsync;
  const reactMutate = react.mutate;
  const pinMutate = pin.mutate;
  const voteMutate = vote.mutate;
  const closePollMutate = closePollMutation.mutate;
  const aiEnabled = usage.data?.enabled !== false;

  const actions = useMemo<ChatActions>(
    () => ({
      projectId: project.id,
      myId,
      canManage,
      aiEnabled,
      reply: (message) => {
        setEditing(null);
        setReplyTo(message);
      },
      edit: (message) => {
        setReplyTo(null);
        setEditing(message);
      },
      copy: (message) => {
        void copyText(message.body).then((ok) => ok && toast.success(t('chat:message.copied')));
      },
      remove: async (message) => {
        const ok = await confirm({
          title: t('chat:delete.title'),
          description:
            message.sender.id === myId ? t('chat:delete.textOwn') : t('chat:delete.textOther'),
          onConfirm: () => removeMutateAsync(message.id),
        });
        if (ok) toast.success(t('chat:delete.done'));
      },
      react: (message, emoji) => {
        if (!me) return;
        reactMutate({ id: message.id, emoji, me }, { onError: (err) => toastError(err) });
      },
      pin: (message, pinnedNow) =>
        pinMutate(
          { id: message.id, pinned: pinnedNow },
          {
            onSuccess: () => toast.success(pinnedNow ? t('chat:pinned.pinnedToast') : t('chat:pinned.unpinnedToast')),
            onError: (err) => toastError(err),
          },
        ),
      jumpTo: (id) => void jumpTo(id),
      openAttachment: (files, id) => setPreview({ files, id }),
      openSheet: (message) => setSheetMessage(message),
      vote: (poll: Poll, optionIds: string[]) => {
        if (!me) return;
        voteMutate(
          { poll, optionIds, me },
          {
            onError: (err) => {
              if (isApiError(err) && err.code === 'poll_closed') {
                writePollToCache(qc, { ...poll, closed: true }, myId ?? null);
                toast.info(t('chat:poll.closedError'));
              } else toastError(err);
            },
          },
        );
      },
      closePoll: async (poll: Poll) => {
        const ok = await confirm({
          title: t('chat:poll.closeTitle'),
          description: t('chat:poll.closeText'),
          confirmLabel: t('chat:poll.close'),
          tone: 'primary',
          onConfirm: () =>
            new Promise<void>((resolve, reject) =>
              closePollMutate(
                { poll, viewerId: myId ?? '' },
                { onSuccess: () => resolve(), onError: (err) => reject(err) },
              ),
            ),
        });
        if (ok) toast.success(t('chat:poll.closedToast'));
      },
    }),
    [project.id, myId, me, canManage, aiEnabled, t, confirm, removeMutateAsync, reactMutate, pinMutate, voteMutate, closePollMutate, jumpTo, qc],
  );

  // A deleted message cannot stay in the reply / edit banner.
  useEffect(() => {
    const ids = new Set(messages.map((m) => m.id));
    if (replyTo && !ids.has(replyTo.id)) setReplyTo(null);
    if (editing && !ids.has(editing.id)) setEditing(null);
  }, [messages, replyTo, editing]);

  /* ---- header bits --------------------------------------------------- */

  const openSummary = () => {
    setSummaryOpen(true);
    if (!summarize.data && !summarize.isPending) summarize.mutate(undefined);
  };
  const closeSearch = () => {
    setSearchOpen(false);
    setSearchQ('');
  };

  const aiOff = usage.data?.enabled === false;
  const memberCount = members.data?.length ?? project.member_count;
  const pinnedList = pinned.data ?? [];

  /* ---- drag & drop -------------------------------------------------- */

  const hasFiles = (e: React.DragEvent) => e.dataTransfer.types.includes('Files');
  const dropHandlers = {
    onDragEnter: (e: React.DragEvent) => {
      if (!hasFiles(e) || editing) return;
      e.preventDefault();
      setDragging(true);
    },
    onDragOver: (e: React.DragEvent) => {
      if (!hasFiles(e) || editing) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
    },
    onDrop: (e: React.DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setDragging(false);
      composerRef.current?.addFiles([...e.dataTransfer.files]);
    },
  };

  return (
    <ChatActionsContext.Provider value={actions}>
      <div
        ref={paneRef}
        {...dropHandlers}
        className="border-line bg-surface relative -mx-4 -mb-5 flex h-[calc(100dvh-21rem)] min-h-80 overflow-hidden border-y sm:mx-0 sm:mb-0 sm:rounded-xl sm:border"
      >
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Header: who is here, search, the AI digest */}
          {searchOpen ? (
            <div className="border-line flex min-h-12 items-center gap-2 border-b px-2 py-1.5 sm:px-3">
              <div className="min-w-0 flex-1">
                <SearchInput
                  autoFocus
                  value={searchQ}
                  onChange={setSearchQ}
                  placeholder={t('chat:search.placeholder')}
                  aria-label={t('chat:search.label')}
                  maxLength={100}
                  onKeyDown={(e) => e.key === 'Escape' && closeSearch()}
                />
              </div>
              <Button size="sm" variant="ghost" onClick={closeSearch}>
                {t('common:close')}
              </Button>
            </div>
          ) : (
            <div className="border-line flex min-h-12 items-center gap-2 border-b px-3 py-1.5 sm:px-4">
              <button
                type="button"
                onClick={() => setMembersOpen(true)}
                className="hover:bg-hover -ml-1.5 flex min-w-0 items-center gap-2.5 rounded-lg px-1.5 py-1 text-left lg:hidden"
              >
                {onlineMembers.length > 0 ? (
                  <AvatarStack users={onlineMembers} max={3} size="sm" />
                ) : (
                  <UsersRound aria-hidden className="text-muted size-4" />
                )}
                <span className="text-muted tabular truncate text-[13px]">
                  {t('chat:presence.summary', { online: onlineMembers.length, total: memberCount })}
                </span>
              </button>
              <div className="hidden min-w-0 lg:block">
                <h2 className="text-ink truncate text-sm font-semibold">{t('chat:title')}</h2>
              </div>
              <div className="ml-auto flex shrink-0 items-center gap-1.5">
                <Tooltip content={t('chat:search.label')}>
                  <IconButton
                    label={t('chat:search.label')}
                    icon={<Search />}
                    variant="ghost"
                    size="sm"
                    onClick={() => setSearchOpen(true)}
                  />
                </Tooltip>
                <Tooltip content={aiOff ? t('chat:summary.disabled') : t('chat:summary.hint')}>
                  <Button
                    size="sm"
                    leftIcon={<Sparkles className="ai-icon" />}
                    onClick={openSummary}
                    disabled={aiOff || messages.length === 0}
                    aria-label={t('chat:summary.button')}
                  >
                    <span className="max-[380px]:sr-only">{t('chat:summary.button')}</span>
                  </Button>
                </Tooltip>
              </div>
            </div>
          )}

          {!searchOpen && pinnedList.length > 0 && (
            <PinnedBar pinned={pinnedList} onJump={actions.jumpTo} onOpenList={() => setPinnedOpen(true)} />
          )}

          {socket === 'reconnecting' && (
            <p
              role="status"
              className="bg-warning-soft text-warning-ink flex items-center justify-center gap-2 px-3 py-1.5 text-xs"
            >
              <WifiOff aria-hidden className="size-3.5" />
              {t('chat:reconnecting')}
            </p>
          )}

          {/* Messages */}
          <div className="relative min-h-0 flex-1">
            <div
              ref={scrollRef}
              onScroll={onScroll}
              tabIndex={0}
              role="log"
              aria-label={t('chat:logLabel')}
              aria-live="polite"
              className="h-full overflow-x-hidden overflow-y-auto overscroll-contain outline-none [overflow-anchor:none]"
            >
              {query.isPending ? (
                <ChatSkeleton />
              ) : query.isError ? (
                <ErrorState error={query.error} onRetry={() => void query.refetch()} />
              ) : timeline.length === 0 ? (
                <EmptyState
                  className="h-full"
                  icon={<MessagesSquare />}
                  title={t('chat:empty.title')}
                  description={t('chat:empty.text')}
                />
              ) : (
                <div className="flex min-h-full flex-col justify-end px-3 pt-5 pb-1 sm:px-5">
                  <div className="text-faint flex h-8 items-center justify-center text-xs">
                    {query.hasNextPage ? (
                      query.isFetchingNextPage ? (
                        <Spinner label={t('chat:loadingOlder')} />
                      ) : (
                        <button
                          type="button"
                          onClick={loadOlder}
                          className="hover:text-ink rounded-sm underline-offset-4 hover:underline"
                        >
                          {t('chat:loadOlder')}
                        </button>
                      )
                    ) : (
                      t('chat:beginning')
                    )}
                  </div>
                  <ol className="flex flex-col">
                    {timeline.map((item) =>
                      item.type === 'day' ? (
                        <DaySeparator key={item.key} date={item.date} />
                      ) : item.type === 'unread' ? (
                        <UnreadDivider key={item.key} />
                      ) : item.type === 'system' ? (
                        <SystemLine key={item.key} message={item.message} />
                      ) : item.type === 'pending' ? (
                        <PendingRow
                          key={item.key}
                          pending={item.pending}
                          onRetry={onRetry}
                          onDiscard={onDiscard}
                        />
                      ) : (
                        <MessageRow
                          key={item.key}
                          message={item.message}
                          own={item.own}
                          first={item.first}
                          last={item.last}
                          online={onlineSet.has(item.message.sender.id)}
                        />
                      ),
                    )}
                  </ol>
                </div>
              )}
            </div>

            {searchOpen && (
              <ChatSearchResults
                projectId={project.id}
                q={searchQ}
                onPick={(m) => {
                  closeSearch();
                  void jumpTo(m.id);
                }}
              />
            )}

            {jumping !== null && (
              <p
                role="status"
                className="border-line bg-surface text-muted absolute top-3 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full border px-3 py-1.5 text-xs shadow-md"
              >
                <Spinner label={null} />
                {t('chat:jump.loading', { count: jumping })}
              </p>
            )}

            <div aria-live="polite" className="pointer-events-none absolute bottom-2 left-3 sm:left-5">
              <TypingIndicator users={typing.users} ai={typing.ai} />
            </div>

            {(unseen > 0 || awayFromBottom) && (
              <button
                type="button"
                onClick={scrollToBottom}
                aria-label={unseen > 0 ? undefined : t('chat:jumpToLatest')}
                className={cn(
                  'animate-pop-in absolute right-3 bottom-3 flex h-8 items-center gap-1.5 rounded-full text-[13px] font-medium shadow-md transition-colors',
                  unseen > 0
                    ? 'bg-brand text-on-brand hover:bg-brand-hover px-3.5'
                    : 'border-line bg-surface text-muted hover:text-ink w-8 justify-center border',
                )}
              >
                {unseen > 0 && t('chat:newMessages', { count: unseen })}
                <ArrowDown aria-hidden className="size-4" />
              </button>
            )}
          </div>

          <Composer
            ref={composerRef}
            projectId={project.id}
            members={otherMembers}
            aiEnabled={aiEnabled}
            replyTo={replyTo}
            editing={editing}
            onCancelReply={() => setReplyTo(null)}
            onCancelEdit={() => setEditing(null)}
            onSend={onSend}
            onEdit={onEdit}
            onEditLast={onEditLast}
            onCreatePoll={() => setPollOpen(true)}
            onResize={keepPinned}
          />
        </div>

        {/* Presence side panel (desktop) */}
        <aside
          aria-label={t('chat:presence.title')}
          className="border-line hidden w-64 shrink-0 flex-col border-l lg:flex"
        >
          <div className="border-line flex min-h-12 items-center border-b px-4">
            <h2 className="text-ink text-sm font-semibold">{t('chat:presence.title')}</h2>
            <span className="tabular text-muted ml-auto text-xs">
              {t('chat:presence.summary', { online: onlineMembers.length, total: memberCount })}
            </span>
          </div>
          <PresenceList
            className="min-h-0 flex-1 overflow-y-auto pb-3"
            members={members.data}
            onlineIds={onlineIds}
            myId={myId}
            error={members.error}
            onRetry={() => void members.refetch()}
          />
        </aside>

        {dragging && (
          <div className="bg-surface/90 border-ink pointer-events-none absolute inset-2 z-30 flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed">
            <ImagePlus aria-hidden className="text-ink size-6" />
            <p className="text-ink text-sm font-medium">{t('chat:attachments.drop')}</p>
          </div>
        )}
      </div>

      <MessageSheet message={sheetMessage} onOpenChange={(open) => !open && setSheetMessage(null)} />

      <PinnedSheet
        open={pinnedOpen}
        onOpenChange={setPinnedOpen}
        pinned={pinned.data}
        isPending={pinned.isPending}
        error={pinned.error}
        onRetry={() => void pinned.refetch()}
        canManage={canManage}
        onJump={actions.jumpTo}
        onUnpin={(m) => actions.pin(m, false)}
      />

      <PollDialog
        projectId={project.id}
        open={pollOpen}
        onOpenChange={setPollOpen}
        onCreated={() => {
          atBottom.current = true;
          scrollToBottom();
        }}
      />

      <FilePreview
        files={preview.files}
        fileId={preview.id}
        onChange={(id) => setPreview((p) => ({ ...p, id }))}
      />

      <Sheet
        open={membersOpen}
        onOpenChange={setMembersOpen}
        side="bottom"
        title={t('chat:presence.title')}
        description={t('chat:presence.summary', {
          online: onlineMembers.length,
          total: memberCount,
        })}
      >
        <PresenceList
          className="-mx-5"
          members={members.data}
          onlineIds={onlineIds}
          myId={myId}
          error={members.error}
          onRetry={() => void members.refetch()}
        />
      </Sheet>

      <SummarySheet
        open={summaryOpen}
        onOpenChange={setSummaryOpen}
        summary={summarize.data}
        isPending={summarize.isPending}
        error={summarize.error}
        onGenerate={() => summarize.mutate(undefined)}
      />
    </ChatActionsContext.Provider>
  );
}

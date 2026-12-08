import { ArrowDown, MessagesSquare, Sparkles, UsersRound, WifiOff } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  flattenMessages,
  useAiUsage,
  useDeleteMessage,
  useProjectMembers,
  useProjectMessages,
  useSendMessage,
  useSummarizeChat,
  type Message,
  type MessagesData,
} from '@/api';
import {
  AvatarStack,
  Button,
  EmptyState,
  ErrorState,
  LoadingRegion,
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
import { DaySeparator, MessageRow, PendingRow } from './chat/ChatTimeline';
import { Composer } from './chat/Composer';
import { PresenceList } from './chat/PresenceList';
import { SummarySheet } from './chat/SummarySheet';
import { buildTimeline, type PendingMessage } from './chat/timeline';
import { copyText } from './collab/text';
import { useFillHeight } from './collab/useFillHeight';
import { useProjectContext } from './ProjectLayout';

/** Closer than this to the end counts as "reading the latest messages". */
const BOTTOM_THRESHOLD = 96;
const LOAD_OLDER_THRESHOLD = 240;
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
  const { project, canManage } = useProjectContext();
  const me = useCurrentUser();
  const confirm = useConfirm();

  const query = useProjectMessages(project.id);
  const send = useSendMessage(project.id);
  const remove = useDeleteMessage(project.id);
  const members = useProjectMembers(project.id);
  const onlineIds = useOnlineUserIds(project.id);
  const socket = useRealtimeStatus();
  const usage = useAiUsage();
  const summarize = useSummarizeChat(project.id);

  const [pending, setPending] = useState<PendingMessage[]>([]);
  const [unseen, setUnseen] = useState(0);
  const [awayFromBottom, setAwayFromBottom] = useState(false);
  const [membersOpen, setMembersOpen] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState(false);

  const pendingRef = useRef(pending);
  pendingRef.current = pending;

  const paneRef = useFillHeight<HTMLDivElement>(320);
  const scrollRef = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const prevHeight = useRef(0);
  const prevFirstId = useRef<string | undefined>(undefined);
  const prevLastId = useRef<string | undefined>(undefined);
  const initialised = useRef(false);

  const messages = useMemo(
    () => flattenMessages(query.data as MessagesData | undefined),
    [query.data],
  );
  const timeline = useMemo(
    () => buildTimeline(messages, pending, me?.id),
    [messages, pending, me?.id],
  );
  const onlineSet = useMemo(() => new Set(onlineIds), [onlineIds]);
  const onlineMembers = useMemo(
    () => (members.data ?? []).filter((m) => onlineSet.has(m.user.id)).map((m) => m.user),
    [members.data, onlineSet],
  );

  const scrollToBottom = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    atBottom.current = true;
    setUnseen(0);
    setAwayFromBottom(false);
  }, []);

  const { hasNextPage, isFetchingNextPage, fetchNextPage } = query;
  const loadOlder = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage) void fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    atBottom.current = distance < BOTTOM_THRESHOLD;
    if (atBottom.current) setUnseen(0);
    setAwayFromBottom(distance > 480);
    if (el.scrollTop < LOAD_OLDER_THRESHOLD) loadOlder();
  };

  // Keep the viewport stable when history is prepended; follow new messages at the bottom.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const firstId = messages[0]?.id;
    const last = messages[messages.length - 1];

    if (!initialised.current) {
      if (query.data) {
        el.scrollTop = el.scrollHeight;
        initialised.current = true;
      }
    } else if (prevFirstId.current && firstId && firstId !== prevFirstId.current) {
      // Older page arrived above: shift by the height that was added.
      el.scrollTop += el.scrollHeight - prevHeight.current;
    } else if (last && last.id !== prevLastId.current) {
      if (last.sender.id === me?.id || atBottom.current) el.scrollTop = el.scrollHeight;
      else setUnseen((n) => n + 1);
    } else if (atBottom.current) {
      el.scrollTop = el.scrollHeight;
    }

    prevFirstId.current = firstId;
    prevLastId.current = last?.id;
    prevHeight.current = el.scrollHeight;
  }, [messages, pending, query.data, me?.id]);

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

  const deliver = useCallback(
    (item: PendingMessage) => {
      send.mutate(item.body, {
        onSuccess: () => setPending((list) => list.filter((p) => p.tempId !== item.tempId)),
        onError: () =>
          setPending((list) =>
            list.map((p) => (p.tempId === item.tempId ? { ...p, status: 'failed' } : p)),
          ),
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `mutate` is stable
    [send.mutate],
  );

  const onSend = useCallback(
    (body: string) => {
      const item: PendingMessage = {
        tempId: `tmp-${++tempSeq}`,
        body,
        createdAt: new Date().toISOString(),
        status: 'sending',
      };
      atBottom.current = true;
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

  const onCopy = useCallback(
    async (message: Message) => {
      if (await copyText(message.body)) toast.success(t('chat:message.copied'));
    },
    [t],
  );

  const onDelete = useCallback(
    async (message: Message) => {
      const ok = await confirm({
        title: t('chat:delete.title'),
        description:
          message.sender.id === me?.id ? t('chat:delete.textOwn') : t('chat:delete.textOther'),
        onConfirm: () => remove.mutateAsync(message.id),
      });
      if (ok) toast.success(t('chat:delete.done'));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `mutateAsync` is stable
    [confirm, t, me?.id, remove.mutateAsync],
  );

  const keepPinned = useCallback(() => {
    const el = scrollRef.current;
    if (el && atBottom.current) el.scrollTop = el.scrollHeight;
  }, []);

  const openSummary = () => {
    setSummaryOpen(true);
    if (!summarize.data && !summarize.isPending) summarize.mutate(undefined);
  };

  const aiOff = usage.data?.enabled === false;
  const memberCount = members.data?.length ?? project.member_count;

  return (
    <>
      <div
        ref={paneRef}
        className="border-line bg-surface -mx-4 -mb-5 flex h-[calc(100dvh-21rem)] min-h-80 overflow-hidden border-y sm:mx-0 sm:mb-0 sm:rounded-xl sm:border"
      >
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Header: who is here + the AI digest */}
          <div className="border-line flex min-h-12 items-center gap-3 border-b px-3 py-1.5 sm:px-4">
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
            <div className="ml-auto flex shrink-0 items-center gap-2">
              <Tooltip content={aiOff ? t('chat:summary.disabled') : t('chat:summary.hint')}>
                <Button
                  size="sm"
                  leftIcon={<Sparkles className="text-accent-ink" />}
                  onClick={openSummary}
                  disabled={aiOff || messages.length === 0}
                >
                  {t('chat:summary.button')}
                </Button>
              </Tooltip>
            </div>
          </div>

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
              className="h-full overflow-y-auto overscroll-contain outline-none"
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
                <div className="flex min-h-full flex-col justify-end px-3 pt-3 pb-1 sm:px-5">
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
                          canDelete={item.own || canManage}
                          onCopy={onCopy}
                          onDelete={onDelete}
                        />
                      ),
                    )}
                  </ol>
                </div>
              )}
            </div>

            {(unseen > 0 || awayFromBottom) && (
              <button
                type="button"
                onClick={scrollToBottom}
                aria-label={unseen > 0 ? undefined : t('chat:jumpToLatest')}
                className={cn(
                  'animate-pop-in absolute bottom-3 left-1/2 flex h-8 -translate-x-1/2 items-center gap-1.5 rounded-full text-[13px] font-medium shadow-md transition-colors',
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

          <Composer projectId={project.id} onSend={onSend} onResize={keepPinned} />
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
            myId={me?.id}
            error={members.error}
            onRetry={() => void members.refetch()}
          />
        </aside>
      </div>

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
          myId={me?.id}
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
    </>
  );
}

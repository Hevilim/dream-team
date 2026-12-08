import {
  Clock,
  Copy,
  Languages,
  MoreHorizontal,
  Pencil,
  Pin,
  PinOff,
  Reply,
  RotateCw,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import { memo, useMemo, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { Message, MessageReplyPreview } from '@/api';
import {
  Avatar,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Tooltip,
} from '@/components/ui';
import { cn } from '@/lib/cn';
import { formatDate, formatDateTime, formatDay, formatTime } from '@/lib/format';
import { displayName } from '@/lib/user';
import { Markdown } from '../ai/Markdown';
import { AiMark } from '../collab/AiMark';
import { linkify } from '../collab/text';
import { Attachments, FileCard } from './Attachments';
import { messagePermissions, useChatActions } from './context';
import { MessageText } from './MessageText';
import { PollCard } from './PollCard';
import { ReactionChips, ReactionPicker } from './Reactions';
import type { PendingMessage, TimelineItem } from './timeline';
import { Translation } from './Translation';
import { useTranslateStore } from './translateStore';

const bubbleBase =
  'relative max-w-[min(36rem,100%)] rounded-2xl px-3 py-1.5 text-sm leading-5 whitespace-pre-wrap [overflow-wrap:anywhere]';

function Time({ iso, own, edited }: { iso: string; own: boolean; edited?: string | null }) {
  const { t } = useTranslation();
  return (
    <span
      className={cn(
        'tabular float-right mt-1 ml-3 flex items-center gap-1 text-[10px] leading-4 select-none',
        own ? 'text-on-brand/75' : 'text-faint',
      )}
    >
      {edited && (
        <span title={formatDateTime(edited)} className="italic">
          {t('chat:message.edited')}
        </span>
      )}
      <time dateTime={iso} title={formatDateTime(iso)}>
        {formatTime(iso)}
      </time>
    </span>
  );
}

export function DaySeparator({ date }: { date: string }) {
  const sameYear = new Date(date).getFullYear() === new Date().getFullYear();
  // "Today" / "Yesterday", otherwise a full date so the separator is unambiguous.
  const short = formatDay(date);
  const label = /\d/.test(short) ? formatDate(date, sameYear ? 'd MMMM' : 'd MMMM yyyy') : short;
  return (
    <li role="separator" className="flex items-center gap-3 py-3 first:pt-0">
      <span aria-hidden className="bg-line h-px flex-1" />
      <span className="text-muted text-xs font-medium">{label}</span>
      <span aria-hidden className="bg-line h-px flex-1" />
    </li>
  );
}

export function UnreadDivider() {
  const { t } = useTranslation();
  return (
    <li role="separator" data-unread-divider className="flex items-center gap-3 py-3">
      <span aria-hidden className="bg-ink/70 h-px flex-1" />
      <span className="text-ink text-xs font-semibold">{t('chat:unreadDivider')}</span>
      <span aria-hidden className="bg-ink/70 h-px flex-1" />
    </li>
  );
}

/** Quote of the message being answered; click jumps to the original. */
export function ReplyQuote({
  reply,
  own,
  onClick,
  className,
}: {
  reply: MessageReplyPreview;
  own: boolean;
  onClick?: () => void;
  className?: string;
}) {
  const { t } = useTranslation();
  const content = (
    <>
      <span className={cn('block truncate text-xs font-semibold', own ? 'text-on-brand' : 'text-ink')}>
        {displayName(reply.sender)}
      </span>
      <span className={cn('line-clamp-2 text-xs whitespace-normal', own ? 'text-on-brand/80' : 'text-muted')}>
        {reply.excerpt || t('chat:reply.attachment')}
      </span>
    </>
  );
  const cls = cn(
    'block w-full min-w-0 rounded-md border-l-2 py-1 pr-2 pl-2 text-left',
    own ? 'border-on-brand/60 bg-on-brand/10' : 'border-ink/50 bg-ink/5',
    onClick && (own ? 'hover:bg-on-brand/15' : 'hover:bg-ink/10'),
    className,
  );
  return onClick ? (
    <button
      type="button"
      onClick={onClick}
      className={cls}
      aria-label={t('chat:reply.jump', { name: displayName(reply.sender) })}
    >
      {content}
    </button>
  ) : (
    <div className={cls}>{content}</div>
  );
}

/* ------------------------------------------------------------------ */
/* Touch gestures: long-press opens the action sheet, swipe right replies */
/* ------------------------------------------------------------------ */

const LONG_PRESS_MS = 450;
const SWIPE_TRIGGER = 56;

function useTouchGestures(onLongPress: () => void, onSwipe: (() => void) | null) {
  const start = useRef<{ x: number; y: number; t: number } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const mode = useRef<'idle' | 'swipe' | 'scroll'>('idle');
  const target = useRef<HTMLDivElement>(null);
  const hint = useRef<HTMLSpanElement>(null);

  const reset = () => {
    window.clearTimeout(timer.current);
    start.current = null;
    mode.current = 'idle';
    const el = target.current;
    if (el) {
      el.style.transition = 'transform 150ms ease-out';
      el.style.transform = '';
    }
    if (hint.current) hint.current.style.opacity = '0';
  };

  const handlers = {
    onTouchStart: (e: React.TouchEvent) => {
      if (e.touches.length !== 1) return;
      const touch = e.touches[0] as React.Touch;
      start.current = { x: touch.clientX, y: touch.clientY, t: Date.now() };
      mode.current = 'idle';
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        if (mode.current !== 'idle') return;
        navigator.vibrate?.(8);
        start.current = null;
        onLongPress();
      }, LONG_PRESS_MS);
    },
    onTouchMove: (e: React.TouchEvent) => {
      const s = start.current;
      if (!s) return;
      const touch = e.touches[0] as React.Touch;
      const dx = touch.clientX - s.x;
      const dy = touch.clientY - s.y;
      if (mode.current === 'idle' && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) {
        window.clearTimeout(timer.current);
        mode.current = onSwipe && dx > 0 && Math.abs(dx) > Math.abs(dy) * 1.5 ? 'swipe' : 'scroll';
      }
      if (mode.current === 'swipe' && target.current) {
        const shift = Math.max(0, Math.min(dx, 80));
        target.current.style.transition = 'none';
        target.current.style.transform = `translateX(${shift}px)`;
        if (hint.current) hint.current.style.opacity = String(Math.min(1, shift / SWIPE_TRIGGER));
      }
    },
    onTouchEnd: (e: React.TouchEvent) => {
      const s = start.current;
      if (mode.current === 'swipe' && s && onSwipe) {
        const touch = e.changedTouches[0] as React.Touch;
        if (touch.clientX - s.x >= SWIPE_TRIGGER) {
          navigator.vibrate?.(8);
          onSwipe();
        }
      }
      reset();
    },
    onTouchCancel: reset,
  };
  return { handlers, target, hint };
}

/* ------------------------------------------------------------------ */
/* Message row                                                         */
/* ------------------------------------------------------------------ */

interface MessageRowProps {
  message: Message;
  own: boolean;
  first: boolean;
  last: boolean;
  online: boolean;
}

export const MessageRow = memo(function MessageRow({
  message,
  own,
  first,
  last,
  online,
}: MessageRowProps) {
  const { t } = useTranslation();
  const actions = useChatActions();
  const { myId, canManage, aiEnabled } = actions;
  const perms = messagePermissions(message, myId, canManage);
  const translating = useTranslateStore((s) => Boolean(s.open[message.id]));
  const toggleTranslate = useTranslateStore((s) => s.toggle);
  const closeTranslate = useTranslateStore((s) => s.close);
  const isAi = message.kind === 'ai';
  const name = displayName(message.sender);
  const mentionsMe = !own && message.mentions.some((u) => u.id === myId);
  const hasBody = message.body.trim().length > 0;
  const mineReactions = useMemo(
    () => new Set(message.reactions.filter((r) => r.users.some((u) => u.id === myId)).map((r) => r.emoji)),
    [message.reactions, myId],
  );
  const canTranslate = perms.canTranslate && aiEnabled;

  const gestures = useTouchGestures(
    () => actions.openSheet(message),
    perms.canReact ? () => actions.reply(message) : null,
  );

  const menu = (
    <DropdownMenu>
      <Tooltip content={t('chat:message.actions')}>
        <DropdownMenuTrigger
          aria-label={t('chat:message.actions')}
          className="text-muted hover:bg-hover hover:text-ink data-[state=open]:bg-hover flex size-7 items-center justify-center rounded-md"
        >
          <MoreHorizontal className="size-4" />
        </DropdownMenuTrigger>
      </Tooltip>
      <DropdownMenuContent align={own ? 'end' : 'start'}>
        <DropdownMenuItem icon={<Reply />} onSelect={() => actions.reply(message)}>
          {t('chat:message.reply')}
        </DropdownMenuItem>
        {hasBody && (
          <DropdownMenuItem icon={<Copy />} onSelect={() => actions.copy(message)}>
            {t('chat:message.copy')}
          </DropdownMenuItem>
        )}
        {canTranslate && (
          <DropdownMenuItem icon={<Languages />} onSelect={() => toggleTranslate(message.id)}>
            {translating ? t('chat:translate.hide') : t('chat:translate.action')}
          </DropdownMenuItem>
        )}
        {perms.canEdit && hasBody && (
          <DropdownMenuItem icon={<Pencil />} onSelect={() => actions.edit(message)}>
            {t('common:edit')}
          </DropdownMenuItem>
        )}
        {perms.canPin && (
          <DropdownMenuItem
            icon={message.is_pinned ? <PinOff /> : <Pin />}
            onSelect={() => actions.pin(message, !message.is_pinned)}
          >
            {message.is_pinned ? t('chat:pinned.unpin') : t('chat:pinned.pin')}
          </DropdownMenuItem>
        )}
        {perms.canDelete && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem tone="danger" icon={<Trash2 />} onSelect={() => actions.remove(message)}>
              {t('common:delete')}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  // Desktop: a small bar next to the bubble on hover / keyboard focus.
  const toolbar = perms.canReact && (
    <div
      className={cn(
        'border-line bg-surface absolute top-0 z-10 hidden -translate-y-1/2 items-center gap-0.5 rounded-lg border p-0.5 shadow-sm pointer-fine:flex',
        'opacity-0 transition-opacity duration-150 group-focus-within/msg:opacity-100 group-hover/msg:opacity-100 has-[[data-state=open]]:opacity-100',
        own ? 'right-full mr-1' : 'left-full ml-1',
      )}
    >
      <ReactionPicker mine={mineReactions} onPick={(emoji) => actions.react(message, emoji)} />
      <Tooltip content={t('chat:message.reply')}>
        <button
          type="button"
          onClick={() => actions.reply(message)}
          aria-label={t('chat:message.reply')}
          className="text-muted hover:bg-hover hover:text-ink flex size-7 items-center justify-center rounded-md"
        >
          <Reply className="size-4" />
        </button>
      </Tooltip>
      {menu}
    </div>
  );

  const body: ReactNode = isAi ? (
    <Markdown className="text-sm leading-[1.55]">{message.body}</Markdown>
  ) : (
    <MessageText body={message.body} mentions={message.mentions} own={own} myId={myId} />
  );

  const showBubble = hasBody || (message.reply_to && !message.poll);

  return (
    <li
      data-message-id={message.id}
      className={cn(
        'chat-row group/msg relative flex items-end gap-2',
        own ? 'flex-row-reverse pl-8 sm:pl-16' : 'pr-2 sm:pr-16',
        last ? 'mb-3' : 'mb-0.5',
      )}
    >
      <span
        ref={gestures.hint}
        aria-hidden
        className="text-muted bg-subtle pointer-events-none absolute top-1/2 left-0 flex size-8 -translate-y-1/2 items-center justify-center rounded-full opacity-0"
      >
        <Reply className="size-4" />
      </span>
      {!own && (
        <div className="w-8 shrink-0 self-start">
          {first &&
            (isAi ? (
              <AiMark size="md" className="size-8" />
            ) : (
              <Avatar user={message.sender} size="md" online={online} />
            ))}
        </div>
      )}
      <div
        ref={gestures.target}
        {...gestures.handlers}
        onContextMenu={(e) => {
          if (window.matchMedia('(pointer: coarse)').matches) e.preventDefault();
        }}
        className={cn(
          'flex min-w-0 flex-col pointer-coarse:select-none',
          own ? 'items-end' : 'items-start',
          isAi && 'w-full max-w-[min(40rem,100%)]',
        )}
      >
        {first && !own && (
          <p className="text-ink mb-0.5 flex max-w-full items-center gap-1.5 truncate px-1 text-xs font-semibold">
            <span className="truncate">{name}</span>
            {isAi && (
              <span className="bg-accent text-on-accent rounded-[4px] px-1 text-[10px] leading-4 font-semibold">
                {t('chat:ai.badge')}
              </span>
            )}
          </p>
        )}
        {/* Screen readers get author + time once per message. */}
        <span className="sr-only">
          {t('chat:message.a11y', {
            name: own ? t('common:you') : name,
            time: formatTime(message.created_at),
          })}
        </span>
        <div className={cn('relative flex min-w-0 max-w-full flex-col gap-1', own ? 'items-end' : 'items-start')}>
          {toolbar}
          {message.poll && (
            <>
              <PollCard poll={message.poll} />
              <span className="text-faint tabular px-1 text-[10px]">{formatTime(message.created_at)}</span>
            </>
          )}
          {showBubble && (
            <div
              className={cn(
                bubbleBase,
                isAi
                  ? 'border-line bg-surface text-ink w-full border whitespace-normal'
                  : own
                    ? 'bg-brand text-on-brand'
                    : mentionsMe
                      ? 'bg-brand-soft text-ink'
                      : 'bg-subtle text-ink',
                last && (own ? 'rounded-br-md' : 'rounded-bl-md'),
              )}
            >
              {message.reply_to && (
                <ReplyQuote
                  reply={message.reply_to}
                  own={own}
                  className="mt-0.5 mb-1"
                  onClick={() => actions.jumpTo((message.reply_to as MessageReplyPreview).id)}
                />
              )}
              {body}
              {translating && (
                <Translation message={message} own={own} onClose={() => closeTranslate(message.id)} />
              )}
              <Time iso={message.created_at} own={own} edited={message.edited_at} />
            </div>
          )}
          {message.attachments.length > 0 && (
            <Attachments files={message.attachments} own={own} onOpen={actions.openAttachment} />
          )}
          {!showBubble && !message.poll && (
            <span className="text-faint tabular px-1 text-[10px]">{formatTime(message.created_at)}</span>
          )}
        </div>
        <ReactionChips
          reactions={message.reactions}
          own={own}
          myId={myId}
          onToggle={(emoji) => actions.react(message, emoji)}
        />
      </div>
    </li>
  );
});

/* ------------------------------------------------------------------ */
/* Pending (optimistic) row                                            */
/* ------------------------------------------------------------------ */

export function PendingRow({
  pending,
  onRetry,
  onDiscard,
}: {
  pending: PendingMessage;
  onRetry: (tempId: string) => void;
  onDiscard: (tempId: string) => void;
}) {
  const { t } = useTranslation();
  const failed = pending.status === 'failed';
  return (
    <li className="mb-1.5 flex flex-col items-end gap-1 pl-8 sm:pl-16">
      {(pending.body || pending.replyTo) && (
        <div
          className={cn(
            bubbleBase,
            'rounded-br-md',
            failed
              ? 'border-danger-solid/40 bg-danger-soft text-ink border'
              : 'bg-brand text-on-brand opacity-70',
          )}
        >
          {pending.replyTo && (
            <ReplyQuote reply={pending.replyTo} own={!failed} className="mt-0.5 mb-1" />
          )}
          {linkify(pending.body)}
          {!failed && (
            <span className="float-right mt-1 ml-3 flex h-4 items-center">
              <Clock aria-hidden className="size-3" />
              <span className="sr-only">{t('chat:message.sending')}</span>
            </span>
          )}
        </div>
      )}
      {pending.attachments.length > 0 && (
        <div className={cn('flex flex-col items-end gap-1.5', !failed && 'opacity-70')}>
          {pending.attachments.map((file) => (
            <FileCard key={file.id} file={file} own={false} />
          ))}
        </div>
      )}
      {failed && (
        <p
          role="alert"
          className="text-danger-ink mt-1 flex flex-wrap items-center justify-end gap-x-3 gap-y-1 text-xs"
        >
          <span className="inline-flex items-center gap-1">
            <TriangleAlert aria-hidden className="size-3.5" />
            {t('chat:message.failed')}
          </span>
          <button
            type="button"
            onClick={() => onRetry(pending.tempId)}
            className="link inline-flex min-h-6 items-center gap-1 rounded-sm"
          >
            <RotateCw aria-hidden className="size-3.5" />
            {t('common:retry')}
          </button>
          <button
            type="button"
            onClick={() => onDiscard(pending.tempId)}
            className="text-muted hover:text-ink inline-flex min-h-6 items-center rounded-sm font-medium hover:underline"
          >
            {t('common:delete')}
          </button>
        </p>
      )}
    </li>
  );
}

export type { TimelineItem };

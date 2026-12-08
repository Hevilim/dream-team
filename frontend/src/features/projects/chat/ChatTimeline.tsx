import { Clock, Copy, MoreHorizontal, RotateCw, Trash2, TriangleAlert } from 'lucide-react';
import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import type { Message } from '@/api';
import {
  Avatar,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui';
import { cn } from '@/lib/cn';
import { formatDate, formatDateTime, formatDay, formatTime } from '@/lib/format';
import { displayName } from '@/lib/user';
import { linkify } from '../collab/text';
import type { PendingMessage, TimelineItem } from './timeline';

const bubbleBase =
  'relative max-w-[min(36rem,100%)] rounded-2xl px-3 py-1.5 text-sm leading-5 whitespace-pre-wrap [overflow-wrap:anywhere]';

function Time({ iso, own }: { iso: string; own: boolean }) {
  return (
    <time
      dateTime={iso}
      title={formatDateTime(iso)}
      className={cn(
        'tabular float-right mt-1 ml-3 text-[10px] leading-4 select-none',
        own ? 'text-on-brand/75' : 'text-faint',
      )}
    >
      {formatTime(iso)}
    </time>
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

interface MessageRowProps {
  message: Message;
  own: boolean;
  first: boolean;
  last: boolean;
  online: boolean;
  canDelete: boolean;
  onCopy: (message: Message) => void;
  onDelete: (message: Message) => void;
}

export const MessageRow = memo(function MessageRow({
  message,
  own,
  first,
  last,
  online,
  canDelete,
  onCopy,
  onDelete,
}: MessageRowProps) {
  const { t } = useTranslation();
  const name = displayName(message.sender);

  const menu = (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={t('chat:message.actions')}
        className={cn(
          'text-faint hover:bg-hover hover:text-ink flex size-7 shrink-0 items-center justify-center self-center rounded-md transition-opacity duration-150',
          'opacity-0 group-focus-within/msg:opacity-100 group-hover/msg:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 pointer-coarse:opacity-70',
        )}
      >
        <MoreHorizontal className="size-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align={own ? 'end' : 'start'}>
        <DropdownMenuItem icon={<Copy />} onSelect={() => onCopy(message)}>
          {t('chat:message.copy')}
        </DropdownMenuItem>
        {canDelete && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem tone="danger" icon={<Trash2 />} onSelect={() => onDelete(message)}>
              {t('common:delete')}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <li
      data-message-id={message.id}
      className={cn(
        'group/msg flex items-end gap-2',
        own ? 'flex-row-reverse pl-8 sm:pl-16' : 'pr-2 sm:pr-16',
        last ? 'mb-3' : 'mb-0.5',
      )}
    >
      {!own && (
        <div className="w-8 shrink-0 self-start">
          {first && <Avatar user={message.sender} size="md" online={online} />}
        </div>
      )}
      <div className={cn('flex min-w-0 flex-col', own ? 'items-end' : 'items-start')}>
        {first && !own && (
          <p className="text-ink mb-0.5 max-w-full truncate px-1 text-xs font-semibold">{name}</p>
        )}
        {/* Screen readers get author + time once per message. */}
        <span className="sr-only">
          {t('chat:message.a11y', {
            name: own ? t('common:you') : name,
            time: formatTime(message.created_at),
          })}
        </span>
        <div
          className={cn(
            bubbleBase,
            own ? 'bg-brand text-on-brand' : 'bg-subtle text-ink',
            last && (own ? 'rounded-br-md' : 'rounded-bl-md'),
          )}
        >
          {linkify(
            message.body,
            cn(
              'underline underline-offset-2 hover:no-underline',
              own ? 'text-on-brand' : 'text-brand-ink',
            ),
          )}
          <Time iso={message.created_at} own={own} />
        </div>
      </div>
      {menu}
    </li>
  );
});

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
    <li className="mb-1.5 flex flex-col items-end pl-8 sm:pl-16">
      <div
        className={cn(
          bubbleBase,
          'rounded-br-md',
          failed
            ? 'border-danger-solid/40 bg-danger-soft text-ink border'
            : 'bg-brand text-on-brand opacity-70',
        )}
      >
        {linkify(pending.body)}
        {!failed && (
          <span className="float-right mt-1 ml-3 flex h-4 items-center">
            <Clock aria-hidden className="size-3" />
            <span className="sr-only">{t('chat:message.sending')}</span>
          </span>
        )}
      </div>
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
            className="text-brand-ink inline-flex min-h-6 items-center gap-1 rounded-sm font-medium hover:underline"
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

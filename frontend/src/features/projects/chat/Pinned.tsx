import { List, Pin, PinOff } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Message } from '@/api';
import { Avatar, EmptyState, ErrorState, IconButton, Sheet, SkeletonList, Tooltip } from '@/components/ui';
import { cn } from '@/lib/cn';
import { formatDateTime } from '@/lib/format';
import { displayName } from '@/lib/user';

/** One-line text of a message for previews (polls and attachments have no body). */
export function useMessagePreview() {
  const { t } = useTranslation();
  return (m: Message) =>
    m.poll
      ? t('chat:pinned.poll', { question: m.poll.question })
      : m.body.trim()
        ? m.body.replace(/\s+/g, ' ')
        : t('chat:attachments.count', { count: m.attachments.length });
}

/**
 * Bar under the chat header. Click jumps to the shown pinned message and moves on to the next
 * one (oldest after newest), like in messengers; the list button opens every pinned message.
 */
export function PinnedBar({
  pinned,
  onJump,
  onOpenList,
}: {
  pinned: Message[];
  onJump: (id: string) => void;
  onOpenList: () => void;
}) {
  const { t } = useTranslation();
  const preview = useMessagePreview();
  const [index, setIndex] = useState(0);
  useEffect(() => {
    if (index >= pinned.length) setIndex(0);
  }, [pinned.length, index]);
  const current = pinned[Math.min(index, pinned.length - 1)];
  if (!current) return null;

  return (
    <div className="border-line bg-surface flex min-h-11 items-center gap-1 border-b pr-1.5 pl-3 sm:pl-4">
      <button
        type="button"
        onClick={() => {
          onJump(current.id);
          setIndex((i) => (i + 1) % pinned.length);
        }}
        className="hover:bg-hover -ml-1.5 flex min-w-0 flex-1 items-center gap-2.5 rounded-md px-1.5 py-1 text-left"
      >
        {pinned.length > 1 ? (
          <span aria-hidden className="flex h-7 w-0.5 shrink-0 flex-col gap-px">
            {pinned.slice(0, 5).map((m, i) => (
              <span
                key={m.id}
                className={cn('flex-1 rounded-full', i === index % 5 ? 'bg-ink' : 'bg-line-strong')}
              />
            ))}
          </span>
        ) : (
          <Pin aria-hidden className="text-muted size-4 shrink-0" />
        )}
        <span className="min-w-0 flex-1">
          <span className="text-ink block text-xs font-semibold">
            {pinned.length > 1
              ? t('chat:pinned.barMany', { n: index + 1, total: pinned.length })
              : t('chat:pinned.barOne')}
          </span>
          <span className="text-muted block truncate text-xs">
            {displayName(current.sender)}: {preview(current)}
          </span>
        </span>
      </button>
      <Tooltip content={t('chat:pinned.all')}>
        <IconButton label={t('chat:pinned.all')} icon={<List />} variant="ghost" size="sm" onClick={onOpenList} />
      </Tooltip>
    </div>
  );
}

export function PinnedSheet({
  open,
  onOpenChange,
  pinned,
  isPending,
  error,
  onRetry,
  canManage,
  onJump,
  onUnpin,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pinned: Message[] | undefined;
  isPending: boolean;
  error: unknown;
  onRetry: () => void;
  canManage: boolean;
  onJump: (id: string) => void;
  onUnpin: (m: Message) => void;
}) {
  const { t } = useTranslation();
  const preview = useMessagePreview();
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={t('chat:pinned.title')}
      description={pinned ? t('chat:pinned.count', { count: pinned.length }) : undefined}
    >
      <div className="-mx-5 min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        {isPending ? (
          <SkeletonList className="px-3" />
        ) : error ? (
          <ErrorState error={error} onRetry={onRetry} size="compact" />
        ) : !pinned || pinned.length === 0 ? (
          <EmptyState
            size="compact"
            icon={<Pin />}
            title={t('chat:pinned.emptyTitle')}
            description={canManage ? t('chat:pinned.emptyManager') : t('chat:pinned.emptyMember')}
          />
        ) : (
          <ul className="flex flex-col">
            {pinned.map((m) => (
              <li key={m.id} className="group flex items-start gap-1 rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    onOpenChange(false);
                    onJump(m.id);
                  }}
                  className="hover:bg-hover flex min-w-0 flex-1 items-start gap-2.5 rounded-lg px-3 py-2.5 text-left"
                >
                  <Avatar user={m.sender} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-2">
                      <span className="text-ink truncate text-[13px] font-semibold">{displayName(m.sender)}</span>
                      <span className="text-faint tabular shrink-0 text-[11px]">{formatDateTime(m.created_at)}</span>
                    </span>
                    <span className="text-muted line-clamp-3 text-[13px] [overflow-wrap:anywhere]">{preview(m)}</span>
                  </span>
                </button>
                {canManage && (
                  <IconButton
                    label={t('chat:pinned.unpin')}
                    icon={<PinOff />}
                    variant="ghost"
                    size="sm"
                    className="mt-2 mr-2"
                    onClick={() => onUnpin(m)}
                  />
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Sheet>
  );
}

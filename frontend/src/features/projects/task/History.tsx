import {
  ArrowRightLeft,
  CalendarClock,
  CheckSquare,
  CircleDot,
  Clock,
  Flag,
  MessageSquare,
  Paperclip,
  PencilLine,
  Plus,
  Square,
  Tag,
  Trash2,
  UserRound,
  type LucideIcon,
} from 'lucide-react';
import type { TFunction } from 'i18next';
import { Trans, useTranslation } from 'react-i18next';
import { useTaskEvents, type TaskEvent } from '@/api/taskExtras';
import type { UserPublic } from '@/api/types';
import { ErrorState } from '@/components/ui/EmptyState';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { cn } from '@/lib/cn';
import { formatDate, formatDateTime, formatNumber, formatRelative, useFormat } from '@/lib/format';
import { displayName } from '@/lib/user';

const ICONS: Record<string, LucideIcon> = {
  created: Plus,
  status_changed: ArrowRightLeft,
  assigned: UserRound,
  priority_changed: Flag,
  deadline_changed: CalendarClock,
  start_date_changed: CalendarClock,
  estimate_changed: Clock,
  title_changed: PencilLine,
  description_changed: PencilLine,
  label_added: Tag,
  label_removed: Tag,
  subtask_added: Plus,
  subtask_done: CheckSquare,
  subtask_undone: Square,
  subtask_removed: Trash2,
  comment_added: MessageSquare,
  attachment_added: Paperclip,
  attachment_removed: Paperclip,
};

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const user = (v: unknown) => (v && typeof v === 'object' ? (v as UserPublic) : null);

/** Translation key + values for one history entry. */
function describe(e: TaskEvent, t: TFunction): { key: string; values: Record<string, string> } {
  const actor = e.actor ? displayName(e.actor) : t('board:history.someone');
  const d = e.data ?? {};
  const from = d.from;
  const to = d.to;
  const k = (name: string, values: Record<string, string> = {}) => ({
    key: `board:history.events.${name}`,
    values: { actor, ...values },
  });
  const date = (v: unknown) => formatDate(str(v), 'd MMM');
  const hours = (v: unknown) =>
    t('board:estimate.hours', { count: Number(v), value: formatNumber(Number(v)) });

  switch (e.type) {
    case 'created':
      return k('created');
    case 'status_changed':
      return k('status', {
        from: t(`common:status.${str(from)}`, { defaultValue: str(from) }),
        to: t(`common:status.${str(to)}`, { defaultValue: str(to) }),
      });
    case 'priority_changed':
      return k('priority', {
        from: t(`common:priority.${str(from)}`, { defaultValue: str(from) }),
        to: t(`common:priority.${str(to)}`, { defaultValue: str(to) }),
      });
    case 'assigned': {
      const a = user(from);
      const b = user(to);
      if (b && a) return k('reassigned', { from: displayName(a), to: displayName(b) });
      if (b) return k('assigned', { to: displayName(b) });
      return k('unassigned', { from: a ? displayName(a) : '' });
    }
    case 'deadline_changed':
    case 'start_date_changed': {
      const field = e.type === 'deadline_changed' ? 'deadline' : 'start';
      if (!from && to) return k(`${field}Set`, { to: date(to) });
      if (from && !to) return k(`${field}Removed`, { from: date(from) });
      return k(`${field}Changed`, { from: date(from), to: date(to) });
    }
    case 'estimate_changed':
      if (from == null && to != null) return k('estimateSet', { to: hours(to) });
      if (from != null && to == null) return k('estimateRemoved');
      return k('estimateChanged', { from: hours(from), to: hours(to) });
    case 'title_changed':
      return k('title');
    case 'description_changed':
      return k('description');
    case 'label_added':
      return k('labelAdded', { label: str(d.label) });
    case 'label_removed':
      return k('labelRemoved', { label: str(d.label) });
    case 'subtask_added':
      return k('subtaskAdded', { title: str(d.title) });
    case 'subtask_done':
      return k('subtaskDone', { title: str(d.title) });
    case 'subtask_undone':
      return k('subtaskUndone', { title: str(d.title) });
    case 'subtask_removed':
      return k('subtaskRemoved', { title: str(d.title) });
    case 'comment_added':
      return k('comment');
    case 'attachment_added':
      return k('attachmentAdded', { filename: str(d.filename) });
    case 'attachment_removed':
      return k('attachmentRemoved', { filename: str(d.filename) });
    default:
      return k('other');
  }
}

/** `GET /tasks/{id}/events` as a readable, localized timeline (newest first). */
export function History({ taskId }: { taskId: string }) {
  const { t } = useTranslation();
  useFormat();
  const query = useTaskEvents(taskId);

  if (query.isPending)
    return (
      <LoadingRegion className="flex flex-col gap-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex items-center gap-3">
            <Skeleton className="size-5 rounded-full" />
            <Skeleton className="h-3.5 w-3/5" />
          </div>
        ))}
      </LoadingRegion>
    );
  if (query.isError)
    return <ErrorState size="compact" error={query.error} onRetry={() => void query.refetch()} />;
  if (query.data.length === 0)
    return <p className="text-muted text-sm">{t('board:history.empty')}</p>;

  return (
    <ol className="relative flex flex-col gap-3.5" aria-label={t('board:history.title')}>
      <span aria-hidden className="bg-line absolute top-2 bottom-2 left-2.5 w-px" />
      {query.data.map((e) => {
        const Icon = ICONS[e.type] ?? CircleDot;
        const { key, values } = describe(e, t);
        const done = e.type === 'subtask_done' || (e.type === 'status_changed' && e.data?.to === 'done');
        return (
          <li key={e.id} className="relative flex items-start gap-3 text-[13px] leading-5">
            <span
              aria-hidden
              className={cn(
                'ring-surface mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full ring-4 [&>svg]:size-3',
                done ? 'bg-success-soft text-success-ink' : 'bg-subtle text-muted',
              )}
            >
              <Icon />
            </span>
            <span className="text-muted min-w-0 flex-1 break-words">
              <Trans
                i18nKey={key}
                values={values}
                components={{ b: <span className="text-ink font-medium" /> }}
              />
            </span>
            <time
              dateTime={e.created_at}
              title={formatDateTime(e.created_at)}
              className="text-faint shrink-0 text-xs leading-5"
            >
              {formatRelative(e.created_at)}
            </time>
          </li>
        );
      })}
    </ol>
  );
}

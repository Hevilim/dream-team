import { CheckSquare, MessageSquare, Paperclip } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Label, Task } from '@/api/types';
import { Tooltip } from '@/components/ui/Tooltip';
import { cn } from '@/lib/cn';
import { LabelChip, labelColor } from '../task/labels';

/** More labels than this collapse into thin coloured bars (names in a tooltip). */
const MAX_CHIPS = 3;

/** Labels on a card: up to three chips, otherwise one calm row of colour bars. */
export function CardLabels({ labels, className }: { labels: Label[]; className?: string }) {
  const { t } = useTranslation();
  if (!labels.length) return null;
  if (labels.length <= MAX_CHIPS)
    return (
      <ul
        aria-label={t('board:labels.title')}
        className={cn('mb-2 flex min-w-0 flex-wrap gap-1', className)}
      >
        {labels.map((l) => (
          <li key={l.id} className="max-w-full min-w-0">
            <LabelChip label={l} size="sm" />
          </li>
        ))}
      </ul>
    );
  const names = labels.map((l) => l.name).join(', ');
  return (
    <Tooltip content={names}>
      <span
        role="img"
        tabIndex={-1}
        aria-label={t('board:card.labels', { names })}
        className={cn('mb-2 flex gap-1 outline-none', className)}
      >
        {labels.map((l) => (
          <span
            key={l.id}
            className="h-1.5 w-6 rounded-full"
            style={{ backgroundColor: labelColor(l.color) }}
          />
        ))}
      </span>
    </Tooltip>
  );
}

/** Subtask progress, comments and attachments: shown only when there is something to count. */
export function CardCounts({ task, className }: { task: Task; className?: string }) {
  const { t } = useTranslation();
  const total = task.subtasks_total ?? 0;
  const done = task.subtasks_done ?? 0;
  const comments = task.comments_count ?? 0;
  const files = task.attachments_count ?? 0;
  if (!total && !comments && !files) return null;
  const item = 'text-muted text-2xs tabular inline-flex h-5 items-center gap-0.5 font-medium';
  return (
    <span className={cn('flex items-center gap-1.5', className)}>
      {total > 0 && (
        <span
          className={cn(item, done === total && 'text-success-ink')}
          title={t('board:subtasks.progressLabel', { done, total })}
        >
          <CheckSquare aria-hidden className="size-3" />
          <span className="sr-only">{t('board:subtasks.progressLabel', { done, total })}</span>
          <span aria-hidden>
            {done}/{total}
          </span>
        </span>
      )}
      {comments > 0 && (
        <span className={item} title={t('board:card.comments', { count: comments })}>
          <MessageSquare aria-hidden className="size-3" />
          <span className="sr-only">{t('board:card.comments', { count: comments })}</span>
          <span aria-hidden>{comments}</span>
        </span>
      )}
      {files > 0 && (
        <span className={item} title={t('board:card.attachments', { count: files })}>
          <Paperclip aria-hidden className="size-3" />
          <span className="sr-only">{t('board:card.attachments', { count: files })}</span>
          <span aria-hidden>{files}</span>
        </span>
      )}
    </span>
  );
}

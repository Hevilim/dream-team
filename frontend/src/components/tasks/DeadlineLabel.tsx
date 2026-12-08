import { CalendarDays } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Task } from '@/api/types';
import { cn } from '@/lib/cn';
import { daysUntil, formatDate, formatDay } from '@/lib/format';

/** Task deadline as "Today / Tomorrow / 12 Dec", red when overdue, amber when due today. */
export function DeadlineLabel({
  task,
  className,
  showEmpty = false,
}: {
  task: Pick<Task, 'deadline' | 'status'>;
  className?: string;
  /** Render "No deadline" instead of nothing. */
  showEmpty?: boolean;
}) {
  const { t } = useTranslation();
  if (!task.deadline) {
    return showEmpty ? (
      <span className={cn('text-faint text-[13px] whitespace-nowrap', className)}>
        {t('common:noDeadline')}
      </span>
    ) : null;
  }
  const days = daysUntil(task.deadline) ?? 0;
  const open = task.status !== 'done';
  const overdue = open && days < 0;
  const today = open && days === 0;
  return (
    <span
      title={
        overdue
          ? t('common:time.daysOverdue', { count: -days })
          : formatDate(task.deadline)
      }
      className={cn(
        'tabular inline-flex items-center gap-1 text-[13px] whitespace-nowrap',
        overdue ? 'text-danger-ink font-medium' : today ? 'text-warning-ink font-medium' : 'text-muted',
        className,
      )}
    >
      <CalendarDays aria-hidden className="size-3.5 shrink-0" />
      {formatDay(task.deadline)}
    </span>
  );
}

import type { Task } from '@/api/types';
import { daysUntil } from '@/lib/format';

/** Where a task sits on the personal timeline. `done` tasks never count as overdue. */
export type DeadlineBucket = 'overdue' | 'today' | 'week' | 'later' | 'none' | 'completed';

export const WEEK_DAYS = 7;

export function deadlineBucket(task: Pick<Task, 'status' | 'deadline'>): DeadlineBucket {
  if (task.status === 'done') return 'completed';
  const days = daysUntil(task.deadline);
  if (days === null) return 'none';
  if (days < 0) return 'overdue';
  if (days === 0) return 'today';
  if (days <= WEEK_DAYS) return 'week';
  return 'later';
}

const PRIORITY_RANK = { high: 0, medium: 1, low: 2 } as const;

/** Soonest deadline first (no deadline last), then higher priority, then title. */
export function byUrgency(a: Task, b: Task): number {
  if (a.deadline !== b.deadline) {
    if (!a.deadline) return 1;
    if (!b.deadline) return -1;
    return a.deadline < b.deadline ? -1 : 1;
  }
  return (
    PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || a.title.localeCompare(b.title)
  );
}

/** True when an ISO timestamp lies within the last `days` days. */
export function withinLastDays(value: string | null | undefined, days: number): boolean {
  if (!value) return false;
  const time = new Date(value).getTime();
  return Number.isFinite(time) && Date.now() - time <= days * 86_400_000;
}

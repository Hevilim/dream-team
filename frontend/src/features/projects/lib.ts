import type { TFunction } from 'i18next';
import type { Project, Task, User } from '@/api/types';
import { daysUntil } from '@/lib/format';
import { hasRole } from '@/stores/auth';

/** Preset project colours offered by the picker (the API stores any hex). */
export const PROJECT_COLORS = [
  '#2f6fde',
  '#0e9aa7',
  '#10b981',
  '#6f8f17',
  '#b8860b',
  '#f97316',
  '#ef4444',
  '#d6457e',
  '#8a5a3c',
  '#6b6a63',
] as const;

/** Project manager or global admin (contract §1 Roles). */
export function canManageProject(
  project: Pick<Project, 'my_role'>,
  user: Pick<User, 'role'> | null | undefined,
): boolean {
  return project.my_role === 'manager' || hasRole(user, 'admin');
}

/** The task's assignee, a project manager or an admin may change its status / move it. */
export function canMoveTask(
  task: Pick<Task, 'assignee'>,
  userId: string | undefined,
  canManage: boolean,
): boolean {
  return canManage || (Boolean(userId) && task.assignee?.id === userId);
}

export type DeadlineTone = 'overdue' | 'soon' | 'normal' | 'done';

/** How urgent a `YYYY-MM-DD` deadline is. Finished work is never "overdue". */
export function deadlineTone(
  deadline: string | null,
  finished: boolean,
  soonDays = 2,
): DeadlineTone {
  if (finished) return 'done';
  const days = daysUntil(deadline);
  if (days === null) return 'normal';
  if (days < 0) return 'overdue';
  return days <= soonDays ? 'soon' : 'normal';
}

/** "12 days left" / "Due today" / "3 days overdue". */
export function daysLeftLabel(t: TFunction, days: number): string {
  if (days > 0) return t('common:time.daysLeft', { count: days });
  if (days === 0) return t('common:time.dueToday');
  return t('common:time.daysOverdue', { count: -days });
}

/**
 * Projects this browser tab has just deleted itself — lets the workspace layout skip the
 * "this project was deleted" notice meant for *other* people.
 */
export const locallyDeletedProjects = new Set<string>();

/** Key used for "nobody" in assignee selections and URLs. */
export const UNASSIGNED = 'none';

import type { Health, PortfolioProject } from '@/api/types';

/** Worst first — the order a manager wants to read the list in. */
export const HEALTH_ORDER: readonly Health[] = ['off_track', 'at_risk', 'on_track'];

export type HealthReason =
  | { kind: 'pastDeadline'; open: number }
  | { kind: 'farBehind'; points: number }
  | { kind: 'behind'; points: number }
  | { kind: 'overdueTasks'; count: number }
  | { kind: 'ahead' }
  | { kind: 'onPace' };

/**
 * Why a project has its health value — the contract's rule, applied in the same order:
 * off track = past the deadline with open tasks, or > 30 points behind the expected progress;
 * at risk = > 10 points behind, or any overdue task; otherwise on track.
 */
export function healthReason(project: PortfolioProject): HealthReason {
  const { progress } = project;
  const open = progress.total - progress.done;
  const behind = Math.round(project.expected_percent - progress.progress_percent);
  if (project.days_left < 0 && open > 0) return { kind: 'pastDeadline', open };
  if (behind > 30) return { kind: 'farBehind', points: behind };
  if (behind > 10) return { kind: 'behind', points: behind };
  if (project.overdue_tasks > 0) return { kind: 'overdueTasks', count: project.overdue_tasks };
  return behind < 0 ? { kind: 'ahead' } : { kind: 'onPace' };
}

export type PortfolioSort = 'health' | 'deadline';

export function sortProjects(projects: PortfolioProject[], sort: PortfolioSort) {
  const rank = (p: PortfolioProject) => HEALTH_ORDER.indexOf(p.health);
  const byDeadline = (a: PortfolioProject, b: PortfolioProject) =>
    a.days_left - b.days_left || a.name.localeCompare(b.name);
  return [...projects].sort(
    sort === 'health' ? (a, b) => rank(a) - rank(b) || byDeadline(a, b) : byDeadline,
  );
}

import {
  CalendarDays,
  FolderKanban,
  LayoutDashboard,
  ListChecks,
  PieChart,
  ShieldCheck,
  UsersRound,
  type LucideIcon,
} from 'lucide-react';
import type { Role, Task } from '@/api/types';

/** Central list of app routes — build links with these helpers instead of string literals. */
export const routes = {
  landing: '/',
  login: '/login',
  register: '/register',
  forgotPassword: '/forgot-password',
  resetPassword: '/reset-password',
  app: '/app',
  projects: '/app/projects',
  project: (id: string, tab: ProjectTab = 'overview') => `/app/projects/${id}/${tab}`,
  /** Board with the task drawer open (`?task=` is read by the board page). */
  task: (task: Pick<Task, 'id' | 'project_id'>) =>
    `/app/projects/${task.project_id}/board?task=${task.id}`,
  taskById: (projectId: string, taskId: string) =>
    `/app/projects/${projectId}/board?task=${taskId}`,
  /** v2: the task drawer opened on its Comments tab (comment / mention notifications). */
  taskComments: (projectId: string, taskId: string) =>
    `/app/projects/${projectId}/board?task=${taskId}&tab=comments`,
  /** v2: my deadlines, project deadlines and meetings. */
  calendar: '/app/calendar',
  myTasks: '/app/tasks',
  teams: '/app/teams',
  team: (id: string) => `/app/teams/${id}`,
  invitations: '/app/invitations',
  search: (q?: string) => (q ? `/app/search?q=${encodeURIComponent(q)}` : '/app/search'),
  settings: (tab: SettingsTab = 'profile') => `/app/settings/${tab}`,
  portfolio: '/app/portfolio',
  admin: (tab: AdminTab = 'overview') => `/app/admin/${tab}`,
  /** v2: a project note (wiki page). */
  note: (projectId: string, noteId: string) => `/app/projects/${projectId}/notes/${noteId}`,
  /** v2: public read-only progress page for a supervisor (no login). */
  share: (token: string) => `/share/${token}`,
} as const;

export const PROJECT_TABS = ['overview', 'board', 'files', 'chat', 'members', 'ai'] as const;
/** v2 workspace tabs, in display order. "Team" holds members, meetings and contribution. */
export const WORKSPACE_TABS = ['overview', 'board', 'chat', 'files', 'notes', 'team', 'ai'] as const;
export type WorkspaceTab = (typeof WORKSPACE_TABS)[number];
export const TEAM_SECTIONS = ['members', 'meetings', 'contribution'] as const;
export type TeamSection = (typeof TEAM_SECTIONS)[number];
/** `members` still works: it redirects to `team/members`. */
export type ProjectTab = (typeof PROJECT_TABS)[number] | WorkspaceTab | `team/${TeamSection}`;
export const SETTINGS_TABS = ['profile', 'security', 'preferences'] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number];
export const ADMIN_TABS = ['overview', 'users', 'projects', 'logs', 'password-resets'] as const;
export type AdminTab = (typeof ADMIN_TABS)[number];

export interface NavItem {
  to: string;
  /** Key in the `nav` namespace. */
  labelKey: string;
  /** Shorter label for the mobile tab bar. */
  shortLabelKey?: string;
  icon: LucideIcon;
  /** Exact match only (for `/app`). */
  end?: boolean;
  /** Global roles that may see the item; omitted = everyone. Admin always passes. */
  roles?: Role[];
}

export const MAIN_NAV: readonly NavItem[] = [
  {
    to: routes.app,
    labelKey: 'dashboard',
    shortLabelKey: 'home',
    icon: LayoutDashboard,
    end: true,
  },
  { to: routes.projects, labelKey: 'projects', icon: FolderKanban },
  { to: routes.myTasks, labelKey: 'myTasks', shortLabelKey: 'tasksShort', icon: ListChecks },
  { to: routes.teams, labelKey: 'teams', icon: UsersRound },
  { to: routes.calendar, labelKey: 'calendar', icon: CalendarDays },
  { to: routes.portfolio, labelKey: 'portfolio', icon: PieChart, roles: ['manager'] },
  { to: '/app/admin', labelKey: 'admin', icon: ShieldCheck, roles: ['admin'] },
];

export function canSee(item: NavItem, role: Role | undefined): boolean {
  if (!item.roles) return true;
  if (!role) return false;
  return role === 'admin' || item.roles.includes(role);
}

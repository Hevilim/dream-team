import type {
  AdminLogsParams,
  AdminProjectsParams,
  AdminUsersParams,
  ID,
  MyTaskFilters,
  ProjectStatus,
  ProjectTaskFilters,
  SearchParams,
} from './types';

/**
 * Query-key factory. Keys are hierarchical so a prefix invalidates a subtree:
 *   qc.invalidateQueries({ queryKey: qk.projects.all })          → every project query
 *   qc.invalidateQueries({ queryKey: qk.projects.detail(id) })   → project + members + tasks + …
 * Always build keys through this object — the realtime layer relies on the exact shapes.
 */
export const qk = {
  health: ['health'] as const,
  me: ['me'] as const,
  sessions: ['auth', 'sessions'] as const,

  users: {
    all: ['users'] as const,
    search: (q: string) => ['users', 'search', q] as const,
    detail: (id: ID) => ['users', 'detail', id] as const,
  },

  teams: {
    all: ['teams'] as const,
    list: () => ['teams', 'list'] as const,
    detail: (id: ID) => ['teams', 'detail', id] as const,
    invitations: (id: ID) => ['teams', 'detail', id, 'invitations'] as const,
  },

  invitations: {
    mine: ['invitations', 'mine'] as const,
  },

  projects: {
    all: ['projects'] as const,
    lists: () => ['projects', 'list'] as const,
    list: (status?: ProjectStatus) => ['projects', 'list', { status: status ?? null }] as const,
    detail: (id: ID) => ['projects', 'detail', id] as const,
    info: (id: ID) => ['projects', 'detail', id, 'info'] as const,
    members: (id: ID) => ['projects', 'detail', id, 'members'] as const,
    teams: (id: ID) => ['projects', 'detail', id, 'teams'] as const,
    dashboard: (id: ID) => ['projects', 'detail', id, 'dashboard'] as const,
    tasks: (id: ID) => ['projects', 'detail', id, 'tasks'] as const,
    taskList: (id: ID, filters: ProjectTaskFilters = {}) =>
      ['projects', 'detail', id, 'tasks', filters] as const,
    files: (id: ID) => ['projects', 'detail', id, 'files'] as const,
    messages: (id: ID) => ['projects', 'detail', id, 'messages'] as const,
    aiReport: (id: ID) => ['projects', 'detail', id, 'ai-report'] as const,
  },

  tasks: {
    all: ['tasks'] as const,
    mine: () => ['tasks', 'mine'] as const,
    mineList: (filters: MyTaskFilters = {}) => ['tasks', 'mine', filters] as const,
    detail: (id: ID) => ['tasks', 'detail', id] as const,
  },

  notifications: {
    all: ['notifications'] as const,
    lists: () => ['notifications', 'list'] as const,
    list: (params: { unread_only?: boolean; limit?: number } = {}) =>
      ['notifications', 'list', params] as const,
    unreadCount: ['notifications', 'unread-count'] as const,
  },

  search: (params: SearchParams) => ['search', params] as const,
  portfolio: ['portfolio'] as const,

  admin: {
    all: ['admin'] as const,
    stats: ['admin', 'stats'] as const,
    users: (params: AdminUsersParams = {}) => ['admin', 'users', params] as const,
    usersAll: ['admin', 'users'] as const,
    projects: (params: AdminProjectsParams = {}) => ['admin', 'projects', params] as const,
    projectsAll: ['admin', 'projects'] as const,
    logs: (params: AdminLogsParams = {}) => ['admin', 'logs', params] as const,
    logActions: ['admin', 'log-actions'] as const,
    passwordResets: ['admin', 'password-resets'] as const,
  },

  ai: {
    usage: ['ai', 'usage'] as const,
  },
} as const;

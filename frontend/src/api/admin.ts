import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, downloadBlob, saveBlob } from './client';
import { qk } from './keys';
import type {
  ActivityLog,
  AdminLogsParams,
  AdminProjectsParams,
  AdminStats,
  AdminUserCreateInput,
  AdminUserUpdateInput,
  AdminUsersParams,
  ID,
  ISODate,
  ISODateTime,
  Paginated,
  PasswordResetRequest,
  Project,
  User,
  UserPublic,
} from './types';

export const DEFAULT_PAGE_SIZE = 20;

export const adminApi = {
  stats: () => api.get<AdminStats>('/admin/stats'),
  users: (params: AdminUsersParams = {}) =>
    api.get<Paginated<User>>('/admin/users', { query: params }),
  createUser: (input: AdminUserCreateInput) => api.post<User>('/admin/users', input),
  updateUser: (id: ID, input: AdminUserUpdateInput) => api.patch<User>(`/admin/users/${id}`, input),
  /** Can't delete self; owned projects are transferred to the admin. */
  deleteUser: (id: ID) => api.delete(`/admin/users/${id}`),
  /** Revokes the user's sessions and returns a one-time temporary password. */
  resetUserPassword: (id: ID) =>
    api.post<{ temporary_password: string }>(`/admin/users/${id}/reset-password`),
  /** Pending "forgot password" requests with ready-to-copy links. */
  passwordResets: () => api.get<PasswordResetRequest[]>('/admin/password-resets'),
  projects: (params: AdminProjectsParams = {}) =>
    api.get<Paginated<Project>>('/admin/projects', { query: params }),
  /** Newest first. */
  logs: (params: AdminLogsParams = {}) =>
    api.get<Paginated<ActivityLog>>('/admin/logs', { query: params }),
  logActions: () => api.get<string[]>('/admin/logs/actions'),
  exportLogs: (params: Omit<AdminLogsParams, 'page' | 'page_size'> = {}) =>
    downloadBlob('/admin/logs/export', { query: params }),
  /* v2 platform (contract E1 / E4) */
  /** For a user who lost their phone: turns their 2FA off. */
  disableUserTwoFactor: (id: ID) => api.post<void>(`/admin/users/${id}/disable-2fa`),
  /** `days` 1..90. */
  aiUsage: (days = 14) => api.get<AdminAiUsage>('/admin/ai-usage', { query: { days } }),
  health: () => api.get<SystemHealth>('/admin/health'),
};

/* ---- v2 platform shapes ------------------------------------------- */
export interface AdminAiUsage {
  by_day: { date: ISODate; requests: number; cost_usd: number }[];
  by_feature: { feature: string; requests: number; cost_usd: number }[];
  top_users: { user: UserPublic; requests: number; cost_usd: number }[];
  budget: { daily_usd: number; spent_today_usd: number };
}

export interface SystemHealth {
  uptime_seconds: number;
  version: string;
  db_ms: number;
  ws_connections: number;
  online_users: number;
  disk_free_gb: number;
  uploads_bytes: number;
  /** `null` when backups are not configured (env `BACKUP_DIR`). */
  last_backup_at: ISODateTime | null;
  python: string;
  postgres: string;
}

/** Download the filtered activity log as CSV. */
export async function downloadLogsCsv(
  params: Omit<AdminLogsParams, 'page' | 'page_size'> = {},
): Promise<void> {
  const { blob, filename } = await adminApi.exportLogs(params);
  saveBlob(blob, filename ?? `dreamteam-activity-${new Date().toISOString().slice(0, 10)}.csv`);
}

/* ---- queries ------------------------------------------------------ */
export function useAdminStats() {
  return useQuery({ queryKey: qk.admin.stats, queryFn: adminApi.stats });
}

export function useAdminUsers(params: AdminUsersParams = {}) {
  return useQuery({
    queryKey: qk.admin.users(params),
    queryFn: () => adminApi.users(params),
    placeholderData: keepPreviousData,
  });
}

export function useAdminProjects(params: AdminProjectsParams = {}) {
  return useQuery({
    queryKey: qk.admin.projects(params),
    queryFn: () => adminApi.projects(params),
    placeholderData: keepPreviousData,
  });
}

export function useAdminLogs(params: AdminLogsParams = {}) {
  return useQuery({
    queryKey: qk.admin.logs(params),
    queryFn: () => adminApi.logs(params),
    placeholderData: keepPreviousData,
  });
}

export function useAdminLogActions() {
  return useQuery({
    queryKey: qk.admin.logActions,
    queryFn: adminApi.logActions,
    staleTime: 5 * 60_000,
  });
}

export function useAdminPasswordResets() {
  return useQuery({ queryKey: qk.admin.passwordResets, queryFn: adminApi.passwordResets });
}

/* ---- mutations ---------------------------------------------------- */
function useInvalidateAdminUsers() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: qk.admin.usersAll });
    void qc.invalidateQueries({ queryKey: qk.admin.stats });
  };
}

export function useAdminCreateUser() {
  const invalidate = useInvalidateAdminUsers();
  return useMutation({ mutationFn: adminApi.createUser, onSuccess: invalidate });
}

export function useAdminUpdateUser() {
  const invalidate = useInvalidateAdminUsers();
  return useMutation({
    mutationFn: ({ id, input }: { id: ID; input: AdminUserUpdateInput }) =>
      adminApi.updateUser(id, input),
    onSuccess: invalidate,
  });
}

export function useAdminDeleteUser() {
  const qc = useQueryClient();
  const invalidate = useInvalidateAdminUsers();
  return useMutation({
    mutationFn: adminApi.deleteUser,
    onSuccess: () => {
      invalidate();
      // Their projects were transferred to the admin.
      void qc.invalidateQueries({ queryKey: qk.projects.all });
      void qc.invalidateQueries({ queryKey: qk.admin.projectsAll });
    },
  });
}

export function useAdminResetUserPassword() {
  return useMutation({ mutationFn: adminApi.resetUserPassword });
}

export function useAdminDisableTwoFactor() {
  const invalidate = useInvalidateAdminUsers();
  return useMutation({ mutationFn: adminApi.disableUserTwoFactor, onSuccess: invalidate });
}

export function useAdminAiUsage(days = 14) {
  return useQuery({
    queryKey: qk.adminPlatform.aiUsage(days),
    queryFn: () => adminApi.aiUsage(days),
    placeholderData: keepPreviousData,
  });
}

/** Polled every 15 s while the page is open. */
export function useAdminHealth() {
  return useQuery({
    queryKey: qk.adminPlatform.health,
    queryFn: adminApi.health,
    refetchInterval: 15_000,
    refetchIntervalInBackground: false,
  });
}

export function useExportLogs() {
  return useMutation({ mutationFn: downloadLogsCsv });
}

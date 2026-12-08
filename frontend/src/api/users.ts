import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuthStore } from '@/stores/auth';
import { api, upload, type UploadOptions } from './client';
import { qk } from './keys';
import type {
  ChangePasswordInput,
  ID,
  UpdateMeInput,
  User,
  UserProfile,
  UserPublic,
} from './types';

export const usersApi = {
  me: () => api.get<User>('/users/me'),
  updateMe: (input: UpdateMeInput) => api.patch<User>('/users/me', input),
  /** png / jpg / webp, ≤ 2 MB. */
  uploadAvatar: (file: File, opts?: UploadOptions) => upload<User>('/users/me/avatar', file, opts),
  deleteAvatar: () => api.delete<User>('/users/me/avatar'),
  /** Revokes all other sessions. */
  changePassword: (input: ChangePasswordInput) => api.post<void>('/users/me/password', input),
  /** ≥ 2 chars, max 10 results, active users, excludes self. */
  search: (q: string, signal?: AbortSignal) =>
    api.get<UserPublic[]>('/users', { query: { q }, signal }),
  get: (id: ID) => api.get<UserProfile>(`/users/${id}`),
};

/** Keeps the cached user (auth store + query cache) in sync after profile mutations. */
function useSyncUser() {
  const qc = useQueryClient();
  return (user: User) => {
    useAuthStore.getState().setUser(user);
    qc.setQueryData(qk.me, user);
  };
}

/** Current user. Seeded from the auth store, revalidated in the background. */
export function useMe(options: { enabled?: boolean } = {}) {
  const authed = useAuthStore((s) => Boolean(s.accessToken));
  return useQuery({
    queryKey: qk.me,
    queryFn: async () => {
      const user = await usersApi.me();
      useAuthStore.getState().setUser(user);
      return user;
    },
    enabled: authed && (options.enabled ?? true),
    initialData: () => useAuthStore.getState().user ?? undefined,
    initialDataUpdatedAt: 0,
    staleTime: 60_000,
  });
}

export function useUpdateMe() {
  const sync = useSyncUser();
  return useMutation({ mutationFn: usersApi.updateMe, onSuccess: sync });
}

export function useUploadAvatar() {
  const sync = useSyncUser();
  return useMutation({
    mutationFn: ({ file, ...opts }: { file: File } & UploadOptions) =>
      usersApi.uploadAvatar(file, opts),
    onSuccess: sync,
  });
}

export function useDeleteAvatar() {
  const sync = useSyncUser();
  return useMutation({ mutationFn: usersApi.deleteAvatar, onSuccess: sync });
}

export function useChangePassword() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: usersApi.changePassword,
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.sessions }),
  });
}

/** User picker search. Disabled until the query has 2+ characters. Debounce `q` in the caller. */
export function useUserSearch(q: string) {
  const term = q.trim();
  return useQuery({
    queryKey: qk.users.search(term),
    queryFn: ({ signal }) => usersApi.search(term, signal),
    enabled: term.length >= 2,
    staleTime: 60_000,
    placeholderData: (prev) => prev,
  });
}

export function useUser(id: ID | undefined) {
  return useQuery({
    queryKey: qk.users.detail(id ?? ''),
    queryFn: () => usersApi.get(id as ID),
    enabled: Boolean(id),
  });
}

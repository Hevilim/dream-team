import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { realtime } from '@/realtime/socket';
import { useAuthStore } from '@/stores/auth';
import { api } from './client';
import { qk } from './keys';
import type {
  AuthResponse,
  ID,
  Lang,
  LoginInput,
  RegisterInput,
  ResetPasswordInput,
  Session,
} from './types';

/* ---- functions ---------------------------------------------------- */
export const authApi = {
  register: (input: RegisterInput) =>
    api.post<AuthResponse>('/auth/register', input, { auth: false }),
  login: (input: LoginInput) => api.post<AuthResponse>('/auth/login', input, { auth: false }),
  refresh: (refresh_token: string) =>
    api.post<AuthResponse>('/auth/refresh', { refresh_token }, { auth: false }),
  logout: (refresh_token: string) =>
    api.post<void>('/auth/logout', { refresh_token }, { auth: false }),
  /** Fresh sandbox account with sample data (contract §6). */
  demo: (language?: Lang) => api.post<AuthResponse>('/auth/demo', { language }, { auth: false }),
  forgotPassword: (email: string) =>
    api.post<void>('/auth/forgot-password', { email }, { auth: false }),
  resetPassword: (input: ResetPasswordInput) =>
    api.post<void>('/auth/reset-password', input, { auth: false }),
  sessions: () => api.get<Session[]>('/auth/sessions'),
  revokeSession: (id: ID) => api.delete(`/auth/sessions/${id}`),
};

/* ---- hooks -------------------------------------------------------- */

/** Shared success handler: store the session; the app reacts to the store. */
function useStartSession() {
  const qc = useQueryClient();
  return (auth: AuthResponse) => {
    qc.clear();
    useAuthStore.getState().setSession(auth);
    qc.setQueryData(qk.me, auth.user);
  };
}

export function useLogin() {
  const start = useStartSession();
  return useMutation({ mutationFn: authApi.login, onSuccess: start });
}

export function useRegister() {
  const start = useStartSession();
  return useMutation({ mutationFn: authApi.register, onSuccess: start });
}

export function useDemoLogin() {
  const start = useStartSession();
  return useMutation({ mutationFn: (language?: Lang) => authApi.demo(language), onSuccess: start });
}

/** Revokes the session on the server (best effort) and clears local state. */
export function useLogout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const token = useAuthStore.getState().refreshToken;
      // Close the socket first: the server ends it with 4401 once the session is revoked,
      // which would otherwise start a pointless (failing) token refresh mid-logout.
      realtime.disconnect();
      if (token) await authApi.logout(token).catch(() => undefined);
    },
    onSettled: () => {
      useAuthStore.getState().clear();
      qc.clear();
    },
  });
}

export function useForgotPassword() {
  return useMutation({ mutationFn: authApi.forgotPassword });
}

export function useResetPassword() {
  return useMutation({ mutationFn: authApi.resetPassword });
}

export function useSessions() {
  return useQuery({ queryKey: qk.sessions, queryFn: authApi.sessions });
}

export function useRevokeSession() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: authApi.revokeSession,
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.sessions }),
  });
}

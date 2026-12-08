import { create } from 'zustand';
import type { AuthResponse, User } from '@/api/types';
import { storage, STORAGE_KEYS } from '@/lib/storage';

interface PersistedAuth {
  accessToken: string;
  refreshToken: string;
  /** Epoch ms when the access token expires. */
  expiresAt: number;
  user: User | null;
}

interface AuthState {
  accessToken: string | null;
  refreshToken: string | null;
  expiresAt: number | null;
  user: User | null;
  /** Store tokens + user after login / register / demo / refresh. */
  setSession: (auth: AuthResponse) => void;
  /** Replace the cached user (after GET/PATCH /users/me). */
  setUser: (user: User) => void;
  /** Drop the session locally. Use `useLogout()` to also revoke it on the server. */
  clear: () => void;
  /** Re-read localStorage (another tab logged in/out or rotated the refresh token). */
  syncFromStorage: () => void;
}

/** Stored data can be stale or hand-edited: anything that is not a session is "logged out". */
function read(): PersistedAuth | null {
  const data = storage.getJSON<Partial<PersistedAuth>>(STORAGE_KEYS.auth);
  if (!data || typeof data !== 'object') return null;
  const { accessToken, refreshToken, expiresAt, user } = data;
  if (typeof accessToken !== 'string' || !accessToken) return null;
  if (typeof refreshToken !== 'string' || !refreshToken) return null;
  const validUser =
    user &&
    typeof user === 'object' &&
    typeof user.id === 'string' &&
    typeof user.username === 'string';
  return {
    accessToken,
    refreshToken,
    expiresAt: typeof expiresAt === 'number' ? expiresAt : 0,
    // Without a usable cached user the app shows the splash and refetches `/users/me`.
    user: validUser ? user : null,
  };
}

function persist(state: Pick<AuthState, 'accessToken' | 'refreshToken' | 'expiresAt' | 'user'>) {
  if (state.accessToken && state.refreshToken) {
    storage.setJSON(STORAGE_KEYS.auth, {
      accessToken: state.accessToken,
      refreshToken: state.refreshToken,
      expiresAt: state.expiresAt ?? 0,
      user: state.user,
    } satisfies PersistedAuth);
  } else {
    storage.remove(STORAGE_KEYS.auth);
  }
}

const initial = typeof window === 'undefined' ? null : read();

export const useAuthStore = create<AuthState>((set, get) => ({
  accessToken: initial?.accessToken ?? null,
  refreshToken: initial?.refreshToken ?? null,
  expiresAt: initial?.expiresAt ?? null,
  user: initial?.user ?? null,

  setSession: (auth) => {
    const next = {
      accessToken: auth.access_token,
      refreshToken: auth.refresh_token,
      expiresAt: Date.now() + auth.expires_in * 1000,
      user: auth.user,
    };
    persist(next);
    set(next);
  },

  setUser: (user) => {
    set({ user });
    persist({ ...get(), user });
  },

  clear: () => {
    storage.remove(STORAGE_KEYS.auth);
    set({ accessToken: null, refreshToken: null, expiresAt: null, user: null });
  },

  syncFromStorage: () => {
    const data = read();
    const cur = get();
    if (!data) {
      if (cur.accessToken)
        set({ accessToken: null, refreshToken: null, expiresAt: null, user: null });
      return;
    }
    if (data.accessToken !== cur.accessToken || data.refreshToken !== cur.refreshToken) {
      set({
        accessToken: data.accessToken,
        refreshToken: data.refreshToken,
        expiresAt: data.expiresAt,
        user: data.user ?? cur.user,
      });
    }
  },
}));

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_KEYS.auth || e.key === null) useAuthStore.getState().syncFromStorage();
  });
}

/* Selectors -------------------------------------------------------- */
export const useCurrentUser = () => useAuthStore((s) => s.user);
export const useIsAuthenticated = () => useAuthStore((s) => Boolean(s.accessToken));
export const getAccessToken = () => useAuthStore.getState().accessToken;

/** Global-role helpers. `admin` passes every check. */
export function hasRole(
  user: Pick<User, 'role'> | null | undefined,
  ...roles: User['role'][]
): boolean {
  if (!user) return false;
  return user.role === 'admin' || roles.includes(user.role);
}

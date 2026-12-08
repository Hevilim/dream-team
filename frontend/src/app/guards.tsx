import type { ReactNode } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useMe } from '@/api/users';
import type { Role } from '@/api/types';
import { Logo } from '@/components/brand/Logo';
import { Spinner } from '@/components/ui/Spinner';
import { ForbiddenPage } from '@/features/errors/ErrorPages';
import { hasRole, useAuthStore } from '@/stores/auth';
import { routes } from './navigation';

/** Full-screen splash while the session is being restored. */
export function SplashScreen() {
  return (
    <div className="bg-canvas flex min-h-dvh flex-col items-center justify-center gap-5">
      <Logo size={32} />
      <Spinner className="text-faint" />
    </div>
  );
}

/**
 * Renders children only for a logged-in user; otherwise redirects to /login and remembers
 * where the user wanted to go (`location.state.from`).
 */
export function RequireAuth({ children }: { children?: ReactNode }) {
  const location = useLocation();
  const authed = useAuthStore((s) => Boolean(s.accessToken));
  const me = useMe();

  if (!authed) {
    const from = location.pathname + location.search;
    return <Navigate to={routes.login} replace state={{ from }} />;
  }
  // Tokens exist but the profile is not cached yet (first load in a new browser profile).
  if (!me.data) return <SplashScreen />;
  return <>{children ?? <Outlet />}</>;
}

/** Login / register are pointless for a logged-in user. */
export function GuestOnly({ children }: { children?: ReactNode }) {
  const authed = useAuthStore((s) => Boolean(s.accessToken));
  const location = useLocation();
  if (authed) {
    const from = (location.state as { from?: string } | null)?.from;
    return <Navigate to={from?.startsWith('/app') ? from : routes.app} replace />;
  }
  return <>{children ?? <Outlet />}</>;
}

/**
 * Restricts a route subtree to global roles (admin always passes) and shows the 403 page
 * otherwise. The server enforces the same rule (AC-39) — this is only for UX.
 *
 *   <RequireRole roles={['manager']}> … </RequireRole>
 */
export function RequireRole({ roles, children }: { roles: Role[]; children?: ReactNode }) {
  const user = useAuthStore((s) => s.user);
  if (!hasRole(user, ...roles)) return <ForbiddenPage />;
  return <>{children ?? <Outlet />}</>;
}

import { AppShell } from '@/components/layout/AppShell';
import { RequireAuth } from './guards';

/** Lazy entry of the authenticated area — keeps the shell out of the landing page bundle. */
export default function AppRoot() {
  return (
    <RequireAuth>
      <AppShell />
    </RequireAuth>
  );
}

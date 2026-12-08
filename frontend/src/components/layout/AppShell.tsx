import { Sparkles } from 'lucide-react';
import { Suspense, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { routes } from '@/app/navigation';
import { useLogout } from '@/api/auth';
import { LoadingRegion, Skeleton, SkeletonCards } from '@/components/ui/Skeleton';
import { useRealtimeConnection, useRealtimeEvent } from '@/realtime';
import { useCurrentUser } from '@/stores/auth';
import { CommandPalette } from './CommandPalette';
import { MobileNav } from './MobileNav';
import { notificationDetail, notificationLink, notificationText } from './notifications';
import { Page } from './Page';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';

/** Fallback while a lazy route chunk loads. */
export function PageSkeleton() {
  return (
    <Page>
      <LoadingRegion>
        <Skeleton className="h-7 w-48" />
        <Skeleton className="mt-3 h-4 w-72 max-w-full" />
        <SkeletonCards className="mt-8" />
      </LoadingRegion>
    </Page>
  );
}

function DemoBanner() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const logout = useLogout();
  return (
    <p className="border-accent/40 bg-accent-soft text-accent-ink border-b px-4 py-2 text-center text-[13px] leading-5 text-pretty">
      <Sparkles aria-hidden className="mr-1.5 inline size-4 align-[-3px] max-sm:hidden" />
      {t('common:demo.banner')}{' '}
      <button
        type="button"
        onClick={() => void logout.mutateAsync().finally(() => navigate(routes.register))}
        className="ml-1 rounded-sm font-semibold whitespace-nowrap underline underline-offset-2"
      >
        {t('common:demo.signUp')}
      </button>
    </p>
  );
}

/** Authenticated layout: sidebar (desktop) / tab bar (mobile), top bar, realtime, search palette. */
export function AppShell() {
  const { t } = useTranslation();
  const user = useCurrentUser();
  const location = useLocation();
  const navigate = useNavigate();
  useRealtimeConnection();

  // Live toast for pushed notifications (the bell list and badge update through the cache).
  useRealtimeEvent('notification.new', ({ notification }) => {
    toast(notificationText(notification, t), {
      description: notificationDetail(notification, t) || undefined,
      action: {
        label: t('common:open'),
        onClick: () => navigate(notificationLink(notification)),
      },
    });
  });

  // Start every page at the top.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname]);

  return (
    <div className="bg-canvas flex min-h-dvh">
      <a
        href="#main"
        className="bg-brand text-on-brand sr-only z-[80] rounded-md px-3 py-2 text-sm font-medium focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        {t('common:skipToContent')}
      </a>
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar />
        {user?.is_demo && <DemoBanner />}
        <main
          id="main"
          tabIndex={-1}
          className="min-w-0 flex-1 pb-[calc(4.5rem+env(safe-area-inset-bottom))] outline-none md:pb-0"
        >
          <Suspense fallback={<PageSkeleton />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
      <MobileNav />
      <CommandPalette />
    </div>
  );
}

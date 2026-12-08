import { Component, type ErrorInfo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useRouteError } from 'react-router-dom';
import { routes } from '@/app/navigation';
import { isApiError } from '@/api/client';
import { Logo } from '@/components/brand/Logo';
import { Button } from '@/components/ui/Button';
import { useDocumentTitle } from '@/lib/hooks';
import { useAuthStore } from '@/stores/auth';

interface StatusScreenProps {
  code: string;
  title: string;
  text: string;
  actions: ReactNode;
  /** Full viewport height with the logo (outside the app shell). */
  standalone?: boolean;
}

function StatusScreen({ code, title, text, actions, standalone }: StatusScreenProps) {
  useDocumentTitle(title);
  return (
    <div
      className={
        standalone
          ? 'bg-canvas flex min-h-dvh flex-col items-center justify-center px-6 py-12'
          : 'flex flex-col items-center justify-center px-6 py-16 sm:py-24'
      }
    >
      {standalone && <Logo className="mb-12" />}
      <div className="flex max-w-md flex-col items-center text-center">
        <p className="tabular font-display text-brand-ink/25 text-6xl leading-none font-bold tracking-tight sm:text-7xl">
          {code}
        </p>
        <h1 className="text-ink mt-5 text-xl font-semibold sm:text-2xl">{title}</h1>
        <p className="text-muted mt-2 text-sm text-pretty">{text}</p>
        <div className="mt-7 flex flex-wrap justify-center gap-2">{actions}</div>
      </div>
    </div>
  );
}

/** 403 — shown by <RequireRole> and by pages that receive a `forbidden` error. */
export function ForbiddenPage({ standalone }: { standalone?: boolean }) {
  const { t } = useTranslation();
  return (
    <StatusScreen
      standalone={standalone}
      code={t('errors:pages.forbidden.code')}
      title={t('errors:pages.forbidden.title')}
      text={t('errors:pages.forbidden.text')}
      actions={
        <Button asChild variant="primary">
          <Link to={routes.app}>{t('errors:pages.forbidden.action')}</Link>
        </Button>
      }
    />
  );
}

/** 404 — unknown route, or a resource the API answered `not_found` for. */
export function NotFoundPage({ standalone }: { standalone?: boolean }) {
  const { t } = useTranslation();
  const authed = useAuthStore((s) => Boolean(s.accessToken));
  return (
    <StatusScreen
      standalone={standalone}
      code={t('errors:pages.notFound.code')}
      title={t('errors:pages.notFound.title')}
      text={t('errors:pages.notFound.text')}
      actions={
        <Button asChild variant="primary">
          <Link to={authed ? routes.app : routes.landing}>
            {authed ? t('errors:pages.notFound.action') : t('errors:pages.notFound.actionGuest')}
          </Link>
        </Button>
      }
    />
  );
}

/** 500 — something threw. Never shows technical details (AC-44). */
export function ServerErrorPage({
  standalone,
  onRetry,
}: {
  standalone?: boolean;
  onRetry?: () => void;
}) {
  const { t } = useTranslation();
  return (
    <StatusScreen
      standalone={standalone}
      code={t('errors:pages.serverError.code')}
      title={t('errors:pages.serverError.title')}
      text={t('errors:pages.serverError.text')}
      actions={
        <>
          <Button variant="primary" onClick={onRetry ?? (() => window.location.reload())}>
            {t('errors:pages.serverError.action')}
          </Button>
          <Button asChild>
            <a href={routes.landing}>{t('errors:pages.serverError.secondary')}</a>
          </Button>
        </>
      }
    />
  );
}

/**
 * Picks the right status page for an error thrown while loading a page's main resource:
 *   if (project.isError) return <QueryErrorPage error={project.error} />;
 */
export function QueryErrorPage({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  if (isApiError(error)) {
    if (error.status === 404) return <NotFoundPage />;
    if (error.status === 403) return <ForbiddenPage />;
  }
  return <ServerErrorPage onRetry={onRetry} />;
}

/** `errorElement` of the router: render errors and failed lazy chunks inside routes. */
export function RouteErrorPage() {
  const error = useRouteError();
  console.error('[route error]', error);
  const status = (error as { status?: number } | null)?.status;
  if (status === 404) return <NotFoundPage standalone />;
  if (status === 403) return <ForbiddenPage standalone />;
  return <ServerErrorPage standalone />;
}

/** Last line of defence around the whole app (AC-44). Works even if i18n or the router broke. */
export class AppErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[app error]', error, info.componentStack);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return <ServerErrorPage standalone />;
  }
}

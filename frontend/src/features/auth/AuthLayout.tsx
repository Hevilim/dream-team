import { Check } from 'lucide-react';
import { Suspense, type ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Link, Outlet } from 'react-router-dom';
import { routes } from '@/app/navigation';
import { Logo, LogoMark } from '@/components/brand/Logo';
import { Marker } from '@/components/brand/Marker';
import { LanguageSwitcher } from '@/components/layout/LanguageSwitcher';
import { ThemeToggle } from '@/components/layout/ThemeToggle';
import { Spinner } from '@/components/ui/Spinner';
import { useDocumentTitle } from '@/lib/hooks';

/** Two-column frame for login / register / password pages. */
export default function AuthLayout() {
  const { t } = useTranslation();
  const points = [
    t('auth:aside.points.board'),
    t('auth:aside.points.progress'),
    t('auth:aside.points.together'),
  ];
  return (
    <div className="bg-canvas flex min-h-dvh">
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center justify-between px-4 sm:px-8">
          <Link
            to={routes.landing}
            aria-label={`DreamTeam. ${t('auth:backHome')}`}
            className="rounded-md"
          >
            <Logo size={26} />
          </Link>
          <div className="flex items-center gap-1">
            <LanguageSwitcher />
            <ThemeToggle />
          </div>
        </header>
        <main className="flex flex-1 items-start justify-center px-4 pt-6 pb-12 sm:items-center sm:px-8 sm:pt-0">
          <div className="w-full max-w-[400px]">
            <Suspense
              fallback={
                <div className="flex justify-center py-20">
                  <Spinner className="text-faint" size={20} />
                </div>
              }
            >
              <Outlet />
            </Suspense>
          </div>
        </main>
      </div>

      {/* Side panel: a page of dotted paper with the product promise as a ticked list. */}
      <aside
        className="border-line bg-subtle relative hidden w-[44%] max-w-[640px] shrink-0 overflow-hidden border-l lg:block"
        aria-hidden
      >
        <div className="paper-dots absolute inset-0" />
        <div className="relative flex h-full flex-col justify-center px-12 xl:px-16">
          <LogoMark size={44} />
          <p className="font-display text-ink mt-8 max-w-md text-[30px] leading-[1.15] font-semibold text-balance xl:text-[34px]">
            <Trans i18nKey="auth:aside.title" components={{ hl: <Marker /> }} />
          </p>
          <ul className="border-ink bg-surface mt-10 max-w-md rounded-xl border-[1.5px]">
            {points.map((text) => (
              <li
                key={text}
                className="border-line text-ink flex items-start gap-3 border-t px-4 py-3.5 text-[15px] leading-6 first:border-0"
              >
                <span className="bg-accent text-on-accent mt-1 flex size-4 shrink-0 items-center justify-center rounded-[4px]">
                  <Check className="size-3" strokeWidth={3} />
                </span>
                {text}
              </li>
            ))}
          </ul>
        </div>
      </aside>
    </div>
  );
}

/** Title + subtitle block at the top of every auth form. */
export function AuthHeading({ title, subtitle }: { title: string; subtitle?: ReactNode }) {
  useDocumentTitle(title);
  return (
    <div className="mb-6">
      <h1 className="text-ink text-[22px] leading-8 font-semibold sm:text-2xl">{title}</h1>
      {subtitle && <p className="text-muted mt-1.5 text-sm text-pretty">{subtitle}</p>}
    </div>
  );
}

/** "or" separator between the form and the demo button. */
export function OrDivider() {
  const { t } = useTranslation();
  return (
    <div className="text-faint my-5 flex items-center gap-3 text-xs" role="separator">
      <span className="bg-line h-px flex-1" />
      {t('auth:or')}
      <span className="bg-line h-px flex-1" />
    </div>
  );
}

/** Green confirmation block (email sent, password changed). */
export function AuthSuccess({ title, children }: { title: string; children: ReactNode }) {
  useDocumentTitle(title);
  return (
    <div>
      <span className="bg-success-soft text-success-ink flex size-11 items-center justify-center rounded-full">
        <Check className="size-5" strokeWidth={2.5} />
      </span>
      <h1 className="text-ink mt-5 text-[22px] leading-8 font-semibold sm:text-2xl">{title}</h1>
      <div className="text-muted mt-2 flex flex-col gap-3 text-sm text-pretty">{children}</div>
    </div>
  );
}

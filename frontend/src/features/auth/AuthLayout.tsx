import { ChartNoAxesColumn, Check, FolderOpen, SquareKanban } from 'lucide-react';
import { Suspense, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Outlet } from 'react-router-dom';
import { routes } from '@/app/navigation';
import { Logo, StarMark } from '@/components/brand/Logo';
import { NightSky } from '@/components/brand/NightSky';
import { LanguageSwitcher } from '@/components/layout/LanguageSwitcher';
import { ThemeToggle } from '@/components/layout/ThemeToggle';
import { Spinner } from '@/components/ui/Spinner';
import { useDocumentTitle } from '@/lib/hooks';

/** Two-column frame for login / register / password pages. */
export default function AuthLayout() {
  const { t } = useTranslation();
  const points = [
    { icon: SquareKanban, text: t('auth:aside.points.board') },
    { icon: ChartNoAxesColumn, text: t('auth:aside.points.progress') },
    { icon: FolderOpen, text: t('auth:aside.points.together') },
  ];
  return (
    <div className="bg-canvas flex min-h-dvh">
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center justify-between px-4 sm:px-8">
          <Link to={routes.landing} aria-label={t('auth:backHome')} className="rounded-md">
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

      <aside
        className="relative hidden w-[44%] max-w-[640px] shrink-0 overflow-hidden lg:block"
        aria-hidden
      >
        <NightSky className="absolute inset-0" />
        <div className="relative flex h-full flex-col justify-center px-12 xl:px-16">
          <StarMark size={40} />
          <p className="font-display mt-6 max-w-sm text-[28px] leading-9 font-semibold tracking-tight text-white">
            {t('auth:aside.title')}
          </p>
          <ul className="mt-8 flex max-w-sm flex-col gap-4">
            {points.map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-start gap-3 text-[15px] leading-6 text-white/80">
                <span className="text-star mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-white/10">
                  <Icon className="size-4" />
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
      <h1 className="text-ink text-2xl leading-8 font-semibold">{title}</h1>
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
  return (
    <div>
      <span className="bg-success-soft text-success-ink flex size-11 items-center justify-center rounded-full">
        <Check className="size-5" strokeWidth={2.5} />
      </span>
      <h1 className="text-ink mt-5 text-2xl leading-8 font-semibold">{title}</h1>
      <div className="text-muted mt-2 flex flex-col gap-3 text-sm text-pretty">{children}</div>
    </div>
  );
}

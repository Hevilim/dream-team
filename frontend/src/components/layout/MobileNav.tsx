import { LogOut, Mail, Menu, Settings } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { canSee, MAIN_NAV, routes } from '@/app/navigation';
import { useMyInvitations } from '@/api/teams';
import { Sheet } from '@/components/ui/Sheet';
import { Segmented } from '@/components/ui/Tabs';
import { cn } from '@/lib/cn';
import { useCurrentUser } from '@/stores/auth';
import { useUiStore } from '@/stores/ui';
import { LanguageButtons } from './LanguageSwitcher';
import { THEME_OPTIONS } from './ThemeToggle';
import { useHistoryOverlay } from './useHistoryOverlay';
import { UserSummary, useLogoutAction } from './UserMenu';

const TAB_COUNT = 4;

const rowClass =
  'flex min-h-12 items-center gap-3 rounded-lg px-3 text-[15px] font-medium text-ink transition-colors active:bg-hover';

/** Bottom tab bar for phones (< md) + the "More" sheet with the rest of the navigation. */
export function MobileNav() {
  const { t } = useTranslation();
  const user = useCurrentUser();
  const location = useLocation();
  // A history entry, so the phone's Back button closes the sheet.
  const { open, show, hide } = useHistoryOverlay('more');
  const theme = useUiStore((s) => s.theme);
  const setTheme = useUiStore((s) => s.setTheme);
  const logout = useLogoutAction();
  const { data: invitations } = useMyInvitations();
  const pending = invitations?.length ?? 0;

  const visible = MAIN_NAV.filter((item) => canSee(item, user?.role));
  const tabs = visible.slice(0, TAB_COUNT);
  const rest = visible.slice(TAB_COUNT);
  const moreActive =
    rest.some((item) => location.pathname.startsWith(item.to)) ||
    ['/app/settings', '/app/invitations', '/app/search'].some((p) =>
      location.pathname.startsWith(p),
    );

  const tabClass = (active: boolean) =>
    cn(
      'relative flex h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 text-[10.5px] leading-4 font-medium tracking-tight transition-colors duration-150',
      '[&_svg]:box-content [&_svg]:rounded-full [&_svg]:px-3.5 [&_svg]:py-0.5 [&_svg]:transition-colors',
      active ? 'text-ink [&_svg]:bg-accent [&_svg]:text-on-accent' : 'text-muted',
    );

  return (
    <>
      <nav
        aria-label={t('nav:main')}
        className="safe-bottom border-line bg-surface/95 fixed inset-x-0 bottom-0 z-40 border-t backdrop-blur md:hidden"
      >
        <ul className="flex">
          {tabs.map((item) => (
            <li key={item.to} className="flex min-w-0 flex-1">
              <NavLink to={item.to} end={item.end} className={({ isActive }) => tabClass(isActive)}>
                <item.icon className="size-5" />
                <span className="max-w-full truncate px-1">
                  {t(`nav:${item.shortLabelKey ?? item.labelKey}`)}
                </span>
              </NavLink>
            </li>
          ))}
          <li className="flex min-w-0 flex-1">
            <button
              type="button"
              onClick={show}
              aria-haspopup="dialog"
              aria-expanded={open}
              className={tabClass(moreActive)}
            >
              <span className="relative">
                <Menu className="size-5" />
                {pending > 0 && (
                  <span
                    aria-hidden
                    className="bg-danger-solid ring-surface absolute -top-0.5 right-1.5 size-2 rounded-full ring-2"
                  />
                )}
              </span>
              <span className="max-w-full truncate px-1">{t('nav:more')}</span>
            </button>
          </li>
        </ul>
      </nav>

      <Sheet open={open} onOpenChange={(next) => (next ? show() : hide())} side="bottom" title={t('nav:more')} hideHeader>
        <div className="pt-4 pb-2">
          <UserSummary />
        </div>
        <ul className="border-line -mx-3 mt-2 flex flex-col border-t pt-2">
          {rest.map((item) => (
            <li key={item.to}>
              <Link to={item.to} replace className={rowClass}>
                <item.icon className="text-muted size-5" />
                {t(`nav:${item.labelKey}`)}
              </Link>
            </li>
          ))}
          <li>
            <Link to={routes.invitations} replace className={rowClass}>
              <Mail className="text-muted size-5" />
              <span className="flex-1">{t('nav:invitations')}</span>
              {pending > 0 && (
                <span className="tabular bg-brand text-on-brand flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-xs font-semibold">
                  {pending}
                </span>
              )}
            </Link>
          </li>
          <li>
            <Link to={routes.settings()} replace className={rowClass}>
              <Settings className="text-muted size-5" />
              {t('nav:settings')}
            </Link>
          </li>
        </ul>
        <div className="border-line mt-2 flex flex-col gap-4 border-t pt-4">
          <div>
            <div className="text-muted mb-2 text-xs font-medium">{t('common:language.label')}</div>
            <LanguageButtons />
          </div>
          <div>
            <div className="text-muted mb-2 text-xs font-medium">{t('common:theme.label')}</div>
            <Segmented
              label={t('common:theme.label')}
              value={theme}
              onValueChange={setTheme}
              options={THEME_OPTIONS.map((o) => ({ value: o, label: t(`common:theme.${o}`) }))}
            />
          </div>
        </div>
        <div className="border-line -mx-3 mt-4 border-t pt-2">
          <button
            type="button"
            onClick={logout}
            className={cn(rowClass, 'text-danger-ink w-full')}
          >
            <LogOut className="size-5" />
            {t('nav:logout')}
          </button>
        </div>
      </Sheet>
    </>
  );
}

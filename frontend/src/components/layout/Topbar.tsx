import { Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { routes } from '@/app/navigation';
import { Logo } from '@/components/brand/Logo';
import { IconButton } from '@/components/ui/IconButton';
import { Kbd } from '@/components/ui/Kbd';
import { useUiStore } from '@/stores/ui';
import { LanguageSwitcher } from './LanguageSwitcher';
import { NotificationBell } from './NotificationBell';
import { ThemeToggle } from './ThemeToggle';
import { UserMenu } from './UserMenu';

/** Sticky top bar: search trigger, notifications, language, theme, account. */
export function Topbar() {
  const { t } = useTranslation();
  const openSearch = () => useUiStore.getState().setCommandOpen(true);

  return (
    <header className="border-line bg-canvas/90 sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 border-b px-3 backdrop-blur sm:px-6 lg:px-8">
      <Link to={routes.app} aria-label="DreamTeam" className="rounded-md md:hidden">
        <Logo size={26} />
      </Link>

      <button
        type="button"
        onClick={openSearch}
        aria-label={t('search:open')}
        aria-keyshortcuts="Meta+K Control+K"
        className="border-line bg-surface text-faint hover:border-line-strong hover:text-muted hidden h-9 w-full max-w-sm items-center gap-2 rounded-md border pr-2 pl-3 text-left text-[13px] shadow-xs transition-colors duration-150 md:flex"
      >
        <Search className="size-4 shrink-0" />
        <span className="min-w-0 flex-1 truncate">{t('nav:searchTrigger')}</span>
        <span className="flex shrink-0 items-center gap-0.5">
          <Kbd>mod</Kbd>
          <Kbd>K</Kbd>
        </span>
      </button>

      <div className="ml-auto flex items-center gap-0.5 sm:gap-1">
        <IconButton
          className="md:hidden"
          label={t('search:open')}
          icon={<Search />}
          noTooltip
          onClick={openSearch}
        />
        <div className="hidden items-center gap-1 md:flex">
          <LanguageSwitcher />
          <ThemeToggle />
        </div>
        <NotificationBell />
        <div className="ml-1 hidden md:block">
          <UserMenu />
        </div>
      </div>
    </header>
  );
}

import { LogOut, Settings, UserRound } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { routes } from '@/app/navigation';
import { useLogout } from '@/api/auth';
import { Avatar } from '@/components/ui/Avatar';
import { Badge, RoleBadge } from '@/components/ui/Badge';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/DropdownMenu';
import { displayName } from '@/lib/user';
import { useCurrentUser } from '@/stores/auth';

/** Logs out and returns to the landing page. */
export function useLogoutAction(): () => void {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const logout = useLogout();
  return () => {
    // Promise callbacks (unlike `mutate` options) still run after the shell unmounts on logout.
    void logout.mutateAsync().finally(() => {
      navigate(routes.landing, { replace: true });
      toast.success(t('nav:loggedOut'));
    });
  };
}

/** Name, email and role of the current user — header of account menus. */
export function UserSummary() {
  const { t } = useTranslation();
  const user = useCurrentUser();
  if (!user) return null;
  return (
    <div className="flex items-center gap-3">
      <Avatar user={user} size="lg" />
      <div className="min-w-0 flex-1">
        <div className="text-ink truncate text-sm font-semibold">{displayName(user)}</div>
        <div className="text-muted truncate text-xs">
          {user.is_demo ? `@${user.username}` : user.email}
        </div>
        <div className="mt-1.5 flex flex-wrap gap-1">
          <RoleBadge role={user.role} size="sm" />
          {user.is_demo && (
            <Badge tone="accent" size="sm">
              {t('common:demo.badge')}
            </Badge>
          )}
        </div>
      </div>
    </div>
  );
}

export function UserMenu() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const user = useCurrentUser();
  const logout = useLogoutAction();
  if (!user) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={t('nav:userMenu')}
        className="touch-target inline-flex size-9 shrink-0 items-center justify-center rounded-full transition-opacity duration-150 hover:opacity-85"
      >
        <Avatar user={user} size="md" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <div className="px-2 pt-2 pb-2.5">
          <UserSummary />
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          icon={<UserRound />}
          onSelect={() => navigate(routes.settings('profile'))}
        >
          {t('nav:profile')}
        </DropdownMenuItem>
        <DropdownMenuItem
          icon={<Settings />}
          onSelect={() => navigate(routes.settings('preferences'))}
        >
          {t('nav:settings')}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem icon={<LogOut />} onSelect={logout}>
          {t('nav:logout')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

import { CalendarDays } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { create } from 'zustand';
import type { ID, UserPublic } from '@/api/types';
import { useUser } from '@/api/users';
import { Avatar } from '@/components/ui/Avatar';
import { RoleBadge } from '@/components/ui/Badge';
import { Dialog } from '@/components/ui/Dialog';
import { ErrorState } from '@/components/ui/EmptyState';
import { LoadingRegion, Skeleton, SkeletonText } from '@/components/ui/Skeleton';
import { formatDate } from '@/lib/format';
import { displayName } from '@/lib/user';

interface ProfileDialogState {
  userId: ID | null;
  /** What we already know about the user (from a list row) — shown while the profile loads. */
  seed: UserPublic | null;
  open: boolean;
}
const useProfileDialogStore = create<ProfileDialogState>(() => ({
  userId: null,
  seed: null,
  open: false,
}));

/**
 * Open the small public profile of a user (`GET /users/{id}`) from anywhere:
 *
 *   <button onClick={() => openUserProfile(user)}>…</button>
 *
 * The dialog itself (`<UserProfileHost />`) is mounted once in the app shell.
 */
export function openUserProfile(user: UserPublic | ID): void {
  if (typeof user === 'string') useProfileDialogStore.setState({ userId: user, seed: null, open: true });
  else useProfileDialogStore.setState({ userId: user.id, seed: user, open: true });
}

export function UserProfileHost() {
  const { t } = useTranslation();
  const { userId, seed, open } = useProfileDialogStore();
  const profile = useUser(open ? (userId ?? undefined) : undefined);
  const user = profile.data ?? seed;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => useProfileDialogStore.setState({ open: next })}
      title={t('search:profile.title')}
      size="sm"
    >
      {profile.isError && !profile.data ? (
        <ErrorState size="compact" error={profile.error} onRetry={() => void profile.refetch()} />
      ) : !user ? (
        <LoadingRegion className="flex items-center gap-4">
          <Skeleton className="size-16 rounded-full" />
          <div className="flex-1">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="mt-2 h-3 w-1/3" />
          </div>
        </LoadingRegion>
      ) : (
        <div className="flex flex-col gap-4 pb-1">
          <div className="flex items-center gap-4">
            <Avatar user={user} size="xl" />
            <div className="min-w-0 flex-1">
              <p className="font-display text-ink text-lg leading-6 font-semibold break-words">
                {displayName(user)}
              </p>
              <p className="text-muted truncate text-sm">@{user.username}</p>
              {profile.data && (
                <div className="mt-2">
                  <RoleBadge role={profile.data.role} />
                </div>
              )}
            </div>
          </div>
          {profile.data ? (
            <>
              <div>
                <h4 className="text-faint text-2xs mb-1 font-medium tracking-wide uppercase">
                  {t('search:profile.bio')}
                </h4>
                {profile.data.bio ? (
                  <p className="text-ink text-sm break-words whitespace-pre-line">
                    {profile.data.bio}
                  </p>
                ) : (
                  <p className="text-faint text-sm">{t('search:profile.noBio')}</p>
                )}
              </div>
              <p className="text-muted border-line flex items-center gap-1.5 border-t pt-3 text-[13px]">
                <CalendarDays aria-hidden className="size-4 shrink-0" />
                {t('search:profile.joined', { date: formatDate(profile.data.created_at) })}
              </p>
            </>
          ) : (
            <LoadingRegion>
              <SkeletonText lines={3} />
            </LoadingRegion>
          )}
        </div>
      )}
    </Dialog>
  );
}

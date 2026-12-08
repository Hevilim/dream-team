import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { ProjectMember } from '@/api';
import { Avatar, ErrorState, SkeletonList } from '@/components/ui';
import { cn } from '@/lib/cn';
import { displayName } from '@/lib/user';

export interface PresenceListProps {
  members: ProjectMember[] | undefined;
  onlineIds: string[];
  myId: string | undefined;
  error?: unknown;
  onRetry?: () => void;
  className?: string;
}

/** Project members split into "online now" and "offline" (live through the presence store). */
export function PresenceList({
  members,
  onlineIds,
  myId,
  error,
  onRetry,
  className,
}: PresenceListProps) {
  const { t } = useTranslation();
  const { online, offline } = useMemo(() => {
    const set = new Set(onlineIds);
    const sorted = [...(members ?? [])].sort((a, b) =>
      displayName(a.user).localeCompare(displayName(b.user)),
    );
    return {
      online: sorted.filter((m) => set.has(m.user.id)),
      offline: sorted.filter((m) => !set.has(m.user.id)),
    };
  }, [members, onlineIds]);

  if (!members) {
    if (error) return <ErrorState size="compact" error={error} onRetry={onRetry} />;
    return <SkeletonList rows={4} className={cn('px-4', className)} />;
  }

  const group = (title: string, list: ProjectMember[], isOnline: boolean) =>
    list.length > 0 && (
      <section>
        <h3 className="text-muted flex items-center gap-1.5 px-4 pt-3 pb-1.5 text-xs font-medium">
          {isOnline && <span aria-hidden className="bg-success-solid size-1.5 rounded-full" />}
          {title}
          <span className="tabular text-faint">{list.length}</span>
        </h3>
        <ul>
          {list.map((m) => (
            <li key={m.user.id} className="flex items-center gap-2.5 px-4 py-1.5">
              <Avatar
                user={m.user}
                size="md"
                online={isOnline}
                className={cn(!isOnline && 'opacity-60')}
              />
              <div className="min-w-0">
                <p
                  className={cn(
                    'truncate text-[13px] font-medium',
                    isOnline ? 'text-ink' : 'text-muted',
                  )}
                >
                  {displayName(m.user)}
                  {m.user.id === myId && (
                    <span className="text-faint ml-1.5 font-normal">{t('chat:presence.you')}</span>
                  )}
                </p>
                <p className="text-faint truncate text-xs">@{m.user.username}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>
    );

  return (
    <div className={className}>
      {group(t('chat:presence.online'), online, true)}
      {group(t('chat:presence.offline'), offline, false)}
    </div>
  );
}

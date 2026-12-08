import { MailOpen, UsersRound } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { routes } from '@/app/navigation';
import { useMyInvitations } from '@/api/teams';
import { Page } from '@/components/layout/Page';
import { InvitationItem } from '@/components/teams/InvitationItem';
import { Button } from '@/components/ui/Button';
import { EmptyState, ErrorState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/ui/PageHeader';
import { LoadingRegion, SkeletonList } from '@/components/ui/Skeleton';
import { useRealtimeEvent } from '@/realtime';

/** AC-06 / AC-21: invitations addressed to me. New ones arrive live over the WebSocket. */
export default function InvitationsPage() {
  const { t } = useTranslation();
  const invitations = useMyInvitations();
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());

  // The realtime layer already refetches the list; here we only remember what is new.
  useRealtimeEvent('notification.new', ({ notification }) => {
    if (notification.type !== 'team_invitation') return;
    const id = notification.data.invitation_id;
    setFresh((prev) => new Set(prev).add(id));
    void invitations.refetch();
  });

  return (
    <Page width="narrow">
      <PageHeader
        back={{ to: routes.teams, label: t('nav:teams') }}
        title={t('nav:invitations')}
        description={t('teams:invitations.description')}
      />
      {invitations.isPending ? (
        <LoadingRegion className="border-line bg-surface rounded-xl border px-5 py-3">
          <SkeletonList rows={3} />
        </LoadingRegion>
      ) : invitations.isError ? (
        <ErrorState error={invitations.error} onRetry={() => void invitations.refetch()} />
      ) : invitations.data.length === 0 ? (
        <div className="border-line bg-surface rounded-xl border">
          <EmptyState
            icon={<MailOpen />}
            title={t('teams:invitations.empty.title')}
            description={t('teams:invitations.empty.text')}
            action={
              <Button asChild leftIcon={<UsersRound />}>
                <Link to={routes.teams}>{t('teams:invitations.empty.action')}</Link>
              </Button>
            }
          />
        </div>
      ) : (
        <ul aria-live="polite" className="flex flex-col gap-3">
          {invitations.data.map((inv) => (
            <li
              key={inv.id}
              className="border-line bg-surface animate-fade-in rounded-xl border p-4 sm:p-5"
            >
              <InvitationItem invitation={inv} isNew={fresh.has(inv.id)} />
            </li>
          ))}
        </ul>
      )}
    </Page>
  );
}

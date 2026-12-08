import { useQueries } from '@tanstack/react-query';
import { ArrowRight, MailOpen, Plus, UsersRound } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { routes } from '@/app/navigation';
import { qk } from '@/api/keys';
import { teamsApi, useMyInvitations, useTeams } from '@/api/teams';
import type { Team, TeamDetail } from '@/api/types';
import { Page } from '@/components/layout/Page';
import { AvatarStack } from '@/components/ui/Avatar';
import { RoleBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState, ErrorState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/ui/PageHeader';
import { LoadingRegion, Skeleton, SkeletonCards } from '@/components/ui/Skeleton';
import { TeamFormDialog } from './TeamFormDialog';

/** FR-09: the teams I belong to. */
export default function TeamsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const teams = useTeams();
  const invitations = useMyInvitations();
  const [createOpen, setCreateOpen] = useState(false);

  // Cards show member avatars, which only the team detail carries.
  const details = useQueries({
    queries: (teams.data ?? []).map((team) => ({
      queryKey: qk.teams.detail(team.id),
      queryFn: () => teamsApi.get(team.id),
      staleTime: 30_000,
    })),
  });

  const pending = invitations.data?.length ?? 0;
  const createButton = (
    <Button variant="primary" leftIcon={<Plus />} onClick={() => setCreateOpen(true)}>
      {t('teams:create')}
    </Button>
  );

  return (
    <Page>
      <PageHeader
        title={t('nav:teams')}
        description={t('teams:description')}
        actions={
          <>
            <Button asChild leftIcon={<MailOpen />}>
              <Link to={routes.invitations}>
                {t('nav:invitations')}
                {pending > 0 && (
                  <span className="tabular bg-brand text-on-brand -mr-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-xs font-semibold">
                    {pending}
                  </span>
                )}
              </Link>
            </Button>
            {createButton}
          </>
        }
      />

      {pending > 0 && (
        <Link
          to={routes.invitations}
          className="border-brand/25 bg-brand-soft text-brand-ink hover:border-brand/50 mb-4 flex items-center gap-3 rounded-xl border px-4 py-3 text-sm font-medium transition-colors duration-150"
        >
          <MailOpen aria-hidden className="size-4 shrink-0" />
          <span className="min-w-0 flex-1">{t('teams:pendingBanner', { count: pending })}</span>
          <ArrowRight aria-hidden className="size-4 shrink-0" />
        </Link>
      )}

      {teams.isPending ? (
        <LoadingRegion>
          <SkeletonCards />
        </LoadingRegion>
      ) : teams.isError ? (
        <ErrorState error={teams.error} onRetry={() => void teams.refetch()} />
      ) : teams.data.length === 0 ? (
        <div className="border-line bg-surface rounded-xl border">
          <EmptyState
            icon={<UsersRound />}
            title={t('teams:empty.title')}
            description={t('teams:empty.text')}
            action={createButton}
          />
        </div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {teams.data.map((team, i) => (
            <TeamCard key={team.id} team={team} detail={details[i]?.data} />
          ))}
        </ul>
      )}

      <TeamFormDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={(team) => navigate(routes.team(team.id))}
      />
    </Page>
  );
}

function TeamCard({ team, detail }: { team: Team; detail: TeamDetail | undefined }) {
  const { t } = useTranslation();
  return (
    <li className="min-w-0">
      <Link
        to={routes.team(team.id)}
        className="border-line bg-surface hover:border-line-strong flex h-full flex-col rounded-xl border p-4 transition-[border-color,box-shadow] duration-150 hover:shadow-sm sm:p-5"
      >
        <div className="flex items-start gap-3">
          <span
            aria-hidden
            className="bg-brand-soft text-brand-ink flex size-9 shrink-0 items-center justify-center rounded-lg"
          >
            <UsersRound className="size-[18px]" />
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="text-ink text-[15px] leading-5 font-semibold break-words">
              {team.name}
            </h3>
            <p className="text-muted mt-0.5 text-xs">
              {t('common:counts.members', { count: team.member_count })}
            </p>
          </div>
          <RoleBadge role={team.my_role} />
        </div>
        <p
          className={
            team.description
              ? 'text-muted mt-3 line-clamp-2 text-[13px] break-words'
              : 'text-faint mt-3 text-[13px]'
          }
        >
          {team.description || t('teams:noDescription')}
        </p>
        <div className="mt-auto flex items-center justify-between gap-3 pt-4">
          {detail ? (
            <AvatarStack users={detail.members.map((m) => m.user)} max={5} />
          ) : (
            <Skeleton className="h-6 w-20 rounded-full" />
          )}
          {detail && detail.projects.length > 0 && (
            <span className="text-muted text-xs">
              {t('common:counts.projects', { count: detail.projects.length })}
            </span>
          )}
        </div>
      </Link>
    </li>
  );
}

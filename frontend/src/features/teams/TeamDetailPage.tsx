import {
  ArrowUpRight,
  FolderKanban,
  LogOut,
  MailQuestion,
  MoreHorizontal,
  Pencil,
  ShieldCheck,
  Trash2,
  User as UserIcon,
  UserMinus,
  UserPlus,
  UserRound,
  UsersRound,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { routes } from '@/app/navigation';
import { isApiError } from '@/api/client';
import { toastError } from '@/api/errors';
import {
  useCancelInvitation,
  useRemoveTeamMember,
  useSetTeamMemberRole,
  useTeam,
  useTeamInvitations,
} from '@/api/teams';
import type { Invitation, ScopedRole, TeamDetail, TeamMember } from '@/api/types';
import { Page } from '@/components/layout/Page';
import { openUserProfile } from '@/components/people/UserProfileDialog';
import { Avatar } from '@/components/ui/Avatar';
import { Badge, RoleBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { useConfirm } from '@/components/ui/ConfirmDialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/DropdownMenu';
import { EmptyState, ErrorState } from '@/components/ui/EmptyState';
import { IconButton } from '@/components/ui/IconButton';
import { PageHeader } from '@/components/ui/PageHeader';
import { LoadingRegion, Skeleton, SkeletonList } from '@/components/ui/Skeleton';
import { Tooltip } from '@/components/ui/Tooltip';
import { QueryErrorPage } from '@/features/errors/ErrorPages';
import { formatDate, formatRelative } from '@/lib/format';
import { displayName } from '@/lib/user';
import { hasRole, useCurrentUser } from '@/stores/auth';
import { DeleteTeamDialog } from './DeleteTeamDialog';
import { InviteDialog } from './InviteDialog';
import { TeamFormDialog } from './TeamFormDialog';
import { projectColor } from '@/lib/projectColor';

/** FR-09..11: one team — members, roles, invitations, the projects it works on. */
export default function TeamDetailPage() {
  const { t } = useTranslation();
  const { teamId } = useParams();
  const navigate = useNavigate();
  const me = useCurrentUser();
  const confirm = useConfirm();
  const team = useTeam(teamId);
  const leave = useRemoveTeamMember(teamId ?? '');

  const [inviteOpen, setInviteOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const canManage = team.data ? team.data.my_role === 'manager' || hasRole(me, 'admin') : false;
  const invitations = useTeamInvitations(teamId, { enabled: canManage });

  if (team.isError && !team.data) {
    return <QueryErrorPage error={team.error} onRetry={() => void team.refetch()} />;
  }
  if (!team.data) {
    return (
      <Page>
        <LoadingRegion>
          <Skeleton className="h-4 w-20" />
          <Skeleton className="mt-3 h-7 w-64 max-w-full" />
          <Skeleton className="mt-3 h-4 w-96 max-w-full" />
          <div className="mt-6 grid gap-4 lg:grid-cols-3">
            <div className="border-line bg-surface rounded-xl border p-5 lg:col-span-2">
              <SkeletonList rows={4} />
            </div>
            <div className="border-line bg-surface rounded-xl border p-5">
              <SkeletonList rows={2} />
            </div>
          </div>
        </LoadingRegion>
      </Page>
    );
  }

  const data = team.data;
  const isMember = data.members.some((m) => m.user.id === me?.id);

  const onLeave = async () => {
    if (!me) return;
    let failed = false;
    const ok = await confirm({
      title: t('teams:leave.title', { name: data.name }),
      description: t('teams:leave.text'),
      confirmLabel: t('teams:leave.confirm'),
      onConfirm: () =>
        leave.mutateAsync(me.id).catch((err: unknown) => {
          failed = true;
          if (isApiError(err) && err.code === 'last_manager') {
            toast.error(t('teams:leave.lastManager'), { duration: 8000 });
          } else toastError(err);
        }),
    });
    if (ok && !failed) {
      toast.success(t('teams:leave.done', { name: data.name }));
      navigate(routes.teams, { replace: true });
    }
  };

  return (
    <Page>
      <PageHeader
        back={{ to: routes.teams, label: t('nav:teams') }}
        title={<span className="break-words">{data.name}</span>}
        documentTitle={data.name}
        leading={
          <span
            aria-hidden
            className="bg-brand-soft text-brand-ink flex size-9 items-center justify-center rounded-lg"
          >
            <UsersRound className="size-[18px]" />
          </span>
        }
        description={
          <span className="flex flex-col gap-2">
            <span className="flex flex-wrap items-center gap-2">
              <RoleBadge role={data.my_role} />
              <span className="text-muted text-[13px]">
                {t('common:counts.members', { count: data.members.length })}
                <span aria-hidden> · </span>
                {t('teams:detail.created', { date: formatDate(data.created_at) })}
              </span>
            </span>
            {data.description && (
              <span className="break-words whitespace-pre-line">{data.description}</span>
            )}
          </span>
        }
        actions={
          <>
            {canManage ? (
              <Button variant="primary" leftIcon={<UserPlus />} onClick={() => setInviteOpen(true)}>
                {t('teams:detail.invite')}
              </Button>
            ) : (
              <Tooltip content={t('teams:detail.managersOnly')}>
                <span tabIndex={0} className="inline-flex rounded-md">
                  <Button variant="primary" leftIcon={<UserPlus />} disabled>
                    {t('teams:detail.invite')}
                  </Button>
                </span>
              </Tooltip>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <IconButton
                  variant="secondary"
                  label={t('teams:detail.actions')}
                  icon={<MoreHorizontal />}
                />
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                {canManage && (
                  <DropdownMenuItem icon={<Pencil />} onSelect={() => setEditOpen(true)}>
                    {t('teams:detail.edit')}
                  </DropdownMenuItem>
                )}
                {isMember && (
                  <DropdownMenuItem icon={<LogOut />} onSelect={() => void onLeave()}>
                    {t('teams:detail.leave')}
                  </DropdownMenuItem>
                )}
                {canManage && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      tone="danger"
                      icon={<Trash2 />}
                      onSelect={() => setDeleteOpen(true)}
                    >
                      {t('teams:detail.delete')}
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        }
      />

      <div className="grid items-start gap-4 lg:grid-cols-3">
        <Card className="min-w-0 lg:col-span-2">
          <CardHeader
            title={
              <span className="inline-flex items-center gap-2">
                {t('teams:detail.members')}
                <span className="tabular bg-subtle text-muted rounded-full px-1.5 py-px text-xs font-medium">
                  {data.members.length}
                </span>
              </span>
            }
          />
          <ul className="divide-line -my-1 flex flex-col divide-y">
            {sortMembers(data.members, me?.id).map((member) => (
              <MemberRow
                key={member.user.id}
                team={data}
                member={member}
                isMe={member.user.id === me?.id}
                canManage={canManage}
              />
            ))}
          </ul>
        </Card>

        <div className="flex min-w-0 flex-col gap-4">
          <Card>
            <CardHeader title={t('teams:detail.projects')} />
            {data.projects.length === 0 ? (
              <EmptyState
                size="compact"
                icon={<FolderKanban />}
                title={t('teams:detail.projectsEmpty.title')}
                description={t('teams:detail.projectsEmpty.text')}
              />
            ) : (
              <ul className="-my-1 flex flex-col">
                {data.projects.map((p) => (
                  <li key={p.id}>
                    <Link
                      to={routes.project(p.id)}
                      className="hover:bg-subtle group -mx-2 flex min-h-10 items-center gap-2.5 rounded-md px-2 py-2 transition-colors duration-150"
                    >
                      <span
                        aria-hidden
                        className="size-2.5 shrink-0 rounded-[3px]"
                        style={{ backgroundColor: projectColor(p.color) }}
                      />
                      <span className="text-ink min-w-0 flex-1 truncate text-sm font-medium">
                        {p.name}
                      </span>
                      <ArrowUpRight
                        aria-hidden
                        className="text-faint size-4 shrink-0 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
                      />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {canManage && (
            <Card>
              <CardHeader
                title={
                  <span className="inline-flex items-center gap-2">
                    {t('teams:pending.title')}
                    {invitations.data && invitations.data.length > 0 && (
                      <span className="tabular bg-subtle text-muted rounded-full px-1.5 py-px text-xs font-medium">
                        {invitations.data.length}
                      </span>
                    )}
                  </span>
                }
              />
              {invitations.isError && !invitations.data ? (
                <ErrorState
                  size="compact"
                  error={invitations.error}
                  onRetry={() => void invitations.refetch()}
                />
              ) : !invitations.data ? (
                <LoadingRegion>
                  <SkeletonList rows={2} />
                </LoadingRegion>
              ) : invitations.data.length === 0 ? (
                <EmptyState
                  size="compact"
                  icon={<MailQuestion />}
                  title={t('teams:pending.empty.title')}
                  description={t('teams:pending.empty.text')}
                />
              ) : (
                <ul className="divide-line -my-1 flex flex-col divide-y">
                  {invitations.data.map((inv) => (
                    <PendingRow key={inv.id} teamId={data.id} invitation={inv} />
                  ))}
                </ul>
              )}
            </Card>
          )}
        </div>
      </div>

      {canManage && (
        <>
          <InviteDialog
            open={inviteOpen}
            onOpenChange={setInviteOpen}
            team={data}
            pending={invitations.data}
          />
          <TeamFormDialog open={editOpen} onOpenChange={setEditOpen} team={data} />
          <DeleteTeamDialog
            open={deleteOpen}
            onOpenChange={setDeleteOpen}
            team={data}
            onDeleted={() => navigate(routes.teams, { replace: true })}
          />
        </>
      )}
    </Page>
  );
}

/** Me first, then managers, then by name. */
function sortMembers(members: TeamMember[], myId: string | undefined): TeamMember[] {
  const rank = (m: TeamMember) => (m.user.id === myId ? 0 : m.role === 'manager' ? 1 : 2);
  return [...members].sort(
    (a, b) => rank(a) - rank(b) || displayName(a.user).localeCompare(displayName(b.user)),
  );
}

function MemberRow({
  team,
  member,
  isMe,
  canManage,
}: {
  team: TeamDetail;
  member: TeamMember;
  isMe: boolean;
  canManage: boolean;
}) {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const setRole = useSetTeamMemberRole(team.id);
  const remove = useRemoveTeamMember(team.id);
  const name = displayName(member.user);

  const changeRole = (role: ScopedRole) =>
    setRole.mutate(
      { userId: member.user.id, role },
      {
        onSuccess: () => toast.success(t(`teams:members.roleChanged.${role}`, { name })),
        onError: toastError,
      },
    );

  const onRemove = async () => {
    const ok = await confirm({
      title: t('teams:members.remove.title', { name }),
      description: t('teams:members.remove.text'),
      confirmLabel: t('common:remove'),
      onConfirm: () => remove.mutateAsync(member.user.id),
    });
    if (ok) toast.success(t('teams:members.remove.done', { name }));
  };

  return (
    <li className="flex items-center gap-3 py-3">
      <Avatar user={member.user} size="lg" />
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => openUserProfile(member.user)}
            className="text-ink min-w-0 truncate rounded-sm text-left text-sm font-medium hover:underline"
          >
            {name}
          </button>
          {isMe && (
            <Badge size="sm" tone="neutral">
              {t('common:you')}
            </Badge>
          )}
        </p>
        <p className="text-muted truncate text-[13px]">
          @{member.user.username}
          <span className="max-sm:hidden">
            <span aria-hidden> · </span>
            {t('teams:members.joined', { date: formatDate(member.joined_at) })}
          </span>
        </p>
        <p className="text-muted mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs sm:hidden">
          <RoleBadge role={member.role} size="sm" />
          {t('teams:members.joined', { date: formatDate(member.joined_at) })}
        </p>
      </div>
      <RoleBadge role={member.role} className="max-sm:hidden" />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <IconButton
            label={t('teams:members.actions', { name })}
            icon={<MoreHorizontal />}
            loading={setRole.isPending || remove.isPending}
            noTooltip
          />
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem icon={<UserIcon />} onSelect={() => openUserProfile(member.user)}>
            {t('teams:members.viewProfile')}
          </DropdownMenuItem>
          {canManage && (
            <>
              <DropdownMenuSeparator />
              {member.role === 'member' ? (
                <DropdownMenuItem icon={<ShieldCheck />} onSelect={() => changeRole('manager')}>
                  {t('teams:members.makeManager')}
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem icon={<UserRound />} onSelect={() => changeRole('member')}>
                  {t('teams:members.makeMember')}
                </DropdownMenuItem>
              )}
              {!isMe && (
                <DropdownMenuItem
                  tone="danger"
                  icon={<UserMinus />}
                  onSelect={() => void onRemove()}
                >
                  {t('teams:members.remove.action')}
                </DropdownMenuItem>
              )}
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
}

function PendingRow({ teamId, invitation }: { teamId: string; invitation: Invitation }) {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const cancel = useCancelInvitation(teamId);
  const name = displayName(invitation.invitee);

  const onCancel = async () => {
    const ok = await confirm({
      title: t('teams:pending.cancel.title', { name }),
      description: t('teams:pending.cancel.text'),
      confirmLabel: t('teams:pending.cancel.confirm'),
      cancelLabel: t('teams:pending.cancel.keep'),
      onConfirm: () => cancel.mutateAsync(invitation.id),
    });
    if (ok) toast.success(t('teams:pending.cancel.done'));
  };

  return (
    <li className="flex items-center gap-3 py-2.5">
      <Avatar user={invitation.invitee} />
      <div className="min-w-0 flex-1">
        <p className="text-ink truncate text-sm font-medium">{name}</p>
        <p className="text-muted truncate text-xs">
          {t('teams:pending.by', { name: displayName(invitation.inviter) })}
          <span aria-hidden> · </span>
          {formatRelative(invitation.created_at)}
        </p>
      </div>
      <IconButton
        variant="danger"
        size="sm"
        label={t('teams:pending.cancel.action')}
        icon={<X />}
        loading={cancel.isPending}
        onClick={() => void onCancel()}
      />
    </li>
  );
}

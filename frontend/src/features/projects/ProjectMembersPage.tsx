import {
  LogOut,
  MoreHorizontal,
  Plus,
  SearchX,
  UserMinus,
  UserPlus,
  UserRoundCheck,
  UsersRound,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import {
  isApiError,
  useAddProjectMember,
  useProjectMembers,
  useProjectTasks,
  useProjectTeams,
  useRemoveProjectMember,
  useSetProjectMemberRole,
  useUnassignTeamFromProject,
  type ProjectMember,
  type ScopedRole,
  type Team,
} from '@/api';
import { routes } from '@/app/navigation';
import {
  Avatar,
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  ErrorState,
  IconButton,
  LoadingRegion,
  RoleBadge,
  SearchInput,
  Select,
  Skeleton,
  Table,
  toast,
  Tooltip,
  useConfirm,
  type Column,
} from '@/components/ui';
import { formatDate } from '@/lib/format';
import { displayName } from '@/lib/user';
import { useOnlineUserIds } from '@/realtime';
import { useCurrentUser } from '@/stores/auth';
import { AddMemberDialog } from './members/AddMemberDialog';
import { AssignTeamDialog } from './members/AssignTeamDialog';
import { memberErrorText } from './members/errors';
import { useProjectContext } from './ProjectLayout';

const SEARCH_FROM = 7;

export default function ProjectMembersPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { project, canManage } = useProjectContext();
  const me = useCurrentUser();
  const confirm = useConfirm();

  const members = useProjectMembers(project.id);
  const teams = useProjectTeams(project.id);
  const tasks = useProjectTasks(project.id);
  const onlineIds = useOnlineUserIds(project.id);
  const setRole = useSetProjectMemberRole(project.id);
  const removeMember = useRemoveProjectMember(project.id);
  const addMember = useAddProjectMember(project.id);
  const unassignTeam = useUnassignTeamFromProject(project.id);

  const [search, setSearch] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const [roleBusy, setRoleBusy] = useState<string | null>(null);

  const online = useMemo(() => new Set(onlineIds), [onlineIds]);
  const openTasksByUser = useMemo(() => {
    const map = new Map<string, number>();
    for (const task of tasks.data ?? []) {
      if (task.assignee && task.status !== 'done')
        map.set(task.assignee.id, (map.get(task.assignee.id) ?? 0) + 1);
    }
    return map;
  }, [tasks.data]);

  const rows = useMemo(() => {
    const term = search.trim().toLowerCase();
    return [...(members.data ?? [])]
      .filter(
        (m) =>
          !term ||
          displayName(m.user).toLowerCase().includes(term) ||
          m.user.username.toLowerCase().includes(term),
      )
      .sort(
        (a, b) =>
          Number(b.role === 'manager') - Number(a.role === 'manager') ||
          displayName(a.user).localeCompare(displayName(b.user)),
      );
  }, [members.data, search]);

  const fail = (err: unknown) => {
    if (isApiError(err) && err.code === 'aborted') return;
    toast.error(memberErrorText(err, t));
  };

  const changeRole = (member: ProjectMember, role: ScopedRole) => {
    if (role === member.role) return;
    setRoleBusy(member.user.id);
    setRole.mutate(
      { userId: member.user.id, role },
      {
        onSuccess: () =>
          toast.success(
            t(`members:role.changed.${role}`, { name: displayName(member.user) }),
          ),
        onError: fail,
        onSettled: () => setRoleBusy(null),
      },
    );
  };

  const taskNote = (userId: string, scope: 'remove' | 'leave') => {
    const count = openTasksByUser.get(userId) ?? 0;
    return count > 0 ? t(`members:${scope}.tasks`, { count }) : t(`members:${scope}.noTasks`);
  };

  const remove = async (member: ProjectMember) => {
    const name = displayName(member.user);
    const ok = await confirm({
      title: t('members:remove.title', { name }),
      description: (
        <>
          {t('members:remove.text')}
          <span className="mt-2 block">{taskNote(member.user.id, 'remove')}</span>
        </>
      ),
      confirmLabel: t('members:remove.confirm'),
      onConfirm: () => removeMember.mutateAsync(member.user.id),
    });
    if (ok) toast.success(t('members:remove.done', { name }));
  };

  const leave = async () => {
    if (!me) return;
    const ok = await confirm({
      title: t('members:leave.title'),
      description: (
        <>
          {t('members:leave.text')}
          <span className="mt-2 block">{taskNote(me.id, 'leave')}</span>
        </>
      ),
      confirmLabel: t('members:leave.confirm'),
      onConfirm: () => removeMember.mutateAsync(me.id),
    });
    if (ok) {
      toast.success(t('members:leave.done', { project: project.name }));
      navigate(routes.projects);
    }
  };

  const makeDirect = (member: ProjectMember, role: ScopedRole) => {
    addMember.mutate(
      { userId: member.user.id, role },
      {
        onSuccess: () =>
          toast.success(t('members:direct.done', { name: displayName(member.user) })),
        onError: fail,
      },
    );
  };

  const unassign = async (team: Team) => {
    const viaTeam = (members.data ?? []).filter(
      (m) => m.source === 'team' && m.team?.id === team.id,
    ).length;
    const ok = await confirm({
      title: t('members:teams.unassign.title', { team: team.name }),
      description:
        viaTeam > 0
          ? t('members:teams.unassign.text', { count: viaTeam })
          : t('members:teams.unassign.textNone'),
      confirmLabel: t('members:teams.unassign.confirm'),
      onConfirm: () => unassignTeam.mutateAsync(team.id),
    });
    if (ok) toast.success(t('members:teams.unassign.done', { team: team.name }));
  };

  const columns: Column<ProjectMember>[] = [
    {
      key: 'member',
      header: t('members:columns.member'),
      mobile: 'title',
      cell: (m) => (
        <div className="flex min-w-0 items-center gap-3">
          <Avatar user={m.user} online={online.has(m.user.id)} />
          <div className="min-w-0">
            <p className="text-ink flex items-center gap-1.5 text-sm font-medium">
              <span className="truncate">{displayName(m.user)}</span>
              {m.user.id === me?.id && (
                <Badge size="sm" tone="brand">
                  {t('common:you')}
                </Badge>
              )}
            </p>
            <p className="text-muted truncate text-xs font-normal">
              @{m.user.username}
              {online.has(m.user.id) && (
                <span className="text-success-ink"> · {t('members:online')}</span>
              )}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: 'role',
      header: t('common:role.label'),
      className: 'w-44',
      cell: (m) => {
        if (!canManage) return <RoleBadge role={m.role} />;
        if (m.source === 'team') {
          return (
            <Tooltip content={t('members:role.teamHint', { team: m.team?.name ?? '' })}>
              <span tabIndex={0} className="inline-flex rounded-full">
                <RoleBadge role={m.role} />
              </span>
            </Tooltip>
          );
        }
        return (
          <Select<ScopedRole>
            size="sm"
            className="w-36"
            value={m.role}
            disabled={roleBusy === m.user.id}
            onValueChange={(role) => changeRole(m, role)}
            aria-label={t('members:role.change', { name: displayName(m.user) })}
            options={[
              { value: 'member', label: t('common:role.member') },
              { value: 'manager', label: t('common:role.manager') },
            ]}
          />
        );
      },
    },
    {
      key: 'source',
      header: t('members:columns.access'),
      cell: (m) =>
        m.source === 'team' && m.team ? (
          <Badge tone="info" icon={<UsersRound />} title={t('members:source.teamHint')}>
            {t('members:source.team', { team: m.team.name })}
          </Badge>
        ) : (
          <Badge icon={<UserRoundCheck />}>{t('members:source.direct')}</Badge>
        ),
    },
    {
      key: 'joined',
      header: t('members:columns.joined'),
      className: 'w-36',
      cell: (m) => <span className="tabular text-muted text-[13px]">{formatDate(m.joined_at)}</span>,
    },
    {
      key: 'actions',
      header: <span className="sr-only">{t('members:columns.actions')}</span>,
      className: 'w-14',
      align: 'right',
      mobile: 'actions',
      cell: (m) => {
        const isMe = m.user.id === me?.id;
        const name = displayName(m.user);
        if (isMe && m.source === 'direct') {
          return (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <IconButton label={t('members:actionsFor', { name })} icon={<MoreHorizontal />} noTooltip />
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                <DropdownMenuItem tone="danger" icon={<LogOut />} onSelect={() => void leave()}>
                  {t('members:leave.action')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          );
        }
        if (!canManage || isMe) return null;
        return (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <IconButton label={t('members:actionsFor', { name })} icon={<MoreHorizontal />} noTooltip />
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              {m.source === 'team' ? (
                <>
                  <DropdownMenuItem icon={<UserPlus />} onSelect={() => makeDirect(m, 'member')}>
                    {t('members:direct.asMember')}
                  </DropdownMenuItem>
                  <DropdownMenuItem icon={<UserPlus />} onSelect={() => makeDirect(m, 'manager')}>
                    {t('members:direct.asManager')}
                  </DropdownMenuItem>
                </>
              ) : (
                <DropdownMenuItem tone="danger" icon={<UserMinus />} onSelect={() => void remove(m)}>
                  {t('members:remove.action')}
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        );
      },
    },
  ];

  const total = members.data?.length ?? 0;

  return (
    <div className="flex flex-col gap-8">
      {/* ---- People ---- */}
      <section aria-labelledby="members-heading">
        <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h2 id="members-heading" className="text-ink text-base font-semibold">
              {t('members:title')}
              {total > 0 && <span className="tabular text-faint ml-2 font-normal">{total}</span>}
            </h2>
            <p className="text-muted mt-0.5 max-w-2xl text-[13px] text-pretty">
              {canManage ? t('members:subtitleManager') : t('members:subtitleReadOnly')}
            </p>
          </div>
          <div className="flex shrink-0 flex-col gap-2 sm:flex-row sm:items-center">
            {total >= SEARCH_FROM && (
              <SearchInput
                value={search}
                onChange={setSearch}
                placeholder={t('members:searchPlaceholder')}
                aria-label={t('members:searchPlaceholder')}
                className="sm:w-56"
              />
            )}
            {canManage && (
              <Button variant="primary" leftIcon={<UserPlus />} onClick={() => setAddOpen(true)}>
                {t('members:add.button')}
              </Button>
            )}
          </div>
        </div>

        {members.isError ? (
          <div className="border-line bg-surface rounded-xl border">
            <ErrorState error={members.error} onRetry={() => void members.refetch()} />
          </div>
        ) : (
          <Table
            label={t('members:title')}
            columns={columns}
            rows={members.data ? rows : undefined}
            rowKey={(m) => m.user.id}
            loading={members.isPending}
            skeletonRows={4}
            empty={
              <div className="border-line bg-surface rounded-xl border">
                <EmptyState
                  size="compact"
                  icon={<SearchX />}
                  title={t('members:noResults', { query: search.trim() })}
                  action={<Button onClick={() => setSearch('')}>{t('members:clearSearch')}</Button>}
                />
              </div>
            }
          />
        )}
      </section>

      {/* ---- Teams ---- */}
      <section aria-labelledby="teams-heading">
        <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h2 id="teams-heading" className="text-ink text-base font-semibold">
              {t('members:teams.title')}
              {(teams.data?.length ?? 0) > 0 && (
                <span className="tabular text-faint ml-2 font-normal">{teams.data?.length}</span>
              )}
            </h2>
            <p className="text-muted mt-0.5 max-w-2xl text-[13px] text-pretty">
              {t('members:teams.subtitle')}
            </p>
          </div>
          {canManage && (
            <Button leftIcon={<Plus />} onClick={() => setAssignOpen(true)} className="shrink-0">
              {t('members:teams.assign.button')}
            </Button>
          )}
        </div>

        {teams.isPending ? (
          <LoadingRegion className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <Skeleton className="h-[76px] rounded-xl" />
            <Skeleton className="h-[76px] rounded-xl max-sm:hidden" />
          </LoadingRegion>
        ) : teams.isError ? (
          <div className="border-line bg-surface rounded-xl border">
            <ErrorState size="compact" error={teams.error} onRetry={() => void teams.refetch()} />
          </div>
        ) : teams.data.length === 0 ? (
          <div className="border-line-strong bg-surface rounded-xl border border-dashed">
            <EmptyState
              size="compact"
              icon={<UsersRound />}
              title={t('members:teams.empty.title')}
              description={
                canManage ? t('members:teams.empty.textManager') : t('members:teams.empty.text')
              }
              action={
                canManage && (
                  <Button leftIcon={<Plus />} onClick={() => setAssignOpen(true)}>
                    {t('members:teams.assign.button')}
                  </Button>
                )
              }
            />
          </div>
        ) : (
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {teams.data.map((team) => (
              <li
                key={team.id}
                className="border-line bg-surface flex min-w-0 items-center gap-3 rounded-xl border p-3 pl-4"
              >
                <span
                  aria-hidden
                  className="bg-info-soft text-info-ink flex size-9 shrink-0 items-center justify-center rounded-lg"
                >
                  <UsersRound className="size-[18px]" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-ink truncate text-sm font-medium">{team.name}</p>
                  <p className="text-muted truncate text-xs">
                    {t('common:counts.members', { count: team.member_count })}
                    {team.description ? ` · ${team.description}` : ''}
                  </p>
                </div>
                {canManage && (
                  <IconButton
                    label={t('members:teams.unassign.action', { team: team.name })}
                    icon={<X />}
                    variant="danger"
                    onClick={() => void unassign(team)}
                  />
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {addOpen && (
        <AddMemberDialog
          open
          onOpenChange={setAddOpen}
          projectId={project.id}
          members={members.data ?? []}
        />
      )}
      {assignOpen && (
        <AssignTeamDialog
          open
          onOpenChange={setAssignOpen}
          projectId={project.id}
          assigned={teams.data ?? []}
        />
      )}
    </div>
  );
}

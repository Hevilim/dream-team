import {
  AlarmClock,
  ArrowRight,
  CalendarClock,
  CircleCheckBig,
  FolderKanban,
  ListTodo,
  MailOpen,
  PartyPopper,
  TriangleAlert,
} from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { routes } from '@/app/navigation';
import { useProjects } from '@/api/projects';
import { useMyTasks } from '@/api/tasks';
import { useMyInvitations } from '@/api/teams';
import type { Project, Task } from '@/api/types';
import { Page } from '@/components/layout/Page';
import { DeadlineLabel } from '@/components/tasks/DeadlineLabel';
import { TaskStatusMenu } from '@/components/tasks/TaskStatusMenu';
import { byUrgency, deadlineBucket, withinLastDays, WEEK_DAYS } from '@/components/tasks/taskTime';
import { InvitationItem } from '@/components/teams/InvitationItem';
import { PriorityBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { EmptyState, ErrorState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/ui/PageHeader';
import { ProgressBar } from '@/components/ui/Progress';
import { LoadingRegion, Skeleton, SkeletonList } from '@/components/ui/Skeleton';
import { cn } from '@/lib/cn';
import { daysUntil, formatDate, formatNumber, formatPercent } from '@/lib/format';
import { displayName } from '@/lib/user';
import { useCurrentUser } from '@/stores/auth';
import { Onboarding } from './Onboarding';
import { projectColor } from '@/lib/projectColor';

type Group = 'overdue' | 'today' | 'week' | 'later';
const GROUPS: readonly Group[] = ['overdue', 'today', 'week', 'later'];
const GROUP_LIMIT = 6;

function greetingKey(): 'morning' | 'afternoon' | 'evening' | 'night' {
  const h = new Date().getHours();
  if (h >= 5 && h < 12) return 'morning';
  if (h >= 12 && h < 18) return 'afternoon';
  if (h >= 18 && h < 23) return 'evening';
  return 'night';
}

/** Home: what needs my attention today, across every project. */
export default function DashboardPage() {
  const { t } = useTranslation();
  const user = useCurrentUser();
  const tasks = useMyTasks();
  const projects = useProjects('active');
  const invitations = useMyInvitations();

  const firstName = displayName(user).split(/\s+/)[0] ?? '';
  const today = formatDate(new Date(), 'EEEE, d MMMM');

  const stats = useMemo(() => {
    const list = tasks.data ?? [];
    const open = list.filter((x) => x.status !== 'done');
    const buckets = open.map((x) => deadlineBucket(x));
    return {
      open: open.length,
      inProgress: open.filter((x) => x.status === 'in_progress').length,
      overdue: buckets.filter((b) => b === 'overdue').length,
      dueToday: buckets.filter((b) => b === 'today').length,
      dueWeek: buckets.filter((b) => b === 'today' || b === 'week').length,
      doneWeek: list.filter((x) => x.status === 'done' && withinLastDays(x.completed_at, WEEK_DAYS))
        .length,
    };
  }, [tasks.data]);

  const loaded = tasks.data !== undefined && projects.data !== undefined;
  const firstRun = loaded && tasks.data.length === 0 && projects.data.length === 0;
  const pendingInvitations = invitations.data ?? [];

  const header = (
    <PageHeader
      title={t(`dashboard:greeting.${greetingKey()}`, { name: firstName })}
      documentTitle={t('nav:dashboard')}
      description={<span className="inline-block first-letter:uppercase">{today}</span>}
    />
  );

  const invitationsCard = pendingInvitations.length > 0 && (
    <Card>
      <CardHeader
        title={
          <span className="inline-flex items-center gap-2">
            <MailOpen aria-hidden className="text-brand-ink size-4" />
            {t('dashboard:invitations.title')}
          </span>
        }
        actions={
          <Button asChild variant="ghost" size="sm">
            <Link to={routes.invitations}>{t('common:viewAll')}</Link>
          </Button>
        }
      />
      <ul className="divide-line -my-1 flex flex-col divide-y">
        {pendingInvitations.slice(0, 3).map((inv) => (
          <li key={inv.id} className="py-3">
            <InvitationItem invitation={inv} compact />
          </li>
        ))}
      </ul>
    </Card>
  );

  if (firstRun) {
    return (
      <Page>
        {header}
        <div className="flex flex-col gap-4">
          {invitationsCard}
          <Onboarding name={firstName} />
        </div>
      </Page>
    );
  }

  return (
    <Page>
      {header}

      {/* Without the tasks the tiles would be skeletons forever; the card below shows the error. */}
      <section aria-label={t('dashboard:summary.label')} hidden={tasks.isError && !tasks.data}>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Tile
            to={routes.myTasks}
            icon={<ListTodo />}
            label={t('dashboard:summary.open')}
            value={tasks.data ? formatNumber(stats.open) : null}
            hint={t('dashboard:summary.inProgress', { count: stats.inProgress })}
          />
          <Tile
            to={`${routes.myTasks}?group=deadline`}
            icon={<CalendarClock />}
            label={t('dashboard:summary.dueWeek')}
            value={tasks.data ? formatNumber(stats.dueWeek) : null}
            hint={t('dashboard:summary.dueToday', { count: stats.dueToday })}
          />
          <Tile
            to={`${routes.myTasks}?group=deadline`}
            icon={<TriangleAlert />}
            label={t('dashboard:summary.overdue')}
            value={tasks.data ? formatNumber(stats.overdue) : null}
            tone={stats.overdue > 0 ? 'danger' : undefined}
            hint={
              stats.overdue > 0
                ? t('dashboard:summary.overdueHint')
                : t('dashboard:summary.overdueNone')
            }
          />
          <Tile
            to={`${routes.myTasks}?status=done`}
            icon={<CircleCheckBig />}
            label={t('dashboard:summary.doneWeek')}
            value={tasks.data ? formatNumber(stats.doneWeek) : null}
            tone={stats.doneWeek > 0 ? 'success' : undefined}
            hint={t('dashboard:summary.doneWeekHint')}
          />
        </div>
      </section>

      <div className="mt-4 grid items-start gap-4 lg:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-4 lg:col-span-2">
          {invitationsCard && <div className="lg:hidden">{invitationsCard}</div>}
          <MyTasksCard
            tasks={tasks.data}
            error={tasks.isError ? tasks.error : null}
            onRetry={() => void tasks.refetch()}
          />
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          {invitationsCard && <div className="max-lg:hidden">{invitationsCard}</div>}
          <ProjectsCard
            projects={projects.data}
            error={projects.isError ? projects.error : null}
            onRetry={() => void projects.refetch()}
          />
          {!(tasks.isError && projects.isError) && (
            <DeadlinesCard
              tasks={tasks.data ?? (tasks.isError ? [] : undefined)}
              projects={projects.data ?? (projects.isError ? [] : undefined)}
            />
          )}
        </div>
      </div>
    </Page>
  );
}

/* ------------------------------------------------------------------ */

function Tile({
  to,
  icon,
  label,
  value,
  hint,
  tone,
}: {
  to: string;
  icon: ReactNode;
  label: string;
  value: string | null;
  hint: string;
  tone?: 'danger' | 'success';
}) {
  return (
    <Link
      to={to}
      className="border-line bg-surface hover:border-line-strong flex min-w-0 flex-col gap-1 rounded-xl border p-4 transition-[border-color,box-shadow] duration-150 hover:shadow-sm sm:p-5"
    >
      <div className="text-muted flex items-center justify-between gap-2 text-[13px]">
        <span className="min-w-0 leading-4 text-balance">{label}</span>
        <span
          aria-hidden
          className={cn(
            'shrink-0 [&>svg]:size-4',
            tone === 'danger'
              ? 'text-danger-ink'
              : tone === 'success'
                ? 'text-success-ink'
                : 'text-faint',
          )}
        >
          {icon}
        </span>
      </div>
      {value === null ? (
        <Skeleton className="my-1 h-6 w-10" />
      ) : (
        <div
          className={cn(
            'tabular font-display text-2xl leading-8 font-semibold',
            tone === 'danger' ? 'text-danger-ink' : 'text-ink',
          )}
        >
          {value}
        </div>
      )}
      <div className="text-muted text-xs">{hint}</div>
    </Link>
  );
}

function MyTasksCard({
  tasks,
  error,
  onRetry,
}: {
  tasks: Task[] | undefined;
  error: unknown;
  onRetry: () => void;
}) {
  const { t } = useTranslation();

  const groups = useMemo(() => {
    const out: Record<Group, Task[]> = { overdue: [], today: [], week: [], later: [] };
    for (const task of tasks ?? []) {
      const bucket = deadlineBucket(task);
      if (bucket === 'completed') continue;
      out[bucket === 'none' ? 'later' : bucket].push(task);
    }
    for (const g of GROUPS) out[g].sort(byUrgency);
    return out;
  }, [tasks]);
  const openCount = GROUPS.reduce((n, g) => n + groups[g].length, 0);

  return (
    <Card>
      <CardHeader
        title={t('dashboard:tasks.title')}
        actions={
          <Button asChild variant="ghost" size="sm" rightIcon={<ArrowRight />}>
            <Link to={routes.myTasks}>{t('common:viewAll')}</Link>
          </Button>
        }
      />
      {error && !tasks ? (
        <ErrorState size="compact" error={error} onRetry={onRetry} />
      ) : !tasks ? (
        <LoadingRegion>
          <SkeletonList rows={5} />
        </LoadingRegion>
      ) : openCount === 0 ? (
        <EmptyState
          size="compact"
          icon={<PartyPopper />}
          title={t('dashboard:tasks.empty.title')}
          description={t('dashboard:tasks.empty.text')}
        />
      ) : (
        <div className="flex flex-col gap-4">
          {GROUPS.filter((g) => groups[g].length > 0).map((g) => {
            const list = groups[g];
            const hidden = list.length - GROUP_LIMIT;
            return (
              <section key={g} aria-labelledby={`dash-group-${g}`}>
                <h4
                  id={`dash-group-${g}`}
                  className={cn(
                    'text-2xs mb-1 flex items-center gap-2 font-medium tracking-wide uppercase',
                    g === 'overdue' ? 'text-danger-ink' : 'text-faint',
                  )}
                >
                  {t(`dashboard:groups.${g}`)}
                  <span className="tabular bg-subtle text-muted rounded-full px-1.5 py-px">
                    {list.length}
                  </span>
                </h4>
                <ul className="divide-line flex flex-col divide-y">
                  {list.slice(0, GROUP_LIMIT).map((task) => (
                    <TaskLine key={task.id} task={task} />
                  ))}
                </ul>
                {hidden > 0 && (
                  <Link
                    to={`${routes.myTasks}?group=deadline`}
                    className="link mt-1 inline-flex min-h-8 items-center rounded-sm text-[13px]"
                  >
                    {t('dashboard:tasks.more', { count: hidden })}
                  </Link>
                )}
              </section>
            );
          })}
        </div>
      )}
    </Card>
  );
}

function TaskLine({ task }: { task: Task }) {
  return (
    <li className="hover:bg-subtle relative -mx-2 flex flex-col gap-2 rounded-md px-2 py-2.5 transition-colors duration-150 sm:flex-row sm:items-center sm:gap-3">
      <div className="min-w-0 flex-1">
        <Link
          to={routes.task(task)}
          className="text-ink block truncate text-sm font-medium after:absolute after:inset-0 after:rounded-md"
        >
          {task.title}
        </Link>
        <p className="text-faint truncate text-xs">{task.project_name}</p>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5">
        <DeadlineLabel task={task} />
        <PriorityBadge priority={task.priority} size="sm" />
        <TaskStatusMenu task={task} className="z-10 sm:ml-auto" />
      </div>
    </li>
  );
}

function ProjectsCard({
  projects,
  error,
  onRetry,
}: {
  projects: Project[] | undefined;
  error: unknown;
  onRetry: () => void;
}) {
  const { t } = useTranslation();
  const list = useMemo(
    () => [...(projects ?? [])].sort((a, b) => (a.deadline < b.deadline ? -1 : 1)).slice(0, 5),
    [projects],
  );
  return (
    <Card>
      <CardHeader
        title={t('dashboard:projects.title')}
        actions={
          <Button asChild variant="ghost" size="sm">
            <Link to={routes.projects}>{t('common:viewAll')}</Link>
          </Button>
        }
      />
      {error && !projects ? (
        <ErrorState size="compact" error={error} onRetry={onRetry} />
      ) : !projects ? (
        <LoadingRegion className="flex flex-col gap-4">
          {[0, 1, 2].map((i) => (
            <div key={i}>
              <Skeleton className="h-3.5 w-2/3" />
              <Skeleton className="mt-2.5 h-1.5 w-full" />
            </div>
          ))}
        </LoadingRegion>
      ) : list.length === 0 ? (
        <EmptyState
          size="compact"
          icon={<FolderKanban />}
          title={t('dashboard:projects.empty.title')}
          description={t('dashboard:projects.empty.text')}
          action={
            <Button asChild variant="primary" size="sm">
              <Link to={routes.projects}>{t('dashboard:projects.empty.action')}</Link>
            </Button>
          }
        />
      ) : (
        <ul className="-my-1 flex flex-col">
          {list.map((p) => {
            const days = daysUntil(p.deadline) ?? 0;
            const finished = p.progress.total > 0 && p.progress.done === p.progress.total;
            return (
              <li key={p.id}>
                <Link
                  to={routes.project(p.id)}
                  className="hover:bg-subtle -mx-2 block rounded-md px-2 py-2.5 transition-colors duration-150"
                >
                  <div className="flex items-center gap-2">
                    <span
                      aria-hidden
                      className="size-2.5 shrink-0 rounded-[3px]"
                      style={{ backgroundColor: projectColor(p.color) }}
                    />
                    <span className="text-ink min-w-0 flex-1 truncate text-sm font-medium">
                      {p.name}
                    </span>
                    <span className="tabular text-muted shrink-0 text-xs font-medium">
                      {formatPercent(p.progress.progress_percent)}
                    </span>
                  </div>
                  <ProgressBar
                    className="mt-2"
                    value={p.progress.progress_percent}
                    tone={finished ? 'success' : 'brand'}
                    label={t('dashboard:projects.progressLabel', { name: p.name })}
                  />
                  <div className="text-muted mt-1.5 flex items-center justify-between gap-3 text-xs">
                    <span className="tabular truncate">
                      {p.progress.total === 0
                        ? t('dashboard:projects.noTasks')
                        : t('dashboard:projects.tasksDone', {
                            done: p.progress.done,
                            total: p.progress.total,
                          })}
                    </span>
                    <span
                      className={cn(
                        'tabular shrink-0',
                        days < 0 && !finished && 'text-danger-ink font-medium',
                      )}
                    >
                      {days < 0
                        ? t('common:time.daysOverdue', { count: -days })
                        : days === 0
                          ? t('common:time.dueToday')
                          : t('common:time.daysLeft', { count: days })}
                    </span>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

interface DeadlineEntry {
  key: string;
  date: string;
  title: string;
  subtitle: string;
  to: string;
  color?: string;
}

function DeadlinesCard({
  tasks,
  projects,
}: {
  tasks: Task[] | undefined;
  projects: Project[] | undefined;
}) {
  const { t } = useTranslation();
  const entries = useMemo<DeadlineEntry[]>(() => {
    const out: DeadlineEntry[] = [];
    for (const task of tasks ?? []) {
      if (task.status === 'done' || !task.deadline) continue;
      if ((daysUntil(task.deadline) ?? -1) < 0) continue;
      out.push({
        key: `t-${task.id}`,
        date: task.deadline,
        title: task.title,
        subtitle: task.project_name,
        to: routes.task(task),
      });
    }
    for (const p of projects ?? []) {
      if ((daysUntil(p.deadline) ?? -1) < 0) continue;
      out.push({
        key: `p-${p.id}`,
        date: p.deadline,
        title: p.name,
        subtitle: t('dashboard:deadlines.project'),
        to: routes.project(p.id),
        color: p.color,
      });
    }
    return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)).slice(0, 6);
  }, [tasks, projects, t]);

  return (
    <Card>
      <CardHeader title={t('dashboard:deadlines.title')} />
      {!tasks || !projects ? (
        <LoadingRegion>
          <SkeletonList rows={3} />
        </LoadingRegion>
      ) : entries.length === 0 ? (
        <EmptyState
          size="compact"
          icon={<AlarmClock />}
          title={t('dashboard:deadlines.empty.title')}
          description={t('dashboard:deadlines.empty.text')}
        />
      ) : (
        <ul className="-my-1 flex flex-col">
          {entries.map((e) => {
            const days = daysUntil(e.date) ?? 0;
            return (
              <li key={e.key}>
                <Link
                  to={e.to}
                  className="hover:bg-subtle -mx-2 flex items-center gap-3 rounded-md px-2 py-2 transition-colors duration-150"
                >
                  <span
                    aria-hidden
                    className={cn(
                      'border-line flex size-10 shrink-0 flex-col items-center justify-center rounded-lg border leading-none',
                      days === 0 ? 'bg-warning-soft text-warning-ink' : 'bg-subtle text-ink',
                    )}
                  >
                    <span className="tabular text-sm font-semibold">
                      {formatDate(e.date, 'd')}
                    </span>
                    <span className="text-2xs mt-0.5 opacity-80">
                      {formatDate(e.date, 'LLL').replace('.', '')}
                    </span>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="text-ink block truncate text-sm font-medium">{e.title}</span>
                    <span className="text-faint flex items-center gap-1.5 text-xs">
                      {e.color && (
                        <span
                          className="size-2 shrink-0 rounded-[2px]"
                          style={{ backgroundColor: projectColor(e.color) }}
                        />
                      )}
                      <span className="truncate">{e.subtitle}</span>
                    </span>
                  </span>
                  <span className="tabular text-muted shrink-0 text-xs">
                    {days === 0
                      ? t('common:time.today')
                      : days === 1
                        ? t('common:time.tomorrow')
                        : t('common:time.daysLeft', { count: days })}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

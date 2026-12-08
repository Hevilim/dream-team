import {
  AlarmClock,
  CalendarCheck,
  CalendarDays,
  CircleCheckBig,
  CircleDashed,
  ListChecks,
  PartyPopper,
  Plus,
  Sparkles,
  Timer,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { routes } from '@/app/navigation';
import { useProjectDashboard } from '@/api/projects';
import {
  PRIORITIES,
  type Dashboard,
  type Priority,
  type Progress,
  type Project,
  type Task,
  type UserPublic,
} from '@/api/types';
import { Avatar } from '@/components/ui/Avatar';
import { Badge, PriorityBadge, RoleBadge, type BadgeTone } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader, StatCard } from '@/components/ui/Card';
import { EmptyState, ErrorState } from '@/components/ui/EmptyState';
import { ProgressBar, ProgressRing } from '@/components/ui/Progress';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { cn } from '@/lib/cn';
import {
  daysUntil,
  formatDate,
  formatDay,
  formatNumber,
  formatPercent,
  useFormat,
} from '@/lib/format';
import { displayName } from '@/lib/user';
import { useCurrentUser } from '@/stores/auth';
import { deadlineTone } from './lib';
import { CompletedChart } from './overview/CompletedChart';
import { useProjectContext } from './ProjectLayout';
import { UnassignedIcon } from './task/MemberPicker';
import { TaskDrawer } from './task/TaskDrawer';
import { useTaskParam } from './task/useTaskParam';

/** `/app/projects/:projectId/overview` — live project dashboard (FR-13/14, AC-14/27). */
export default function ProjectOverviewPage() {
  const { t } = useTranslation();
  useFormat();
  const { project, canManage } = useProjectContext();
  const query = useProjectDashboard(project.id);
  const { taskId, openTask, closeTask } = useTaskParam();

  if (query.isPending) return <OverviewSkeleton />;
  if (query.isError) {
    return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  }

  const data = query.data;
  const { progress } = data;
  const empty = progress.total === 0;

  return (
    <div className="flex flex-col gap-3 sm:gap-4">
      {/* ---- stat tiles ---- */}
      <ul
        aria-label={t('projects:overview.stats.label')}
        className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-5"
      >
        <Stat
          label={t('projects:overview.stats.total')}
          value={progress.total}
          icon={<ListChecks />}
          className="col-span-2 sm:col-span-1"
        />
        <Stat
          label={t('common:status.done')}
          value={progress.done}
          icon={<CircleCheckBig />}
          iconClass="text-success-ink"
        />
        <Stat
          label={t('common:status.in_progress')}
          value={progress.in_progress}
          icon={<Timer />}
          iconClass="text-warning-ink"
        />
        <Stat
          label={t('common:status.not_done')}
          value={progress.not_done}
          icon={<CircleDashed />}
        />
        <Stat
          label={t('projects:overview.stats.overdue')}
          value={progress.overdue}
          icon={<AlarmClock />}
          iconClass={progress.overdue > 0 ? 'text-danger-ink' : undefined}
          valueClass={progress.overdue > 0 ? 'text-danger-ink' : undefined}
          hint={progress.overdue > 0 ? t('projects:overview.stats.overdueHint') : undefined}
        />
      </ul>

      <div className="grid gap-3 sm:gap-4 lg:grid-cols-5">
        <CompletionCard data={data} className="lg:col-span-3" />
        <TimelineCard data={data} project={project} className="lg:col-span-2" />
      </div>

      {empty ? (
        <Card padding="none" className="border-line-strong border-dashed">
          <EmptyState
            icon={<ListChecks />}
            title={t('projects:overview.empty.title')}
            description={
              canManage
                ? t('projects:overview.empty.textManager')
                : t('projects:overview.empty.textMember')
            }
            action={
              canManage ? (
                <>
                  <Button asChild variant="primary" leftIcon={<Plus />}>
                    <Link to={`${routes.project(project.id, 'board')}?new=1`}>
                      {t('projects:overview.empty.create')}
                    </Link>
                  </Button>
                  <Button asChild leftIcon={<Sparkles className="text-accent-ink" />}>
                    <Link to={routes.project(project.id, 'ai')}>
                      {t('projects:overview.empty.planWithAi')}
                    </Link>
                  </Button>
                </>
              ) : (
                <Button asChild>
                  <Link to={routes.project(project.id, 'board')}>
                    {t('projects:overview.empty.openBoard')}
                  </Link>
                </Button>
              )
            }
          />
        </Card>
      ) : (
        <>
          <div className="grid gap-3 sm:gap-4 lg:grid-cols-5">
            <Card className="min-w-0 lg:col-span-3">
              <CardHeader
                title={t('projects:overview.chart.title')}
                description={t('projects:overview.chart.subtitle')}
              />
              <CompletedChart data={data.completed_by_day} />
            </Card>
            <PriorityCard byPriority={data.by_priority} className="lg:col-span-2" />
          </div>

          <div className="grid gap-3 sm:gap-4 lg:grid-cols-5">
            <MembersCard data={data} className="lg:col-span-3" />
            <UpcomingCard tasks={data.upcoming} onOpen={openTask} className="lg:col-span-2" />
          </div>
        </>
      )}

      <TaskDrawer
        taskId={taskId}
        onClose={closeTask}
        project={project}
        canManage={canManage}
        fallbackTask={taskId ? data.upcoming.find((task) => task.id === taskId) : undefined}
      />
    </div>
  );
}

function Stat({
  label,
  value,
  icon,
  hint,
  iconClass,
  valueClass,
  className,
}: {
  label: string;
  value: number;
  icon: ReactNode;
  hint?: string;
  iconClass?: string;
  valueClass?: string;
  className?: string;
}) {
  return (
    <li className={cn('min-w-0 list-none', className)}>
      <StatCard
        className="h-full"
        label={label}
        value={<span className={valueClass}>{formatNumber(value)}</span>}
        icon={<span className={cn('inline-flex [&>svg]:size-4', iconClass)}>{icon}</span>}
        hint={hint}
      />
    </li>
  );
}

/** How far actual progress is from where the timeline says it should be (same bands as "health"). */
function paceOf(actual: number, expected: number): { tone: BadgeTone; key: string } {
  const diff = Math.round(actual - expected);
  if (diff >= 0) return { tone: 'success', key: diff === 0 ? 'onPace' : 'ahead' };
  if (diff >= -10) return { tone: 'success', key: 'slightlyBehind' };
  if (diff >= -30) return { tone: 'warning', key: 'behind' };
  return { tone: 'danger', key: 'behind' };
}

function CompletionCard({ data, className }: { data: Dashboard; className?: string }) {
  const { t } = useTranslation();
  const { progress, expected_percent: expected } = data;
  const percent = progress.progress_percent;
  const finished = progress.total > 0 && progress.done === progress.total;
  const pace = paceOf(percent, expected);
  const diff = Math.abs(Math.round(percent - expected));

  return (
    <Card className={cn('min-w-0', className)}>
      <CardHeader
        title={t('projects:overview.completion.title')}
        actions={
          progress.total > 0 &&
          (finished ? (
            <Badge tone="success" icon={<PartyPopper />}>
              {t('projects:overview.completion.allDone')}
            </Badge>
          ) : (
            <Badge tone={pace.tone} dot>
              {t(`projects:overview.completion.pace.${pace.key}`, { count: diff })}
            </Badge>
          ))
        }
      />
      <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-center sm:gap-6">
        <ProgressRing
          value={percent}
          size={124}
          thickness={10}
          tone={finished ? 'success' : 'brand'}
          label={t('projects:overview.completion.ringLabel')}
        >
          <span className="font-display text-[28px] leading-none">{formatPercent(percent)}</span>
        </ProgressRing>
        <div className="w-full min-w-0 flex-1">
          <p className="text-ink text-sm font-medium">
            {progress.total === 0
              ? t('projects:list.noTasks')
              : t('projects:overview.completion.doneOf', {
                  done: progress.done,
                  count: progress.total,
                })}
          </p>
          <p className="text-muted mt-1 text-[13px] leading-5">
            {t('projects:overview.completion.formulaLabel')}{' '}
            <span
              className="tabular bg-subtle text-ink inline-block rounded-md px-1.5 py-0.5 font-mono text-xs"
              data-testid="progress-formula"
            >
              {progress.total === 0
                ? t('projects:overview.completion.formulaEmpty')
                : t('projects:overview.completion.formula', {
                    done: progress.done,
                    total: progress.total,
                    percent: formatPercent(percent),
                  })}
            </span>
          </p>

          <div className="mt-5">
            <ProgressBar
              value={percent}
              marker={expected}
              tone={finished ? 'success' : 'brand'}
              label={t('projects:overview.completion.barLabel', {
                actual: formatPercent(percent),
                expected: formatPercent(expected),
              })}
              className="h-2!"
            />
            <dl className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1 text-[13px]">
              <div className="flex items-center gap-1.5">
                <span
                  aria-hidden
                  className={cn('h-2 w-3 rounded-full', finished ? 'bg-success-solid' : 'bg-brand')}
                />
                <dt className="text-muted">{t('projects:overview.completion.actual')}</dt>
                <dd className="tabular text-ink font-semibold">{formatPercent(percent)}</dd>
              </div>
              <div className="flex items-center gap-1.5">
                <span aria-hidden className="bg-ink/60 h-3 w-0.5 rounded-full" />
                <dt className="text-muted">{t('projects:overview.completion.expected')}</dt>
                <dd className="tabular text-ink font-semibold" data-testid="expected-percent">
                  {formatPercent(expected)}
                </dd>
              </div>
            </dl>
          </div>
        </div>
      </div>
    </Card>
  );
}

function TimelineCard({
  data,
  project,
  className,
}: {
  data: Dashboard;
  project: Project;
  className?: string;
}) {
  const { t } = useTranslation();
  const { progress } = data;
  // Counted in the viewer's time zone, like every other deadline in the app (the server's
  // `days_left` is in UTC and would disagree with the project list around midnight).
  const days = daysUntil(project.deadline) ?? data.days_left;
  const finished = progress.total > 0 && progress.done === progress.total;
  const late = days < 0 && !finished;
  const soon = days >= 0 && days <= 3 && !finished;

  return (
    <Card className={cn('flex min-w-0 flex-col', className)}>
      <CardHeader title={t('projects:overview.timeline.title')} />
      <div className="flex items-end gap-3">
        <p
          className={cn(
            'font-display tabular text-[40px] leading-none font-semibold',
            late ? 'text-danger-ink' : soon ? 'text-warning-ink' : 'text-ink',
          )}
          data-testid="days-left"
        >
          {formatNumber(Math.abs(days))}
        </p>
        <p className="text-muted pb-1 text-sm leading-5">
          {days > 0
            ? t('projects:overview.timeline.daysLeft', { count: days })
            : days === 0
              ? t('projects:overview.timeline.dueToday')
              : t('projects:overview.timeline.daysOverdue', { count: -days })}
        </p>
      </div>
      <div className="mt-auto pt-5">
        <ProgressBar
          value={data.expected_percent}
          tone={late ? 'danger' : 'neutral'}
          label={t('projects:overview.timeline.elapsed', {
            percent: formatPercent(data.expected_percent),
          })}
        />
        <dl className="mt-2.5 flex items-start justify-between gap-4 text-[13px]">
          <div className="min-w-0">
            <dt className="text-muted flex items-center gap-1.5">
              <CalendarDays aria-hidden className="size-3.5" />
              {t('projects:overview.timeline.start')}
            </dt>
            <dd className="text-ink mt-0.5 font-medium">{formatDate(project.start_date)}</dd>
          </div>
          <div className="min-w-0 text-right">
            <dt className="text-muted flex items-center justify-end gap-1.5">
              <CalendarCheck aria-hidden className="size-3.5" />
              {t('projects:overview.timeline.deadline')}
            </dt>
            <dd className="text-ink mt-0.5 font-medium">{formatDate(project.deadline)}</dd>
          </div>
        </dl>
        <p className="text-muted mt-2 text-xs">
          {t('projects:overview.timeline.elapsed', {
            percent: formatPercent(data.expected_percent),
          })}
        </p>
      </div>
    </Card>
  );
}

const PRIORITY_BAR: Record<Priority, string> = {
  high: 'bg-danger-solid',
  medium: 'bg-warning-solid',
  low: 'bg-info-solid',
};

function PriorityCard({
  byPriority,
  className,
}: {
  byPriority: Dashboard['by_priority'];
  className?: string;
}) {
  const { t } = useTranslation();
  const order = [...PRIORITIES].reverse();
  const max = Math.max(1, ...order.map((p) => byPriority[p]));
  const open = order.reduce((sum, p) => sum + byPriority[p], 0);

  return (
    <Card className={cn('min-w-0', className)}>
      <CardHeader
        title={t('projects:overview.priority.title')}
        description={t('projects:overview.priority.subtitle', { count: open })}
      />
      {open === 0 ? (
        <EmptyState
          size="compact"
          icon={<CircleCheckBig />}
          title={t('projects:overview.priority.empty')}
        />
      ) : (
        <ul className="flex flex-col gap-4">
          {order.map((priority) => (
            <li key={priority}>
              <div className="mb-1.5 flex items-center justify-between gap-3">
                <PriorityBadge priority={priority} />
                <span className="tabular text-ink text-sm font-semibold">
                  {formatNumber(byPriority[priority])}
                </span>
              </div>
              <div aria-hidden className="bg-hover h-1.5 w-full rounded-full">
                <div
                  className={cn(
                    'h-full rounded-full transition-[width] duration-300 ease-out',
                    PRIORITY_BAR[priority],
                  )}
                  style={{ width: `${(byPriority[priority] / max) * 100}%` }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function MemberRow({
  user,
  role,
  progress,
  isMe,
}: {
  user: UserPublic | null;
  role?: 'manager' | 'member';
  progress: Progress;
  isMe?: boolean;
}) {
  const { t } = useTranslation();
  const name = user ? displayName(user) : t('common:unassigned');
  return (
    <li className="flex items-center gap-3 py-2.5">
      {user ? <Avatar user={user} size="md" /> : <UnassignedIcon className="size-8" />}
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-3">
          <p className="flex min-w-0 items-center gap-1.5 text-sm">
            <span className={cn('truncate font-medium', user ? 'text-ink' : 'text-muted')}>
              {name}
            </span>
            {isMe && (
              <span className="text-faint shrink-0 text-xs">
                {t('projects:overview.members.you')}
              </span>
            )}
            {role === 'manager' && <RoleBadge role="manager" size="sm" />}
          </p>
          <p className="tabular shrink-0 text-[13px]">
            {progress.total === 0 ? (
              <span className="text-faint">{t('projects:overview.members.noTasks')}</span>
            ) : (
              <>
                <span className="text-muted">
                  {t('projects:overview.members.doneOf', {
                    done: progress.done,
                    total: progress.total,
                  })}
                </span>
                <span className="text-ink ml-2 inline-block min-w-9 text-right font-semibold">
                  {formatPercent(progress.progress_percent)}
                </span>
              </>
            )}
          </p>
        </div>
        <ProgressBar
          className="mt-1.5"
          size="sm"
          value={progress.progress_percent}
          tone={progress.total > 0 && progress.done === progress.total ? 'success' : 'brand'}
          label={t('projects:overview.members.barLabel', { name })}
        />
        {progress.overdue > 0 && (
          <p className="text-danger-ink mt-1 text-xs font-medium">
            {t('projects:overview.members.overdue', { count: progress.overdue })}
          </p>
        )}
      </div>
    </li>
  );
}

function MembersCard({ data, className }: { data: Dashboard; className?: string }) {
  const { t } = useTranslation();
  const me = useCurrentUser();
  return (
    <Card className={cn('min-w-0', className)}>
      <CardHeader
        title={t('projects:overview.members.title')}
        description={t('projects:overview.members.subtitle')}
      />
      <ul className="divide-line -my-2.5 flex flex-col divide-y">
        {data.members.map((m) => (
          <MemberRow
            key={m.user.id}
            user={m.user}
            role={m.role}
            progress={m.progress}
            isMe={m.user.id === me?.id}
          />
        ))}
        {data.unassigned.total > 0 && <MemberRow user={null} progress={data.unassigned} />}
      </ul>
    </Card>
  );
}

function UpcomingCard({
  tasks,
  onOpen,
  className,
}: {
  tasks: Task[];
  onOpen: (id: string) => void;
  className?: string;
}) {
  const { t } = useTranslation();
  return (
    <Card className={cn('min-w-0', className)}>
      <CardHeader
        title={t('projects:overview.upcoming.title')}
        description={t('projects:overview.upcoming.subtitle')}
      />
      {tasks.length === 0 ? (
        <EmptyState
          size="compact"
          icon={<CalendarCheck />}
          title={t('projects:overview.upcoming.empty')}
          description={t('projects:overview.upcoming.emptyText')}
        />
      ) : (
        <ul className="-mx-2 -my-1 flex flex-col">
          {tasks.map((task) => {
            const tone = deadlineTone(task.deadline, false);
            return (
              <li key={task.id}>
                <button
                  type="button"
                  onClick={() => onOpen(task.id)}
                  className="hover:bg-subtle flex min-h-11 w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors duration-150"
                >
                  {task.assignee ? <Avatar user={task.assignee} size="sm" /> : <UnassignedIcon />}
                  <span className="text-ink min-w-0 flex-1 truncate text-sm">{task.title}</span>
                  <span
                    className={cn(
                      'text-2xs inline-flex h-5 shrink-0 items-center rounded-full px-1.5 font-medium whitespace-nowrap',
                      tone === 'overdue' && 'bg-danger-soft text-danger-ink',
                      tone === 'soon' && 'bg-warning-soft text-warning-ink',
                      tone === 'normal' && 'bg-neutral-soft text-neutral-ink',
                    )}
                  >
                    {tone === 'overdue' && (
                      <span className="sr-only">{t('projects:overview.upcoming.overdue')} </span>
                    )}
                    {formatDay(task.deadline)}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function OverviewSkeleton() {
  return (
    <LoadingRegion className="flex flex-col gap-3 sm:gap-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-5">
        {Array.from({ length: 5 }, (_, i) => (
          <div
            key={i}
            className={cn(
              'border-line bg-surface rounded-xl border p-4 sm:p-5',
              i === 0 && 'col-span-2 sm:col-span-1',
            )}
          >
            <Skeleton className="h-3.5 w-20" />
            <Skeleton className="mt-3 h-7 w-12" />
          </div>
        ))}
      </div>
      <div className="grid gap-3 sm:gap-4 lg:grid-cols-5">
        <div className="border-line bg-surface rounded-xl border p-5 lg:col-span-3">
          <Skeleton className="h-4 w-40" />
          <div className="mt-5 flex items-center gap-6">
            <Skeleton className="size-28 shrink-0 rounded-full" />
            <div className="flex-1">
              <Skeleton className="h-4 w-3/5" />
              <Skeleton className="mt-3 h-3 w-4/5" />
              <Skeleton className="mt-6 h-2 w-full" />
            </div>
          </div>
        </div>
        <div className="border-line bg-surface rounded-xl border p-5 lg:col-span-2">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="mt-5 h-10 w-24" />
          <Skeleton className="mt-8 h-2 w-full" />
        </div>
      </div>
      <div className="grid gap-3 sm:gap-4 lg:grid-cols-5">
        <Skeleton className="h-64 rounded-xl lg:col-span-3" />
        <Skeleton className="h-64 rounded-xl lg:col-span-2" />
      </div>
    </LoadingRegion>
  );
}

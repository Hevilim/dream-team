import {
  CalendarClock,
  CircleCheckBig,
  FolderKanban,
  Info,
  ListChecks,
  PartyPopper,
  PieChart,
  TriangleAlert,
  Users,
} from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { isApiError } from '@/api/client';
import { usePortfolio } from '@/api/search';
import type { Health, Portfolio, PortfolioProject, Task } from '@/api/types';
import { routes } from '@/app/navigation';
import { Page } from '@/components/layout/Page';
import { Avatar } from '@/components/ui/Avatar';
import { Badge, HealthBadge, PriorityBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader, StatCard } from '@/components/ui/Card';
import { EmptyState, ErrorState } from '@/components/ui/EmptyState';
import { IconButton } from '@/components/ui/IconButton';
import { PageHeader } from '@/components/ui/PageHeader';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/Popover';
import { ProgressBar } from '@/components/ui/Progress';
import { LoadingRegion, Skeleton, SkeletonList } from '@/components/ui/Skeleton';
import { Table, type Column } from '@/components/ui/Table';
import { Segmented } from '@/components/ui/Tabs';
import { Tooltip } from '@/components/ui/Tooltip';
import { QueryErrorPage } from '@/features/errors/ErrorPages';
import { cn } from '@/lib/cn';
import { daysUntil, useFormat } from '@/lib/format';
import { displayName } from '@/lib/user';
import { WorkloadChart } from './components/WorkloadChart';
import { HEALTH_ORDER, healthReason, sortProjects, type PortfolioSort } from './health';
import { projectColor } from '@/lib/projectColor';

const COLLAPSED_PROJECTS = 10;

export default function PortfolioPage() {
  const { t } = useTranslation();
  const portfolio = usePortfolio();

  if (portfolio.isError && isApiError(portfolio.error) && portfolio.error.status === 403)
    return <QueryErrorPage error={portfolio.error} />;

  return (
    <Page>
      <PageHeader title={t('nav:portfolio')} description={t('portfolio:subtitle')} />
      {portfolio.isPending ? (
        <PortfolioSkeleton />
      ) : portfolio.isError ? (
        <div className="border-line bg-surface rounded-xl border">
          <ErrorState error={portfolio.error} onRetry={() => void portfolio.refetch()} />
        </div>
      ) : portfolio.data.projects.length === 0 ? (
        <div className="border-line bg-surface rounded-xl border">
          <EmptyState
            icon={<PieChart />}
            title={t('portfolio:empty.title')}
            description={t('portfolio:empty.text')}
            action={
              <Button asChild variant="primary">
                <Link to={routes.projects}>{t('portfolio:empty.action')}</Link>
              </Button>
            }
          />
        </div>
      ) : (
        <PortfolioContent data={portfolio.data} />
      )}
    </Page>
  );
}

function PortfolioContent({ data }: { data: Portfolio }) {
  const { t } = useTranslation();
  const f = useFormat();
  const { totals } = data;
  const donePercent = totals.tasks ? (totals.done / totals.tasks) * 100 : 0;

  return (
    <div className="flex flex-col gap-4 sm:gap-5">
      <section
        aria-label={t('portfolio:totals.label')}
        className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-5"
      >
        <StatCard
          label={t('portfolio:totals.projects')}
          value={f.number(totals.projects)}
          icon={<FolderKanban />}
        />
        <StatCard
          label={t('portfolio:totals.tasks')}
          value={f.number(totals.tasks)}
          icon={<ListChecks />}
        />
        <StatCard
          label={t('portfolio:totals.done')}
          value={f.number(totals.done)}
          hint={t('portfolio:totals.doneHint', { percent: f.percent(donePercent) })}
          icon={<CircleCheckBig />}
        />
        <StatCard
          label={t('portfolio:totals.overdue')}
          value={
            <span className={cn(totals.overdue > 0 && 'text-danger-ink')}>
              {f.number(totals.overdue)}
            </span>
          }
          hint={t(
            totals.overdue > 0 ? 'portfolio:totals.overdueHint' : 'portfolio:totals.noOverdue',
          )}
          icon={<TriangleAlert />}
        />
        <StatCard
          label={t('portfolio:totals.members')}
          value={f.number(totals.members)}
          icon={<Users />}
          className="col-span-2 sm:col-span-1"
        />
      </section>

      <ProjectsSection projects={data.projects} />

      <div className="grid gap-4 sm:gap-5 lg:grid-cols-2">
        <Card className="min-w-0">
          <CardHeader
            title={t('portfolio:overdue.title')}
            description={t('portfolio:overdue.text')}
          />
          <OverdueList tasks={data.overdue} />
        </Card>
        <Card className="min-w-0">
          <CardHeader
            title={t('portfolio:workload.title')}
            description={t('portfolio:workload.text')}
          />
          {data.workload.length === 0 ? (
            <EmptyState
              size="compact"
              icon={<Users />}
              title={t('portfolio:workload.empty')}
              description={t('portfolio:workload.emptyText')}
            />
          ) : (
            <WorkloadChart workload={data.workload} />
          )}
        </Card>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Projects                                                            */
/* ------------------------------------------------------------------ */

function ProjectsSection({ projects }: { projects: PortfolioProject[] }) {
  const { t } = useTranslation();
  const f = useFormat();
  const [sort, setSort] = useState<PortfolioSort>('health');
  const [health, setHealth] = useState<Health | null>(null);
  const [expanded, setExpanded] = useState(false);

  const counts = Object.fromEntries(
    HEALTH_ORDER.map((h) => [h, projects.filter((p) => p.health === h).length]),
  ) as Record<Health, number>;
  const sorted = sortProjects(
    health ? projects.filter((p) => p.health === health) : projects,
    sort,
  );
  const visible = expanded ? sorted : sorted.slice(0, COLLAPSED_PROJECTS);

  const columns: Column<PortfolioProject>[] = [
    {
      key: 'project',
      header: t('portfolio:columns.project'),
      mobile: 'title',
      cell: (project) => (
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            aria-hidden
            className="size-2.5 shrink-0 rounded-[3px]"
            style={{ backgroundColor: projectColor(project.color) }}
          />
          <Link
            to={routes.project(project.id)}
            className="hover:underline underline-offset-2 min-w-0 truncate rounded-sm font-medium md:max-w-52 2xl:max-w-64"
          >
            {project.name}
          </Link>
        </div>
      ),
    },
    {
      key: 'health',
      header: t('portfolio:columns.health'),
      cell: (project) => <HealthCell project={project} />,
    },
    {
      key: 'progress',
      header: t('portfolio:columns.progress'),
      className: 'md:w-52',
      cell: (project) => {
        const percent = project.progress.progress_percent;
        return (
          <div className="flex w-36 flex-col gap-1.5 md:w-44">
            <ProgressBar
              value={percent}
              marker={project.expected_percent}
              tone={
                project.health === 'off_track'
                  ? 'danger'
                  : project.health === 'at_risk'
                    ? 'warning'
                    : 'success'
              }
              label={t('portfolio:progressLabel', { name: project.name })}
            />
            <div className="tabular text-muted flex justify-between gap-2 text-xs">
              <span className="text-ink font-medium">{f.percent(percent)}</span>
              <span>
                {t('portfolio:expected', { percent: f.percent(project.expected_percent) })}
              </span>
            </div>
          </div>
        );
      },
    },
    {
      key: 'time',
      header: t('portfolio:columns.timeLeft'),
      cell: (project) => (
        <div className="whitespace-nowrap">
          <span className={cn(project.days_left < 0 ? 'text-danger-ink font-medium' : 'text-ink')}>
            {project.days_left < 0
              ? t('common:time.daysOverdue', { count: -project.days_left })
              : project.days_left === 0
                ? t('common:time.dueToday')
                : t('common:time.daysLeft', { count: project.days_left })}
          </span>
          <span className="text-muted tabular block text-xs">{f.date(project.deadline)}</span>
        </div>
      ),
    },
    {
      key: 'overdue',
      header: t('portfolio:columns.overdue'),
      align: 'right',
      cell: (project) =>
        project.overdue_tasks > 0 ? (
          <Badge tone="danger" className="tabular">
            {f.number(project.overdue_tasks)}
          </Badge>
        ) : (
          <span className="text-faint tabular">0</span>
        ),
    },
    {
      key: 'members',
      header: t('portfolio:columns.members'),
      align: 'right',
      cell: (project) => <span className="tabular">{f.number(project.member_count)}</span>,
    },
  ];

  return (
    <section aria-labelledby="portfolio-projects" className="flex flex-col gap-3">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-1">
          <h2 id="portfolio-projects" className="text-ink text-base font-semibold">
            {t('portfolio:projects.title')}
          </h2>
          <Popover>
            <PopoverTrigger asChild>
              <IconButton
                label={t('portfolio:healthRules.title')}
                icon={<Info />}
                size="sm"
                noTooltip
              />
            </PopoverTrigger>
            <PopoverContent align="start" className="w-88 p-4">
              <p className="text-ink text-sm font-semibold">{t('portfolio:healthRules.title')}</p>
              <dl className="mt-3 flex flex-col gap-3">
                {HEALTH_ORDER.map((h) => (
                  <div key={h}>
                    <dt>
                      <HealthBadge health={h} />
                    </dt>
                    <dd className="text-muted mt-1 text-[13px] leading-5">
                      {t(`portfolio:healthRules.${h}`)}
                    </dd>
                  </div>
                ))}
              </dl>
              <p className="text-faint mt-3 text-xs leading-4">
                {t('portfolio:healthRules.marker')}
              </p>
            </PopoverContent>
          </Popover>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <div
            role="group"
            aria-label={t('portfolio:filter.label')}
            className="-mx-4 flex gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:px-0"
          >
            <FilterChip active={health === null} onClick={() => setHealth(null)}>
              {t('common:all')}
              <span className="tabular opacity-70">{projects.length}</span>
            </FilterChip>
            {HEALTH_ORDER.map((h) => (
              <FilterChip
                key={h}
                active={health === h}
                onClick={() => setHealth(health === h ? null : h)}
              >
                <span
                  aria-hidden
                  className={cn(
                    'size-2 rounded-full',
                    h === 'off_track'
                      ? 'bg-danger-solid'
                      : h === 'at_risk'
                        ? 'bg-warning-solid'
                        : 'bg-success-solid',
                  )}
                />
                {t(`common:health.${h}`)}
                <span className="tabular opacity-70">{counts[h]}</span>
              </FilterChip>
            ))}
          </div>
          <Segmented<PortfolioSort>
            label={t('portfolio:sort.label')}
            value={sort}
            onValueChange={setSort}
            options={[
              { value: 'health', label: t('portfolio:sort.health') },
              { value: 'deadline', label: t('portfolio:sort.deadline') },
            ]}
          />
        </div>
      </div>

      <Table
        label={t('portfolio:projects.title')}
        columns={columns}
        rows={visible}
        rowKey={(project) => project.id}
        empty={
          <div className="border-line bg-surface rounded-xl border">
            <EmptyState
              size="compact"
              icon={<FolderKanban />}
              title={t('portfolio:filter.empty')}
              action={
                <Button onClick={() => setHealth(null)}>{t('portfolio:filter.reset')}</Button>
              }
            />
          </div>
        }
      />
      {sorted.length > COLLAPSED_PROJECTS && (
        <Button
          variant="ghost"
          size="sm"
          className="self-start"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
        >
          {expanded
            ? t('portfolio:showLess')
            : t('portfolio:projects.showAll', { count: sorted.length })}
        </Button>
      )}
    </section>
  );
}

function FilterChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium whitespace-nowrap transition-colors duration-150 pointer-coarse:h-10',
        active
          ? 'border-brand bg-brand-soft text-brand-ink'
          : 'border-line-strong bg-surface text-muted hover:text-ink',
      )}
    >
      {children}
    </button>
  );
}

/** Badge (tooltip = the rule) + the concrete reason for this project in plain words. */
function HealthCell({ project }: { project: PortfolioProject }) {
  const { t } = useTranslation();
  const reason = healthReason(project);
  const text =
    reason.kind === 'pastDeadline'
      ? t('portfolio:reason.pastDeadline', { count: reason.open })
      : reason.kind === 'farBehind' || reason.kind === 'behind'
        ? t('portfolio:reason.behind', { count: reason.points })
        : reason.kind === 'overdueTasks'
          ? t('portfolio:reason.overdueTasks', { count: reason.count })
          : reason.kind === 'ahead'
            ? t('portfolio:reason.ahead')
            : t('portfolio:reason.onPace');
  return (
    <div className="flex flex-col items-end gap-1 md:items-start">
      <Tooltip content={t(`portfolio:healthRules.${project.health}`)} side="top" align="start">
        <button type="button" className="cursor-help rounded-full">
          <HealthBadge health={project.health} />
        </button>
      </Tooltip>
      <span className="text-muted text-xs md:whitespace-nowrap">{text}</span>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Overdue tasks                                                       */
/* ------------------------------------------------------------------ */

function OverdueList({ tasks }: { tasks: Task[] }) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);

  if (tasks.length === 0)
    return (
      <EmptyState
        size="compact"
        icon={<PartyPopper />}
        title={t('portfolio:overdue.empty')}
        description={t('portfolio:overdue.emptyText')}
      />
    );

  const visible = expanded ? tasks : tasks.slice(0, 6);
  return (
    <>
      <ul className="divide-line -my-1 flex flex-col divide-y">
        {visible.map((task) => {
          const late = Math.max(1, -(daysUntil(task.deadline) ?? -1));
          return (
            <li key={task.id}>
              <Link
                to={routes.task(task)}
                className="hover:bg-subtle focus-visible:bg-subtle -mx-2 flex items-center gap-3 rounded-md px-2 py-2.5"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-ink truncate text-sm font-medium">{task.title}</p>
                  <p className="text-muted mt-0.5 flex min-w-0 items-center gap-1.5 text-xs">
                    <CalendarClock className="size-3.5 shrink-0" aria-hidden />
                    <span className="text-danger-ink shrink-0 font-medium">
                      {t('common:time.daysOverdue', { count: late })}
                    </span>
                    <span aria-hidden>·</span>
                    <span className="truncate">{task.project_name}</span>
                  </p>
                </div>
                <PriorityBadge priority={task.priority} size="sm" className="max-sm:hidden" />
                {task.assignee ? (
                  <Avatar user={task.assignee} size="sm" title />
                ) : (
                  <span
                    className="text-faint w-6 text-center text-xs"
                    title={t('common:unassigned')}
                  >
                    -
                  </span>
                )}
                <span className="sr-only">
                  {task.assignee ? displayName(task.assignee) : t('common:unassigned')}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      {tasks.length > 6 && (
        <Button
          variant="ghost"
          size="sm"
          className="mt-3 -ml-2"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
        >
          {expanded
            ? t('portfolio:showLess')
            : t('portfolio:overdue.showAll', { count: tasks.length })}
        </Button>
      )}
    </>
  );
}

function PortfolioSkeleton() {
  return (
    <LoadingRegion className="flex flex-col gap-4 sm:gap-5">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-5">
        {Array.from({ length: 5 }, (_, i) => (
          <Card key={i}>
            <Skeleton className="h-3.5 w-20" />
            <Skeleton className="mt-3 h-7 w-14" />
          </Card>
        ))}
      </div>
      <Card>
        <SkeletonList rows={6} />
      </Card>
      <div className="grid gap-4 sm:gap-5 lg:grid-cols-2">
        <Card>
          <SkeletonList rows={4} />
        </Card>
        <Card>
          <SkeletonList rows={4} />
        </Card>
      </div>
    </LoadingRegion>
  );
}

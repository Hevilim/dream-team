import {
  ArrowRight,
  FolderKanban,
  ListChecks,
  History,
  MessageSquare,
  Paperclip,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  UserCheck,
  UserPlus,
  Users,
  UsersRound,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useAdminLogs, useAdminStats } from '@/api/admin';
import { ROLES, TASK_STATUSES, type AdminStats } from '@/api/types';
import { routes } from '@/app/navigation';
import { Badge, StatusDot } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader, StatCard } from '@/components/ui/Card';
import { EmptyState, ErrorState } from '@/components/ui/EmptyState';
import { SegmentedProgress } from '@/components/ui/Progress';
import { LoadingRegion, Skeleton, SkeletonList } from '@/components/ui/Skeleton';
import { cn } from '@/lib/cn';
import { useFormat } from '@/lib/format';
import { actionLabel } from './actionLabels';
import { AdminQueryError } from './components/AdminQueryError';
import { DailyBarChart } from './components/DailyBarChart';

export default function AdminOverviewPage() {
  const stats = useAdminStats();

  if (stats.isPending) return <OverviewSkeleton />;
  if (stats.isError)
    return <AdminQueryError error={stats.error} onRetry={() => void stats.refetch()} />;

  return <Overview stats={stats.data} />;
}

function Overview({ stats }: { stats: AdminStats }) {
  const { t } = useTranslation();
  const f = useFormat();

  return (
    <div className="flex flex-col gap-4 sm:gap-5">
      <section aria-label={t('admin:overview.totals')}>
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <StatCard
            label={t('admin:overview.users')}
            value={f.number(stats.users.total)}
            icon={<Users />}
          />
          <StatCard
            label={t('admin:overview.activeUsers')}
            value={f.number(stats.users.active)}
            hint={t('admin:overview.inactiveHint', {
              count: stats.users.total - stats.users.active,
            })}
            icon={<UserCheck />}
          />
          <StatCard
            label={t('admin:overview.newUsers')}
            value={f.number(stats.users.new_7d)}
            hint={t('admin:overview.newUsersHint')}
            icon={<UserPlus />}
          />
          <StatCard
            label={t('admin:overview.projects')}
            value={f.number(stats.projects.active)}
            hint={t('admin:overview.archivedHint', { count: stats.projects.archived })}
            icon={<FolderKanban />}
          />
          <StatCard
            label={t('admin:overview.teams')}
            value={f.number(stats.teams.total)}
            icon={<UsersRound />}
          />
          <StatCard
            label={t('admin:overview.tasks')}
            value={f.number(stats.tasks.total)}
            hint={t('admin:overview.tasksDoneHint', {
              percent: f.percent(
                stats.tasks.total ? (stats.tasks.done / stats.tasks.total) * 100 : 0,
              ),
            })}
            icon={<ListChecks />}
          />
          <StatCard
            label={t('admin:overview.messages')}
            value={f.number(stats.messages.total)}
            icon={<MessageSquare />}
          />
          <StatCard
            label={t('admin:overview.files')}
            value={f.number(stats.files.total)}
            hint={t('admin:overview.storageHint', { size: f.bytes(stats.files.bytes) })}
            icon={<Paperclip />}
          />
        </div>
      </section>

      <div className="grid gap-4 sm:gap-5 lg:grid-cols-3">
        <SecurityCard stats={stats} />
        <AiCard stats={stats} />
        <Card>
          <CardHeader title={t('admin:overview.tasksByStatus')} />
          <SegmentedProgress
            done={stats.tasks.done}
            inProgress={stats.tasks.in_progress}
            notDone={stats.tasks.not_done}
            label={t('admin:overview.tasksByStatus')}
            className="h-2"
          />
          <dl className="mt-4 flex flex-col gap-2 text-sm">
            {TASK_STATUSES.map((status) => (
              <div key={status} className="flex items-center justify-between gap-3">
                <dt className="text-muted flex items-center gap-2">
                  <StatusDot status={status} />
                  {t(`common:status.${status}`)}
                </dt>
                <dd className="tabular text-ink font-medium">{f.number(stats.tasks[status])}</dd>
              </div>
            ))}
          </dl>
        </Card>
      </div>

      <div className="grid gap-4 sm:gap-5 lg:grid-cols-3">
        <Card className="min-w-0">
          <CardHeader
            title={t('admin:overview.signups')}
            description={t('admin:overview.last14days')}
          />
          <DailyBarChart
            data={stats.signups_by_day}
            label={t('admin:overview.signupsChartLabel')}
            valueLabel={(count) => t('admin:overview.signupsCount', { count })}
          />
        </Card>
        <Card className="min-w-0">
          <CardHeader
            title={t('admin:overview.activity')}
            description={t('admin:overview.last14days')}
          />
          <DailyBarChart
            data={stats.activity.by_day}
            label={t('admin:overview.activityChartLabel')}
            valueLabel={(count) => t('admin:overview.eventsCount', { count })}
          />
        </Card>
        <RolesCard stats={stats} />
      </div>

      <RecentActivity />
    </div>
  );
}

/** Failed logins are the one number here that asks for attention — it gets the status colour. */
function SecurityCard({ stats }: { stats: AdminStats }) {
  const { t } = useTranslation();
  const f = useFormat();
  const failed = stats.activity.failed_logins_24h;
  const alarming = failed > 0;

  return (
    <Card
      className={cn(alarming && 'border-danger-solid/40 bg-danger-soft/50')}
      data-testid="security-card"
    >
      <CardHeader
        title={t('admin:overview.security')}
        description={t('admin:overview.last24h')}
        actions={
          <Badge
            tone={alarming ? 'danger' : 'success'}
            icon={alarming ? <ShieldAlert /> : <ShieldCheck />}
          >
            {alarming ? t('admin:overview.needsReview') : t('admin:overview.allClear')}
          </Badge>
        }
      />
      <div className="flex items-end gap-3">
        <span
          className={cn(
            'tabular font-display text-4xl leading-none font-semibold',
            alarming ? 'text-danger-ink' : 'text-ink',
          )}
        >
          {f.number(failed)}
        </span>
        <span className="text-muted pb-0.5 text-sm">
          {t('admin:overview.failedLogins', { count: failed })}
        </span>
      </div>
      <p className="text-muted mt-3 text-[13px]">
        {t('admin:overview.events24h', {
          count: stats.activity.events_24h,
          formatted: f.number(stats.activity.events_24h),
        })}
      </p>
      <Button
        asChild
        variant={alarming ? 'secondary' : 'ghost'}
        size="sm"
        rightIcon={<ArrowRight />}
        className="mt-4"
      >
        <Link to={`${routes.admin('logs')}?action=auth.login_failed`}>
          {t('admin:overview.reviewFailedLogins')}
        </Link>
      </Button>
    </Card>
  );
}

function AiCard({ stats }: { stats: AdminStats }) {
  const { t } = useTranslation();
  const f = useFormat();
  const rows: { label: string; value: ReactNode }[] = [
    { label: t('admin:overview.aiRequestsToday'), value: f.number(stats.ai.requests_today) },
    { label: t('admin:overview.aiCostToday'), value: usd(stats.ai.cost_today_usd, f.number) },
    { label: t('admin:overview.aiCostTotal'), value: usd(stats.ai.cost_total_usd, f.number) },
  ];
  return (
    <Card>
      <CardHeader
        title={
          <span className="flex items-center gap-1.5">
            <Sparkles className="ai-icon size-4" aria-hidden />
            {t('admin:overview.ai')}
          </span>
        }
        description={t('admin:overview.aiHint')}
      />
      <dl className="flex flex-col">
        {rows.map((row) => (
          <div
            key={row.label}
            className="border-line flex items-baseline justify-between gap-3 border-b py-2.5 text-sm last:border-0 last:pb-0"
          >
            <dt className="text-muted">{row.label}</dt>
            <dd className="tabular font-display text-ink text-lg font-semibold">{row.value}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

/** Small amounts need cents of a cent: `$0.0624`, larger ones the usual two digits. */
function usd(value: number, number: (v: number, o?: Intl.NumberFormatOptions) => string) {
  const digits = value !== 0 && Math.abs(value) < 1 ? 4 : 2;
  return number(value, {
    style: 'currency',
    currency: 'USD',
    currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: 2,
    maximumFractionDigits: digits,
  });
}

/** Share of each global role: one hue, bar length = share of all users. */
function RolesCard({ stats }: { stats: AdminStats }) {
  const { t } = useTranslation();
  const f = useFormat();
  const total = Math.max(1, stats.users.total);
  return (
    <Card>
      <CardHeader
        title={t('admin:overview.usersByRole')}
        actions={
          <Button asChild variant="ghost" size="sm">
            <Link to={routes.admin('users')}>{t('common:viewAll')}</Link>
          </Button>
        }
      />
      <ul className="flex flex-col gap-4">
        {ROLES.map((role) => {
          const count = stats.users.by_role[role] ?? 0;
          const share = (count / total) * 100;
          return (
            <li key={role}>
              <Link to={`${routes.admin('users')}?role=${role}`} className="group block rounded-md">
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="text-ink font-medium underline-offset-2 group-hover:underline">
                    {t(`common:role.${role}`)}
                  </span>
                  <span className="tabular text-muted">
                    <span className="text-ink font-medium">{f.number(count)}</span>
                    {' · '}
                    {f.percent(share)}
                  </span>
                </div>
                <div className="bg-hover mt-1.5 h-1.5 w-full rounded-full" aria-hidden>
                  <div
                    className="bg-brand h-full rounded-full"
                    style={{ width: `${count > 0 ? Math.max(share, 1.5) : 0}%` }}
                  />
                </div>
              </Link>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function RecentActivity() {
  const { t } = useTranslation();
  const f = useFormat();
  const logs = useAdminLogs({ page: 1, page_size: 6 });

  return (
    <Card>
      <CardHeader
        title={t('admin:overview.recent')}
        actions={
          <Button asChild variant="ghost" size="sm" rightIcon={<ArrowRight />}>
            <Link to={routes.admin('logs')}>{t('admin:overview.openLog')}</Link>
          </Button>
        }
      />
      {logs.isPending ? (
        <LoadingRegion>
          <SkeletonList rows={4} />
        </LoadingRegion>
      ) : logs.isError ? (
        <ErrorState size="compact" error={logs.error} onRetry={() => void logs.refetch()} />
      ) : logs.data.items.length === 0 ? (
        <EmptyState
          size="compact"
          icon={<History />}
          title={t('admin:overview.recentEmpty')}
          description={t('admin:overview.recentEmptyText')}
        />
      ) : (
        <ul className="divide-line -my-1 flex flex-col divide-y">
          {logs.data.items.map((entry) => (
            <li key={entry.id} className="flex items-start gap-3 py-2.5">
              <span
                aria-hidden
                className={cn(
                  'mt-1.5 size-2 shrink-0 rounded-full',
                  entry.result === 'failure' ? 'bg-danger-solid' : 'bg-success-solid',
                )}
              />
              <div className="min-w-0 flex-1">
                <p className="text-ink flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
                  <span className="font-medium">{actionLabel(t, entry.action)}</span>
                  {entry.result === 'failure' && (
                    <Badge tone="danger" size="sm">
                      {t('admin:logs.result.failure')}
                    </Badge>
                  )}
                </p>
                <p className="text-muted truncate text-[13px]">
                  {entry.username ?? t('admin:logs.noUser')}
                  {entry.description ? ` · ${entry.description}` : ''}
                </p>
              </div>
              <time
                dateTime={entry.timestamp}
                title={f.dateTime(entry.timestamp)}
                className="text-faint tabular shrink-0 text-xs whitespace-nowrap"
              >
                {f.relative(entry.timestamp)}
              </time>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function OverviewSkeleton() {
  return (
    <LoadingRegion className="flex flex-col gap-4 sm:gap-5">
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {Array.from({ length: 8 }, (_, i) => (
          <Card key={i}>
            <Skeleton className="h-3.5 w-20" />
            <Skeleton className="mt-3 h-7 w-14" />
          </Card>
        ))}
      </div>
      <div className="grid gap-4 sm:gap-5 lg:grid-cols-3">
        {Array.from({ length: 3 }, (_, i) => (
          <Card key={i}>
            <Skeleton className="h-4 w-32" />
            <Skeleton className="mt-5 h-36 w-full" />
          </Card>
        ))}
      </div>
    </LoadingRegion>
  );
}

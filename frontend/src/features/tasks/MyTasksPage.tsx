import { CheckSquare, ChevronDown, FilterX, FolderKanban, ListChecks, SearchX } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { routes } from '@/app/navigation';
import { useMyTasks } from '@/api/tasks';
import {
  PRIORITIES,
  TASK_STATUSES,
  type MyTaskFilters,
  type Priority,
  type Task,
  type TaskStatus,
} from '@/api/types';
import { Page } from '@/components/layout/Page';
import { DeadlineLabel } from '@/components/tasks/DeadlineLabel';
import { LabelChip } from '@/components/tasks/labels';
import { TaskStatusMenu } from '@/components/tasks/TaskStatusMenu';
import { byUrgency, deadlineBucket, type DeadlineBucket } from '@/components/tasks/taskTime';
import { PriorityBadge, StatusDot } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { DatePicker } from '@/components/ui/DatePicker';
import { EmptyState, ErrorState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/ui/PageHeader';
import { Select } from '@/components/ui/Select';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { Segmented } from '@/components/ui/Tabs';
import { cn } from '@/lib/cn';

type GroupBy = 'status' | 'project' | 'deadline';
const GROUP_BY: readonly GroupBy[] = ['status', 'project', 'deadline'];
const STATUS_ORDER: readonly TaskStatus[] = ['in_progress', 'not_done', 'done'];
const DEADLINE_ORDER: readonly DeadlineBucket[] = [
  'overdue',
  'today',
  'week',
  'later',
  'none',
  'completed',
];

const oneOf = <T extends string>(value: string | null, allowed: readonly T[]): T | undefined =>
  allowed.includes(value as T) ? (value as T) : undefined;

interface TaskGroup {
  key: string;
  label: string;
  status?: TaskStatus;
  danger?: boolean;
  tasks: Task[];
}

const ROW_GRID =
  'md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,10rem)_6.5rem_7rem_9.5rem] md:items-center md:gap-4';

/** AC-08: every task assigned to me, across projects. Filters and grouping live in the URL. */
export default function MyTasksPage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());

  const status = oneOf(params.get('status'), TASK_STATUSES);
  const priority = oneOf(params.get('priority'), PRIORITIES);
  const projectId = params.get('project') || undefined;
  const isDate = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);
  const dueFrom = isDate(params.get('due_from'));
  const dueTo = isDate(params.get('due_to'));
  const groupBy = oneOf(params.get('group'), GROUP_BY) ?? 'status';
  const filtered = Boolean(status || priority || projectId || dueFrom || dueTo);

  const setParam = (key: string, value: string | undefined) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );
  const resetFilters = () =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        ['status', 'priority', 'project', 'due_from', 'due_to'].forEach((k) => next.delete(k));
        return next;
      },
      { replace: true },
    );

  // Unfiltered list: project options + "nothing assigned at all" vs "nothing matches".
  const all = useMyTasks();
  const filters: MyTaskFilters = {
    status,
    priority,
    project_id: projectId,
    due_from: dueFrom,
    due_to: dueTo,
  };
  const query = useMyTasks(filtered ? filters : {});

  const projectOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const task of all.data ?? []) seen.set(task.project_id, task.project_name);
    return [...seen]
      .map(([value, label]) => ({ value, label }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [all.data]);

  // The server filters; filtering again locally keeps optimistic status changes consistent.
  const tasks = useMemo(
    () =>
      query.data?.filter(
        (task) =>
          (!status || task.status === status) &&
          (!priority || task.priority === priority) &&
          (!projectId || task.project_id === projectId) &&
          (!(dueFrom || dueTo) ||
            (task.deadline !== null &&
              (!dueFrom || task.deadline >= dueFrom) &&
              (!dueTo || task.deadline <= dueTo))),
      ),
    [query.data, status, priority, projectId, dueFrom, dueTo],
  );

  const groups = useMemo<TaskGroup[]>(() => {
    if (!tasks) return [];
    const sorted = [...tasks].sort(byUrgency);
    if (groupBy === 'status') {
      return STATUS_ORDER.map((s) => ({
        key: s,
        label: t(`common:status.${s}`),
        status: s,
        tasks: sorted.filter((task) => task.status === s),
      })).filter((g) => g.tasks.length > 0);
    }
    if (groupBy === 'project') {
      const map = new Map<string, TaskGroup>();
      for (const task of sorted) {
        const g = map.get(task.project_id) ?? {
          key: task.project_id,
          label: task.project_name,
          tasks: [],
        };
        g.tasks.push(task);
        map.set(task.project_id, g);
      }
      return [...map.values()].sort((a, b) => a.label.localeCompare(b.label));
    }
    return DEADLINE_ORDER.map((bucket) => ({
      key: bucket,
      label: t(`tasks:groups.${bucket}`),
      danger: bucket === 'overdue',
      tasks: sorted.filter((task) => deadlineBucket(task) === bucket),
    })).filter((g) => g.tasks.length > 0);
  }, [tasks, groupBy, t]);

  const toggle = (key: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const selectedProjectMissing =
    projectId !== undefined && !projectOptions.some((o) => o.value === projectId);

  return (
    <Page>
      <PageHeader title={t('nav:myTasks')} description={t('tasks:description')} />

      <div
        role="group"
        aria-label={t('tasks:filters.label')}
        className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between"
      >
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
          <Select
            size="sm"
            className="sm:w-40"
            aria-label={t('common:status.label')}
            value={status ?? 'all'}
            onValueChange={(v) => setParam('status', v === 'all' ? undefined : v)}
            options={[
              { value: 'all', label: t('tasks:filters.allStatuses') },
              ...TASK_STATUSES.map((s) => ({ value: s, label: t(`common:status.${s}`) })),
            ]}
          />
          <Select
            size="sm"
            className="sm:w-40"
            aria-label={t('common:priority.label')}
            value={priority ?? 'all'}
            onValueChange={(v) => setParam('priority', v === 'all' ? undefined : v)}
            options={[
              { value: 'all', label: t('tasks:filters.allPriorities') },
              ...PRIORITIES.map((p: Priority) => ({
                value: p,
                label: t(`common:priority.${p}`),
              })),
            ]}
          />
          <Select
            size="sm"
            className="col-span-2 sm:w-52"
            aria-label={t('tasks:filters.project')}
            value={selectedProjectMissing ? 'all' : (projectId ?? 'all')}
            onValueChange={(v) => setParam('project', v === 'all' ? undefined : v)}
            options={[{ value: 'all', label: t('tasks:filters.allProjects') }, ...projectOptions]}
          />
          <div
            role="group"
            aria-label={t('tasks:filters.dueRange')}
            className="col-span-2 flex items-center gap-1.5"
          >
            <DatePicker
              className="h-8 min-w-0 flex-1 sm:w-38 sm:flex-none"
              aria-label={t('tasks:filters.dueFrom')}
              value={dueFrom ?? ''}
              max={dueTo}
              onChange={(v) => setParam('due_from', isDate(v))}
            />
            <span aria-hidden className="text-faint text-sm">
              -
            </span>
            <DatePicker
              className="h-8 min-w-0 flex-1 sm:w-38 sm:flex-none"
              aria-label={t('tasks:filters.dueTo')}
              value={dueTo ?? ''}
              min={dueFrom}
              onChange={(v) => setParam('due_to', isDate(v))}
            />
          </div>
          {filtered && (
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<FilterX />}
              onClick={resetFilters}
              className="col-span-2 justify-self-start"
            >
              {t('tasks:filters.reset')}
            </Button>
          )}
        </div>
        <div className="flex items-center gap-2">
          <span className="text-muted text-[13px] whitespace-nowrap max-sm:sr-only">
            {t('tasks:groupBy.label')}
          </span>
          <Segmented
            label={t('tasks:groupBy.label')}
            className="max-sm:w-full max-sm:[&>button]:flex-1 max-sm:[&>button]:justify-center"
            value={groupBy}
            onValueChange={(v) => setParam('group', v === 'status' ? undefined : v)}
            options={GROUP_BY.map((g) => ({ value: g, label: t(`tasks:groupBy.${g}`) }))}
          />
        </div>
      </div>

      {query.isError && !tasks ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : !tasks ? (
        <LoadingRegion className="flex flex-col gap-2">
          <Skeleton className="mb-1 h-4 w-32" />
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="border-line bg-surface rounded-xl border p-4">
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="mt-2.5 h-3 w-4/5" />
            </div>
          ))}
        </LoadingRegion>
      ) : tasks.length === 0 ? (
        <div className="border-line bg-surface rounded-xl border">
          {!filtered || (all.data && all.data.length === 0) ? (
            <EmptyState
              icon={<ListChecks />}
              title={t('tasks:empty.none.title')}
              description={t('tasks:empty.none.text')}
              action={
                <Button asChild variant="primary" leftIcon={<FolderKanban />}>
                  <Link to={routes.projects}>{t('tasks:empty.none.action')}</Link>
                </Button>
              }
            />
          ) : (
            <EmptyState
              icon={<SearchX />}
              title={
                status && !priority && !projectId
                  ? t(`tasks:empty.status.${status}`)
                  : t('tasks:empty.filtered.title')
              }
              description={t('tasks:empty.filtered.text')}
              action={
                <Button leftIcon={<FilterX />} onClick={resetFilters}>
                  {t('tasks:filters.reset')}
                </Button>
              }
            />
          )}
        </div>
      ) : (
        <div
          className={cn(
            'flex flex-col gap-5 transition-opacity duration-150',
            query.isPlaceholderData && 'opacity-60',
          )}
        >
          <div
            aria-hidden
            className={cn('text-muted -mb-3 hidden px-4 text-xs font-medium', ROW_GRID)}
          >
            <span>{t('tasks:columns.task')}</span>
            <span>{t('tasks:columns.project')}</span>
            <span>{t('common:priority.label')}</span>
            <span>{t('tasks:columns.deadline')}</span>
            <span>{t('common:status.label')}</span>
          </div>
          {groups.map((group) => {
            const open = !collapsed.has(group.key);
            const panelId = `tasks-group-${group.key}`;
            return (
              <section key={group.key}>
                <h2>
                  <button
                    type="button"
                    aria-expanded={open}
                    aria-controls={panelId}
                    onClick={() => toggle(group.key)}
                    className={cn(
                      'hover:bg-hover -ml-1.5 inline-flex min-h-8 max-w-full items-center gap-2 rounded-md px-1.5 text-sm font-semibold',
                      group.danger ? 'text-danger-ink' : 'text-ink',
                    )}
                  >
                    <ChevronDown
                      aria-hidden
                      className={cn(
                        'text-faint size-4 shrink-0 transition-transform duration-150',
                        !open && '-rotate-90',
                      )}
                    />
                    {group.status && <StatusDot status={group.status} />}
                    <span className="truncate">{group.label}</span>
                    <span className="tabular bg-subtle text-muted rounded-full px-1.5 py-px text-xs font-medium">
                      {group.tasks.length}
                    </span>
                  </button>
                </h2>
                {open && (
                  <ul
                    id={panelId}
                    aria-label={group.label}
                    className="md:border-line md:bg-surface mt-2 flex flex-col gap-2 md:gap-0 md:overflow-hidden md:rounded-xl md:border"
                  >
                    {group.tasks.map((task) => (
                      <TaskRow key={task.id} task={task} />
                    ))}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      )}
    </Page>
  );
}

function TaskRow({ task }: { task: Task }) {
  const { t } = useTranslation();
  const excerpt = task.description.replace(/\s+/g, ' ').trim();
  return (
    <li
      className={cn(
        'border-line bg-surface hover:bg-subtle relative rounded-xl border p-4 transition-colors duration-150',
        'md:rounded-none md:border-0 md:border-t md:bg-transparent md:px-4 md:py-3 md:first:border-t-0',
        ROW_GRID,
      )}
    >
      <div className="min-w-0 max-md:pr-32">
        <Link
          to={routes.task(task)}
          className={cn(
            'text-ink block text-sm font-medium after:absolute after:inset-0 max-md:break-words md:truncate',
            task.status === 'done' && 'text-muted line-through decoration-1',
          )}
        >
          {task.title}
        </Link>
        {excerpt && (
          <p className="text-muted mt-0.5 line-clamp-2 text-[13px] md:line-clamp-1">{excerpt}</p>
        )}
        {((task.labels?.length ?? 0) > 0 || (task.subtasks_total ?? 0) > 0) && (
          <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-1.5">
            {task.subtasks_total > 0 && (
              <span
                className={cn(
                  'tabular text-2xs inline-flex h-5 items-center gap-1 font-medium',
                  task.subtasks_done === task.subtasks_total ? 'text-success-ink' : 'text-muted',
                )}
                title={t('board:subtasks.progressLabel', {
                  done: task.subtasks_done,
                  total: task.subtasks_total,
                })}
              >
                <CheckSquare aria-hidden className="size-3" />
                <span className="sr-only">
                  {t('board:subtasks.progressLabel', {
                    done: task.subtasks_done,
                    total: task.subtasks_total,
                  })}
                </span>
                <span aria-hidden>
                  {task.subtasks_done}/{task.subtasks_total}
                </span>
              </span>
            )}
            {task.labels.slice(0, 4).map((l) => (
              <LabelChip key={l.id} label={l} size="sm" className="relative z-10" />
            ))}
            {task.labels.length > 4 && (
              <span className="text-muted text-2xs font-medium">+{task.labels.length - 4}</span>
            )}
          </div>
        )}
      </div>
      <div className="max-md:mt-3 max-md:flex max-md:flex-wrap max-md:items-center max-md:gap-x-3 max-md:gap-y-2 md:contents">
        <span className="text-muted inline-flex min-w-0 items-center gap-1.5 text-[13px]">
          <FolderKanban aria-hidden className="text-faint size-3.5 shrink-0 md:hidden" />
          <span className="truncate" title={task.project_name}>
            <span className="sr-only">{t('tasks:columns.project')}: </span>
            {task.project_name}
          </span>
        </span>
        <span>
          <PriorityBadge priority={task.priority} />
        </span>
        <span>
          <DeadlineLabel task={task} showEmpty />
        </span>
      </div>
      <div className="max-md:absolute max-md:top-3.5 max-md:right-3.5 md:justify-self-start">
        <TaskStatusMenu task={task} className="z-10" />
      </div>
    </li>
  );
}

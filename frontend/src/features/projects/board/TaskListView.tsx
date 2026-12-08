import { ArrowDown, ArrowUp, ChevronsUpDown, SearchX } from 'lucide-react';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { PRIORITIES, TASK_STATUSES, type Task } from '@/api/types';
import { Avatar } from '@/components/ui/Avatar';
import { PriorityBadge, StatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Select } from '@/components/ui/Select';
import { Table, type Column } from '@/components/ui/Table';
import { cn } from '@/lib/cn';
import { formatDay, useFormat } from '@/lib/format';
import { useIsDesktop } from '@/lib/hooks';
import { displayName } from '@/lib/user';
import { deadlineTone } from '../lib';
import { SORT_KEYS, type BoardFilterState, type SortDir, type SortKey } from './useBoardFilters';

const comparators: Record<SortKey, (a: Task, b: Task) => number> = {
  status: (a, b) =>
    TASK_STATUSES.indexOf(a.status) - TASK_STATUSES.indexOf(b.status) || a.position - b.position,
  title: (a, b) => a.title.localeCompare(b.title),
  priority: (a, b) => PRIORITIES.indexOf(b.priority) - PRIORITIES.indexOf(a.priority),
  assignee: (a, b) => displayName(a.assignee).localeCompare(displayName(b.assignee)),
  deadline: (a, b) => (a.deadline ?? '').localeCompare(b.deadline ?? ''),
};

function sortTasks(tasks: Task[], key: SortKey, dir: SortDir): Task[] {
  const sign = dir === 'desc' ? -1 : 1;
  // Tasks without the sorted value always go last, whatever the direction.
  const missing = (task: Task) =>
    (key === 'deadline' && !task.deadline) || (key === 'assignee' && !task.assignee);
  return [...tasks].sort(
    (a, b) =>
      Number(missing(a)) - Number(missing(b)) ||
      sign * comparators[key](a, b) ||
      comparators.status(a, b),
  );
}

export interface TaskListViewProps {
  tasks: Task[];
  state: BoardFilterState;
  onOpenTask: (task: Task) => void;
}

/** Sortable table of the same (filtered) tasks; cards on phones. */
export function TaskListView({ tasks, state, onOpenTask }: TaskListViewProps) {
  const { t } = useTranslation();
  useFormat();
  const { sort, dir, setSort } = state;
  const isDesktop = useIsDesktop();
  const rows = useMemo(() => sortTasks(tasks, sort, dir), [tasks, sort, dir]);

  const labels: Record<SortKey, string> = {
    status: t('common:status.label'),
    title: t('board:task.title'),
    priority: t('common:priority.label'),
    assignee: t('board:task.assignee'),
    deadline: t('board:task.deadline'),
  };

  const header = (key: SortKey) => {
    // Phone cards show plain labels; sorting lives in the select above the list.
    if (!isDesktop) return labels[key];
    const active = sort === key;
    const Icon = !active ? ChevronsUpDown : dir === 'asc' ? ArrowUp : ArrowDown;
    return (
      <button
        type="button"
        onClick={() => setSort(key)}
        aria-label={t(active && dir === 'asc' ? 'board:list.sortDesc' : 'board:list.sortAsc', {
          column: labels[key],
        })}
        className={cn(
          'hover:text-ink -mx-1.5 inline-flex h-7 items-center gap-1 rounded-md px-1.5',
          active && 'text-ink',
        )}
      >
        {labels[key]}
        <Icon aria-hidden className={cn('size-3.5', !active && 'opacity-50')} />
      </button>
    );
  };

  const columns: Column<Task>[] = [
    {
      key: 'title',
      header: header('title'),
      mobile: 'title',
      cell: (task) => <span className="line-clamp-2 font-medium break-words">{task.title}</span>,
    },
    {
      key: 'status',
      header: header('status'),
      className: 'w-40',
      cell: (task) => <StatusBadge status={task.status} />,
    },
    {
      key: 'priority',
      header: header('priority'),
      className: 'w-36',
      cell: (task) => <PriorityBadge priority={task.priority} />,
    },
    {
      key: 'assignee',
      header: header('assignee'),
      className: 'w-56',
      cell: (task) =>
        task.assignee ? (
          <span className="inline-flex max-w-full min-w-0 items-center gap-2">
            <Avatar user={task.assignee} size="sm" />
            <span className="truncate">{displayName(task.assignee)}</span>
          </span>
        ) : (
          <span className="text-faint">{t('common:unassigned')}</span>
        ),
    },
    {
      key: 'deadline',
      header: header('deadline'),
      className: 'w-36',
      cell: (task) => {
        if (!task.deadline) return <span className="text-faint">{t('common:noDeadline')}</span>;
        const tone = deadlineTone(task.deadline, task.status === 'done');
        return (
          <span
            className={cn(
              'tabular whitespace-nowrap',
              tone === 'overdue' && 'text-danger-ink font-medium',
              tone === 'soon' && 'text-warning-ink font-medium',
            )}
          >
            {formatDay(task.deadline)}
          </span>
        );
      },
    },
  ];
  const empty = (
    <EmptyState
      icon={<SearchX />}
      title={t('board:list.empty.title')}
      description={t('board:list.empty.text')}
      action={<Button onClick={state.clear}>{t('board:filters.clear')}</Button>}
    />
  );

  if (rows.length === 0) return empty;

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2 md:hidden">
        <Select<SortKey>
          className="min-w-0 flex-1 basis-40"
          value={sort}
          onValueChange={(key) => setSort(key, dir)}
          aria-label={t('board:list.sortBy')}
          options={SORT_KEYS.map((key) => ({
            value: key,
            label: t('board:list.sortByOption', { column: labels[key] }),
          }))}
        />
        <Button
          className="shrink-0"
          leftIcon={dir === 'asc' ? <ArrowUp /> : <ArrowDown />}
          onClick={() => setSort(sort, dir === 'asc' ? 'desc' : 'asc')}
        >
          {dir === 'asc' ? t('board:list.asc') : t('board:list.desc')}
        </Button>
      </div>
      <Table
        label={t('board:list.label')}
        columns={columns}
        rows={rows}
        rowKey={(task) => task.id}
        onRowClick={onOpenTask}
      />
    </>
  );
}

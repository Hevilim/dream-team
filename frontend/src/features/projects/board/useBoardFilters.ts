import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PRIORITIES, type Priority, type Task } from '@/api/types';
import { isOverdue } from '@/lib/format';
import { useDebouncedValue } from '@/lib/hooks';
import { UNASSIGNED } from '../lib';

export type BoardView = 'board' | 'list' | 'timeline';
const VIEWS: readonly BoardView[] = ['board', 'list', 'timeline'];
export const SORT_KEYS = ['status', 'title', 'priority', 'assignee', 'deadline', 'estimate'] as const;
export type SortKey = (typeof SORT_KEYS)[number];
export type SortDir = 'asc' | 'desc';

export interface BoardFilterValues {
  q: string;
  /** User ids, plus `UNASSIGNED`. */
  assignees: string[];
  priorities: Priority[];
  /** Label ids: a task matches when it has any of them. */
  labels: string[];
  mine: boolean;
  overdue: boolean;
}

const list = (value: string | null) => (value ? value.split(',').filter(Boolean) : []);

/**
 * Board / list filters, the view and the list sorting — all kept in the URL so a filtered board
 * can be shared and survives a reload. `?task=` (the open task) is left untouched.
 */
export function useBoardFilters() {
  const [params, setParams] = useSearchParams();

  // `setSearchParams(prev => …)` does not queue: two changes in the same frame would both start
  // from the rendered URL and the second would undo the first. Chain them through a ref instead.
  const latest = useRef(params);
  useEffect(() => {
    latest.current = params;
  }, [params]);

  const patch = useCallback(
    (changes: Record<string, string | null>) => {
      const next = new URLSearchParams(latest.current);
      for (const [key, value] of Object.entries(changes)) {
        if (value) next.set(key, value);
        else next.delete(key);
      }
      latest.current = next;
      setParams(next, { replace: true });
    },
    [setParams],
  );

  const urlQ = params.get('q') ?? '';
  // The text box is local state (instant typing); the URL follows after a short pause.
  const [text, setText] = useState(urlQ);
  const debounced = useDebouncedValue(text, 250);
  useEffect(() => {
    if (debounced.trim() !== urlQ) patch({ q: debounced.trim() || null });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- push only when typing settles
  }, [debounced]);

  const assigneeParam = params.get('assignee');
  const priorityParam = params.get('priority');
  const labelParam = params.get('label');
  const filters: BoardFilterValues = useMemo(
    () => ({
      q: debounced.trim(),
      assignees: list(assigneeParam),
      priorities: list(priorityParam).filter((p): p is Priority =>
        PRIORITIES.includes(p as Priority),
      ),
      labels: list(labelParam),
      mine: params.get('mine') === '1',
      overdue: params.get('overdue') === '1',
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- derived from primitives
    [debounced, assigneeParam, priorityParam, labelParam, params.get('mine'), params.get('overdue')],
  );

  const activeCount =
    Number(Boolean(filters.q)) +
    Number(filters.assignees.length > 0) +
    Number(filters.priorities.length > 0) +
    Number(filters.labels.length > 0) +
    Number(filters.mine) +
    Number(filters.overdue);

  const toggleIn = (key: 'assignee' | 'priority' | 'label', value: string) => {
    const current = list(latest.current.get(key));
    const next = current.includes(value) ? current.filter((v) => v !== value) : [...current, value];
    patch({ [key]: next.join(',') || null });
  };

  const viewParam = params.get('view') as BoardView | null;
  const view: BoardView = viewParam && VIEWS.includes(viewParam) ? viewParam : 'board';
  const sortParam = params.get('sort') as SortKey | null;
  const sort: SortKey = sortParam && SORT_KEYS.includes(sortParam) ? sortParam : 'status';
  const dir: SortDir = params.get('dir') === 'desc' ? 'desc' : 'asc';

  return {
    filters,
    activeCount,
    text,
    setText,
    toggleAssignee: (id: string) => toggleIn('assignee', id),
    togglePriority: (p: Priority) => toggleIn('priority', p),
    toggleLabel: (id: string) => toggleIn('label', id),
    toggleUnassigned: () => toggleIn('assignee', UNASSIGNED),
    toggleMine: () => patch({ mine: latest.current.get('mine') === '1' ? null : '1' }),
    toggleOverdue: () => patch({ overdue: latest.current.get('overdue') === '1' ? null : '1' }),
    clear: () => {
      setText('');
      patch({ q: null, assignee: null, priority: null, label: null, mine: null, overdue: null });
    },
    view,
    setView: (v: BoardView) => patch({ view: v === 'board' ? null : v }),
    sort,
    dir,
    setSort: (key: SortKey, direction?: SortDir) => {
      const nextDir = direction ?? (key === sort && dir === 'asc' ? 'desc' : 'asc');
      patch({ sort: key === 'status' ? null : key, dir: nextDir === 'desc' ? 'desc' : null });
    },
  };
}
export type BoardFilterState = ReturnType<typeof useBoardFilters>;

export function applyBoardFilters(
  tasks: Task[],
  f: BoardFilterValues,
  currentUserId: string | undefined,
): Task[] {
  const needle = f.q.toLocaleLowerCase();
  return tasks.filter((task) => {
    if (
      needle &&
      !task.title.toLocaleLowerCase().includes(needle) &&
      !task.description.toLocaleLowerCase().includes(needle)
    )
      return false;
    if (f.assignees.length && !f.assignees.includes(task.assignee?.id ?? UNASSIGNED)) return false;
    if (f.priorities.length && !f.priorities.includes(task.priority)) return false;
    if (f.labels.length && !(task.labels ?? []).some((l) => f.labels.includes(l.id))) return false;
    if (f.mine && task.assignee?.id !== currentUserId) return false;
    if (f.overdue && !(task.status !== 'done' && isOverdue(task.deadline))) return false;
    return true;
  });
}

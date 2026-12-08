import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { api } from './client';
import { qk } from './keys';
import {
  TASK_STATUSES,
  type ID,
  type MyTaskFilters,
  type ProjectTaskFilters,
  type Task,
  type TaskCreateInput,
  type TaskMoveInput,
  type TaskUpdateInput,
} from './types';
import type { TaskDetail } from './taskExtras';

export const tasksApi = {
  /** Ordered by status, position. */
  listForProject: (projectId: ID, filters: ProjectTaskFilters = {}) =>
    api.get<Task[]>(`/projects/${projectId}/tasks`, { query: filters }),
  create: (projectId: ID, input: TaskCreateInput) =>
    api.post<Task>(`/projects/${projectId}/tasks`, input),
  /** ≤ 50 tasks, single transaction. Used to save an AI plan. */
  bulkCreate: (projectId: ID, tasks: TaskCreateInput[]) =>
    api.post<Task[]>(`/projects/${projectId}/tasks/bulk`, { tasks }),
  /** Assigned to me, across projects. */
  mine: (filters: MyTaskFilters = {}) => api.get<Task[]>('/tasks/mine', { query: filters }),
  /** v2: the detail also carries `subtasks` and `attachments`. */
  get: (id: ID) => api.get<TaskDetail>(`/tasks/${id}`),
  /** A non-manager assignee may only send `status`. */
  update: (id: ID, input: TaskUpdateInput) => api.patch<Task>(`/tasks/${id}`, input),
  move: (id: ID, input: TaskMoveInput) => api.post<Task>(`/tasks/${id}/move`, input),
  remove: (id: ID) => api.delete(`/tasks/${id}`),
};

/* ------------------------------------------------------------------ */
/* Cache helpers — shared by mutations and the realtime layer          */
/* ------------------------------------------------------------------ */

const statusRank = (t: Task) => TASK_STATUSES.indexOf(t.status);
export const sortTasks = (tasks: Task[]): Task[] =>
  [...tasks].sort((a, b) => statusRank(a) - statusRank(b) || a.position - b.position);

function matchesProjectFilters(task: Task, f: ProjectTaskFilters): boolean {
  if (f.status && task.status !== f.status) return false;
  if (f.priority && task.priority !== f.priority) return false;
  if (f.assignee_id && task.assignee?.id !== f.assignee_id) return false;
  if (f.q) {
    const q = f.q.toLowerCase();
    if (!task.title.toLowerCase().includes(q) && !task.description.toLowerCase().includes(q))
      return false;
  }
  return true;
}

/** Insert or replace a task in every cached list it belongs to (+ the detail cache). */
export function upsertTaskInCache(qc: QueryClient, task: Task): void {
  // A list `Task` lacks the detail-only fields (subtasks, attachments): merge, never replace.
  mergeTaskDetail(qc, task);
  for (const [key, list] of qc.getQueriesData<Task[]>({
    queryKey: qk.projects.tasks(task.project_id),
  })) {
    if (!list) continue;
    const filters = (key[4] ?? {}) as ProjectTaskFilters;
    const without = list.filter((t) => t.id !== task.id);
    const next = matchesProjectFilters(task, filters) ? sortTasks([...without, task]) : without;
    qc.setQueryData(key, next);
  }
  // "My tasks" lists: replace in place; membership changes are handled by invalidation.
  qc.setQueriesData<Task[]>({ queryKey: qk.tasks.mine() }, (list) =>
    list?.map((t) => (t.id === task.id ? task : t)),
  );
}

/** Write a task into the detail cache, keeping detail-only fields (only when one is cached). */
export function mergeTaskDetail(qc: QueryClient, task: Task): void {
  qc.setQueryData<TaskDetail>(qk.tasks.detail(task.id), (prev) =>
    prev ? { ...prev, ...task } : prev,
  );
}

export function removeTaskFromCache(qc: QueryClient, projectId: ID, taskId: ID): void {
  qc.removeQueries({ queryKey: qk.tasks.detail(taskId) });
  const drop = (list: Task[] | undefined) => list?.filter((t) => t.id !== taskId);
  qc.setQueriesData<Task[]>({ queryKey: qk.projects.tasks(projectId) }, drop);
  qc.setQueriesData<Task[]>({ queryKey: qk.tasks.mine() }, drop);
}

/** Refetch everything derived from a project's tasks (progress numbers, dashboards, my tasks). */
export function invalidateTaskAggregates(qc: QueryClient, projectId: ID): void {
  void qc.invalidateQueries({ queryKey: qk.projects.dashboard(projectId) });
  void qc.invalidateQueries({ queryKey: qk.projects.info(projectId) });
  void qc.invalidateQueries({ queryKey: qk.projects.lists() });
  void qc.invalidateQueries({ queryKey: qk.tasks.mine() });
  void qc.invalidateQueries({ queryKey: qk.portfolio });
}

/* ---- queries ------------------------------------------------------ */
export function useProjectTasks(projectId: ID | undefined, filters: ProjectTaskFilters = {}) {
  return useQuery({
    queryKey: qk.projects.taskList(projectId ?? '', filters),
    queryFn: () => tasksApi.listForProject(projectId as ID, filters),
    enabled: Boolean(projectId),
    placeholderData: (prev) => prev,
  });
}

export function useMyTasks(filters: MyTaskFilters = {}) {
  return useQuery({
    queryKey: qk.tasks.mineList(filters),
    queryFn: () => tasksApi.mine(filters),
    placeholderData: (prev) => prev,
  });
}

export function useTask(id: ID | undefined) {
  return useQuery({
    queryKey: qk.tasks.detail(id ?? ''),
    queryFn: () => tasksApi.get(id as ID),
    enabled: Boolean(id),
  });
}

/* ---- mutations ---------------------------------------------------- */
export function useCreateTask(projectId: ID) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: TaskCreateInput) => tasksApi.create(projectId, input),
    onSuccess: (task) => {
      upsertTaskInCache(qc, task);
      invalidateTaskAggregates(qc, projectId);
    },
  });
}

export function useBulkCreateTasks(projectId: ID) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (tasks: TaskCreateInput[]) => tasksApi.bulkCreate(projectId, tasks),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qk.projects.tasks(projectId) });
      invalidateTaskAggregates(qc, projectId);
    },
  });
}

type Snapshot = [readonly unknown[], Task[] | undefined][];

function snapshotTaskLists(qc: QueryClient, projectId: ID): Snapshot {
  return [
    ...qc.getQueriesData<Task[]>({ queryKey: qk.projects.tasks(projectId) }),
    ...qc.getQueriesData<Task[]>({ queryKey: qk.tasks.mine() }),
  ];
}
function restore(qc: QueryClient, snapshot: Snapshot | undefined) {
  snapshot?.forEach(([key, data]) => qc.setQueryData(key, data));
}

/**
 * Optimistic task update (reference implementation of the optimistic pattern, see CONVENTIONS.md):
 * patch the cache in `onMutate`, roll back in `onError`, reconcile with the server in `onSuccess`.
 */
export function useUpdateTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: ID; projectId: ID; input: TaskUpdateInput }) =>
      tasksApi.update(id, input),
    onMutate: async ({ id, projectId, input }) => {
      await qc.cancelQueries({ queryKey: qk.projects.tasks(projectId) });
      const snapshot = snapshotTaskLists(qc, projectId);
      // Only fields that map 1:1 onto Task can be applied optimistically.
      const { assignee_id: _assignee, ...plain } = input;
      const patch = (list: Task[] | undefined) =>
        list?.map((t) => (t.id === id ? ({ ...t, ...plain } as Task) : t));
      qc.setQueriesData<Task[]>({ queryKey: qk.projects.tasks(projectId) }, patch);
      qc.setQueriesData<Task[]>({ queryKey: qk.tasks.mine() }, patch);
      return { snapshot };
    },
    onError: (_err, _vars, ctx) => restore(qc, ctx?.snapshot),
    onSuccess: (task) => {
      upsertTaskInCache(qc, task);
      invalidateTaskAggregates(qc, task.project_id);
    },
  });
}

/** Optimistic kanban move: reorders the cached board immediately. */
export function useMoveTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status, position }: { id: ID; projectId: ID } & TaskMoveInput) =>
      tasksApi.move(id, { status, position }),
    onMutate: async ({ id, projectId, status, position }) => {
      await qc.cancelQueries({ queryKey: qk.projects.tasks(projectId) });
      const snapshot = snapshotTaskLists(qc, projectId);
      qc.setQueriesData<Task[]>({ queryKey: qk.projects.tasks(projectId) }, (list) => {
        const moving = list?.find((t) => t.id === id);
        if (!list || !moving) return list;
        const rest = list.filter((t) => t.id !== id);
        const column = rest.filter((t) => t.status === status);
        column.splice(Math.max(0, Math.min(position, column.length)), 0, { ...moving, status });
        const renumbered = column.map((t, i) => ({ ...t, position: i }));
        return sortTasks([...rest.filter((t) => t.status !== status), ...renumbered]);
      });
      qc.setQueriesData<Task[]>({ queryKey: qk.tasks.mine() }, (list) =>
        list?.map((t) => (t.id === id ? { ...t, status } : t)),
      );
      return { snapshot };
    },
    onError: (_err, _vars, ctx) => restore(qc, ctx?.snapshot),
    onSuccess: (task) => {
      mergeTaskDetail(qc, task);
      invalidateTaskAggregates(qc, task.project_id);
    },
    // Other cards in the column were renumbered on the server: reconcile positions.
    onSettled: (_data, _err, { projectId }) =>
      qc.invalidateQueries({ queryKey: qk.projects.tasks(projectId) }),
  });
}

export function useDeleteTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id }: { id: ID; projectId: ID }) => tasksApi.remove(id),
    onSuccess: (_void, { id, projectId }) => {
      removeTaskFromCache(qc, projectId, id);
      invalidateTaskAggregates(qc, projectId);
    },
  });
}

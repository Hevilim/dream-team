/**
 * Contract v2, track A (rich tasks): labels, subtasks, comments, history and attachments.
 * Types, endpoint functions, TanStack Query hooks and the cache helpers the realtime layer uses.
 */
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { api, upload, type UploadOptions } from './client';
import { qk } from './keys';
import { invalidateTaskAggregates, upsertTaskInCache } from './tasks';
import type { FileItem, ID, ISODateTime, Label, Task, UserPublic } from './types';

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

export interface Subtask {
  id: ID;
  task_id: ID;
  title: string;
  is_done: boolean;
  /** 0-based. */
  position: number;
}

export interface TaskComment {
  id: ID;
  task_id: ID;
  author: UserPublic;
  /** Plain text, 1..4000. */
  body: string;
  mentions: UserPublic[];
  created_at: ISODateTime;
  edited_at: ISODateTime | null;
}

export type TaskEventType =
  | 'created'
  | 'status_changed'
  | 'assigned'
  | 'priority_changed'
  | 'deadline_changed'
  | 'start_date_changed'
  | 'estimate_changed'
  | 'title_changed'
  | 'description_changed'
  | 'label_added'
  | 'label_removed'
  | 'subtask_added'
  | 'subtask_done'
  | 'subtask_undone'
  | 'subtask_removed'
  | 'comment_added'
  | 'attachment_added'
  | 'attachment_removed';

export interface TaskEvent {
  id: ID;
  task_id: ID;
  actor: UserPublic | null;
  /** One of `TaskEventType`; unknown values may appear in newer servers. */
  type: string;
  /** `{from,to}`, `{label}`, `{title}`, `{filename}`, `{comment_id}` depending on `type`. */
  data: Record<string, unknown>;
  created_at: ISODateTime;
}

/** `GET /tasks/{id}`. */
export interface TaskDetail extends Task {
  subtasks: Subtask[];
  attachments: FileItem[];
}

export interface LabelInput {
  name: string;
  color: string;
}
export interface CommentInput {
  body: string;
  mention_ids?: ID[];
}

/** Limits from the contract (client-side checks for instant feedback). */
export const LABEL_NAME_MAX = 40;
export const MAX_TASK_LABELS = 10;
export const SUBTASK_TITLE_MAX = 200;
export const MAX_INITIAL_SUBTASKS = 30;
export const COMMENT_MAX = 4000;
export const MAX_MENTIONS = 20;

/* ------------------------------------------------------------------ */
/* Endpoints                                                           */
/* ------------------------------------------------------------------ */

export const taskExtrasApi = {
  labels: (projectId: ID) => api.get<Label[]>(`/projects/${projectId}/labels`),
  createLabel: (projectId: ID, input: LabelInput) =>
    api.post<Label>(`/projects/${projectId}/labels`, input),
  updateLabel: (id: ID, input: Partial<LabelInput>) => api.patch<Label>(`/labels/${id}`, input),
  deleteLabel: (id: ID) => api.delete(`/labels/${id}`),

  addSubtask: (taskId: ID, title: string) =>
    api.post<Subtask>(`/tasks/${taskId}/subtasks`, { title }),
  updateSubtask: (id: ID, input: Partial<Pick<Subtask, 'title' | 'is_done' | 'position'>>) =>
    api.patch<Subtask>(`/subtasks/${id}`, input),
  deleteSubtask: (id: ID) => api.delete(`/subtasks/${id}`),

  /** Oldest first. */
  comments: (taskId: ID) => api.get<TaskComment[]>(`/tasks/${taskId}/comments`),
  addComment: (taskId: ID, input: CommentInput) =>
    api.post<TaskComment>(`/tasks/${taskId}/comments`, input),
  editComment: (id: ID, body: string) => api.patch<TaskComment>(`/comments/${id}`, { body }),
  deleteComment: (id: ID) => api.delete(`/comments/${id}`),

  /** Newest first. */
  events: (taskId: ID, limit = 200) =>
    api.get<TaskEvent[]>(`/tasks/${taskId}/events`, { query: { limit } }),

  /** Same rules as project files; the file is also listed in the project's files. */
  uploadAttachment: (taskId: ID, file: File, opts?: UploadOptions) =>
    upload<FileItem>(`/tasks/${taskId}/attachments`, file, opts),
};

/* ------------------------------------------------------------------ */
/* Cache helpers                                                       */
/* ------------------------------------------------------------------ */

/** Patch the cached detail of a task (no-op when it is not cached). */
export function patchTaskDetail(
  qc: QueryClient,
  taskId: ID,
  fn: (detail: TaskDetail) => TaskDetail,
): void {
  qc.setQueryData<TaskDetail>(qk.tasks.detail(taskId), (prev) => (prev ? fn(prev) : prev));
}

/** Patch one task in every cached list (board lists, my tasks) and the detail. */
export function patchTaskEverywhere(
  qc: QueryClient,
  projectId: ID,
  taskId: ID,
  fn: (task: Task) => Task,
): void {
  const each = (list: Task[] | undefined) => list?.map((t) => (t.id === taskId ? fn(t) : t));
  qc.setQueriesData<Task[]>({ queryKey: qk.projects.tasks(projectId) }, each);
  qc.setQueriesData<Task[]>({ queryKey: qk.tasks.mine() }, each);
  patchTaskDetail(qc, taskId, (d) => ({ ...d, ...fn(d) }));
}

const subtaskCounts = (subtasks: Subtask[]) => ({
  subtasks_total: subtasks.length,
  subtasks_done: subtasks.filter((s) => s.is_done).length,
});

/** Replace the subtask list of a task and keep the counts on cards in step. */
function setSubtasks(qc: QueryClient, projectId: ID, taskId: ID, subtasks: Subtask[]): void {
  const sorted = [...subtasks]
    .sort((a, b) => a.position - b.position)
    .map((s, i) => ({ ...s, position: i }));
  patchTaskDetail(qc, taskId, (d) => ({ ...d, subtasks: sorted }));
  patchTaskEverywhere(qc, projectId, taskId, (t) => ({ ...t, ...subtaskCounts(sorted) }));
}

export function upsertCommentInCache(qc: QueryClient, comment: TaskComment): void {
  qc.setQueryData<TaskComment[]>(qk.tasks.comments(comment.task_id), (list) => {
    if (!list) return list;
    const at = list.findIndex((c) => c.id === comment.id);
    if (at === -1) return [...list, comment];
    const next = [...list];
    next[at] = comment;
    return next;
  });
}

export function removeCommentFromCache(qc: QueryClient, taskId: ID, commentId: ID): void {
  qc.setQueryData<TaskComment[]>(qk.tasks.comments(taskId), (list) =>
    list?.filter((c) => c.id !== commentId),
  );
}

/**
 * `task.updated` carries the list shape only: refetch what the open drawer shows beyond it
 * (subtasks, attachments, history). Only active queries refetch, so a closed drawer costs nothing.
 */
export function refreshTaskExtras(qc: QueryClient, taskId: ID): void {
  void qc.invalidateQueries({ queryKey: qk.tasks.detail(taskId), exact: true });
  void qc.invalidateQueries({ queryKey: qk.tasks.events(taskId) });
}

/* ------------------------------------------------------------------ */
/* Queries                                                             */
/* ------------------------------------------------------------------ */

export function useProjectLabels(projectId: ID | undefined) {
  return useQuery({
    queryKey: qk.projects.labels(projectId ?? ''),
    queryFn: () => taskExtrasApi.labels(projectId as ID),
    enabled: Boolean(projectId),
    staleTime: 60_000,
  });
}

export function useTaskComments(taskId: ID | undefined) {
  return useQuery({
    queryKey: qk.tasks.comments(taskId ?? ''),
    queryFn: () => taskExtrasApi.comments(taskId as ID),
    enabled: Boolean(taskId),
  });
}

export function useTaskEvents(taskId: ID | undefined) {
  return useQuery({
    queryKey: qk.tasks.events(taskId ?? ''),
    queryFn: () => taskExtrasApi.events(taskId as ID),
    enabled: Boolean(taskId),
  });
}

/* ------------------------------------------------------------------ */
/* Labels (manager)                                                    */
/* ------------------------------------------------------------------ */

const byName = (a: Label, b: Label) => a.name.localeCompare(b.name);

export function useCreateLabel(projectId: ID) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: LabelInput) => taskExtrasApi.createLabel(projectId, input),
    onSuccess: (label) =>
      qc.setQueryData<Label[]>(qk.projects.labels(projectId), (list) =>
        list ? [...list.filter((l) => l.id !== label.id), label].sort(byName) : list,
      ),
  });
}

/** Renaming / recolouring also updates the chips on every cached task right away. */
export function useUpdateLabel(projectId: ID) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...input }: { id: ID } & Partial<LabelInput>) =>
      taskExtrasApi.updateLabel(id, input),
    onSuccess: (label) => {
      qc.setQueryData<Label[]>(qk.projects.labels(projectId), (list) =>
        list?.map((l) => (l.id === label.id ? label : l)).sort(byName),
      );
      const swap = (task: Task) =>
        task.labels.some((l) => l.id === label.id)
          ? { ...task, labels: task.labels.map((l) => (l.id === label.id ? label : l)) }
          : task;
      qc.setQueriesData<Task[]>({ queryKey: qk.projects.tasks(projectId) }, (list) =>
        list?.map(swap),
      );
      qc.setQueriesData<TaskDetail>({ queryKey: ['tasks', 'detail'] }, (d) =>
        d && d.project_id === projectId ? (swap(d) as TaskDetail) : d,
      );
    },
  });
}

export function useDeleteLabel(projectId: ID) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: ID) => taskExtrasApi.deleteLabel(id),
    onSuccess: (_void, id) => {
      qc.setQueryData<Label[]>(qk.projects.labels(projectId), (list) =>
        list?.filter((l) => l.id !== id),
      );
      const drop = (task: Task) =>
        task.labels.some((l) => l.id === id)
          ? { ...task, labels: task.labels.filter((l) => l.id !== id) }
          : task;
      qc.setQueriesData<Task[]>({ queryKey: qk.projects.tasks(projectId) }, (list) =>
        list?.map(drop),
      );
      qc.setQueriesData<TaskDetail>({ queryKey: ['tasks', 'detail'] }, (d) =>
        d && d.project_id === projectId ? (drop(d) as TaskDetail) : d,
      );
    },
  });
}

/* ------------------------------------------------------------------ */
/* Subtasks (manager or assignee) — optimistic                         */
/* ------------------------------------------------------------------ */

type TaskRef = Pick<Task, 'id' | 'project_id'>;

function currentSubtasks(qc: QueryClient, taskId: ID): Subtask[] {
  return qc.getQueryData<TaskDetail>(qk.tasks.detail(taskId))?.subtasks ?? [];
}

let tempSeq = 0;

export function useAddSubtask(task: TaskRef) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (title: string) => taskExtrasApi.addSubtask(task.id, title),
    onMutate: async (title) => {
      await qc.cancelQueries({ queryKey: qk.tasks.detail(task.id), exact: true });
      const before = currentSubtasks(qc, task.id);
      const temp: Subtask = {
        id: `temp-${++tempSeq}`,
        task_id: task.id,
        title,
        is_done: false,
        position: before.length,
      };
      setSubtasks(qc, task.project_id, task.id, [...before, temp]);
      return { tempId: temp.id };
    },
    onError: (_err, _title, ctx) => {
      setSubtasks(
        qc,
        task.project_id,
        task.id,
        currentSubtasks(qc, task.id).filter((s) => s.id !== ctx?.tempId),
      );
    },
    onSuccess: (subtask, _title, ctx) => {
      const list = currentSubtasks(qc, task.id).filter((s) => s.id !== subtask.id);
      const at = list.findIndex((s) => s.id === ctx?.tempId);
      if (at === -1) list.push(subtask);
      else list[at] = { ...subtask, position: list[at]?.position ?? subtask.position };
      setSubtasks(qc, task.project_id, task.id, list);
    },
  });
}

export function useUpdateSubtask(task: TaskRef) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      ...input
    }: { id: ID } & Partial<Pick<Subtask, 'title' | 'is_done' | 'position'>>) =>
      taskExtrasApi.updateSubtask(id, input),
    onMutate: async ({ id, ...input }) => {
      await qc.cancelQueries({ queryKey: qk.tasks.detail(task.id), exact: true });
      const before = currentSubtasks(qc, task.id);
      let next = before.map((s) => (s.id === id ? { ...s, ...input } : s));
      if (input.position !== undefined) {
        const moving = before.find((s) => s.id === id);
        if (moving) {
          const rest = before.filter((s) => s.id !== id);
          rest.splice(Math.max(0, Math.min(input.position, rest.length)), 0, {
            ...moving,
            ...input,
          });
          next = rest.map((s, i) => ({ ...s, position: i }));
        }
      }
      setSubtasks(qc, task.project_id, task.id, next);
      return { before };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx) setSubtasks(qc, task.project_id, task.id, ctx.before);
    },
    // Reordering renumbers siblings on the server: take its order.
    onSettled: (_data, _err, vars) => {
      if (vars.position !== undefined)
        void qc.invalidateQueries({ queryKey: qk.tasks.detail(task.id), exact: true });
    },
  });
}

export function useDeleteSubtask(task: TaskRef) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: ID) => taskExtrasApi.deleteSubtask(id),
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: qk.tasks.detail(task.id), exact: true });
      const before = currentSubtasks(qc, task.id);
      setSubtasks(
        qc,
        task.project_id,
        task.id,
        before.filter((s) => s.id !== id),
      );
      return { before };
    },
    onError: (_err, _id, ctx) => {
      if (ctx) setSubtasks(qc, task.project_id, task.id, ctx.before);
    },
  });
}

/* ------------------------------------------------------------------ */
/* Comments (any member; edit: author; delete: author or manager)      */
/* ------------------------------------------------------------------ */

export function useAddComment(task: TaskRef) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CommentInput) => taskExtrasApi.addComment(task.id, input),
    // Counts on cards follow from the `task.updated` event the server sends right after.
    onSuccess: (comment) => upsertCommentInCache(qc, comment),
  });
}

export function useEditComment(task: TaskRef) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: ID; body: string }) => taskExtrasApi.editComment(id, body),
    onMutate: async ({ id, body }) => {
      await qc.cancelQueries({ queryKey: qk.tasks.comments(task.id) });
      const before = qc.getQueryData<TaskComment[]>(qk.tasks.comments(task.id));
      qc.setQueryData<TaskComment[]>(qk.tasks.comments(task.id), (list) =>
        list?.map((c) =>
          c.id === id ? { ...c, body, edited_at: c.edited_at ?? new Date().toISOString() } : c,
        ),
      );
      return { before };
    },
    onError: (_err, _vars, ctx) => qc.setQueryData(qk.tasks.comments(task.id), ctx?.before),
    onSuccess: (comment) => upsertCommentInCache(qc, comment),
  });
}

export function useDeleteComment(task: TaskRef) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: ID) => taskExtrasApi.deleteComment(id),
    onSuccess: (_void, id) => removeCommentFromCache(qc, task.id, id),
  });
}

/* ------------------------------------------------------------------ */
/* Attachments                                                         */
/* ------------------------------------------------------------------ */

/** Upload one attachment with progress; it lands in the drawer and in the project's files. */
export function useUploadAttachment(task: TaskRef) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ file, ...opts }: { file: File } & UploadOptions) =>
      taskExtrasApi.uploadAttachment(task.id, file, opts),
    onSuccess: (item) => {
      addAttachmentToCache(qc, task, item);
    },
  });
}

export function addAttachmentToCache(qc: QueryClient, task: TaskRef, item: FileItem): void {
  // `attachments_count` on cards follows from the server's `task.updated`.
  patchTaskDetail(qc, task.id, (d) =>
    d.attachments.some((f) => f.id === item.id)
      ? d
      : { ...d, attachments: [item, ...d.attachments] },
  );
  qc.setQueryData<FileItem[]>(qk.projects.files(task.project_id), (list) =>
    list ? [item, ...list.filter((f) => f.id !== item.id)] : list,
  );
}

/** Attachments are removed with `DELETE /files/{id}`. */
export function useDeleteAttachment(task: TaskRef) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (fileId: ID) => api.delete(`/files/${fileId}`),
    onSuccess: (_void, fileId) => {
      patchTaskDetail(qc, task.id, (d) => ({
        ...d,
        attachments: d.attachments.filter((f) => f.id !== fileId),
      }));
      qc.setQueryData<FileItem[]>(qk.projects.files(task.project_id), (list) =>
        list?.filter((f) => f.id !== fileId),
      );
    },
  });
}

/* ------------------------------------------------------------------ */
/* Task fields added in v2 (labels / dates / estimate) go through      */
/* `useUpdateTask` / `useSaveTask`; this helper keeps label chips      */
/* instant, since `label_ids` does not map 1:1 onto `Task.labels`.     */
/* ------------------------------------------------------------------ */

export function applyLabelsOptimistically(qc: QueryClient, task: TaskRef, labels: Label[]): void {
  patchTaskEverywhere(qc, task.project_id, task.id, (t) => ({ ...t, labels }));
}

/** After a create with labels / subtasks, the server's answer is authoritative. */
export function storeCreatedTask(qc: QueryClient, task: Task): void {
  upsertTaskInCache(qc, task);
  invalidateTaskAggregates(qc, task.project_id);
}

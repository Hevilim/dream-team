import { useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { toastError } from '@/api/errors';
import { qk } from '@/api/keys';
import { useUpdateTask } from '@/api/tasks';
import type { Task, TaskUpdateInput, UserPublic } from '@/api/types';

export interface SaveTaskOptions {
  /** The person behind `input.assignee_id`, so the change can be shown before the server answers. */
  assignee?: UserPublic | null;
  onSuccess?: (task: Task) => void;
}

/**
 * `useUpdateTask` + what it cannot know: it patches the task *lists* optimistically, this also
 * patches the detail cache (the drawer reads it) and the assignee, and toasts failures.
 */
export function useSaveTask() {
  const qc = useQueryClient();
  const update = useUpdateTask();
  const { mutate } = update;

  const save = useCallback(
    (task: Task, input: TaskUpdateInput, options: SaveTaskOptions = {}) => {
      const key = qk.tasks.detail(task.id);
      const previous = qc.getQueryData<Task>(key);
      const { assignee_id, ...plain } = input;
      const optimistic: Task = { ...(previous ?? task), ...plain } as Task;
      if (assignee_id !== undefined) optimistic.assignee = options.assignee ?? null;
      if (plain.status && plain.status !== task.status) {
        optimistic.completed_at = plain.status === 'done' ? new Date().toISOString() : null;
      }
      // Only patch a cached detail: a list task lacks the detail-only fields (subtasks…).
      if (previous) qc.setQueryData(key, optimistic);
      if (assignee_id !== undefined) {
        qc.setQueriesData<Task[]>({ queryKey: qk.projects.tasks(task.project_id) }, (list) =>
          list?.map((t) => (t.id === task.id ? { ...t, assignee: optimistic.assignee } : t)),
        );
      }
      mutate(
        { id: task.id, projectId: task.project_id, input },
        {
          onSuccess: options.onSuccess,
          onError: (err) => {
            if (previous) qc.setQueryData(key, previous);
            void qc.invalidateQueries({ queryKey: qk.projects.tasks(task.project_id) });
            void qc.invalidateQueries({ queryKey: key });
            toastError(err);
          },
        },
      );
    },
    [mutate, qc],
  );

  return { save, isPending: update.isPending };
}

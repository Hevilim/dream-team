import { useInfiniteQuery, useQuery, type InfiniteData, type QueryClient } from '@tanstack/react-query';
import { api } from './client';
import { qk } from './keys';
import type { ID, ISODateTime, UserPublic } from './types';

/* ------------------------------------------------------------------ */
/* Types (contract v2 D5)                                              */
/* ------------------------------------------------------------------ */

/** Known `type` values with their `data`; unknown types are rendered generically. */
export interface ActivityDataMap {
  project_created: { project_name: string; template_key?: string | null };
  member_joined: { user: UserPublic };
  member_left: { user: UserPublic };
  task_created: { task_id: ID; task_title: string };
  task_assigned: { task_id: ID; task_title: string; assignee: UserPublic | null };
  task_done: { task_id: ID; task_title: string };
  task_deleted: { task_title: string };
  comment_added: { task_id: ID; task_title: string };
  file_uploaded: { file_id: ID; filename: string };
  note_created: { note_id: ID; title: string };
  note_updated: { note_id: ID; title: string };
  poll_created: { poll_id: ID; question: string };
  meeting_created: { meeting_id: ID; title: string };
  meeting_scheduled: { meeting_id: ID; title: string; starts_at: ISODateTime };
}
export type ActivityType = keyof ActivityDataMap;

export interface ActivityEvent {
  id: ID;
  actor: UserPublic | null;
  type: ActivityType | (string & {});
  data: Record<string, unknown>;
  created_at: ISODateTime;
}

export interface ActivityProjectRef {
  id: ID;
  name: string;
  color: string;
}

/** `GET /activity` items also name the project. */
export interface MyActivityEvent extends ActivityEvent {
  project: ActivityProjectRef;
}

/* ------------------------------------------------------------------ */
/* Endpoints + keys                                                    */
/* ------------------------------------------------------------------ */

export const activityApi = {
  /** Newest first; `before` is an event id. `limit` 1..100. */
  project: (projectId: ID, params: { before?: ID; limit?: number } = {}) =>
    api.get<ActivityEvent[]>(`/projects/${projectId}/activity`, { query: params }),
  mine: (limit = 30) => api.get<MyActivityEvent[]>('/activity', { query: { limit } }),
};

export const activityKeys = {
  project: (projectId: ID) => [...qk.projects.detail(projectId), 'activity'] as const,
  projectPreview: (projectId: ID, limit: number) =>
    [...qk.projects.detail(projectId), 'activity', 'preview', limit] as const,
  projectAll: (projectId: ID) => [...qk.projects.detail(projectId), 'activity', 'all'] as const,
  mine: ['activity', 'mine'] as const,
};

/* ------------------------------------------------------------------ */
/* Hooks                                                               */
/* ------------------------------------------------------------------ */

/** The latest few events (Overview card). */
export function useProjectActivity(projectId: ID | undefined, limit = 8) {
  return useQuery({
    queryKey: activityKeys.projectPreview(projectId ?? '', limit),
    queryFn: () => activityApi.project(projectId as ID, { limit }),
    enabled: Boolean(projectId),
  });
}

const PAGE = 30;

/** Full history with "load more" (`?before=` paging). */
export function useProjectActivityPages(projectId: ID | undefined, enabled = true) {
  return useInfiniteQuery({
    queryKey: activityKeys.projectAll(projectId ?? ''),
    queryFn: ({ pageParam }) =>
      activityApi.project(projectId as ID, { before: pageParam, limit: PAGE }),
    initialPageParam: undefined as ID | undefined,
    getNextPageParam: (last) => (last.length < PAGE ? undefined : last[last.length - 1]?.id),
    enabled: Boolean(projectId) && enabled,
  });
}

export const flattenActivity = (data: InfiniteData<ActivityEvent[]> | undefined): ActivityEvent[] =>
  data?.pages.flat() ?? [];

/** Across all my projects (home dashboard). */
export function useMyActivity(limit = 12) {
  return useQuery({
    queryKey: [...activityKeys.mine, limit],
    queryFn: () => activityApi.mine(limit),
  });
}

/* ------------------------------------------------------------------ */
/* Realtime                                                            */
/* ------------------------------------------------------------------ */

type AnyOn = (type: never, handler: (data: { project_id: ID }) => void) => () => void;

/** Events that write to the feed. The feed has no event of its own, so these refresh it. */
export const ACTIVITY_SOURCE_EVENTS = [
  'task.created',
  'task.updated',
  'task.deleted',
  'file.created',
  'note.updated',
  'note.deleted',
  'meeting.updated',
  'meeting.deleted',
  'poll.updated',
  'message.new',
] as const;

let pending: ReturnType<typeof setTimeout> | null = null;
const dirty = new Set<ID>();

/** Debounced: a burst of task moves refetches each feed once. */
export function bindActivityRealtime(qc: QueryClient, on: AnyOn): Array<() => void> {
  const flush = () => {
    pending = null;
    for (const projectId of dirty) {
      void qc.invalidateQueries({ queryKey: activityKeys.project(projectId) });
    }
    dirty.clear();
    void qc.invalidateQueries({ queryKey: activityKeys.mine });
  };
  return ACTIVITY_SOURCE_EVENTS.map((type) =>
    on(type as never, ({ project_id }) => {
      if (!project_id) return;
      dirty.add(project_id);
      if (!pending) pending = setTimeout(flush, 800);
    }),
  );
}

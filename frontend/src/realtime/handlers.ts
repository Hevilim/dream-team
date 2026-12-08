import type { QueryClient } from '@tanstack/react-query';
import { addAnnouncementToCache, removeAnnouncementFromCache } from '@/api/announcements';
import { qk } from '@/api/keys';
import {
  appendMessageToCache,
  countIncomingMessage,
  removeMessageFromCache,
  setChatViewer,
  upsertMessageInCache,
} from '@/api/messages';
import { writePollToCache } from '@/api/polls';
import {
  patchTaskDetail,
  refreshTaskExtras,
  removeCommentFromCache,
  upsertCommentInCache,
  type TaskDetail,
} from '@/api/taskExtras';
import { addNotificationToCache, bindNotificationReadSync } from '@/api/notifications';
import { invalidateTaskAggregates, removeTaskFromCache, upsertTaskInCache } from '@/api/tasks';
import type { FileItem, Project } from '@/api/types';
import { bindActivityRealtime } from '@/api/activity';
import { bindMeetingsRealtime } from '@/api/meetings';
import { bindNotesRealtime } from '@/api/notes';
import { useAuthStore } from '@/stores/auth';
import { usePresenceStore } from './presence';
import { realtime } from './socket';

/**
 * Wires contract WebSocket events into the TanStack Query cache, so screens that use the
 * hooks from `@/api` update live without any extra code. Returns a cleanup function.
 */
export function bindRealtimeToCache(qc: QueryClient): () => void {
  const offs = [
    bindNotificationReadSync(qc),

    realtime.on('message.new', ({ message }) => {
      setChatViewer(useAuthStore.getState().user?.id ?? null);
      appendMessageToCache(qc, message);
      countIncomingMessage(qc, message);
    }),

    // v2 chat: edits, reactions, pins and poll votes.
    realtime.on('message.updated', ({ message }) => {
      setChatViewer(useAuthStore.getState().user?.id ?? null);
      upsertMessageInCache(qc, message);
    }),
    realtime.on('poll.updated', ({ poll }) =>
      writePollToCache(qc, poll, useAuthStore.getState().user?.id ?? null),
    ),

    realtime.on('message.deleted', ({ project_id, message_id }) =>
      removeMessageFromCache(qc, project_id, message_id),
    ),

    realtime.on('task.created', ({ project_id, task }) => {
      upsertTaskInCache(qc, task);
      invalidateTaskAggregates(qc, project_id);
    }),

    realtime.on('task.updated', ({ project_id, task }) => {
      upsertTaskInCache(qc, task);
      invalidateTaskAggregates(qc, project_id);
    }),

    realtime.on('task.deleted', ({ project_id, task_id }) => {
      removeTaskFromCache(qc, project_id, task_id);
      invalidateTaskAggregates(qc, project_id);
    }),

    /* v2 rich tasks (track A): detail extras, comments, attachments, calendar */
    realtime.on('task.updated', ({ task }) => {
      refreshTaskExtras(qc, task.id);
      void qc.invalidateQueries({ queryKey: qk.calendar.all });
    }),
    realtime.on('task.created', () => void qc.invalidateQueries({ queryKey: qk.calendar.all })),
    realtime.on('task.deleted', () => void qc.invalidateQueries({ queryKey: qk.calendar.all })),
    realtime.on('comment.created', ({ comment }) => upsertCommentInCache(qc, comment)),
    realtime.on('comment.updated', ({ comment }) => upsertCommentInCache(qc, comment)),
    realtime.on('comment.deleted', ({ task_id, comment_id }) =>
      removeCommentFromCache(qc, task_id, comment_id),
    ),
    realtime.on('file.created', ({ file }) => {
      if (!file.task_id) return;
      patchTaskDetail(qc, file.task_id, (d) =>
        d.attachments.some((f) => f.id === file.id)
          ? d
          : { ...d, attachments: [file, ...d.attachments] },
      );
    }),
    realtime.on('file.deleted', ({ file_id }) => {
      qc.setQueriesData<TaskDetail>({ queryKey: ['tasks', 'detail'] }, (d) =>
        d?.attachments?.some((f) => f.id === file_id)
          ? { ...d, attachments: d.attachments.filter((f) => f.id !== file_id) }
          : d,
      );
    }),

    realtime.on('file.created', ({ project_id, file }) => {
      qc.setQueryData<FileItem[]>(qk.projects.files(project_id), (list) =>
        list ? [file, ...list.filter((f) => f.id !== file.id)] : list,
      );
    }),

    realtime.on('file.deleted', ({ project_id, file_id }) => {
      qc.setQueryData<FileItem[]>(qk.projects.files(project_id), (list) =>
        list?.filter((f) => f.id !== file_id),
      );
    }),

    // Members / teams / details changed → refetch project data (but not the chat history).
    realtime.on('project.updated', ({ project_id }) => {
      void qc.invalidateQueries({
        queryKey: qk.projects.detail(project_id),
        predicate: (q) => q.queryKey[3] !== 'messages',
      });
      void qc.invalidateQueries({ queryKey: qk.projects.lists() });
      void qc.invalidateQueries({ queryKey: qk.tasks.mine() });
      void qc.invalidateQueries({ queryKey: qk.portfolio });
    }),

    realtime.on('project.deleted', ({ project_id }) => {
      qc.removeQueries({ queryKey: qk.projects.detail(project_id) });
      qc.setQueriesData<Project[]>({ queryKey: qk.projects.lists() }, (list) =>
        list?.filter((p) => p.id !== project_id),
      );
      void qc.invalidateQueries({ queryKey: qk.tasks.mine() });
      void qc.invalidateQueries({ queryKey: qk.portfolio });
    }),

    realtime.on('notification.new', ({ notification }) => {
      addNotificationToCache(qc, notification);
      // Notifications imply membership changes that lists should reflect.
      switch (notification.type) {
        case 'team_invitation':
          void qc.invalidateQueries({ queryKey: qk.invitations.mine });
          break;
        case 'invitation_accepted':
        case 'invitation_rejected':
          void qc.invalidateQueries({ queryKey: qk.teams.all });
          break;
        case 'team_removed':
          void qc.invalidateQueries({ queryKey: qk.teams.all });
          void qc.invalidateQueries({ queryKey: qk.projects.all });
          break;
        case 'project_added':
          void qc.invalidateQueries({ queryKey: qk.projects.lists() });
          break;
        case 'task_assigned':
          void qc.invalidateQueries({ queryKey: qk.tasks.mine() });
          break;
        default:
          break;
      }
    }),

    realtime.on('presence', ({ project_id, online_user_ids }) =>
      usePresenceStore.getState().set(project_id, online_user_ids),
    ),

    // v2 collaboration: notes, meetings, activity feed (live without a refresh).
    ...bindNotesRealtime(qc, realtime.on.bind(realtime)),
    ...bindMeetingsRealtime(qc, realtime.on.bind(realtime)),
    ...bindActivityRealtime(qc, realtime.on.bind(realtime)),

    // v2 platform: announcements banner, achievements.
    realtime.on('announcement.new', ({ announcement }) =>
      addAnnouncementToCache(qc, announcement),
    ),
    realtime.on('announcement.deleted', ({ id }) => removeAnnouncementFromCache(qc, id)),
    realtime.on('notification.new', ({ notification }) => {
      if (notification.type !== 'achievement_unlocked') return;
      void qc.invalidateQueries({ queryKey: qk.platform.achievements });
      void qc.invalidateQueries({ queryKey: qk.platform.stats });
    }),

    // Events were missed while the socket was down: refetch what is on screen.
    realtime.onStatus((status, { reconnected }) => {
      if (status === 'open' && reconnected) void qc.invalidateQueries({ type: 'active' });
    }),
  ];

  return () => offs.forEach((off) => off());
}

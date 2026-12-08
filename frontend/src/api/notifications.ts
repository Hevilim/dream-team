import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { api } from './client';
import { qk } from './keys';
import type { ID, Notification } from './types';

export interface NotificationListParams {
  unread_only?: boolean;
  limit?: number;
}

export const notificationsApi = {
  /** Newest first. */
  list: (params: NotificationListParams = {}) =>
    api.get<Notification[]>('/notifications', { query: params }),
  unreadCount: () => api.get<{ count: number }>('/notifications/unread-count'),
  markRead: (id: ID) => api.post<void>(`/notifications/${id}/read`),
  markAllRead: () => api.post<void>('/notifications/read-all'),
};

/**
 * Reading notifications is not pushed over the socket, so other tabs of the same browser are
 * told through a BroadcastChannel and refetch (badge + list stay in sync between tabs).
 */
const READ_CHANNEL = 'dt.notifications.read';
const readChannel =
  typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(READ_CHANNEL);

function announceRead(): void {
  try {
    readChannel?.postMessage('read');
  } catch {
    /* channel closed — the 60 s poll still catches up */
  }
}

/** Refetch notifications when another tab marks them as read. Returns a cleanup function. */
export function bindNotificationReadSync(qc: QueryClient): () => void {
  if (!readChannel) return () => undefined;
  const onMessage = () => void qc.invalidateQueries({ queryKey: qk.notifications.all });
  readChannel.addEventListener('message', onMessage);
  return () => readChannel.removeEventListener('message', onMessage);
}

/** Prepend a pushed notification and bump the unread badge (used by the realtime layer). */
export function addNotificationToCache(qc: QueryClient, notification: Notification): void {
  let isNew = true;
  qc.setQueriesData<Notification[]>({ queryKey: qk.notifications.lists() }, (list) => {
    if (!list) return list;
    if (list.some((n) => n.id === notification.id)) {
      isNew = false;
      return list;
    }
    return [notification, ...list];
  });
  if (isNew && !notification.read_at) {
    qc.setQueryData<{ count: number }>(qk.notifications.unreadCount, (prev) => ({
      count: (prev?.count ?? 0) + 1,
    }));
  }
}

export function useNotifications(
  params: NotificationListParams = {},
  options: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: qk.notifications.list(params),
    queryFn: () => notificationsApi.list(params),
    enabled: options.enabled ?? true,
  });
}

export function useUnreadCount() {
  return useQuery({
    queryKey: qk.notifications.unreadCount,
    queryFn: notificationsApi.unreadCount,
    select: (d) => d.count,
    // Safety net in case the socket is down; live updates come from `notification.new`.
    refetchInterval: 60_000,
  });
}

export function useMarkNotificationRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: notificationsApi.markRead,
    onMutate: (id) => {
      const now = new Date().toISOString();
      let wasUnread = false;
      qc.setQueriesData<Notification[]>({ queryKey: qk.notifications.lists() }, (list) =>
        list?.map((n) => {
          if (n.id !== id || n.read_at) return n;
          wasUnread = true;
          return { ...n, read_at: now };
        }),
      );
      if (wasUnread) {
        qc.setQueryData<{ count: number }>(qk.notifications.unreadCount, (prev) => ({
          count: Math.max(0, (prev?.count ?? 1) - 1),
        }));
      }
    },
    onSuccess: announceRead,
    onError: () => qc.invalidateQueries({ queryKey: qk.notifications.all }),
  });
}

export function useMarkAllNotificationsRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: notificationsApi.markAllRead,
    onMutate: () => {
      const now = new Date().toISOString();
      qc.setQueriesData<Notification[]>({ queryKey: qk.notifications.lists() }, (list) =>
        list?.map((n) => (n.read_at ? n : { ...n, read_at: now })),
      );
      qc.setQueryData(qk.notifications.unreadCount, { count: 0 });
    },
    onSuccess: announceRead,
    onError: () => qc.invalidateQueries({ queryKey: qk.notifications.all }),
  });
}

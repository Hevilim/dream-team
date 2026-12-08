import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toastError } from './errors';
import { api, request } from './client';
import { qk } from './keys';

/* Web push and notification preferences (contract v2 E2). */

export interface PushSubscriptionInput {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export interface NotificationChannels {
  in_app: boolean;
  push: boolean;
}
/** Every notification type the server knows → its channels. `GET` always lists every type. */
export type NotificationPreferences = Record<string, NotificationChannels>;

export const pushApi = {
  /** VAPID application server key (base64url). */
  publicKey: () => api.get<{ key: string }>('/push/public-key'),
  /** 201 for a new endpoint, 204 when it was already registered. */
  subscribe: (input: PushSubscriptionInput) =>
    api.post<{ id: string; endpoint: string; created_at: string } | undefined>(
      '/push/subscriptions',
      input,
    ),
  unsubscribe: (endpoint: string) =>
    request<void>('/push/subscriptions', { method: 'DELETE', body: { endpoint } }),
  preferences: () => api.get<NotificationPreferences>('/users/me/notification-preferences'),
  /** Merges a partial map; answers with the full map. */
  updatePreferences: (patch: Partial<NotificationPreferences>) =>
    request<NotificationPreferences>('/users/me/notification-preferences', {
      method: 'PUT',
      body: patch,
    }),
};

export function usePushPublicKey(enabled = true) {
  return useQuery({
    queryKey: qk.platform.pushKey,
    queryFn: pushApi.publicKey,
    staleTime: Infinity,
    enabled,
  });
}

export function useNotificationPreferences() {
  return useQuery({ queryKey: qk.platform.notificationPrefs, queryFn: pushApi.preferences });
}

/** Optimistic: the switch moves at once and snaps back with a toast if the server says no. */
export function useUpdateNotificationPreferences() {
  const qc = useQueryClient();
  const key = qk.platform.notificationPrefs;
  return useMutation({
    mutationFn: pushApi.updatePreferences,
    onMutate: async (patch) => {
      await qc.cancelQueries({ queryKey: key });
      const snapshot = qc.getQueryData<NotificationPreferences>(key);
      if (snapshot) {
        const next = { ...snapshot };
        for (const [type, channels] of Object.entries(patch)) {
          if (channels) next[type] = { ...next[type], ...channels } as NotificationChannels;
        }
        qc.setQueryData(key, next);
      }
      return { snapshot };
    },
    onError: (err, _patch, ctx) => {
      if (ctx?.snapshot) qc.setQueryData(key, ctx.snapshot);
      toastError(err);
    },
    onSuccess: (data) => qc.setQueryData(key, data),
  });
}

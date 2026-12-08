import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { RealtimeEventMap, RealtimeEventType } from '@/api/types';
import { useAuthStore } from '@/stores/auth';
import { bindRealtimeToCache } from './handlers';
import { usePresenceStore } from './presence';
import { realtime, type ConnectionStatus } from './socket';

/**
 * Mount once inside the authenticated shell: connects while a session exists,
 * disconnects on logout and keeps the query cache in sync with server events.
 */
export function useRealtimeConnection(): void {
  const qc = useQueryClient();
  const authed = useAuthStore((s) => Boolean(s.accessToken));

  useEffect(() => bindRealtimeToCache(qc), [qc]);

  useEffect(() => {
    if (!authed) return;
    realtime.connect();
    return () => {
      realtime.disconnect();
      usePresenceStore.getState().reset();
    };
  }, [authed]);
}

/**
 * Subscribe a component to a server event (the cache is already updated for you —
 * use this for side effects such as scrolling the chat or showing a toast).
 *
 *   useRealtimeEvent('message.new', ({ project_id, message }) => { … });
 */
export function useRealtimeEvent<K extends RealtimeEventType>(
  type: K,
  handler: (data: RealtimeEventMap[K]) => void,
  enabled = true,
): void {
  const ref = useRef(handler);
  useEffect(() => {
    ref.current = handler;
  });
  useEffect(() => {
    if (!enabled) return;
    return realtime.on(type, (data) => ref.current(data));
  }, [type, enabled]);
}

/** Live connection status, e.g. for a "Reconnecting…" hint in the chat. */
export function useRealtimeStatus(): ConnectionStatus {
  return useSyncExternalStore(
    (onChange) => realtime.onStatus(onChange),
    () => realtime.getStatus(),
    () => 'idle',
  );
}

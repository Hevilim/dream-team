import { refreshSession } from '@/api/client';
import type { RealtimeEvent, RealtimeEventMap, RealtimeEventType } from '@/api/types';
import { WS_URL } from '@/lib/env';
import { useAuthStore } from '@/stores/auth';

export type ConnectionStatus = 'idle' | 'connecting' | 'open' | 'reconnecting';

type Handler<K extends RealtimeEventType> = (data: RealtimeEventMap[K]) => void;
type AnyHandler = (event: RealtimeEvent) => void;
type StatusHandler = (status: ConnectionStatus, info: { reconnected: boolean }) => void;

const CLOSE_AUTH = 4401;
const HEARTBEAT_MS = 25_000;
/** No frame at all for this long → assume the connection is dead and reconnect. */
const STALE_MS = 65_000;
const BACKOFF_MIN_MS = 1_000;
const BACKOFF_MAX_MS = 30_000;

/**
 * One WebSocket per tab (contract §4). Handles heartbeat, reconnect with exponential
 * backoff + jitter, and re-authentication when the server closes with 4401.
 * Use the singleton `realtime` — features subscribe through `useRealtimeEvent`.
 */
class RealtimeClient {
  private ws: WebSocket | null = null;
  private wanted = false;
  private attempts = 0;
  private everOpened = false;
  private reconnectTimer: number | undefined;
  private heartbeatTimer: number | undefined;
  private lastSeen = 0;
  private tokenUsed: string | null = null;
  private status: ConnectionStatus = 'idle';
  private handlers = new Map<RealtimeEventType, Set<Handler<RealtimeEventType>>>();
  private anyHandlers = new Set<AnyHandler>();
  private statusHandlers = new Set<StatusHandler>();

  constructor() {
    if (typeof window === 'undefined') return;
    window.addEventListener('online', () => this.wanted && this.reconnectNow());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && this.wanted && !this.isOpen())
        this.reconnectNow();
    });
  }

  /** Start (or keep) the connection. Safe to call repeatedly. */
  connect(): void {
    this.wanted = true;
    if (this.ws && this.ws.readyState <= WebSocket.OPEN) return;
    this.open();
  }

  /** Close and stop reconnecting (logout). */
  disconnect(): void {
    this.wanted = false;
    this.everOpened = false;
    this.attempts = 0;
    this.clearTimers();
    this.detach(1000);
    this.setStatus('idle', false);
  }

  /** Subscribe to one event type. Returns an unsubscribe function. */
  on<K extends RealtimeEventType>(type: K, handler: Handler<K>): () => void {
    let set = this.handlers.get(type);
    if (!set) this.handlers.set(type, (set = new Set()));
    set.add(handler as Handler<RealtimeEventType>);
    return () => set.delete(handler as Handler<RealtimeEventType>);
  }

  /** Subscribe to every event. */
  onAny(handler: AnyHandler): () => void {
    this.anyHandlers.add(handler);
    return () => this.anyHandlers.delete(handler);
  }

  onStatus(handler: StatusHandler): () => void {
    this.statusHandlers.add(handler);
    return () => this.statusHandlers.delete(handler);
  }

  getStatus(): ConnectionStatus {
    return this.status;
  }

  isOpen(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  /** v2 chat: "I am typing" in a project (the caller throttles; dropped while offline). */
  sendTyping(projectId: string): void {
    this.send({ type: 'typing', project_id: projectId });
  }

  /* ---- internals -------------------------------------------------- */

  private open(): void {
    const token = useAuthStore.getState().accessToken;
    if (!token) return;
    this.tokenUsed = token;
    this.clearTimers();
    this.setStatus(this.everOpened ? 'reconnecting' : 'connecting', false);

    let ws: WebSocket;
    try {
      ws = new WebSocket(`${WS_URL}?token=${encodeURIComponent(token)}`);
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.ws = ws;

    ws.onopen = () => {
      if (this.ws !== ws) return;
      const reconnected = this.everOpened;
      this.everOpened = true;
      this.attempts = 0;
      this.lastSeen = Date.now();
      this.startHeartbeat();
      this.setStatus('open', reconnected);
    };

    ws.onmessage = (e) => {
      if (this.ws !== ws) return;
      this.lastSeen = Date.now();
      let msg: { type?: string; data?: unknown };
      try {
        msg = JSON.parse(String(e.data));
      } catch {
        return;
      }
      if (!msg || typeof msg.type !== 'string') return;
      if (msg.type === 'pong') return;
      if (msg.type === 'ping') {
        this.send({ type: 'pong' });
        return;
      }
      this.dispatch(msg as RealtimeEvent);
    };

    ws.onclose = (e) => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.stopHeartbeat();
      if (!this.wanted) return;
      if (e.code === CLOSE_AUTH) void this.reauthenticate();
      else this.scheduleReconnect();
    };

    ws.onerror = () => {
      /* `close` follows; nothing to do here */
    };
  }

  private dispatch(event: RealtimeEvent): void {
    const run = (fn: () => void) => {
      try {
        fn();
      } catch (err) {
        console.error('[realtime] handler failed', err);
      }
    };
    this.handlers.get(event.type)?.forEach((h) => run(() => h(event.data)));
    this.anyHandlers.forEach((h) => run(() => h(event)));
  }

  private async reauthenticate(): Promise<void> {
    this.setStatus('reconnecting', false);
    try {
      // The socket was opened with a token that is now invalid. If an HTTP request or
      // another tab already rotated it, just reconnect; otherwise get a new pair first.
      useAuthStore.getState().syncFromStorage();
      if (useAuthStore.getState().accessToken === this.tokenUsed) {
        await refreshSession(this.tokenUsed);
      }
      if (this.wanted) this.scheduleReconnect(true);
    } catch {
      // Refresh token rejected → the client already logged the user out. Offline → retry later.
      if (this.wanted && useAuthStore.getState().accessToken) this.scheduleReconnect();
    }
  }

  private scheduleReconnect(immediate = false): void {
    window.clearTimeout(this.reconnectTimer);
    if (!this.wanted) return;
    this.setStatus('reconnecting', false);
    const base = Math.min(BACKOFF_MAX_MS, BACKOFF_MIN_MS * 2 ** this.attempts);
    const delay = immediate && this.attempts === 0 ? 150 : base / 2 + Math.random() * (base / 2);
    this.attempts++;
    this.reconnectTimer = window.setTimeout(() => this.open(), delay);
  }

  private reconnectNow(): void {
    if (this.isOpen() || this.ws?.readyState === WebSocket.CONNECTING) return;
    this.attempts = 0;
    window.clearTimeout(this.reconnectTimer);
    this.open();
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.heartbeatTimer = window.setInterval(() => {
      if (Date.now() - this.lastSeen > STALE_MS) {
        // Half-open connection: drop it and reconnect.
        this.detach(4000);
        this.scheduleReconnect();
        return;
      }
      this.send({ type: 'ping' });
    }, HEARTBEAT_MS);
  }

  private stopHeartbeat(): void {
    window.clearInterval(this.heartbeatTimer);
  }

  private clearTimers(): void {
    window.clearTimeout(this.reconnectTimer);
    this.stopHeartbeat();
  }

  private detach(code: number): void {
    const ws = this.ws;
    this.ws = null;
    this.stopHeartbeat();
    if (!ws) return;
    ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null;
    try {
      ws.close(code);
    } catch {
      /* ignore */
    }
  }

  private send(payload: unknown): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(payload));
  }

  private setStatus(status: ConnectionStatus, reconnected: boolean): void {
    if (this.status === status && !reconnected) return;
    this.status = status;
    this.statusHandlers.forEach((h) => h(status, { reconnected }));
  }
}

export const realtime = new RealtimeClient();

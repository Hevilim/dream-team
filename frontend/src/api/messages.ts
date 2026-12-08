import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
} from '@tanstack/react-query';
import { api } from './client';
import { qk } from './keys';
import type { ID, Lang, Message, Project, UserPublic } from './types';

export const MESSAGES_PAGE_SIZE = 50;
export const MAX_MESSAGE_LENGTH = 4000;
export const MAX_MESSAGE_ATTACHMENTS = 10;
export const MAX_MESSAGE_MENTIONS = 20;
/** The fixed reaction set of contract B, in display order. */
export const REACTION_EMOJI = ['👍', '❤️', '😂', '🎉', '👀', '✅', '🔥', '🙏'] as const;
/** Username of the built-in bot that writes `kind: 'ai'` and `kind: 'system'` messages. */
export const AI_BOT_USERNAME = 'dreamteam_ai';

export interface SendMessageInput {
  body: string;
  reply_to_id?: ID;
  mention_ids?: ID[];
  attachment_ids?: ID[];
}

export interface MessageTranslation {
  text: string;
  /** Lowercase language code or `"und"`. */
  source_lang: string;
  target: Lang;
}

/** Decoded body of a `kind: 'system'` message (implementation notes §0). */
export type SystemEvent =
  | { event: 'project_created' | 'member_joined' | 'member_left'; user?: UserPublic }
  | { event: 'task_done'; task_id?: ID; task_title?: string; user?: UserPublic }
  | { event: 'ai_error'; code?: string; reply_to?: ID }
  | { event: 'unknown' };

export function parseSystemEvent(body: string): SystemEvent {
  try {
    const data: unknown = JSON.parse(body);
    if (data && typeof data === 'object' && 'event' in data && typeof data.event === 'string') {
      const known = ['project_created', 'member_joined', 'member_left', 'task_done', 'ai_error'];
      if (known.includes(data.event)) return data as SystemEvent;
    }
  } catch {
    /* not JSON */
  }
  return { event: 'unknown' };
}

export const messagesApi = {
  /** Oldest → newest. `before` = id of the oldest message already loaded. */
  list: (projectId: ID, params: { before?: ID; limit?: number } = {}) =>
    api.get<Message[]>(`/projects/${projectId}/messages`, {
      query: { limit: MESSAGES_PAGE_SIZE, ...params },
    }),
  send: (projectId: ID, input: SendMessageInput) =>
    api.post<Message>(`/projects/${projectId}/messages`, input),
  /** Author only. */
  edit: (id: ID, body: string) => api.patch<Message>(`/messages/${id}`, { body }),
  /** Own message, or any message for a project manager. */
  remove: (id: ID) => api.delete(`/messages/${id}`),
  /** Toggles my reaction. */
  react: (id: ID, emoji: string) => api.post<Message>(`/messages/${id}/reactions`, { emoji }),
  pin: (id: ID) => api.post<Message>(`/messages/${id}/pin`),
  unpin: (id: ID) => api.delete<Message>(`/messages/${id}/pin`),
  /** Most recently pinned first. */
  pinned: (projectId: ID) => api.get<Message[]>(`/projects/${projectId}/messages/pinned`),
  /** Newest first, at most 30; `q` is 2 to 100 characters. */
  search: (projectId: ID, q: string) =>
    api.get<Message[]>(`/projects/${projectId}/messages/search`, { query: { q } }),
  translate: (id: ID, target: Lang) =>
    api.post<MessageTranslation>(`/messages/${id}/translate`, { target }),
  markRead: (projectId: ID, lastMessageId: ID) =>
    api.post<void>(`/projects/${projectId}/read`, { last_message_id: lastMessageId }),
};

/* ------------------------------------------------------------------ */
/* Cache helpers                                                       */
/* ------------------------------------------------------------------ */

/**
 * Cache shape: `pages[0]` is the newest page, later pages are older; every page is
 * oldest → newest. Use `flattenMessages(data)` to render.
 */
export type MessagesData = InfiniteData<Message[], ID | undefined>;

export function flattenMessages(data: MessagesData | undefined): Message[] {
  if (!data) return [];
  return [...data.pages].reverse().flat();
}

/** The signed-in user's id, set by the chat layer (WS payloads carry `me: false`). */
let myId: ID | null = null;
export function setChatViewer(id: ID | null): void {
  myId = id;
}

/**
 * WebSocket payloads always carry `me: false` (implementation notes §0): derive the flags from
 * the user lists. Returns the same object when nothing changes, so memoised rows stay put.
 */
export function withMyFlags(message: Message, viewerId: ID | null = myId): Message {
  if (!viewerId) return message;
  let changed = false;
  const reactions = (message.reactions ?? []).map((r) => {
    const me = r.users.some((u) => u.id === viewerId);
    if (me === r.me) return r;
    changed = true;
    return { ...r, me };
  });
  let poll = message.poll ?? null;
  if (poll) {
    const options = poll.options.map((o) => {
      const me = o.voters.some((u) => u.id === viewerId);
      if (me === o.me) return o;
      changed = true;
      return { ...o, me };
    });
    if (changed) poll = { ...poll, options };
  }
  return changed ? { ...message, reactions, poll } : message;
}

function mapMessages(
  qc: QueryClient,
  projectId: ID,
  fn: (message: Message) => Message,
): void {
  qc.setQueryData<MessagesData>(qk.projects.messages(projectId), (data) => {
    if (!data) return data;
    let touched = false;
    const pages = data.pages.map((page) => {
      let pageTouched = false;
      const next = page.map((m) => {
        const out = fn(m);
        if (out !== m) pageTouched = true;
        return out;
      });
      if (!pageTouched) return page;
      touched = true;
      return next;
    });
    return touched ? { ...data, pages } : data;
  });
}

/** Append a message to the newest page (no-op if it is already there). */
export function appendMessageToCache(qc: QueryClient, raw: Message): void {
  const message = withMyFlags(raw);
  qc.setQueryData<MessagesData>(qk.projects.messages(message.project_id), (data) => {
    if (!data) return data;
    if (data.pages.some((page) => page.some((m) => m.id === message.id))) return data;
    const [newest = [], ...older] = data.pages;
    return { ...data, pages: [[...newest, message], ...older] };
  });
}

/** Replace a message wherever it is cached (history, pinned list, search results). */
export function upsertMessageInCache(qc: QueryClient, raw: Message): void {
  const message = withMyFlags(raw);
  const projectId = message.project_id;
  let previous: Message | undefined;
  mapMessages(qc, projectId, (m) => {
    if (m.id !== message.id) return m;
    previous = m;
    return message;
  });
  // An edit makes cached translations stale.
  if (previous && previous.body !== message.body)
    qc.removeQueries({ queryKey: ['message-translation', message.id] });

  qc.setQueryData<Message[]>(qk.projects.pinnedMessages(projectId), (list) => {
    if (!list) return list;
    const rest = list.filter((m) => m.id !== message.id);
    if (!message.is_pinned) return rest;
    const wasPinned = list.some((m) => m.id === message.id);
    // Newly pinned goes first (most recently pinned first); otherwise keep its place.
    return wasPinned ? list.map((m) => (m.id === message.id ? message : m)) : [message, ...rest];
  });
  qc.setQueriesData<Message[]>(
    { queryKey: ['projects', 'detail', projectId, 'messages-search'] },
    (list) => list?.map((m) => (m.id === message.id ? message : m)),
  );
}

export function removeMessageFromCache(qc: QueryClient, projectId: ID, messageId: ID): void {
  qc.setQueryData<MessagesData>(qk.projects.messages(projectId), (data) =>
    data ? { ...data, pages: data.pages.map((p) => p.filter((m) => m.id !== messageId)) } : data,
  );
  qc.setQueryData<Message[]>(qk.projects.pinnedMessages(projectId), (list) =>
    list?.filter((m) => m.id !== messageId),
  );
  qc.setQueriesData<Message[]>(
    { queryKey: ['projects', 'detail', projectId, 'messages-search'] },
    (list) => list?.filter((m) => m.id !== messageId),
  );
}

/** Apply a function to every cached message of a project (used by polls). */
export function updateCachedMessages(
  qc: QueryClient,
  projectId: ID,
  fn: (message: Message) => Message,
): void {
  mapMessages(qc, projectId, fn);
}

/* ---- unread counters --------------------------------------------------- */

/** Project whose chat is open on screen: its counter is handled by the chat page itself. */
let activeChatProject: ID | null = null;
export function setActiveChatProject(id: ID | null): void {
  activeChatProject = id;
}

function patchUnread(qc: QueryClient, projectId: ID, fn: (n: number) => number): void {
  const patch = (p: Project): Project =>
    p.id === projectId ? { ...p, unread_messages: Math.max(0, fn(p.unread_messages ?? 0)) } : p;
  qc.setQueryData<Project>(qk.projects.info(projectId), (p) => (p ? patch(p) : p));
  qc.setQueriesData<Project[]>({ queryKey: qk.projects.lists() }, (list) => list?.map(patch));
}

export function setProjectUnread(qc: QueryClient, projectId: ID, count: number): void {
  patchUnread(qc, projectId, () => count);
}

/** `message.new`: someone else's message in a chat that is not open → one more unread. */
export function countIncomingMessage(qc: QueryClient, message: Message): void {
  if (message.kind === 'system') return;
  if (myId && message.sender.id === myId) return;
  if (message.project_id === activeChatProject) return;
  patchUnread(qc, message.project_id, (n) => n + 1);
}

/* ------------------------------------------------------------------ */
/* Hooks                                                               */
/* ------------------------------------------------------------------ */

/** Project chat history; `fetchNextPage()` loads older messages. New ones arrive over WebSocket. */
export function useProjectMessages(projectId: ID | undefined) {
  return useInfiniteQuery<Message[], Error, MessagesData, readonly unknown[], ID | undefined>({
    queryKey: qk.projects.messages(projectId ?? ''),
    queryFn: ({ pageParam }) => messagesApi.list(projectId as ID, { before: pageParam }),
    initialPageParam: undefined,
    getNextPageParam: (lastPage) =>
      lastPage.length >= MESSAGES_PAGE_SIZE ? lastPage[0]?.id : undefined,
    enabled: Boolean(projectId),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    // After a socket reconnect the realtime layer invalidates this query to catch up.
  });
}

export function useSendMessage(projectId: ID) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: SendMessageInput) => messagesApi.send(projectId, input),
    onSuccess: (message) => appendMessageToCache(qc, message),
  });
}

/** Edit my message; the new text shows at once and rolls back on failure. */
export function useEditMessage(projectId: ID) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: ID; body: string }) => messagesApi.edit(id, body),
    onMutate: async ({ id, body }) => {
      await qc.cancelQueries({ queryKey: qk.projects.messages(projectId) });
      const snapshot = qc.getQueryData<MessagesData>(qk.projects.messages(projectId));
      mapMessages(qc, projectId, (m) =>
        m.id === id ? { ...m, body, edited_at: new Date().toISOString() } : m,
      );
      return { snapshot };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.snapshot) qc.setQueryData(qk.projects.messages(projectId), ctx.snapshot);
    },
    onSuccess: (message) => upsertMessageInCache(qc, message),
  });
}

export function useDeleteMessage(projectId: ID) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: messagesApi.remove,
    onSuccess: (_void, id) => removeMessageFromCache(qc, projectId, id),
  });
}

/** Toggle a reaction optimistically (the server answers with the full message). */
export function useToggleReaction(projectId: ID) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, emoji }: { id: ID; emoji: string; me: UserPublic }) =>
      messagesApi.react(id, emoji),
    onMutate: async ({ id, emoji, me }) => {
      await qc.cancelQueries({ queryKey: qk.projects.messages(projectId) });
      const snapshot = qc.getQueryData<MessagesData>(qk.projects.messages(projectId));
      mapMessages(qc, projectId, (m) => {
        if (m.id !== id) return m;
        const existing = m.reactions.find((r) => r.emoji === emoji);
        let reactions;
        if (!existing) {
          reactions = [...m.reactions, { emoji, count: 1, me: true, users: [me] }];
        } else if (existing.users.some((u) => u.id === me.id)) {
          reactions = m.reactions
            .map((r) =>
              r.emoji === emoji
                ? { ...r, count: r.count - 1, me: false, users: r.users.filter((u) => u.id !== me.id) }
                : r,
            )
            .filter((r) => r.count > 0);
        } else {
          reactions = m.reactions.map((r) =>
            r.emoji === emoji ? { ...r, count: r.count + 1, me: true, users: [...r.users, me] } : r,
          );
        }
        return { ...m, reactions };
      });
      return { snapshot };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.snapshot) qc.setQueryData(qk.projects.messages(projectId), ctx.snapshot);
    },
    onSuccess: (message) => upsertMessageInCache(qc, message),
  });
}

/** Pin or unpin (managers). */
export function usePinMessage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, pinned }: { id: ID; pinned: boolean }) =>
      pinned ? messagesApi.pin(id) : messagesApi.unpin(id),
    onSuccess: (message) => upsertMessageInCache(qc, message),
  });
}

export function usePinnedMessages(projectId: ID | undefined) {
  return useQuery({
    queryKey: qk.projects.pinnedMessages(projectId ?? ''),
    queryFn: async () => (await messagesApi.pinned(projectId as ID)).map((m) => withMyFlags(m)),
    enabled: Boolean(projectId),
    staleTime: 60_000,
  });
}

/** Search the chat; pass the debounced query. Disabled under 2 characters. */
export function useMessageSearch(projectId: ID, q: string) {
  const query = q.trim();
  return useQuery({
    queryKey: qk.projects.messageSearch(projectId, query),
    queryFn: () => messagesApi.search(projectId, query),
    enabled: query.length >= 2,
    staleTime: 30_000,
    placeholderData: (prev) => prev,
  });
}

/** Translation of one message into `target`, fetched on demand and cached for the session. */
export function useMessageTranslation(messageId: ID, target: Lang, enabled: boolean) {
  return useQuery({
    queryKey: qk.projects.messageTranslation(messageId, target),
    queryFn: () => messagesApi.translate(messageId, target),
    enabled,
    staleTime: Infinity,
    gcTime: 60 * 60_000,
    retry: false,
  });
}

/** Mark the chat read up to a message and zero the counters everywhere. */
export function useMarkChatRead(projectId: ID) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (lastMessageId: ID) => messagesApi.markRead(projectId, lastMessageId),
    onMutate: () => setProjectUnread(qc, projectId, 0),
  });
}

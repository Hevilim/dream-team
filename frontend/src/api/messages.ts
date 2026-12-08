import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
} from '@tanstack/react-query';
import { api } from './client';
import { qk } from './keys';
import type { ID, Message } from './types';

export const MESSAGES_PAGE_SIZE = 50;
export const MAX_MESSAGE_LENGTH = 4000;

export const messagesApi = {
  /** Oldest → newest. `before` = id of the oldest message already loaded. */
  list: (projectId: ID, params: { before?: ID; limit?: number } = {}) =>
    api.get<Message[]>(`/projects/${projectId}/messages`, {
      query: { limit: MESSAGES_PAGE_SIZE, ...params },
    }),
  send: (projectId: ID, body: string) =>
    api.post<Message>(`/projects/${projectId}/messages`, { body }),
  /** Own message, or any message for a project manager. */
  remove: (id: ID) => api.delete(`/messages/${id}`),
};

/**
 * Cache shape: `pages[0]` is the newest page, later pages are older; every page is
 * oldest → newest. Use `flattenMessages(data)` to render.
 */
export type MessagesData = InfiniteData<Message[], ID | undefined>;

export function flattenMessages(data: MessagesData | undefined): Message[] {
  if (!data) return [];
  return [...data.pages].reverse().flat();
}

/** Append a message to the newest page (no-op if it is already there). */
export function appendMessageToCache(qc: QueryClient, message: Message): void {
  qc.setQueryData<MessagesData>(qk.projects.messages(message.project_id), (data) => {
    if (!data) return data;
    if (data.pages.some((page) => page.some((m) => m.id === message.id))) return data;
    const [newest = [], ...older] = data.pages;
    return { ...data, pages: [[...newest, message], ...older] };
  });
}

export function removeMessageFromCache(qc: QueryClient, projectId: ID, messageId: ID): void {
  qc.setQueryData<MessagesData>(qk.projects.messages(projectId), (data) =>
    data ? { ...data, pages: data.pages.map((p) => p.filter((m) => m.id !== messageId)) } : data,
  );
}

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
    mutationFn: (body: string) => messagesApi.send(projectId, body),
    onSuccess: (message) => appendMessageToCache(qc, message),
  });
}

export function useDeleteMessage(projectId: ID) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: messagesApi.remove,
    onSuccess: (_void, id) => removeMessageFromCache(qc, projectId, id),
  });
}

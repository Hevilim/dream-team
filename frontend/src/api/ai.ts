import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError, isApiError } from './client';
import { qk } from './keys';
import { sseStream } from './sse';
import type {
  AiChatMessage,
  AiChatSummary,
  AiPlan,
  AiReport,
  AiStreamUsage,
  AiTaskDraft,
  AiUsage,
  ID,
} from './types';

export const aiApi = {
  usage: () => api.get<AiUsage>('/ai/usage'),
  /** Project manager only; nothing is saved — review, then `tasksApi.bulkCreate`. Brief: 20–6000 chars. */
  plan: (projectId: ID, brief: string, signal?: AbortSignal) =>
    api.post<AiPlan>(`/projects/${projectId}/ai/plan`, { brief }, { signal }),
  /** Latest stored report or `null`. */
  report: (projectId: ID) => api.get<AiReport | null>(`/projects/${projectId}/ai/report`),
  generateReport: (projectId: ID) => api.post<AiReport>(`/projects/${projectId}/ai/report`),
  summarizeChat: (projectId: ID, limit?: number) =>
    api.post<AiChatSummary>(`/projects/${projectId}/ai/summarize-chat`, { limit }),
  taskDraft: (project_id: ID, title: string) =>
    api.post<AiTaskDraft>('/ai/task-draft', { project_id, title }),
};

export interface AiChatHandlers {
  onDelta: (text: string) => void;
  onDone?: (usage: AiStreamUsage | null) => void;
  signal?: AbortSignal;
}

/**
 * Stream an assistant answer (`POST /projects/{id}/ai/chat`, SSE).
 * Resolves with the full text; rejects with `ApiError` (`ai_unavailable`, `ai_limit_reached`, …).
 */
export async function streamAiChat(
  projectId: ID,
  messages: AiChatMessage[],
  handlers: AiChatHandlers,
): Promise<string> {
  let full = '';
  const stream = sseStream(`/projects/${projectId}/ai/chat`, {
    method: 'POST',
    body: { messages },
    signal: handlers.signal,
  });
  for await (const ev of stream) {
    let data: Record<string, unknown>;
    try {
      data = JSON.parse(ev.data) as Record<string, unknown>;
    } catch {
      continue;
    }
    if (ev.event === 'delta' && typeof data.text === 'string') {
      full += data.text;
      handlers.onDelta(data.text);
    } else if (ev.event === 'done') {
      handlers.onDone?.((data.usage as AiStreamUsage | undefined) ?? null);
      return full;
    } else if (ev.event === 'error') {
      const code = typeof data.code === 'string' ? data.code : 'ai_unavailable';
      throw new ApiError(code === 'ai_limit_reached' ? 429 : 503, code, code);
    }
  }
  handlers.onDone?.(null);
  return full;
}

/* ---- hooks -------------------------------------------------------- */
export function useAiUsage() {
  return useQuery({ queryKey: qk.ai.usage, queryFn: aiApi.usage, staleTime: 15_000 });
}

function useBumpUsage() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: qk.ai.usage });
}

export function useAiPlan(projectId: ID) {
  const bump = useBumpUsage();
  return useMutation({
    mutationFn: (brief: string) => aiApi.plan(projectId, brief),
    onSettled: bump,
  });
}

export function useAiReport(projectId: ID | undefined) {
  return useQuery({
    queryKey: qk.projects.aiReport(projectId ?? ''),
    queryFn: () => aiApi.report(projectId as ID),
    enabled: Boolean(projectId),
    staleTime: 5 * 60_000,
  });
}

export function useGenerateAiReport(projectId: ID) {
  const qc = useQueryClient();
  const bump = useBumpUsage();
  return useMutation({
    mutationFn: () => aiApi.generateReport(projectId),
    onSuccess: (report) => qc.setQueryData(qk.projects.aiReport(projectId), report),
    onSettled: bump,
  });
}

export function useSummarizeChat(projectId: ID) {
  const bump = useBumpUsage();
  return useMutation({
    mutationFn: (limit?: number) => aiApi.summarizeChat(projectId, limit),
    onSettled: bump,
  });
}

export function useAiTaskDraft(projectId: ID) {
  const bump = useBumpUsage();
  return useMutation({
    mutationFn: (title: string) => aiApi.taskDraft(projectId, title),
    onSettled: bump,
  });
}

export interface UseAiChat {
  /** Conversation so far; the last assistant message grows while streaming. */
  messages: AiChatMessage[];
  isStreaming: boolean;
  error: ApiError | null;
  send: (content: string) => Promise<void>;
  stop: () => void;
  reset: () => void;
}

/**
 * Conversation state for the project AI assistant.
 *   const chat = useAiChat(projectId);
 *   chat.send('What is overdue?');   // chat.messages updates as tokens arrive
 */
export function useAiChat(projectId: ID): UseAiChat {
  const [messages, setMessages] = useState<AiChatMessage[]>([]);
  const [isStreaming, setStreaming] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const messagesRef = useRef<AiChatMessage[]>([]);
  const bump = useBumpUsage();

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);
  useEffect(() => () => abortRef.current?.abort(), []);

  const send = useCallback(
    async (content: string) => {
      const text = content.trim();
      if (!text || abortRef.current) return;
      const history: AiChatMessage[] = [...messagesRef.current, { role: 'user', content: text }];
      setMessages([...history, { role: 'assistant', content: '' }]);
      setError(null);
      setStreaming(true);
      const controller = new AbortController();
      abortRef.current = controller;
      const appendDelta = (delta: string) =>
        setMessages((prev) => {
          const last = prev[prev.length - 1];
          if (!last || last.role !== 'assistant') return prev;
          return [...prev.slice(0, -1), { ...last, content: last.content + delta }];
        });
      try {
        await streamAiChat(projectId, history, { onDelta: appendDelta, signal: controller.signal });
      } catch (e) {
        const err = isApiError(e) ? e : new ApiError(0, 'unknown', String(e));
        if (err.code !== 'aborted') setError(err);
        // Drop an empty assistant bubble; keep partial text.
        setMessages((prev) => {
          const last = prev[prev.length - 1];
          return last?.role === 'assistant' && !last.content ? prev.slice(0, -1) : prev;
        });
      } finally {
        abortRef.current = null;
        setStreaming(false);
        void bump();
      }
    },
    [projectId, bump],
  );

  const stop = useCallback(() => abortRef.current?.abort(), []);
  const reset = useCallback(() => {
    abortRef.current?.abort();
    setMessages([]);
    setError(null);
  }, []);

  return { messages, isStreaming, error, send, stop, reset };
}

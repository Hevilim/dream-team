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
  Health,
  ID,
  ISODate,
  ISODateTime,
  Lang,
  Priority,
  Task,
  TaskStatus,
  UserPublic,
} from './types';

/* ---- v2 types (contract C) ---------------------------------------- */

/** `tool` SSE event: the assistant started a tool call (read tools run, write tools propose). */
export interface AiToolEvent {
  name: string;
  /** Localized progress hint from the server, e.g. "Looking at tasks…". */
  label: string;
}

export interface AiCreateTaskPayload {
  title: string;
  description?: string;
  priority?: Priority;
  deadline?: ISODate | null;
  assignee_id?: ID | null;
}
export interface AiUpdateTaskPayload {
  task_id: ID;
  task_title: string;
  /** Only the fields that change; dates as `YYYY-MM-DD`, ids as strings. */
  fields: Partial<{
    title: string;
    status: TaskStatus;
    assignee_id: ID | null;
    deadline: ISODate | null;
    priority: Priority;
    description: string;
  }>;
}
export interface AiDeleteTaskPayload {
  task_id: ID;
  task_title: string;
}
export interface AiAddSubtasksPayload {
  task_id: ID;
  task_title: string;
  titles: string[];
}
export interface AiPostMessagePayload {
  body: string;
}

export type AiProposalAction =
  | { type: 'create_task'; summary: string; payload: AiCreateTaskPayload }
  | { type: 'update_task'; summary: string; payload: AiUpdateTaskPayload }
  | { type: 'delete_task'; summary: string; payload: AiDeleteTaskPayload }
  | { type: 'add_subtasks'; summary: string; payload: AiAddSubtasksPayload }
  | { type: 'post_chat_message'; summary: string; payload: AiPostMessagePayload };
export type AiProposalActionType = AiProposalAction['type'];

export type AiProposalStatus = 'pending' | 'applied' | 'dismissed' | 'expired';

/** Error codes of a failed action: `forbidden`, `not_found`, `validation_error`, `internal_error`. */
export interface AiProposalResult {
  index: number;
  type: AiProposalActionType;
  ok: boolean;
  error?: string | null;
  task_id?: ID | null;
}
export interface AiAppliedAction {
  index: number;
  type: AiProposalActionType;
  ok: boolean;
  task?: Task | null;
  error?: string | null;
}

/** `proposal` SSE event (no status: a fresh proposal is pending). */
export interface AiProposalEvent {
  id: ID;
  actions: AiProposalAction[];
  expires_at: ISODateTime;
}
export interface AiProposal extends AiProposalEvent {
  status: AiProposalStatus;
  results?: AiProposalResult[] | null;
}

export interface AiConversationSummary {
  id: ID;
  title: string;
  updated_at: ISODateTime;
}
export interface AiConversationMessage {
  role: 'user' | 'assistant';
  content: string;
  created_at: ISODateTime;
  proposal?: AiProposal | null;
}
export interface AiConversation extends AiConversationSummary {
  project_id: ID;
  messages: AiConversationMessage[];
}

export interface AiBalanceMove {
  task_id: ID;
  task_title: string;
  from: UserPublic | null;
  to: UserPublic;
  reason: string;
}
export interface AiBalance {
  summary: string;
  moves: AiBalanceMove[];
}

export interface AiBriefingFocus {
  task_id: ID;
  title: string;
  project_name: string;
  why: string;
}
export interface AiBriefing {
  generated_at: ISODateTime;
  greeting: string;
  focus: AiBriefingFocus[];
  warnings: string[];
  tip: string;
}

export type AiDigestPeriod = 'day' | 'week';
export interface AiDigest {
  period: AiDigestPeriod;
  summary: string;
  done: string[];
  in_progress: string[];
  blocked: string[];
  next: string[];
}

export interface AiPortfolioReport {
  generated_at: ISODateTime;
  summary: string;
  projects: { project_id: ID; name: string; health: Health; note: string }[];
  recommendations: string[];
}

export type AiImproveMode = 'shorter' | 'clearer' | 'formal' | 'fix';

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

  /* v2 */
  /** Manager only. Notes 20-8000 chars; may return 0 tasks. Nothing is saved. */
  notesToTasks: (projectId: ID, notes: string, signal?: AbortSignal) =>
    api.post<AiPlan>(`/projects/${projectId}/ai/notes-to-tasks`, { notes }, { signal }),
  /** Manager only. Suggestion only: moves are applied by the client with PATCH /tasks/{id}. */
  balance: (projectId: ID) => api.post<AiBalance>(`/projects/${projectId}/ai/balance`),
  /** Cached briefing (under 3 h, same language) or `null`; no quota. */
  briefing: () => api.get<AiBriefing | null>('/ai/briefing'),
  generateBriefing: () => api.post<AiBriefing>('/ai/briefing'),
  digest: (projectId: ID, period: AiDigestPeriod) =>
    api.post<AiDigest>(`/projects/${projectId}/ai/digest`, { period }),
  portfolioReport: () => api.post<AiPortfolioReport>('/portfolio/ai/report'),
  improveText: (text: string, mode: AiImproveMode, language?: Lang) =>
    api.post<{ text: string }>('/ai/improve-text', { text, mode, language }),

  conversations: (projectId: ID) =>
    api.get<AiConversationSummary[]>(`/projects/${projectId}/ai/conversations`),
  conversation: (id: ID) => api.get<AiConversation>(`/ai/conversations/${id}`),
  deleteConversation: (id: ID) => api.delete<void>(`/ai/conversations/${id}`),
  /** `action_indexes` omitted = all. 409 `proposal_expired` / `conflict` (already used). */
  applyProposal: (id: ID, actionIndexes?: number[]) =>
    api.post<{ applied: AiAppliedAction[] }>(
      `/ai/proposals/${id}/apply`,
      actionIndexes ? { action_indexes: actionIndexes } : {},
    ),
  dismissProposal: (id: ID) => api.post<void>(`/ai/proposals/${id}/dismiss`),
};

export interface AiChatDone {
  usage: AiStreamUsage | null;
  /** Set by the v2 server: send it with every following turn. */
  conversation_id?: ID;
  title?: string;
}

export interface AiChatHandlers {
  onDelta: (text: string) => void;
  /** A tool call started (v2). */
  onTool?: (tool: AiToolEvent) => void;
  /** The assistant proposes changes that the user must confirm (v2; at most once, before done). */
  onProposal?: (proposal: AiProposalEvent) => void;
  onDone?: (done: AiChatDone) => void;
  signal?: AbortSignal;
}

const asObject = (raw: string): Record<string, unknown> | null => {
  try {
    const value: unknown = JSON.parse(raw);
    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
};

/**
 * Stream an assistant answer (`POST /projects/{id}/ai/chat`, SSE).
 * With `conversationId` the server-side history is authoritative and only the last user
 * message of `messages` is used. Unknown events and malformed data are ignored.
 * Resolves with the full text; rejects with `ApiError` (`ai_unavailable`, `ai_limit_reached`,
 * `internal_error`, `aborted`, …).
 */
export async function streamAiChat(
  projectId: ID,
  messages: AiChatMessage[],
  handlers: AiChatHandlers,
  conversationId?: ID | null,
): Promise<string> {
  let full = '';
  const stream = sseStream(`/projects/${projectId}/ai/chat`, {
    method: 'POST',
    body: conversationId ? { messages, conversation_id: conversationId } : { messages },
    signal: handlers.signal,
  });
  for await (const ev of stream) {
    const data = asObject(ev.data);
    if (!data) continue;
    if (ev.event === 'delta') {
      if (typeof data.text === 'string' && data.text) {
        full += data.text;
        handlers.onDelta(data.text);
      }
    } else if (ev.event === 'tool') {
      if (typeof data.name === 'string')
        handlers.onTool?.({ name: data.name, label: typeof data.label === 'string' ? data.label : '' });
    } else if (ev.event === 'proposal') {
      if (typeof data.id === 'string' && Array.isArray(data.actions))
        handlers.onProposal?.({
          id: data.id,
          actions: data.actions as AiProposalAction[],
          expires_at: typeof data.expires_at === 'string' ? data.expires_at : '',
        });
    } else if (ev.event === 'done') {
      handlers.onDone?.({
        usage: (data.usage as AiStreamUsage | undefined) ?? null,
        conversation_id: typeof data.conversation_id === 'string' ? data.conversation_id : undefined,
        title: typeof data.title === 'string' ? data.title : undefined,
      });
      return full;
    } else if (ev.event === 'error') {
      const code = typeof data.code === 'string' ? data.code : 'ai_unavailable';
      throw new ApiError(code === 'ai_limit_reached' ? 429 : 503, code, code);
    }
    // Any other event name: ignored on purpose (forward compatible).
  }
  // The stream closed without `done` or `error`: the connection dropped mid-answer.
  throw new ApiError(0, 'network_error', 'Stream ended early');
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

/* ---- v2 hooks ------------------------------------------------------ */

export function useAiConversations(projectId: ID, enabled = true) {
  return useQuery({
    queryKey: qk.ai.conversations(projectId),
    queryFn: () => aiApi.conversations(projectId),
    enabled,
    staleTime: 30_000,
  });
}

export function useDeleteAiConversation(projectId: ID) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: ID) => aiApi.deleteConversation(id),
    onSuccess: (_void, id) => {
      qc.setQueryData<AiConversationSummary[]>(qk.ai.conversations(projectId), (list) =>
        list?.filter((c) => c.id !== id),
      );
      qc.removeQueries({ queryKey: qk.ai.conversation(id) });
    },
  });
}

/** Apply (a subset of) a proposal. Refreshes the project's tasks / dashboard afterwards. */
export function useApplyAiProposal(projectId: ID) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, indexes }: { id: ID; indexes?: number[] }) => aiApi.applyProposal(id, indexes),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: qk.projects.detail(projectId) });
      void qc.invalidateQueries({ queryKey: qk.tasks.all });
    },
  });
}

export function useDismissAiProposal() {
  return useMutation({ mutationFn: (id: ID) => aiApi.dismissProposal(id) });
}

export function useAiBalance(projectId: ID) {
  const bump = useBumpUsage();
  return useMutation({ mutationFn: () => aiApi.balance(projectId), onSettled: bump });
}

/** The cached personal briefing (or `null`); never spends a request. */
export function useAiBriefing(enabled = true) {
  return useQuery({
    queryKey: qk.ai.briefing,
    queryFn: aiApi.briefing,
    enabled,
    staleTime: 10 * 60_000,
  });
}

export function useGenerateAiBriefing() {
  const qc = useQueryClient();
  const bump = useBumpUsage();
  return useMutation({
    mutationFn: aiApi.generateBriefing,
    onSuccess: (briefing) => qc.setQueryData(qk.ai.briefing, briefing),
    onSettled: bump,
  });
}

/** Digest of the period; fetched only on demand (`refetch()`), kept for the session. */
export function useAiDigest(projectId: ID, period: AiDigestPeriod) {
  return useQuery({
    queryKey: qk.ai.digest(projectId, period),
    queryFn: () => aiApi.digest(projectId, period),
    enabled: false,
    staleTime: Infinity,
    gcTime: 60 * 60_000,
    retry: false,
  });
}

/** Portfolio report; generated on demand (`refetch()`), kept for the session. */
export function useAiPortfolioReport() {
  return useQuery({
    queryKey: qk.ai.portfolioReport,
    queryFn: aiApi.portfolioReport,
    enabled: false,
    staleTime: Infinity,
    gcTime: 60 * 60_000,
    retry: false,
  });
}

export function useImproveText() {
  const bump = useBumpUsage();
  return useMutation({
    mutationFn: ({ text, mode, language }: { text: string; mode: AiImproveMode; language?: Lang }) =>
      aiApi.improveText(text, mode, language),
    onSettled: bump,
  });
}

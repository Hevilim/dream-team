import { useMutation, useQuery } from '@tanstack/react-query';
import { ApiError, api } from './client';
import { aiApi, type AiChatDone, type AiConversationSummary, type AiToolEvent } from './ai';
import { queryClient } from './queryClient';
import { sseStream } from './sse';
import type { ID, ISODateTime, Task } from './types';

/* Site-wide assistant (contract F). Proposals and conversations reuse the C1 endpoints. */

export interface GlobalProposalAction {
  type: string;
  summary: string;
  payload: Record<string, unknown>;
}
export interface GlobalProposalResult {
  index: number;
  type: string;
  ok: boolean;
  error?: string | null;
  task_id?: ID | null;
  project_id?: ID | null;
  team_id?: ID | null;
  task?: Task | null;
}
export interface GlobalProposal {
  id: ID;
  actions: GlobalProposalAction[];
  expires_at: ISODateTime;
  status: 'pending' | 'applied' | 'dismissed' | 'expired';
  results?: GlobalProposalResult[] | null;
}
export interface GlobalConversation extends AiConversationSummary {
  scope?: 'project' | 'global';
  messages: {
    role: 'user' | 'assistant';
    content: string;
    created_at: ISODateTime;
    proposal?: GlobalProposal | null;
  }[];
}
export interface AssistantPage {
  path: string;
  project_id?: ID;
}

export const assistantKeys = {
  conversations: ['ai', 'assistant', 'conversations'] as const,
  suggestions: (path: string, lang: string) => ['ai', 'assistant', 'suggestions', path, lang] as const,
};

export const assistantGlobalApi = {
  suggestions: (path: string) =>
    api.get<{ suggestions: string[] }>('/ai/assistant/suggestions', { query: { path } }),
  conversations: () => api.get<AiConversationSummary[]>('/ai/assistant/conversations'),
  conversation: (id: ID) => api.get<GlobalConversation>(`/ai/conversations/${id}`),
  deleteConversation: (id: ID) => aiApi.deleteConversation(id),
  apply: (id: ID, actionIndexes?: number[]) =>
    api.post<{ applied: GlobalProposalResult[] }>(
      `/ai/proposals/${id}/apply`,
      actionIndexes ? { action_indexes: actionIndexes } : {},
    ),
  dismiss: (id: ID) => aiApi.dismissProposal(id),
};

export interface AssistantStreamHandlers {
  onDelta: (text: string) => void;
  onTool: (tool: AiToolEvent) => void;
  onProposal: (proposal: Omit<GlobalProposal, 'status'>) => void;
  onDone: (done: AiChatDone) => void;
  signal: AbortSignal;
}

const asObject = (raw: string): Record<string, unknown> | null => {
  try {
    const value: unknown = JSON.parse(raw);
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};

/** `POST /ai/assistant/chat` (SSE). Rejects with `ApiError` like `streamAiChat`. */
export async function streamAssistantChat(
  body: {
    messages: { role: 'user' | 'assistant'; content: string }[];
    conversation_id?: ID;
    page?: AssistantPage;
  },
  handlers: AssistantStreamHandlers,
): Promise<void> {
  const stream = sseStream('/ai/assistant/chat', { method: 'POST', body, signal: handlers.signal });
  for await (const ev of stream) {
    const data = asObject(ev.data);
    if (!data) continue;
    if (ev.event === 'delta') {
      if (typeof data.text === 'string' && data.text) handlers.onDelta(data.text);
    } else if (ev.event === 'tool') {
      if (typeof data.name === 'string')
        handlers.onTool({ name: data.name, label: typeof data.label === 'string' ? data.label : '' });
    } else if (ev.event === 'proposal') {
      if (typeof data.id === 'string' && Array.isArray(data.actions))
        handlers.onProposal({
          id: data.id,
          actions: data.actions as GlobalProposalAction[],
          expires_at: typeof data.expires_at === 'string' ? data.expires_at : '',
        });
    } else if (ev.event === 'done') {
      handlers.onDone({
        usage: null,
        conversation_id: typeof data.conversation_id === 'string' ? data.conversation_id : undefined,
        title: typeof data.title === 'string' ? data.title : undefined,
      });
      return;
    } else if (ev.event === 'error') {
      const code = typeof data.code === 'string' ? data.code : 'ai_unavailable';
      throw new ApiError(code === 'ai_limit_reached' ? 429 : 503, code, code);
    }
  }
  throw new ApiError(0, 'network_error', 'Stream ended early');
}

export function useAssistantSuggestions(path: string, lang: string, enabled: boolean) {
  return useQuery({
    queryKey: assistantKeys.suggestions(path, lang),
    queryFn: () => assistantGlobalApi.suggestions(path),
    enabled,
    staleTime: 5 * 60_000,
  });
}

export function useAssistantConversations(enabled: boolean) {
  return useQuery({
    queryKey: assistantKeys.conversations,
    queryFn: assistantGlobalApi.conversations,
    enabled,
  });
}

export function useDeleteAssistantConversation() {
  return useMutation({
    mutationFn: (id: ID) => assistantGlobalApi.deleteConversation(id),
    onSettled: () => queryClient.invalidateQueries({ queryKey: assistantKeys.conversations }),
  });
}

import { create } from 'zustand';
import { ApiError, isApiError, qk, queryClient, type ID } from '@/api';
import {
  assistantGlobalApi,
  assistantKeys,
  streamAssistantChat,
  type AssistantPage,
  type GlobalProposal,
} from '@/api/assistantGlobal';
import { plainDashes } from '@/features/projects/collab/text';
import { useAuthStore } from '@/stores/auth';

/**
 * Session state of the site-wide assistant (client state only): the open conversation survives
 * navigation, is never persisted and is dropped when the account changes or logs out.
 */

export interface GlobalStep {
  name: string;
  label: string;
}
export interface GlobalMessage {
  role: 'user' | 'assistant';
  content: string;
  steps?: GlobalStep[];
  proposal?: GlobalProposal | null;
  persisted?: boolean;
}

interface State {
  ownerId: ID | null;
  open: boolean;
  conversationId: ID | null;
  title: string | null;
  messages: GlobalMessage[];
  streaming: boolean;
  stopped: boolean;
  error: ApiError | null;
  loading: ID | null;
}

const EMPTY = {
  conversationId: null,
  title: null,
  messages: [] as GlobalMessage[],
  streaming: false,
  stopped: false,
  error: null,
  loading: null,
};

export const useGlobalAssistant = create<State>(() => ({ ownerId: null, open: false, ...EMPTY }));

let controller: AbortController | null = null;

useAuthStore.subscribe((s) => {
  const id = s.user?.id ?? null;
  if (id !== useGlobalAssistant.getState().ownerId) {
    controller?.abort();
    useGlobalAssistant.setState({ ownerId: id, open: false, ...EMPTY });
  }
});
useGlobalAssistant.setState({ ownerId: useAuthStore.getState().user?.id ?? null });

const set = (change: Partial<State> | ((s: State) => Partial<State>)) =>
  useGlobalAssistant.setState(change);
const toApiError = (e: unknown) => (isApiError(e) ? e : new ApiError(0, 'unknown', String(e)));

function patchLast(change: (m: GlobalMessage) => GlobalMessage) {
  set((s) => {
    const last = s.messages[s.messages.length - 1];
    if (!last || last.role !== 'assistant') return {};
    return { messages: [...s.messages.slice(0, -1), change(last)] };
  });
}

const bumpUsage = () => {
  void queryClient.invalidateQueries({ queryKey: qk.ai.usage });
  window.setTimeout(() => void queryClient.invalidateQueries({ queryKey: qk.ai.usage }), 2000);
};

async function run(history: GlobalMessage[], page: AssistantPage) {
  if (controller) return;
  const ctrl = new AbortController();
  controller = ctrl;
  const { conversationId } = useGlobalAssistant.getState();
  set({
    messages: [...history, { role: 'assistant', content: '', steps: [] }],
    streaming: true,
    stopped: false,
    error: null,
  });

  let buffer = '';
  let frame = 0;
  const flush = () => {
    frame = 0;
    if (!buffer) return;
    const delta = buffer;
    buffer = '';
    patchLast((m) => ({ ...m, content: m.content + delta }));
  };

  let failure: ApiError | null = null;
  try {
    let wire = history
      .filter((m) => m.content.trim())
      .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));
    if (conversationId) wire = wire.slice(-1);
    else {
      wire = wire.slice(-39);
      while (wire[0]?.role === 'assistant') wire = wire.slice(1);
    }
    await streamAssistantChat(
      { messages: wire, ...(conversationId ? { conversation_id: conversationId } : {}), page },
      {
        signal: ctrl.signal,
        onDelta: (text) => {
          buffer += plainDashes(text);
          if (!frame) frame = requestAnimationFrame(flush);
        },
        onTool: (tool) => {
          flush();
          patchLast((m) => ({ ...m, steps: [...(m.steps ?? []), { name: tool.name, label: plainDashes(tool.label) }] }));
        },
        onProposal: (proposal) => {
          flush();
          patchLast((m) => ({
            ...m,
            proposal: {
              ...proposal,
              actions: proposal.actions.map((a) => ({ ...a, summary: plainDashes(a.summary) })),
              status: 'pending',
            },
          }));
        },
        onDone: (done) => {
          flush();
          set((s) => ({
            conversationId: done.conversation_id ?? s.conversationId,
            title: done.title ? plainDashes(done.title) : s.title,
            messages: s.messages.map((m, i) => (i >= s.messages.length - 2 ? { ...m, persisted: true } : m)),
          }));
          void queryClient.invalidateQueries({ queryKey: assistantKeys.conversations });
        },
      },
    );
  } catch (e) {
    failure = toApiError(e);
  } finally {
    cancelAnimationFrame(frame);
    flush();
    if (controller === ctrl) controller = null;
    const aborted = failure?.code === 'aborted';
    set((s) => {
      const last = s.messages[s.messages.length - 1];
      const empty = last?.role === 'assistant' && !last.content.trim() && !last.proposal;
      return {
        messages: empty ? s.messages.slice(0, -1) : s.messages,
        streaming: false,
        stopped: aborted && !empty,
        error: failure && !aborted ? failure : null,
      };
    });
    bumpUsage();
  }
}

export const globalAssistant = {
  setOpen(open: boolean) {
    set({ open });
  },
  toggle() {
    set((s) => ({ open: !s.open }));
  },
  send(content: string, page: AssistantPage) {
    const text = content.trim();
    const s = useGlobalAssistant.getState();
    if (!text || s.streaming || s.loading) return;
    void run([...s.messages, { role: 'user', content: text }], page);
  },
  /** Ask the last question again (a stored answer stays; a failed or stopped one is replaced). */
  retry(page: AssistantPage) {
    const s = useGlobalAssistant.getState();
    if (s.streaming) return;
    const last = s.messages[s.messages.length - 1];
    if (last?.role === 'assistant' && last.persisted && s.conversationId) {
      const q = [...s.messages].reverse().find((m) => m.role === 'user');
      if (q) void run([...s.messages, { role: 'user', content: q.content }], page);
      return;
    }
    const history = [...s.messages];
    while (history.length && history[history.length - 1]?.role === 'assistant') history.pop();
    if (history.length) void run(history, page);
  },
  stop() {
    controller?.abort();
  },
  reset() {
    controller?.abort();
    set({ ...EMPTY });
  },
  async openConversation(id: ID) {
    controller?.abort();
    set({ loading: id });
    try {
      const c = await assistantGlobalApi.conversation(id);
      set({
        ...EMPTY,
        conversationId: c.id,
        title: plainDashes(c.title),
        messages: c.messages.map((m) => ({
          role: m.role,
          content: m.role === 'assistant' ? plainDashes(m.content) : m.content,
          proposal: m.proposal ?? null,
          persisted: true,
        })),
      });
    } catch (e) {
      set({ loading: null });
      throw toApiError(e);
    }
  },
  forget(id: ID) {
    if (useGlobalAssistant.getState().conversationId === id) globalAssistant.reset();
  },
  patchProposal(id: ID, change: Partial<GlobalProposal>) {
    set((s) => ({
      messages: s.messages.map((m) => (m.proposal?.id === id ? { ...m, proposal: { ...m.proposal, ...change } } : m)),
    }));
  },
};

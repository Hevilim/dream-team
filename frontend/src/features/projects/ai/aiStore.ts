import { create } from 'zustand';
import {
  aiApi,
  ApiError,
  isApiError,
  qk,
  queryClient,
  streamAiChat,
  type AiChatMessage,
  type AiConversation,
  type AiPlan,
  type AiProposal,
  type ID,
  type Priority,
} from '@/api';
import { useAuthStore } from '@/stores/auth';
import { plainDashes } from '../collab/text';

/**
 * Session state of the project AI tab (client state, not server data): the assistant
 * conversation and the planner draft live here so they survive moving between project tabs
 * and keep receiving the answer while the user looks at the board. Nothing is persisted —
 * a reload starts clean, and a different account never sees the previous one's drafts.
 */

/* ---- assistant ---------------------------------------------------- */

/** One tool call the assistant made while answering (what the answer is based on). */
export interface AssistantStep {
  name: string;
  /** The server's progress hint ("Looking at tasks…"), shown while it runs. */
  label: string;
  /** Length of the answer text when the call started: the step is "running" until text follows. */
  at: number;
}

export interface AssistantMessage {
  role: 'user' | 'assistant';
  content: string;
  steps?: AssistantStep[];
  proposal?: AiProposal | null;
  /** Stored on the server (part of the conversation's history). */
  persisted?: boolean;
}

export interface AssistantState {
  /** Server conversation; set by the first `done`, then sent with every turn. */
  conversationId: ID | null;
  title: string | null;
  messages: AssistantMessage[];
  streaming: boolean;
  /** The last answer was cut short by the user. */
  stopped: boolean;
  error: ApiError | null;
  /** Opening a stored conversation. */
  loading: ID | null;
}
/* ---- planner ------------------------------------------------------ */

export interface PlanRow {
  key: string;
  selected: boolean;
  title: string;
  description: string;
  priority: Priority;
  /** `YYYY-MM-DD` or '' */
  deadline: string;
  assignee_id: ID | null;
  /** Hours, kept as typed. */
  estimate: string;
}

export type PlanSource = 'brief' | 'notes';

export interface PlannerState {
  /** Which input the next plan is generated from. */
  source: PlanSource;
  brief: string;
  /** Meeting notes for `notes-to-tasks`. */
  notes: string;
  /** Source of the plan under review. */
  planSource: PlanSource;
  status: 'compose' | 'generating' | 'review' | 'saved';
  startedAt: number | null;
  summary: string;
  rows: PlanRow[];
  error: ApiError | null;
  savedCount: number;
}

interface AiStore {
  ownerId: ID | null;
  assistants: Record<ID, AssistantState>;
  planners: Record<ID, PlannerState>;
}

const EMPTY_ASSISTANT: AssistantState = {
  conversationId: null,
  title: null,
  messages: [],
  streaming: false,
  stopped: false,
  error: null,
  loading: null,
};
const EMPTY_PLANNER: PlannerState = {
  source: 'brief',
  brief: '',
  notes: '',
  planSource: 'brief',
  status: 'compose',
  startedAt: null,
  summary: '',
  rows: [],
  error: null,
  savedCount: 0,
};

const useAiStore = create<AiStore>(() => ({ ownerId: null, assistants: {}, planners: {} }));

const controllers = new Map<string, AbortController>();
let rowSeq = 0;

function resetAll(ownerId: ID | null) {
  controllers.forEach((c) => c.abort());
  controllers.clear();
  useAiStore.setState({ ownerId, assistants: {}, planners: {} });
}

// Another account in the same tab starts with an empty AI workspace.
useAuthStore.subscribe((state) => {
  const id = state.user?.id ?? null;
  if (id !== useAiStore.getState().ownerId) resetAll(id);
});
useAiStore.setState({ ownerId: useAuthStore.getState().user?.id ?? null });

const toApiError = (e: unknown) => (isApiError(e) ? e : new ApiError(0, 'unknown', String(e)));
const bumpUsage = () => {
  void queryClient.invalidateQueries({ queryKey: qk.ai.usage });
  // The server meters a streamed answer just after the stream closes: look again shortly.
  window.setTimeout(() => void queryClient.invalidateQueries({ queryKey: qk.ai.usage }), 2000);
};

function patchAssistant(projectId: ID, change: (prev: AssistantState) => AssistantState) {
  useAiStore.setState((s) => ({
    assistants: { ...s.assistants, [projectId]: change(s.assistants[projectId] ?? EMPTY_ASSISTANT) },
  }));
}
function patchPlanner(projectId: ID, change: (prev: PlannerState) => Partial<PlannerState>) {
  useAiStore.setState((s) => {
    const prev = s.planners[projectId] ?? EMPTY_PLANNER;
    return { planners: { ...s.planners, [projectId]: { ...prev, ...change(prev) } } };
  });
}

/* ---- assistant actions -------------------------------------------- */

/** The API accepts at most 40 messages, the last one from the user. */
const MAX_HISTORY = 39;

const toWire = (messages: AssistantMessage[]): AiChatMessage[] =>
  messages
    .filter((m) => m.content.trim())
    .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));

function patchLast(projectId: ID, change: (last: AssistantMessage) => AssistantMessage) {
  patchAssistant(projectId, (prev) => {
    const last = prev.messages[prev.messages.length - 1];
    if (!last || last.role !== 'assistant') return prev;
    return { ...prev, messages: [...prev.messages.slice(0, -1), change(last)] };
  });
}

async function run(projectId: ID, history: AssistantMessage[]) {
  const key = `chat:${projectId}`;
  if (controllers.has(key)) return;
  const controller = new AbortController();
  controllers.set(key, controller);
  const { conversationId } = useAiStore.getState().assistants[projectId] ?? EMPTY_ASSISTANT;
  patchAssistant(projectId, (prev) => ({
    ...prev,
    messages: [...history, { role: 'assistant', content: '', steps: [] }],
    streaming: true,
    stopped: false,
    error: null,
  }));

  // Tokens arrive faster than the eye reads: paint at most once per frame.
  let buffer = '';
  let frame = 0;
  let length = 0;
  const flush = () => {
    frame = 0;
    if (!buffer) return;
    const delta = buffer;
    buffer = '';
    patchLast(projectId, (last) => ({ ...last, content: last.content + delta }));
  };

  let failure: ApiError | null = null;
  try {
    let wire: AiChatMessage[];
    if (conversationId) {
      // The server keeps the history; only the new question is needed.
      wire = toWire(history).slice(-1);
    } else {
      // Leading assistant turns can't open a conversation; keep the window within the API limit.
      wire = toWire(history).slice(-MAX_HISTORY);
      while (wire[0]?.role === 'assistant') wire = wire.slice(1);
    }
    await streamAiChat(
      projectId,
      wire,
      {
        signal: controller.signal,
        onDelta: (text) => {
          const clean = plainDashes(text);
          buffer += clean;
          length += clean.length;
          if (!frame) frame = requestAnimationFrame(flush);
        },
        onTool: (tool) => {
          flush();
          const at = length;
          patchLast(projectId, (last) => ({
            ...last,
            steps: [...(last.steps ?? []), { name: tool.name, label: plainDashes(tool.label), at }],
          }));
        },
        onProposal: (proposal) => {
          flush();
          patchLast(projectId, (last) => ({ ...last, proposal: { ...proposal, status: 'pending' } }));
        },
        onDone: (done) => {
          flush();
          patchAssistant(projectId, (prev) => ({
            ...prev,
            conversationId: done.conversation_id ?? prev.conversationId,
            title: done.title ? plainDashes(done.title) : prev.title,
            messages: prev.messages.map((m, i) =>
              i >= prev.messages.length - 2 ? { ...m, persisted: true } : m,
            ),
          }));
          void queryClient.invalidateQueries({ queryKey: qk.ai.conversations(projectId) });
        },
      },
      conversationId,
    );
  } catch (e) {
    failure = toApiError(e);
  } finally {
    cancelAnimationFrame(frame);
    flush();
    controllers.delete(key);
    const aborted = failure?.code === 'aborted';
    patchAssistant(projectId, (prev) => {
      const last = prev.messages[prev.messages.length - 1];
      const emptyAnswer =
        last?.role === 'assistant' && !last.content.trim() && !last.proposal && !(aborted && last.steps?.length);
      return {
        ...prev,
        // An empty answer bubble is dropped; partial text (or the steps of a stopped one) is kept.
        messages: emptyAnswer ? prev.messages.slice(0, -1) : prev.messages,
        streaming: false,
        stopped: aborted && !emptyAnswer,
        error: failure && !aborted ? failure : null,
      };
    });
    bumpUsage();
  }
}

function fromConversation(conversation: AiConversation): AssistantState {
  return {
    ...EMPTY_ASSISTANT,
    conversationId: conversation.id,
    title: plainDashes(conversation.title),
    messages: conversation.messages.map((m) => ({
      role: m.role,
      content: m.role === 'assistant' ? plainDashes(m.content) : m.content,
      proposal: m.proposal ?? null,
      persisted: true,
    })),
  };
}

export const assistant = {
  send(projectId: ID, content: string) {
    const text = content.trim();
    const state = useAiStore.getState().assistants[projectId] ?? EMPTY_ASSISTANT;
    if (!text || state.streaming || state.loading) return;
    void run(projectId, [...state.messages, { role: 'user', content: text }]);
  },
  /**
   * Ask again. An answer that was stored on the server stays in the history, so the question is
   * asked once more as a new turn; a stopped or failed answer (never stored) is replaced.
   */
  regenerate(projectId: ID) {
    const state = useAiStore.getState().assistants[projectId] ?? EMPTY_ASSISTANT;
    if (state.streaming) return;
    const last = state.messages[state.messages.length - 1];
    if (last?.role === 'assistant' && last.persisted && state.conversationId) {
      const question = [...state.messages].reverse().find((m) => m.role === 'user');
      if (question) void run(projectId, [...state.messages, { role: 'user', content: question.content }]);
      return;
    }
    const history = [...state.messages];
    while (history.length && history[history.length - 1]?.role === 'assistant') history.pop();
    if (history.length) void run(projectId, history);
  },
  stop(projectId: ID) {
    controllers.get(`chat:${projectId}`)?.abort();
  },
  /** Start a new conversation (the old one stays in the list). */
  reset(projectId: ID) {
    controllers.get(`chat:${projectId}`)?.abort();
    patchAssistant(projectId, () => EMPTY_ASSISTANT);
  },
  /** Open a stored conversation. Rejects with the API error (e.g. 404 when it was deleted). */
  async open(projectId: ID, conversationId: ID) {
    controllers.get(`chat:${projectId}`)?.abort();
    patchAssistant(projectId, (prev) => ({ ...prev, loading: conversationId }));
    try {
      const conversation = await queryClient.fetchQuery({
        queryKey: qk.ai.conversation(conversationId),
        queryFn: () => aiApi.conversation(conversationId),
        staleTime: 0,
      });
      patchAssistant(projectId, () => fromConversation(conversation));
    } catch (e) {
      patchAssistant(projectId, (prev) => ({ ...prev, loading: null }));
      throw toApiError(e);
    }
  },
  /** The conversation was deleted: leave it if it is the open one. */
  forget(projectId: ID, conversationId: ID) {
    const state = useAiStore.getState().assistants[projectId];
    if (state?.conversationId === conversationId) assistant.reset(projectId);
  },
  /** Update a proposal shown in the conversation (after apply / dismiss / expiry). */
  patchProposal(projectId: ID, proposalId: ID, change: Partial<AiProposal>) {
    patchAssistant(projectId, (prev) => ({
      ...prev,
      messages: prev.messages.map((m) =>
        m.proposal?.id === proposalId ? { ...m, proposal: { ...m.proposal, ...change } } : m,
      ),
    }));
  },
};

export function useAssistant(projectId: ID): AssistantState {
  return useAiStore((s) => s.assistants[projectId] ?? EMPTY_ASSISTANT);
}

/* ---- planner actions ---------------------------------------------- */

export const BRIEF_MIN = 20;
export const BRIEF_MAX = 6000;
export const NOTES_MIN = 20;
export const NOTES_MAX = 8000;
export const MAX_PLAN_ROWS = 50;

export const planner = {
  setBrief(projectId: ID, brief: string) {
    patchPlanner(projectId, () => ({ brief }));
  },
  setNotes(projectId: ID, notes: string) {
    patchPlanner(projectId, () => ({ notes }));
  },
  setSource(projectId: ID, source: PlanSource) {
    patchPlanner(projectId, () => ({ source, error: null }));
  },
  async generate(projectId: ID) {
    const key = `plan:${projectId}`;
    const state = useAiStore.getState().planners[projectId] ?? EMPTY_PLANNER;
    const source = state.source;
    const text = (source === 'notes' ? state.notes : state.brief).trim();
    const [min, max] = source === 'notes' ? [NOTES_MIN, NOTES_MAX] : [BRIEF_MIN, BRIEF_MAX];
    if (controllers.has(key) || text.length < min || text.length > max) return;
    const controller = new AbortController();
    controllers.set(key, controller);
    patchPlanner(projectId, () => ({ status: 'generating', startedAt: Date.now(), error: null }));
    try {
      const plan: AiPlan =
        source === 'notes'
          ? await aiApi.notesToTasks(projectId, text, controller.signal)
          : await aiApi.plan(projectId, text, controller.signal);
      patchPlanner(projectId, () => ({
        status: 'review',
        planSource: source,
        summary: plainDashes(plan.summary),
        rows: plan.tasks.map((task) => ({
          key: `r${++rowSeq}`,
          selected: true,
          title: plainDashes(task.title),
          description: plainDashes(task.description),
          priority: task.priority,
          deadline: task.deadline ?? '',
          assignee_id: task.assignee_id,
          estimate: task.estimate_hours ? String(Math.round(task.estimate_hours * 10) / 10) : '',
        })),
      }));
    } catch (e) {
      const error = toApiError(e);
      patchPlanner(projectId, () => ({
        status: 'compose',
        error: error.code === 'aborted' ? null : error,
      }));
    } finally {
      controllers.delete(key);
      bumpUsage();
    }
  },
  cancel(projectId: ID) {
    controllers.get(`plan:${projectId}`)?.abort();
  },
  updateRow(projectId: ID, key: string, change: Partial<PlanRow>) {
    patchPlanner(projectId, (prev) => ({
      rows: prev.rows.map((row) => (row.key === key ? { ...row, ...change } : row)),
    }));
  },
  removeRow(projectId: ID, key: string) {
    patchPlanner(projectId, (prev) => ({ rows: prev.rows.filter((row) => row.key !== key) }));
  },
  addRow(projectId: ID, deadline: string): string {
    const key = `r${++rowSeq}`;
    patchPlanner(projectId, (prev) => ({
      rows: [
        ...prev.rows,
        { key, selected: true, title: '', description: '', priority: 'medium', deadline, assignee_id: null, estimate: '' },
      ],
    }));
    return key;
  },
  selectAll(projectId: ID, selected: boolean) {
    patchPlanner(projectId, (prev) => ({ rows: prev.rows.map((row) => ({ ...row, selected })) }));
  },
  /** Back to the brief (keeps its text), dropping the proposed tasks. */
  discard(projectId: ID) {
    patchPlanner(projectId, () => ({ status: 'compose', rows: [], summary: '', error: null }));
  },
  markSaved(projectId: ID, savedCount: number) {
    patchPlanner(projectId, () => ({ status: 'saved', rows: [], summary: '', savedCount }));
  },
  /** Back to the composer with empty inputs (keeps the chosen source). */
  startOver(projectId: ID) {
    patchPlanner(projectId, (prev) => ({ ...EMPTY_PLANNER, source: prev.source }));
  },
};

export function usePlanner(projectId: ID): PlannerState {
  return useAiStore((s) => s.planners[projectId] ?? EMPTY_PLANNER);
}

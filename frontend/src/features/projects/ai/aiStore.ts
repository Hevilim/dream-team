import { create } from 'zustand';
import {
  aiApi,
  ApiError,
  isApiError,
  qk,
  queryClient,
  streamAiChat,
  type AiChatMessage,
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

export interface AssistantState {
  messages: AiChatMessage[];
  streaming: boolean;
  /** The last answer was cut short by the user. */
  stopped: boolean;
  error: ApiError | null;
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

export interface PlannerState {
  brief: string;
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

const EMPTY_ASSISTANT: AssistantState = { messages: [], streaming: false, stopped: false, error: null };
const EMPTY_PLANNER: PlannerState = {
  brief: '',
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

async function run(projectId: ID, history: AiChatMessage[]) {
  const key = `chat:${projectId}`;
  if (controllers.has(key)) return;
  const controller = new AbortController();
  controllers.set(key, controller);
  patchAssistant(projectId, () => ({
    messages: [...history, { role: 'assistant', content: '' }],
    streaming: true,
    stopped: false,
    error: null,
  }));

  // Tokens arrive faster than the eye reads: paint at most once per frame.
  let buffer = '';
  let frame = 0;
  const flush = () => {
    frame = 0;
    if (!buffer) return;
    const delta = buffer;
    buffer = '';
    patchAssistant(projectId, (prev) => {
      const last = prev.messages[prev.messages.length - 1];
      if (!last || last.role !== 'assistant') return prev;
      return {
        ...prev,
        messages: [...prev.messages.slice(0, -1), { ...last, content: last.content + delta }],
      };
    });
  };

  let failure: ApiError | null = null;
  try {
    // Leading assistant turns can't open a conversation; keep the window within the API limit.
    let window = history.slice(-MAX_HISTORY);
    while (window[0]?.role === 'assistant') window = window.slice(1);
    await streamAiChat(projectId, window, {
      signal: controller.signal,
      onDelta: (text) => {
        buffer += plainDashes(text);
        if (!frame) frame = requestAnimationFrame(flush);
      },
    });
  } catch (e) {
    failure = toApiError(e);
  } finally {
    cancelAnimationFrame(frame);
    flush();
    controllers.delete(key);
    const aborted = failure?.code === 'aborted';
    patchAssistant(projectId, (prev) => {
      const last = prev.messages[prev.messages.length - 1];
      const emptyAnswer = last?.role === 'assistant' && !last.content.trim();
      return {
        // An empty answer bubble is dropped; partial text is kept.
        messages: emptyAnswer ? prev.messages.slice(0, -1) : prev.messages,
        streaming: false,
        stopped: aborted && !emptyAnswer,
        error: failure && !aborted ? failure : null,
      };
    });
    bumpUsage();
  }
}

export const assistant = {
  send(projectId: ID, content: string) {
    const text = content.trim();
    const state = useAiStore.getState().assistants[projectId] ?? EMPTY_ASSISTANT;
    if (!text || state.streaming) return;
    void run(projectId, [...state.messages, { role: 'user', content: text }]);
  },
  /** Ask again: drops the last answer (if any) and re-sends the conversation up to the last question. */
  regenerate(projectId: ID) {
    const state = useAiStore.getState().assistants[projectId] ?? EMPTY_ASSISTANT;
    if (state.streaming) return;
    const history = [...state.messages];
    while (history.length && history[history.length - 1]?.role === 'assistant') history.pop();
    if (history.length) void run(projectId, history);
  },
  stop(projectId: ID) {
    controllers.get(`chat:${projectId}`)?.abort();
  },
  reset(projectId: ID) {
    controllers.get(`chat:${projectId}`)?.abort();
    patchAssistant(projectId, () => EMPTY_ASSISTANT);
  },
};

export function useAssistant(projectId: ID): AssistantState {
  return useAiStore((s) => s.assistants[projectId] ?? EMPTY_ASSISTANT);
}

/* ---- planner actions ---------------------------------------------- */

export const BRIEF_MIN = 20;
export const BRIEF_MAX = 6000;
export const MAX_PLAN_ROWS = 50;

export const planner = {
  setBrief(projectId: ID, brief: string) {
    patchPlanner(projectId, () => ({ brief }));
  },
  async generate(projectId: ID) {
    const key = `plan:${projectId}`;
    const state = useAiStore.getState().planners[projectId] ?? EMPTY_PLANNER;
    const brief = state.brief.trim();
    if (controllers.has(key) || brief.length < BRIEF_MIN || brief.length > BRIEF_MAX) return;
    const controller = new AbortController();
    controllers.set(key, controller);
    patchPlanner(projectId, () => ({ status: 'generating', startedAt: Date.now(), error: null }));
    try {
      const plan = await aiApi.plan(projectId, brief, controller.signal);
      patchPlanner(projectId, () => ({
        status: 'review',
        summary: plainDashes(plan.summary),
        rows: plan.tasks.map((task) => ({
          key: `r${++rowSeq}`,
          selected: true,
          title: plainDashes(task.title),
          description: plainDashes(task.description),
          priority: task.priority,
          deadline: task.deadline ?? '',
          assignee_id: task.assignee_id,
          estimate: task.estimate_hours ? String(task.estimate_hours) : '',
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
  startOver(projectId: ID) {
    patchPlanner(projectId, () => ({ ...EMPTY_PLANNER }));
  },
};

export function usePlanner(projectId: ID): PlannerState {
  return useAiStore((s) => s.planners[projectId] ?? EMPTY_PLANNER);
}

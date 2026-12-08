import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { api } from './client';
import { appendMessageToCache, updateCachedMessages } from './messages';
import type { ID, ISODateTime, Message, UserPublic } from './types';

/* Contract v2 D2: polls inside the project chat. */

export interface PollOption {
  id: ID;
  text: string;
  votes: number;
  voters: UserPublic[];
  /** Always `false` in WebSocket payloads: derive it from `voters`. */
  me: boolean;
}

export interface Poll {
  id: ID;
  project_id: ID;
  question: string;
  options: PollOption[];
  multiple: boolean;
  closed: boolean;
  created_by: UserPublic;
  created_at: ISODateTime;
  total_voters: number;
}

export interface PollCreateInput {
  question: string;
  /** 2 to 8 options, 1 to 200 characters, no duplicates. */
  options: string[];
  multiple?: boolean;
}

export const POLL_MIN_OPTIONS = 2;
export const POLL_MAX_OPTIONS = 8;
export const POLL_QUESTION_MAX = 300;
export const POLL_OPTION_MAX = 200;

export const pollsApi = {
  /** Creates the poll and the chat message that carries it. */
  create: (projectId: ID, input: PollCreateInput) =>
    api.post<Message>(`/projects/${projectId}/polls`, input),
  /** `option_ids` is my complete choice; an empty list retracts my vote. */
  vote: (pollId: ID, optionIds: ID[]) =>
    api.post<Poll>(`/polls/${pollId}/vote`, { option_ids: optionIds }),
  close: (pollId: ID) => api.post<Poll>(`/polls/${pollId}/close`),
};

/** Put a fresh poll into the chat message that carries it (`me` flags derived from voters). */
export function writePollToCache(qc: QueryClient, poll: Poll, viewerId: ID | null): void {
  const fixed: Poll = viewerId
    ? {
        ...poll,
        options: poll.options.map((o) => ({ ...o, me: o.voters.some((u) => u.id === viewerId) })),
      }
    : poll;
  updateCachedMessages(qc, poll.project_id, (m) =>
    m.poll?.id === poll.id ? { ...m, poll: fixed } : m,
  );
}

export function useCreatePoll(projectId: ID) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: PollCreateInput) => pollsApi.create(projectId, input),
    onSuccess: (message) => appendMessageToCache(qc, message),
  });
}

/** Vote with instant feedback; the server's poll replaces the guess, a failure rolls back. */
export function useVotePoll(projectId: ID) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ poll, optionIds }: { poll: Poll; optionIds: ID[]; me: UserPublic }) =>
      pollsApi.vote(poll.id, optionIds),
    onMutate: ({ poll, optionIds, me }) => {
      const chosen = new Set(optionIds);
      const wasVoter = poll.options.some((o) => o.voters.some((u) => u.id === me.id));
      const options = poll.options.map((o) => {
        const voters = o.voters.filter((u) => u.id !== me.id);
        if (chosen.has(o.id)) voters.push(me);
        return { ...o, voters, votes: voters.length, me: chosen.has(o.id) };
      });
      const total = poll.total_voters + (optionIds.length > 0 ? (wasVoter ? 0 : 1) : wasVoter ? -1 : 0);
      updateCachedMessages(qc, projectId, (m) =>
        m.poll?.id === poll.id ? { ...m, poll: { ...poll, options, total_voters: total } } : m,
      );
      return { poll };
    },
    onError: (_err, { me }, ctx) => {
      if (ctx?.poll) writePollToCache(qc, ctx.poll, me.id);
    },
    onSuccess: (poll, { me }) => writePollToCache(qc, poll, me.id),
  });
}

export function useClosePoll() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ poll }: { poll: Poll; viewerId: ID }) => pollsApi.close(poll.id),
    onSuccess: (poll, { viewerId }) => writePollToCache(qc, poll, viewerId),
  });
}

import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { api } from './client';
import { qk } from './keys';
import type { ID, ISODateTime, UserPublic } from './types';

/* ------------------------------------------------------------------ */
/* Types (contract v2 D3)                                              */
/* ------------------------------------------------------------------ */

export type MeetingAnswer = 'yes' | 'maybe' | 'no';

export interface MeetingSlot {
  id: ID;
  /** UTC. */
  starts_at: ISODateTime;
  yes: UserPublic[];
  maybe: UserPublic[];
  /** The caller's own answer; other people's "no" is not visible. */
  me: MeetingAnswer | null;
}

export interface Meeting {
  id: ID;
  project_id: ID;
  title: string;
  duration_minutes: number;
  /** Sorted by `starts_at`. */
  slots: MeetingSlot[];
  chosen_slot_id: ID | null;
  created_by: UserPublic;
  created_at: ISODateTime;
}

export interface MeetingCreateInput {
  title: string;
  /** 5 to 600. */
  duration_minutes: number;
  /** 2 to 12 distinct ISO datetimes. */
  slots: string[];
}

/* ------------------------------------------------------------------ */
/* Endpoints + keys                                                    */
/* ------------------------------------------------------------------ */

export const meetingsApi = {
  list: (projectId: ID) => api.get<Meeting[]>(`/projects/${projectId}/meetings`),
  create: (projectId: ID, input: MeetingCreateInput) =>
    api.post<Meeting>(`/projects/${projectId}/meetings`, input),
  /** Upserts only the listed slots. */
  respond: (id: ID, answers: { slot_id: ID; answer: MeetingAnswer }[]) =>
    api.post<Meeting>(`/meetings/${id}/respond`, { answers }),
  /** Creator or manager; may be repeated with another slot. */
  choose: (id: ID, slot_id: ID) => api.post<Meeting>(`/meetings/${id}/choose`, { slot_id }),
  remove: (id: ID) => api.delete(`/meetings/${id}`),
};

export const meetingsKeys = {
  list: (projectId: ID) => [...qk.projects.detail(projectId), 'meetings'] as const,
};

function writeMeeting(qc: QueryClient, meeting: Meeting) {
  qc.setQueryData<Meeting[]>(meetingsKeys.list(meeting.project_id), (list) => {
    if (!list) return list;
    return list.some((m) => m.id === meeting.id)
      ? list.map((m) => (m.id === meeting.id ? meeting : m))
      : [meeting, ...list];
  });
}

/* ------------------------------------------------------------------ */
/* Hooks                                                               */
/* ------------------------------------------------------------------ */

export function useProjectMeetings(projectId: ID | undefined) {
  return useQuery({
    queryKey: meetingsKeys.list(projectId ?? ''),
    queryFn: () => meetingsApi.list(projectId as ID),
    enabled: Boolean(projectId),
  });
}

export function useCreateMeeting(projectId: ID) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: MeetingCreateInput) => meetingsApi.create(projectId, input),
    onSuccess: (meeting) => writeMeeting(qc, meeting),
  });
}

/** One answer for one slot; optimistic (the grid changes immediately). */
export function useRespondMeeting(projectId: ID, me: UserPublic | null) {
  const qc = useQueryClient();
  const key = meetingsKeys.list(projectId);
  return useMutation({
    mutationFn: ({ meetingId, slotId, answer }: { meetingId: ID; slotId: ID; answer: MeetingAnswer }) =>
      meetingsApi.respond(meetingId, [{ slot_id: slotId, answer }]),
    onMutate: async ({ meetingId, slotId, answer }) => {
      await qc.cancelQueries({ queryKey: key });
      const snapshot = qc.getQueryData<Meeting[]>(key);
      if (me) {
        qc.setQueryData<Meeting[]>(key, (list) =>
          list?.map((m) =>
            m.id !== meetingId
              ? m
              : {
                  ...m,
                  slots: m.slots.map((s) => {
                    if (s.id !== slotId) return s;
                    const yes = s.yes.filter((u) => u.id !== me.id);
                    const maybe = s.maybe.filter((u) => u.id !== me.id);
                    if (answer === 'yes') yes.push(me);
                    if (answer === 'maybe') maybe.push(me);
                    return { ...s, yes, maybe, me: answer };
                  }),
                },
          ),
        );
      }
      return { snapshot };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.snapshot) qc.setQueryData(key, ctx.snapshot);
    },
    onSuccess: (meeting) => writeMeeting(qc, meeting),
  });
}

export function useChooseMeetingSlot() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ meetingId, slotId }: { meetingId: ID; slotId: ID }) =>
      meetingsApi.choose(meetingId, slotId),
    onSuccess: (meeting) => writeMeeting(qc, meeting),
  });
}

export function useDeleteMeeting(projectId: ID) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: ID) => meetingsApi.remove(id),
    onSuccess: (_void, id) =>
      qc.setQueryData<Meeting[]>(meetingsKeys.list(projectId), (list) =>
        list?.filter((m) => m.id !== id),
      ),
  });
}

/* ------------------------------------------------------------------ */
/* Realtime                                                            */
/* ------------------------------------------------------------------ */

type On = <K extends 'meeting.updated' | 'meeting.deleted'>(
  type: K,
  handler: (data: { project_id: ID; meeting_id: ID }) => void,
) => () => void;

/** The event carries only ids: refetch the list (answers of everyone, `me` stays correct). */
export function bindMeetingsRealtime(qc: QueryClient, on: On): Array<() => void> {
  return [
    on('meeting.updated', ({ project_id }) => {
      void qc.invalidateQueries({ queryKey: meetingsKeys.list(project_id) });
    }),
    on('meeting.deleted', ({ project_id, meeting_id }) => {
      qc.setQueryData<Meeting[]>(meetingsKeys.list(project_id), (list) =>
        list?.filter((m) => m.id !== meeting_id),
      );
    }),
  ];
}

import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { api } from './client';
import { qk } from './keys';
import type { ID, ISODateTime, UserPublic } from './types';

/* ------------------------------------------------------------------ */
/* Types (contract v2 D1)                                              */
/* ------------------------------------------------------------------ */

export interface Note {
  id: ID;
  project_id: ID;
  title: string;
  /** Markdown, up to 50 000 characters. */
  content: string;
  author: UserPublic;
  /** Last person who changed the title or the content. */
  updated_by: UserPublic;
  is_pinned: boolean;
  created_at: ISODateTime;
  /** Changes only when the title or the content change (not on pin). */
  updated_at: ISODateTime;
}

export type NoteSummary = Omit<Note, 'content'> & {
  /** Up to 160 characters of plain text. */
  excerpt: string;
};

export interface NoteCreateInput {
  title: string;
  content?: string;
}

export interface NoteUpdateInput {
  title?: string;
  content?: string;
  is_pinned?: boolean;
  /** `updated_at` of the version being edited → 409 `edit_conflict` when someone saved meanwhile. */
  base_updated_at?: ISODateTime;
}

export interface NoteAiSummary {
  summary: string;
  /** At most 10. */
  action_items: string[];
}

/* ------------------------------------------------------------------ */
/* Endpoints + keys                                                    */
/* ------------------------------------------------------------------ */

export const notesApi = {
  list: (projectId: ID) => api.get<NoteSummary[]>(`/projects/${projectId}/notes`),
  create: (projectId: ID, input: NoteCreateInput) =>
    api.post<Note>(`/projects/${projectId}/notes`, input),
  get: (id: ID) => api.get<Note>(`/notes/${id}`),
  update: (id: ID, input: NoteUpdateInput) => api.patch<Note>(`/notes/${id}`, input),
  /** Author or project manager. */
  remove: (id: ID) => api.delete(`/notes/${id}`),
  summarize: (id: ID) => api.post<NoteAiSummary>(`/notes/${id}/ai/summarize`),
};

export const notesKeys = {
  /** Under the project subtree, so `project.updated` refreshes it too. */
  list: (projectId: ID) => [...qk.projects.detail(projectId), 'notes'] as const,
  detail: (id: ID) => ['notes', 'detail', id] as const,
};

const toSummary = (note: Note): NoteSummary => {
  const { content, ...rest } = note;
  const excerpt = content
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[#>*_`~[\]()-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return { ...rest, excerpt: excerpt.length > 160 ? `${excerpt.slice(0, 159)}…` : excerpt };
};

const sortNotes = (list: NoteSummary[]) =>
  [...list].sort((a, b) =>
    a.is_pinned !== b.is_pinned
      ? a.is_pinned
        ? -1
        : 1
      : b.updated_at.localeCompare(a.updated_at),
  );

/** Put a note (fresh from the server) into the detail cache and the project's list. */
export function writeNoteToCache(qc: QueryClient, note: Note): void {
  qc.setQueryData(notesKeys.detail(note.id), note);
  qc.setQueryData<NoteSummary[]>(notesKeys.list(note.project_id), (list) => {
    if (!list) return list;
    const summary = toSummary(note);
    return sortNotes([summary, ...list.filter((n) => n.id !== note.id)]);
  });
}

/* ------------------------------------------------------------------ */
/* Hooks                                                               */
/* ------------------------------------------------------------------ */

export function useProjectNotes(projectId: ID | undefined) {
  return useQuery({
    queryKey: notesKeys.list(projectId ?? ''),
    queryFn: () => notesApi.list(projectId as ID),
    enabled: Boolean(projectId),
  });
}

export function useNote(id: ID | undefined) {
  return useQuery({
    queryKey: notesKeys.detail(id ?? ''),
    queryFn: () => notesApi.get(id as ID),
    enabled: Boolean(id),
    // A newer version is announced on the page, never swapped in under the reader / editor.
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    staleTime: Infinity,
  });
}

export function useCreateNote(projectId: ID) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: NoteCreateInput) => notesApi.create(projectId, input),
    onSuccess: (note) => writeNoteToCache(qc, note),
  });
}

/** Save a note. Pass `base_updated_at` to get 409 `edit_conflict` instead of overwriting. */
export function useUpdateNote() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...input }: NoteUpdateInput & { id: ID }) => notesApi.update(id, input),
    onSuccess: (note) => writeNoteToCache(qc, note),
  });
}

/** Pin / unpin, optimistic in the list. */
export function useToggleNotePin(projectId: ID) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, is_pinned }: { id: ID; is_pinned: boolean }) =>
      notesApi.update(id, { is_pinned }),
    onMutate: async ({ id, is_pinned }) => {
      const key = notesKeys.list(projectId);
      await qc.cancelQueries({ queryKey: key });
      const snapshot = qc.getQueryData<NoteSummary[]>(key);
      qc.setQueryData<NoteSummary[]>(key, (list) =>
        list ? sortNotes(list.map((n) => (n.id === id ? { ...n, is_pinned } : n))) : list,
      );
      qc.setQueryData<Note>(notesKeys.detail(id), (note) => (note ? { ...note, is_pinned } : note));
      return { snapshot };
    },
    onError: (_err, { id, is_pinned }, ctx) => {
      if (ctx?.snapshot) qc.setQueryData(notesKeys.list(projectId), ctx.snapshot);
      qc.setQueryData<Note>(notesKeys.detail(id), (note) =>
        note ? { ...note, is_pinned: !is_pinned } : note,
      );
    },
    onSuccess: (note) => writeNoteToCache(qc, note),
  });
}

export function useDeleteNote(projectId: ID) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: ID) => notesApi.remove(id),
    onSuccess: (_void, id) => {
      qc.setQueryData<NoteSummary[]>(notesKeys.list(projectId), (list) =>
        list?.filter((n) => n.id !== id),
      );
      qc.removeQueries({ queryKey: notesKeys.detail(id) });
    },
  });
}

export function useSummarizeNote() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: ID) => notesApi.summarize(id),
    onSettled: () => qc.invalidateQueries({ queryKey: qk.ai.usage }),
  });
}

/* ------------------------------------------------------------------ */
/* Realtime                                                            */
/* ------------------------------------------------------------------ */

type On = <K extends 'note.updated' | 'note.deleted'>(
  type: K,
  handler: (data: { project_id: ID; note_id: ID }) => void,
) => () => void;

/**
 * `note.updated` refreshes the list; the open note is NOT refetched automatically (the
 * note page shows "a newer version is available" instead, so typing is never clobbered).
 */
export function bindNotesRealtime(qc: QueryClient, on: On): Array<() => void> {
  return [
    on('note.updated', ({ project_id }) => {
      void qc.invalidateQueries({ queryKey: notesKeys.list(project_id) });
    }),
    on('note.deleted', ({ project_id, note_id }) => {
      qc.setQueryData<NoteSummary[]>(notesKeys.list(project_id), (list) =>
        list?.filter((n) => n.id !== note_id),
      );
    }),
  ];
}

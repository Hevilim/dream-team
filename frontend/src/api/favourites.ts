import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from './client';
import { toastError } from './errors';
import { qk } from './keys';
import { writeProjectToCache } from './projects';
import type { ID, Project } from './types';

/* Favourite (starred) projects (contract v2 E5). */

export const favouritesApi = {
  /** Both calls are idempotent and answer with the project. */
  star: (id: ID) => api.post<Project>(`/projects/${id}/star`),
  unstar: (id: ID) => api.delete<Project>(`/projects/${id}/star`),
};

/** Starred first (stable otherwise) — the order `GET /projects` uses. */
export function starredFirst<T extends Pick<Project, 'is_starred'>>(list: readonly T[]): T[] {
  return [...list].sort((a, b) => Number(Boolean(b.is_starred)) - Number(Boolean(a.is_starred)));
}

function patchStar(qc: ReturnType<typeof useQueryClient>, id: ID, starred: boolean) {
  const patch = (p: Project) => (p.id === id ? { ...p, is_starred: starred } : p);
  qc.setQueryData<Project>(qk.projects.info(id), (p) => (p ? patch(p) : p));
  qc.setQueriesData<Project[]>({ queryKey: qk.projects.lists() }, (list) =>
    list ? starredFirst(list.map(patch)) : list,
  );
}

/** Optimistic star toggle: the icon and the list order change at once. */
export function useToggleStar() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, starred }: { id: ID; starred: boolean }) =>
      starred ? favouritesApi.star(id) : favouritesApi.unstar(id),
    onMutate: async ({ id, starred }) => {
      await qc.cancelQueries({ queryKey: qk.projects.lists() });
      patchStar(qc, id, starred);
    },
    onError: (err, { id, starred }) => {
      patchStar(qc, id, !starred);
      toastError(err);
    },
    onSuccess: (project) => {
      writeProjectToCache(qc, project);
      qc.setQueriesData<Project[]>({ queryKey: qk.projects.lists() }, (list) =>
        list ? starredFirst(list) : list,
      );
    },
  });
}

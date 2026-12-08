import { useMutation } from '@tanstack/react-query';
import { api, downloadBlob, saveBlob } from './client';
import type { ID } from './types';

/* ------------------------------------------------------------------ */
/* Project exports (contract v2 D7)                                    */
/* ------------------------------------------------------------------ */

export const exportsApi = {
  /** UTF-8 with BOM, English headers. */
  tasksCsv: (projectId: ID) => downloadBlob(`/projects/${projectId}/export/tasks.csv`),
  /** In the caller's language; contribution section only for managers. */
  reportPdf: (projectId: ID) => downloadBlob(`/projects/${projectId}/export/report.pdf`),
};

const safeName = (name: string) =>
  name
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80) || 'project';

/** Download and save `tasks.csv` / `report.pdf` (the server's file name when exposed). */
export function useProjectExport(projectId: ID, projectName: string) {
  return useMutation({
    mutationFn: async (kind: 'csv' | 'pdf') => {
      const { blob, filename } =
        kind === 'csv' ? await exportsApi.tasksCsv(projectId) : await exportsApi.reportPdf(projectId);
      const fallback = `${safeName(projectName)} - ${kind === 'csv' ? 'tasks.csv' : 'report.pdf'}`;
      saveBlob(blob, filename ?? fallback);
      return kind;
    },
  });
}

/* ------------------------------------------------------------------ */
/* Personal calendar feed                                               */
/* ------------------------------------------------------------------ */

export const calendarFeedApi = {
  /** Creates or rotates the token: the previous URL stops working. The URL is shown once. */
  create: () => api.post<{ url: string }>('/users/me/calendar-token'),
  revoke: () => api.delete('/users/me/calendar-token'),
};

export function useCreateCalendarToken() {
  return useMutation({ mutationFn: calendarFeedApi.create });
}

export function useRevokeCalendarToken() {
  return useMutation({ mutationFn: calendarFeedApi.revoke });
}

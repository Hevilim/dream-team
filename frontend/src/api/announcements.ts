import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { api } from './client';
import { qk } from './keys';
import type { ID, ISODateTime } from './types';

/* Announcements from the administrators (contract v2 E4). */

export type AnnouncementLevel = 'info' | 'warning';

export interface Announcement {
  id: ID;
  title: string;
  body: string;
  level: AnnouncementLevel;
  starts_at: ISODateTime | null;
  ends_at: ISODateTime | null;
  created_at: ISODateTime;
}

export interface AnnouncementInput {
  title: string;
  body?: string;
  level?: AnnouncementLevel;
  starts_at?: ISODateTime | null;
  ends_at?: ISODateTime | null;
}

export const announcementsApi = {
  /** Currently active, for every signed-in user. */
  active: () => api.get<Announcement[]>('/announcements/active'),
  /** Admin: all, including scheduled and finished ones. */
  list: () => api.get<Announcement[]>('/admin/announcements'),
  create: (input: AnnouncementInput) => api.post<Announcement>('/admin/announcements', input),
  remove: (id: ID) => api.delete(`/admin/announcements/${id}`),
};

export function useActiveAnnouncements() {
  return useQuery({
    queryKey: qk.platform.announcements,
    queryFn: announcementsApi.active,
    staleTime: 5 * 60_000,
    // Scheduled ones start and finished ones end without an event.
    refetchInterval: 10 * 60_000,
  });
}

export function useAdminAnnouncements() {
  return useQuery({ queryKey: qk.adminPlatform.announcements, queryFn: announcementsApi.list });
}

function useInvalidateAnnouncements() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: qk.adminPlatform.announcements });
    void qc.invalidateQueries({ queryKey: qk.platform.announcements });
  };
}

export function useCreateAnnouncement() {
  const invalidate = useInvalidateAnnouncements();
  return useMutation({ mutationFn: announcementsApi.create, onSuccess: invalidate });
}

export function useDeleteAnnouncement() {
  const qc = useQueryClient();
  const invalidate = useInvalidateAnnouncements();
  return useMutation({
    mutationFn: announcementsApi.remove,
    onSuccess: (_res, id) => {
      removeAnnouncementFromCache(qc, id);
      invalidate();
    },
  });
}

/* ---- realtime (`announcement.new` / `announcement.deleted`) -------- */
export function addAnnouncementToCache(qc: QueryClient, announcement: Announcement): void {
  qc.setQueryData<Announcement[]>(qk.platform.announcements, (list) =>
    list ? [announcement, ...list.filter((a) => a.id !== announcement.id)] : [announcement],
  );
  void qc.invalidateQueries({ queryKey: qk.adminPlatform.announcements });
}

export function removeAnnouncementFromCache(qc: QueryClient, id: ID): void {
  qc.setQueryData<Announcement[]>(qk.platform.announcements, (list) =>
    list?.filter((a) => a.id !== id),
  );
  qc.setQueryData<Announcement[]>(qk.adminPlatform.announcements, (list) =>
    list?.filter((a) => a.id !== id),
  );
}

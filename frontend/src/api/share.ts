import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './client';
import { qk } from './keys';
import type { Contribution } from './contribution';
import type { DayCount, ID, ISODate, ISODateTime, Priority, Progress, TaskStatus, UserPublic } from './types';

/* ------------------------------------------------------------------ */
/* Types (contract v2 D6)                                              */
/* ------------------------------------------------------------------ */

export interface ShareLink {
  token: string;
  /** `{FRONTEND_URL}/share/{token}` */
  url: string;
  include_contribution: boolean;
  expires_at: ISODateTime | null;
  created_at: ISODateTime;
  views: number;
}

export interface ShareLinkInput {
  include_contribution: boolean;
  /** 1..365, omitted = never expires. */
  expires_in_days?: number;
}

export interface PublicShare {
  project: { name: string; description: string; start_date: ISODate; deadline: ISODate; color: string };
  progress: Progress;
  members: { user: UserPublic; progress: Progress }[];
  /** At most 500. */
  tasks: {
    title: string;
    status: TaskStatus;
    priority: Priority;
    deadline: ISODate | null;
    assignee: UserPublic | null;
  }[];
  completed_by_day: DayCount[];
  contribution?: Contribution | null;
  generated_at: ISODateTime;
}

/* ------------------------------------------------------------------ */
/* Endpoints + hooks                                                   */
/* ------------------------------------------------------------------ */

export const shareApi = {
  get: (projectId: ID) => api.get<ShareLink | null>(`/projects/${projectId}/share`),
  /** Replaces the existing link (new token, views reset). */
  create: (projectId: ID, input: ShareLinkInput) =>
    api.post<ShareLink>(`/projects/${projectId}/share`, input),
  revoke: (projectId: ID) => api.delete(`/projects/${projectId}/share`),
  /** Public, no token sent. Unknown, revoked and expired answer the same 404. */
  publicGet: (token: string) =>
    api.get<PublicShare>(`/public/share/${encodeURIComponent(token)}`, { auth: false }),
};

export const shareKeys = {
  link: (projectId: ID) => [...qk.projects.detail(projectId), 'share'] as const,
  public: (token: string) => ['public-share', token] as const,
};

/** Manager only (a member gets 403). */
export function useShareLink(projectId: ID | undefined, enabled = true) {
  return useQuery({
    queryKey: shareKeys.link(projectId ?? ''),
    queryFn: () => shareApi.get(projectId as ID),
    enabled: Boolean(projectId) && enabled,
  });
}

export function useCreateShareLink(projectId: ID) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: ShareLinkInput) => shareApi.create(projectId, input),
    onSuccess: (link) => qc.setQueryData(shareKeys.link(projectId), link),
  });
}

export function useRevokeShareLink(projectId: ID) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => shareApi.revoke(projectId),
    onSuccess: () => qc.setQueryData(shareKeys.link(projectId), null),
  });
}

export function usePublicShare(token: string | undefined) {
  return useQuery({
    queryKey: shareKeys.public(token ?? ''),
    queryFn: () => shareApi.publicGet(token as string),
    enabled: Boolean(token),
    retry: (count, err) => (err as { status?: number })?.status !== 404 && count < 2,
    refetchOnWindowFocus: false,
  });
}

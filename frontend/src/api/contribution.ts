import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './client';
import { qk } from './keys';
import type { ID, ISODate, ISODateTime, UserPublic } from './types';

/* ------------------------------------------------------------------ */
/* Types (contract v2 D6)                                              */
/* ------------------------------------------------------------------ */

export interface ContributionMember {
  user: UserPublic;
  tasks_done: number;
  tasks_total: number;
  tasks_overdue: number;
  /** Integer 0..100. */
  on_time_rate: number;
  estimate_hours_done: number;
  comments: number;
  messages: number;
  files: number;
  /** Weighted share of completed work, one decimal. */
  share_percent: number;
  last_active_at: ISODateTime | null;
}

export interface ContributionWeek {
  week_start: ISODate;
  by_user: { user_id: ID; done: number }[];
}

export type FairnessVerdict = 'balanced' | 'uneven' | 'very_uneven';

export interface Contribution {
  members: ContributionMember[];
  /** Last 8 weeks, every member in every week. */
  timeline: ContributionWeek[];
  fairness: { gini: number; verdict: FairnessVerdict };
}

export interface ContributionReport {
  generated_at: ISODateTime;
  summary: string;
  per_member: { user_id: ID; note: string }[];
  suggestions: string[];
}

/* ------------------------------------------------------------------ */
/* Endpoints + hooks                                                   */
/* ------------------------------------------------------------------ */

export const contributionApi = {
  get: (projectId: ID) => api.get<Contribution>(`/projects/${projectId}/contribution`),
  /** Manager; AI, metered. */
  report: (projectId: ID) =>
    api.post<ContributionReport>(`/projects/${projectId}/ai/contribution-report`),
};

export const contributionKeys = {
  detail: (projectId: ID) => [...qk.projects.detail(projectId), 'contribution'] as const,
};

export function useContribution(projectId: ID | undefined) {
  return useQuery({
    queryKey: contributionKeys.detail(projectId ?? ''),
    queryFn: () => contributionApi.get(projectId as ID),
    enabled: Boolean(projectId),
  });
}

export function useContributionReport(projectId: ID) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => contributionApi.report(projectId),
    onSettled: () => qc.invalidateQueries({ queryKey: qk.ai.usage }),
  });
}

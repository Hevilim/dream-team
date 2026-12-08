import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuthStore } from '@/stores/auth';
import { api } from './client';
import { qk } from './keys';
import type { ISODate, ISODateTime, User } from './types';

/* Onboarding checklist, achievements and personal stats (contract v2 E3). */

export const ACHIEVEMENT_KEYS = [
  'first_task_done',
  'ten_tasks_done',
  'fifty_tasks_done',
  'streak_3',
  'streak_7',
  'early_bird',
  'on_time_10',
  'team_player',
  'planner',
] as const;
export type AchievementKey = (typeof ACHIEVEMENT_KEYS)[number];

export interface Achievement {
  key: AchievementKey;
  unlocked_at: ISODateTime | null;
  /** Equals `goal` once unlocked. */
  progress: number;
  goal: number;
}

export interface UserStats {
  done_total: number;
  done_this_week: number;
  /** Days in a row with at least one completed task. */
  streak_days: number;
  /** 0..100 among completed tasks that had a deadline. */
  on_time_rate: number;
  /** 84 days (12 weeks), oldest first. */
  by_day: { date: ISODate; count: number }[];
}

export const achievementsApi = {
  list: () => api.get<Achievement[]>('/users/me/achievements'),
  stats: () => api.get<UserStats>('/users/me/stats'),
  dismissOnboarding: () => api.post<User>('/users/me/onboarding/dismiss'),
};

export function useAchievements() {
  return useQuery({ queryKey: qk.platform.achievements, queryFn: achievementsApi.list });
}

export function useMyStats() {
  return useQuery({ queryKey: qk.platform.stats, queryFn: achievementsApi.stats });
}

/** Hides the getting-started card for good (optimistic: the card goes away at once). */
export function useDismissOnboarding() {
  const qc = useQueryClient();
  const write = (user: User) => {
    useAuthStore.getState().setUser(user);
    qc.setQueryData(qk.me, user);
  };
  return useMutation({
    mutationFn: achievementsApi.dismissOnboarding,
    onMutate: () => {
      const prev = useAuthStore.getState().user;
      if (prev?.onboarding) write({ ...prev, onboarding: { ...prev.onboarding, dismissed: true } });
      return { prev };
    },
    onError: (_err, _v, ctx) => {
      if (ctx?.prev) write(ctx.prev);
    },
    onSuccess: write,
  });
}

import { create } from 'zustand';
import type { ID } from '@/api/types';

interface PresenceState {
  /** project id → ids of users currently online in that project. */
  byProject: Record<ID, ID[]>;
  set: (projectId: ID, userIds: ID[]) => void;
  reset: () => void;
}

export const usePresenceStore = create<PresenceState>((set) => ({
  byProject: {},
  set: (projectId, userIds) =>
    set((s) => ({ byProject: { ...s.byProject, [projectId]: userIds } })),
  reset: () => set({ byProject: {} }),
}));

const EMPTY: ID[] = [];

/** Ids of users online in a project (live). */
export function useOnlineUserIds(projectId: ID | undefined): ID[] {
  return usePresenceStore((s) => (projectId ? (s.byProject[projectId] ?? EMPTY) : EMPTY));
}

/** Whether one user is online in a project (live). */
export function useIsOnline(projectId: ID | undefined, userId: ID | undefined): boolean {
  return usePresenceStore((s) =>
    Boolean(projectId && userId && s.byProject[projectId]?.includes(userId)),
  );
}

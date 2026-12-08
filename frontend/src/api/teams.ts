import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './client';
import { qk } from './keys';
import type { ID, Invitation, ScopedRole, Team, TeamDetail, TeamInput, TeamMember } from './types';

export const teamsApi = {
  list: () => api.get<Team[]>('/teams'),
  create: (input: TeamInput) => api.post<TeamDetail>('/teams', input),
  get: (id: ID) => api.get<TeamDetail>(`/teams/${id}`),
  update: (id: ID, input: Partial<TeamInput>) => api.patch<TeamDetail>(`/teams/${id}`, input),
  remove: (id: ID) => api.delete(`/teams/${id}`),
  /** Pending invitations of a team (team manager only). */
  invitations: (id: ID) => api.get<Invitation[]>(`/teams/${id}/invitations`),
  /** 409 `already_member` / `already_invited`. */
  invite: (id: ID, user_id: ID) => api.post<Invitation>(`/teams/${id}/invitations`, { user_id }),
  cancelInvitation: (id: ID, invitationId: ID) =>
    api.delete(`/teams/${id}/invitations/${invitationId}`),
  setMemberRole: (id: ID, userId: ID, role: ScopedRole) =>
    api.patch<TeamMember>(`/teams/${id}/members/${userId}`, { role }),
  /** Manager removes a member, or a member leaves (own id). 409 `last_manager`. */
  removeMember: (id: ID, userId: ID) => api.delete(`/teams/${id}/members/${userId}`),
};

export const invitationsApi = {
  /** My pending invitations. */
  mine: () => api.get<Invitation[]>('/invitations'),
  accept: (id: ID) => api.post<Invitation>(`/invitations/${id}/accept`),
  reject: (id: ID) => api.post<Invitation>(`/invitations/${id}/reject`),
};

/* ---- queries ------------------------------------------------------ */
export function useTeams() {
  return useQuery({ queryKey: qk.teams.list(), queryFn: teamsApi.list });
}

export function useTeam(id: ID | undefined) {
  return useQuery({
    queryKey: qk.teams.detail(id ?? ''),
    queryFn: () => teamsApi.get(id as ID),
    enabled: Boolean(id),
  });
}

export function useTeamInvitations(id: ID | undefined, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: qk.teams.invitations(id ?? ''),
    queryFn: () => teamsApi.invitations(id as ID),
    enabled: Boolean(id) && (options.enabled ?? true),
  });
}

export function useMyInvitations() {
  return useQuery({ queryKey: qk.invitations.mine, queryFn: invitationsApi.mine });
}

/* ---- mutations ---------------------------------------------------- */
export function useCreateTeam() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: teamsApi.create,
    onSuccess: (team) => {
      qc.setQueryData(qk.teams.detail(team.id), team);
      return qc.invalidateQueries({ queryKey: qk.teams.list() });
    },
  });
}

export function useUpdateTeam(id: ID) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Partial<TeamInput>) => teamsApi.update(id, input),
    onSuccess: (team) => {
      qc.setQueryData(qk.teams.detail(id), team);
      return qc.invalidateQueries({ queryKey: qk.teams.list() });
    },
  });
}

export function useDeleteTeam() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: teamsApi.remove,
    onSuccess: (_void, id) => {
      qc.removeQueries({ queryKey: qk.teams.detail(id) });
      // Projects reachable only through this team disappear as well.
      void qc.invalidateQueries({ queryKey: qk.projects.all });
      return qc.invalidateQueries({ queryKey: qk.teams.list() });
    },
  });
}

export function useInviteToTeam(teamId: ID) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (userId: ID) => teamsApi.invite(teamId, userId),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.teams.invitations(teamId) }),
  });
}

export function useCancelInvitation(teamId: ID) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (invitationId: ID) => teamsApi.cancelInvitation(teamId, invitationId),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.teams.invitations(teamId) }),
  });
}

export function useSetTeamMemberRole(teamId: ID) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, role }: { userId: ID; role: ScopedRole }) =>
      teamsApi.setMemberRole(teamId, userId, role),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.teams.all }),
  });
}

/** Remove a member or leave the team (pass your own id). */
export function useRemoveTeamMember(teamId: ID) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (userId: ID) => teamsApi.removeMember(teamId, userId),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qk.projects.all });
      return qc.invalidateQueries({ queryKey: qk.teams.all });
    },
  });
}

function useRespondToInvitation(action: 'accept' | 'reject') {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: ID) => invitationsApi[action](id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qk.invitations.mine });
      if (action === 'accept') {
        void qc.invalidateQueries({ queryKey: qk.teams.all });
        void qc.invalidateQueries({ queryKey: qk.projects.all });
      }
    },
  });
}
export const useAcceptInvitation = () => useRespondToInvitation('accept');
export const useRejectInvitation = () => useRespondToInvitation('reject');

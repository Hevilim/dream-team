import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { api } from './client';
import { qk } from './keys';
import type {
  Dashboard,
  ID,
  Project,
  ProjectCreateInput,
  ProjectMember,
  ProjectStatus,
  ProjectUpdateInput,
  ScopedRole,
  Team,
} from './types';

export const projectsApi = {
  /** Everything I can access. */
  list: (status?: ProjectStatus) => api.get<Project[]>('/projects', { query: { status } }),
  create: (input: ProjectCreateInput) => api.post<Project>('/projects', input),
  get: (id: ID) => api.get<Project>(`/projects/${id}`),
  update: (id: ID, input: ProjectUpdateInput) => api.patch<Project>(`/projects/${id}`, input),
  /** Cascades tasks, files and messages. */
  remove: (id: ID) => api.delete(`/projects/${id}`),
  /** Effective members: direct + via teams, de-duplicated. */
  members: (id: ID) => api.get<ProjectMember[]>(`/projects/${id}/members`),
  addMember: (id: ID, user_id: ID, role?: ScopedRole) =>
    api.post<ProjectMember>(`/projects/${id}/members`, { user_id, role }),
  /** 409 `last_manager`. */
  setMemberRole: (id: ID, userId: ID, role: ScopedRole) =>
    api.patch<ProjectMember>(`/projects/${id}/members/${userId}`, { role }),
  removeMember: (id: ID, userId: ID) => api.delete(`/projects/${id}/members/${userId}`),
  teams: (id: ID) => api.get<Team[]>(`/projects/${id}/teams`),
  assignTeam: (id: ID, team_id: ID) => api.post<Team>(`/projects/${id}/teams`, { team_id }),
  unassignTeam: (id: ID, teamId: ID) => api.delete(`/projects/${id}/teams/${teamId}`),
  dashboard: (id: ID) => api.get<Dashboard>(`/projects/${id}/dashboard`),
};

/** Write a project into the detail cache and every cached list that contains it. */
export function writeProjectToCache(qc: QueryClient, project: Project): void {
  qc.setQueryData(qk.projects.info(project.id), project);
  qc.setQueriesData<Project[]>({ queryKey: qk.projects.lists() }, (list) =>
    list?.map((p) => (p.id === project.id ? project : p)),
  );
}

/* ---- queries ------------------------------------------------------ */
export function useProjects(status?: ProjectStatus) {
  return useQuery({ queryKey: qk.projects.list(status), queryFn: () => projectsApi.list(status) });
}

export function useProject(id: ID | undefined) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: qk.projects.info(id ?? ''),
    queryFn: () => projectsApi.get(id as ID),
    enabled: Boolean(id),
    // Show the list entry instantly while the detail request is in flight.
    placeholderData: () => {
      for (const [, list] of qc.getQueriesData<Project[]>({ queryKey: qk.projects.lists() })) {
        const hit = list?.find((p) => p.id === id);
        if (hit) return hit;
      }
      return undefined;
    },
  });
}

export function useProjectMembers(id: ID | undefined) {
  return useQuery({
    queryKey: qk.projects.members(id ?? ''),
    queryFn: () => projectsApi.members(id as ID),
    enabled: Boolean(id),
  });
}

export function useProjectTeams(id: ID | undefined) {
  return useQuery({
    queryKey: qk.projects.teams(id ?? ''),
    queryFn: () => projectsApi.teams(id as ID),
    enabled: Boolean(id),
  });
}

export function useProjectDashboard(id: ID | undefined) {
  return useQuery({
    queryKey: qk.projects.dashboard(id ?? ''),
    queryFn: () => projectsApi.dashboard(id as ID),
    enabled: Boolean(id),
  });
}

/* ---- mutations ---------------------------------------------------- */
export function useCreateProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: projectsApi.create,
    onSuccess: (project) => {
      qc.setQueryData(qk.projects.info(project.id), project);
      return qc.invalidateQueries({ queryKey: qk.projects.lists() });
    },
  });
}

export function useUpdateProject(id: ID) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: ProjectUpdateInput) => projectsApi.update(id, input),
    onSuccess: (project) => {
      writeProjectToCache(qc, project);
      void qc.invalidateQueries({ queryKey: qk.projects.lists() });
      void qc.invalidateQueries({ queryKey: qk.projects.dashboard(id) });
      void qc.invalidateQueries({ queryKey: qk.portfolio });
    },
  });
}

export function useDeleteProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: projectsApi.remove,
    onSuccess: (_void, id) => {
      qc.removeQueries({ queryKey: qk.projects.detail(id) });
      qc.setQueriesData<Project[]>({ queryKey: qk.projects.lists() }, (list) =>
        list?.filter((p) => p.id !== id),
      );
      void qc.invalidateQueries({ queryKey: qk.tasks.mine() });
      void qc.invalidateQueries({ queryKey: qk.portfolio });
      void qc.invalidateQueries({ queryKey: qk.admin.projectsAll });
    },
  });
}

function invalidateMembership(qc: QueryClient, id: ID) {
  void qc.invalidateQueries({ queryKey: qk.projects.members(id) });
  void qc.invalidateQueries({ queryKey: qk.projects.teams(id) });
  void qc.invalidateQueries({ queryKey: qk.projects.info(id) });
  void qc.invalidateQueries({ queryKey: qk.projects.dashboard(id) });
  // Removing a member unassigns their tasks.
  void qc.invalidateQueries({ queryKey: qk.projects.tasks(id) });
  void qc.invalidateQueries({ queryKey: qk.projects.lists() });
}

export function useAddProjectMember(projectId: ID) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, role }: { userId: ID; role?: ScopedRole }) =>
      projectsApi.addMember(projectId, userId, role),
    onSuccess: () => invalidateMembership(qc, projectId),
  });
}

export function useSetProjectMemberRole(projectId: ID) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, role }: { userId: ID; role: ScopedRole }) =>
      projectsApi.setMemberRole(projectId, userId, role),
    onSuccess: () => invalidateMembership(qc, projectId),
  });
}

export function useRemoveProjectMember(projectId: ID) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (userId: ID) => projectsApi.removeMember(projectId, userId),
    onSuccess: () => invalidateMembership(qc, projectId),
  });
}

export function useAssignTeamToProject(projectId: ID) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (teamId: ID) => projectsApi.assignTeam(projectId, teamId),
    onSuccess: (_team, teamId) => {
      invalidateMembership(qc, projectId);
      void qc.invalidateQueries({ queryKey: qk.teams.detail(teamId) });
    },
  });
}

export function useUnassignTeamFromProject(projectId: ID) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (teamId: ID) => projectsApi.unassignTeam(projectId, teamId),
    onSuccess: (_void, teamId) => {
      invalidateMembership(qc, projectId);
      void qc.invalidateQueries({ queryKey: qk.teams.detail(teamId) });
    },
  });
}

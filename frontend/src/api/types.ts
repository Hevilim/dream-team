/**
 * TypeScript mirror of docs/api-contract.md (v1). Keep the two in sync.
 * Keys are snake_case exactly as the API sends them. Timestamps are UTC ISO-8601
 * strings, dates are `YYYY-MM-DD` strings, ids are UUID strings.
 */

export type ID = string;
/** UTC ISO-8601, e.g. `2026-12-09T10:15:00Z`. */
export type ISODateTime = string;
/** `YYYY-MM-DD`. */
export type ISODate = string;

export type Role = 'member' | 'manager' | 'admin';
export type Lang = 'en' | 'ru' | 'kk';
export type TaskStatus = 'not_done' | 'in_progress' | 'done';
export type Priority = 'low' | 'medium' | 'high';
export type ScopedRole = 'manager' | 'member';
export type Health = 'on_track' | 'at_risk' | 'off_track';

export const TASK_STATUSES: readonly TaskStatus[] = ['not_done', 'in_progress', 'done'];
export const PRIORITIES: readonly Priority[] = ['low', 'medium', 'high'];
export const ROLES: readonly Role[] = ['member', 'manager', 'admin'];

/* ------------------------------------------------------------------ */
/* Errors                                                              */
/* ------------------------------------------------------------------ */

/** Machine error codes from the contract (+ a few client-side ones). */
export type ErrorCode =
  | 'validation_error'
  | 'invalid_credentials'
  | 'not_authenticated'
  | 'token_expired'
  | 'account_disabled'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'email_taken'
  | 'username_taken'
  | 'too_many_attempts'
  | 'rate_limited'
  | 'file_too_large'
  | 'file_type_not_allowed'
  | 'ai_limit_reached'
  | 'ai_unavailable'
  | 'internal_error'
  | 'already_member'
  | 'already_invited'
  | 'last_manager'
  | 'demo_restricted'
  // used by the backend, not listed in the contract's "common codes"
  | 'invalid_token'
  | 'bad_request'
  | 'method_not_allowed'
  // client-side
  | 'network_error'
  | 'aborted'
  | 'unknown';

export type FieldCode =
  | 'required'
  | 'invalid_email'
  | 'too_short'
  | 'too_long'
  | 'invalid_format'
  | 'weak_password'
  | 'deadline_before_start'
  | 'invalid_value'
  // field-level variants of top-level codes the backend may also put in `fields`
  | 'email_taken'
  | 'username_taken'
  // client-side only
  | 'passwords_mismatch';

export interface ApiErrorBody {
  error: { code: string; message: string; fields?: Record<string, string> };
}

/* ------------------------------------------------------------------ */
/* Users & auth                                                        */
/* ------------------------------------------------------------------ */

export interface UserPublic {
  id: ID;
  username: string;
  full_name: string | null;
  avatar_url: string | null;
}

export interface User extends UserPublic {
  email: string;
  phone: string | null;
  bio: string | null;
  role: Role;
  language: Lang;
  is_active: boolean;
  is_demo: boolean;
  created_at: ISODateTime;
  last_login_at: ISODateTime | null;
}

/** `GET /users/{id}` */
export interface UserProfile extends UserPublic {
  bio: string | null;
  role: Role;
  created_at: ISODateTime;
}

export interface AuthResponse {
  user: User;
  access_token: string;
  refresh_token: string;
  /** Seconds until the access token expires. */
  expires_in: number;
}

export interface Session {
  id: ID;
  user_agent: string | null;
  ip: string | null;
  created_at: ISODateTime;
  last_used_at: ISODateTime;
  current: boolean;
}

export interface RegisterInput {
  email: string;
  username: string;
  password: string;
  full_name?: string;
  language?: Lang;
}
export interface LoginInput {
  /** Email or username. */
  identifier: string;
  password: string;
}
export interface ResetPasswordInput {
  token: string;
  new_password: string;
}
export interface UpdateMeInput {
  full_name?: string | null;
  username?: string;
  email?: string;
  phone?: string | null;
  bio?: string | null;
  language?: Lang;
}
export interface ChangePasswordInput {
  current_password: string;
  new_password: string;
}

/* ------------------------------------------------------------------ */
/* Teams & invitations                                                 */
/* ------------------------------------------------------------------ */

export interface Team {
  id: ID;
  name: string;
  description: string;
  my_role: ScopedRole;
  member_count: number;
  created_at: ISODateTime;
}
export interface TeamMember {
  user: UserPublic;
  role: ScopedRole;
  joined_at: ISODateTime;
}
export interface ProjectRef {
  id: ID;
  name: string;
  color: string;
}
export interface TeamRef {
  id: ID;
  name: string;
}
export interface TeamDetail extends Team {
  members: TeamMember[];
  projects: ProjectRef[];
}
export type InvitationStatus = 'pending' | 'accepted' | 'rejected' | 'cancelled';
export interface Invitation {
  id: ID;
  team: TeamRef;
  inviter: UserPublic;
  invitee: UserPublic;
  status: InvitationStatus;
  created_at: ISODateTime;
}
export interface TeamInput {
  name: string;
  description?: string;
}

/* ------------------------------------------------------------------ */
/* Projects                                                            */
/* ------------------------------------------------------------------ */

export interface Progress {
  total: number;
  done: number;
  in_progress: number;
  not_done: number;
  overdue: number;
  /** round(done / total * 100); 0 when total = 0. */
  progress_percent: number;
}
export type ProjectStatus = 'active' | 'archived';
export interface Project {
  id: ID;
  name: string;
  description: string;
  start_date: ISODate;
  deadline: ISODate;
  /** Hex colour, e.g. `#6366f1`. */
  color: string;
  status: ProjectStatus;
  owner: UserPublic;
  my_role: ScopedRole;
  member_count: number;
  progress: Progress;
  created_at: ISODateTime;
  updated_at: ISODateTime;
}
export interface ProjectMember {
  user: UserPublic;
  role: ScopedRole;
  source: 'direct' | 'team';
  team: TeamRef | null;
  joined_at: ISODateTime;
}
export interface ProjectCreateInput {
  name: string;
  description?: string;
  start_date: ISODate;
  deadline: ISODate;
  color?: string;
}
export type ProjectUpdateInput = Partial<ProjectCreateInput> & { status?: ProjectStatus };

export interface Dashboard {
  progress: Progress;
  members: { user: UserPublic; role: ScopedRole; progress: Progress }[];
  unassigned: Progress;
  /** Open tasks only. */
  by_priority: Record<Priority, number>;
  /** Last 14 days, zero-filled. */
  completed_by_day: DayCount[];
  /** Open tasks with a deadline, soonest first, max 8. */
  upcoming: Task[];
  /** Until the project deadline; negative when past. */
  days_left: number;
  /** Share of the timeline elapsed, 0..100. */
  expected_percent: number;
}
export interface DayCount {
  date: ISODate;
  count: number;
}

/* ------------------------------------------------------------------ */
/* Tasks                                                               */
/* ------------------------------------------------------------------ */

export interface Task {
  id: ID;
  project_id: ID;
  project_name: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: Priority;
  deadline: ISODate | null;
  assignee: UserPublic | null;
  created_by: UserPublic;
  position: number;
  created_at: ISODateTime;
  updated_at: ISODateTime;
  completed_at: ISODateTime | null;
}
export interface TaskCreateInput {
  title: string;
  description?: string;
  priority?: Priority;
  deadline?: ISODate | null;
  assignee_id?: ID | null;
  status?: TaskStatus;
}
export type TaskUpdateInput = Partial<TaskCreateInput>;
export interface TaskMoveInput {
  status: TaskStatus;
  /** 0-based index in the target column. */
  position: number;
}
export interface ProjectTaskFilters {
  status?: TaskStatus;
  priority?: Priority;
  assignee_id?: ID;
  q?: string;
}
export interface MyTaskFilters {
  status?: TaskStatus;
  priority?: Priority;
  project_id?: ID;
}

/* ------------------------------------------------------------------ */
/* Files, messages, notifications                                      */
/* ------------------------------------------------------------------ */

export interface FileItem {
  id: ID;
  project_id: ID;
  filename: string;
  /** Bytes. */
  size: number;
  content_type: string;
  uploader: UserPublic;
  created_at: ISODateTime;
}

export interface Message {
  id: ID;
  project_id: ID;
  sender: UserPublic;
  body: string;
  created_at: ISODateTime;
}

interface TaskNotificationBase {
  task_id: ID;
  task_title: string;
  project_id: ID;
  project_name: string;
}
export interface NotificationDataMap {
  task_assigned: TaskNotificationBase & { actor: UserPublic };
  task_updated: TaskNotificationBase & { actor: UserPublic; changes: string[] };
  task_status_changed: TaskNotificationBase & { actor: UserPublic; status: TaskStatus };
  deadline_soon: TaskNotificationBase & { deadline: ISODate; hours_left: number };
  task_overdue: TaskNotificationBase & { deadline: ISODate };
  team_invitation: { invitation_id: ID; team_id: ID; team_name: string; actor: UserPublic };
  invitation_accepted: { team_id: ID; team_name: string; actor: UserPublic };
  invitation_rejected: { team_id: ID; team_name: string; actor: UserPublic };
  project_added: { project_id: ID; project_name: string; actor: UserPublic };
  team_removed: { team_id: ID; team_name: string; actor: UserPublic };
}
export type NotificationType = keyof NotificationDataMap;
export const NOTIFICATION_TYPES: readonly NotificationType[] = [
  'task_assigned',
  'task_updated',
  'task_status_changed',
  'deadline_soon',
  'task_overdue',
  'team_invitation',
  'invitation_accepted',
  'invitation_rejected',
  'project_added',
  'team_removed',
];

/** Discriminated union: narrow on `type` to get typed `data`. */
export type Notification = {
  [K in NotificationType]: {
    id: ID;
    type: K;
    data: NotificationDataMap[K];
    read_at: ISODateTime | null;
    created_at: ISODateTime;
  };
}[NotificationType];

/* ------------------------------------------------------------------ */
/* Search, portfolio                                                   */
/* ------------------------------------------------------------------ */

export type SearchType = 'projects' | 'tasks' | 'users';
export interface SearchParams {
  q?: string;
  types?: SearchType[];
  status?: TaskStatus;
  priority?: Priority;
  project_id?: ID;
  mine_only?: boolean;
}
export interface SearchResults {
  projects: Project[];
  tasks: Task[];
  users: UserPublic[];
}

export interface PortfolioProject extends Project {
  overdue_tasks: number;
  days_left: number;
  expected_percent: number;
  health: Health;
}
export interface Portfolio {
  projects: PortfolioProject[];
  totals: { projects: number; tasks: number; done: number; overdue: number; members: number };
  /** Max 20, most overdue first. */
  overdue: Task[];
  workload: { user: UserPublic; open_tasks: number; overdue: number }[];
}

/* ------------------------------------------------------------------ */
/* Admin                                                               */
/* ------------------------------------------------------------------ */

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
}
export interface PageParams {
  page?: number;
  page_size?: number;
}

export interface ActivityLog {
  id: ID;
  timestamp: ISODateTime;
  user_id: ID | null;
  username: string | null;
  action: string;
  description: string;
  entity_type: string | null;
  entity_id: ID | null;
  result: 'success' | 'failure';
  ip: string | null;
}

export interface AdminStats {
  users: { total: number; active: number; new_7d: number; by_role: Record<Role, number> };
  projects: { total: number; active: number; archived: number };
  teams: { total: number };
  tasks: { total: number; done: number; in_progress: number; not_done: number };
  messages: { total: number };
  files: { total: number; bytes: number };
  activity: { events_24h: number; failed_logins_24h: number; by_day: DayCount[] };
  signups_by_day: DayCount[];
  ai: { requests_today: number; cost_today_usd: number; cost_total_usd: number };
}

export interface AdminUsersParams extends PageParams {
  q?: string;
  role?: Role;
  is_active?: boolean;
}
export interface AdminUserCreateInput {
  email: string;
  username: string;
  password: string;
  full_name?: string;
  role?: Role;
}
export interface AdminUserUpdateInput {
  email?: string;
  username?: string;
  full_name?: string | null;
  role?: Role;
  is_active?: boolean;
}
export interface AdminProjectsParams extends PageParams {
  q?: string;
}
export interface AdminLogsParams extends PageParams {
  user_id?: ID;
  q?: string;
  action?: string;
  result?: 'success' | 'failure';
  date_from?: ISODate;
  date_to?: ISODate;
}
export interface PasswordResetRequest {
  id: ID;
  user: UserPublic;
  email: string;
  created_at: ISODateTime;
  expires_at: ISODateTime;
  reset_url: string;
}

/** Every `action` value the activity log can contain (contract §3 Admin). */
export const ACTIVITY_ACTIONS = [
  'auth.register',
  'auth.login',
  'auth.login_failed',
  'auth.logout',
  'auth.password_changed',
  'auth.password_reset_requested',
  'auth.password_reset',
  'auth.session_revoked',
  'user.profile_updated',
  'admin.user_created',
  'admin.user_updated',
  'admin.user_role_changed',
  'admin.user_deactivated',
  'admin.user_activated',
  'admin.user_deleted',
  'admin.password_reset',
  'project.created',
  'project.updated',
  'project.deleted',
  'project.member_added',
  'project.member_removed',
  'project.team_assigned',
  'project.team_unassigned',
  'team.created',
  'team.updated',
  'team.deleted',
  'team.invitation_sent',
  'team.invitation_accepted',
  'team.invitation_rejected',
  'team.member_removed',
  'task.created',
  'task.updated',
  'task.status_changed',
  'task.deleted',
  'file.uploaded',
  'file.deleted',
  'ai.request',
  'access.denied',
] as const;
export type ActivityAction = (typeof ACTIVITY_ACTIONS)[number];

/* ------------------------------------------------------------------ */
/* AI                                                                  */
/* ------------------------------------------------------------------ */

export interface AiUsage {
  used_today: number;
  daily_limit: number;
  enabled: boolean;
}
export interface AiPlanTask {
  title: string;
  description: string;
  priority: Priority;
  /** Within the project dates. */
  deadline: ISODate;
  assignee_id: ID | null;
  estimate_hours: number;
}
export interface AiPlan {
  summary: string;
  tasks: AiPlanTask[];
}
export interface AiRisk {
  title: string;
  reason: string;
  severity: 'low' | 'medium' | 'high';
  recommendation: string;
}
export interface AiReport {
  id: ID;
  generated_at: ISODateTime;
  health: Health;
  summary: string;
  risks: AiRisk[];
  highlights: string[];
  next_steps: string[];
}
export interface AiChatMessage {
  role: 'user' | 'assistant';
  content: string;
}
export interface AiChatSummary {
  summary: string;
  action_items: string[];
  decisions: string[];
}
export interface AiTaskDraft {
  description: string;
  priority: Priority;
  checklist: string[];
}
export interface AiStreamUsage {
  input_tokens: number;
  output_tokens: number;
}

/* ------------------------------------------------------------------ */
/* Misc                                                                */
/* ------------------------------------------------------------------ */

export interface HealthResponse {
  status: 'ok';
  version: string;
  time: ISODateTime;
}

/* ------------------------------------------------------------------ */
/* WebSocket (contract §4)                                             */
/* ------------------------------------------------------------------ */

export interface RealtimeEventMap {
  'message.new': { project_id: ID; message: Message };
  'message.deleted': { project_id: ID; message_id: ID };
  'task.created': { project_id: ID; task: Task };
  'task.updated': { project_id: ID; task: Task };
  'task.deleted': { project_id: ID; task_id: ID };
  'file.created': { project_id: ID; file: FileItem };
  'file.deleted': { project_id: ID; file_id: ID };
  'project.updated': { project_id: ID };
  'project.deleted': { project_id: ID };
  'notification.new': { notification: Notification };
  presence: { project_id: ID; online_user_ids: ID[] };
}
export type RealtimeEventType = keyof RealtimeEventMap;
export type RealtimeEvent = {
  [K in RealtimeEventType]: { type: K; data: RealtimeEventMap[K] };
}[RealtimeEventType];

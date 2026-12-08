# DreamTeam — API contract (v1)

Single source of truth shared by backend and frontend. If something here turns out to be
wrong or impossible, change this file in the same commit as the code.

- Base URL: `https://dreamteam.92-242-190-5.sslip.io/api/v1` (dev: `http://localhost:8000/api/v1`)
- JSON everywhere, `snake_case` keys, UTC ISO-8601 timestamps (`2026-12-09T10:15:00Z`), dates as `YYYY-MM-DD`.
- IDs are UUID strings.
- Auth: `Authorization: Bearer <access_token>` on everything except `/auth/*` (public ones) and `/health`.
- Interactive docs (NFR-31): `/api/v1/docs` (Swagger), `/api/v1/openapi.json`.

## 1. Conventions

### Errors
```json
{ "error": { "code": "email_taken", "message": "Email is already registered", "fields": { "email": "email_taken" } } }
```
`code` is a stable machine code; the frontend translates it (en/ru/kk) and falls back to `message`.
`fields` is present only for validation errors (422) and maps field → code.
Never leak stack traces or SQL (AC-44).

Common codes: `validation_error` 422, `invalid_credentials` 401, `not_authenticated` 401, `token_expired` 401,
`account_disabled` 403, `forbidden` 403, `not_found` 404, `conflict` 409, `email_taken` 409, `username_taken` 409,
`too_many_attempts` 429, `rate_limited` 429, `file_too_large` 413, `file_type_not_allowed` 415,
`ai_limit_reached` 429, `ai_unavailable` 503, `internal_error` 500, `invalid_token` 400 (password-reset token),
`demo_restricted` 403, `already_member` / `already_invited` / `already_assigned` / `last_manager` 409.
Field codes: `required`, `invalid_email`, `too_short`, `too_long`, `invalid_format`, `weak_password`,
`deadline_before_start`, `invalid_value`.

A resource the caller may not see returns **404**, not 403 (no existence leak). 403 is for
"you can see it but may not do this".

### Pagination (admin lists only)
`?page=1&page_size=20` → `{ "items": [...], "total": 137, "page": 1, "page_size": 20 }`. Other lists are plain arrays.

### Roles
Global role (`user.role`): `member` | `manager` | `admin`.
- `member` — default. Can create projects and teams (and manages the ones they create).
- `manager` — everything a member can + the cross-project **Portfolio** section (`/portfolio`, portfolio AI report).
- `admin` — everything; passes every project/team permission check; admin section.

Project role (`project_members.role`): `manager` | `member`. Creator becomes `manager`.
Team role (`team_members.role`): `manager` | `member`. Creator becomes `manager`.

Project access = direct project member **or** member of a team assigned to the project **or** global admin.
A user who has access only through a team has project role `member`.

| Action | Who |
|---|---|
| View project, board, files, chat, dashboard | anyone with project access |
| Edit/delete project, manage members/teams, create/edit/delete/assign tasks, AI planner | project `manager`, admin |
| Change task status / move on board | the task's assignee, project `manager`, admin |
| Upload files, send messages, AI assistant, chat summary | anyone with project access |
| Delete file | uploader, project `manager`, admin |
| Edit team, invite, remove members | team `manager`, admin |
| Leave team | the member themself |

## 2. Shared shapes

```ts
type Role = 'member' | 'manager' | 'admin'
type Lang = 'en' | 'ru' | 'kk'
type TaskStatus = 'not_done' | 'in_progress' | 'done'
type Priority = 'low' | 'medium' | 'high'

UserPublic  { id, username, full_name: string|null, avatar_url: string|null }
User        extends UserPublic { email, phone: string|null, bio: string|null, role: Role, language: Lang,
                                 is_active: boolean, is_demo: boolean, created_at, last_login_at: string|null }
AuthResponse { user: User, access_token: string, refresh_token: string, expires_in: number /* seconds */ }
Session     { id, user_agent: string|null, ip: string|null, created_at, last_used_at, current: boolean }

Team        { id, name, description: string, my_role: 'manager'|'member', member_count: number, created_at }
TeamMember  { user: UserPublic, role: 'manager'|'member', joined_at }
TeamDetail  extends Team { members: TeamMember[], projects: {id, name, color}[] }
Invitation  { id, team: {id, name}, inviter: UserPublic, invitee: UserPublic,
              status: 'pending'|'accepted'|'rejected'|'cancelled', created_at }

Progress    { total: number, done: number, in_progress: number, not_done: number, overdue: number,
              progress_percent: number /* round(done/total*100), 0 when total=0 */ }
Project     { id, name, description: string, start_date, deadline, color: string /* '#6366f1' */,
              status: 'active'|'archived', owner: UserPublic, my_role: 'manager'|'member',
              member_count: number, progress: Progress, created_at, updated_at }
ProjectMember { user: UserPublic, role: 'manager'|'member', source: 'direct'|'team',
                team: {id, name}|null, joined_at }
Task        { id, project_id, project_name, title, description: string, status: TaskStatus, priority: Priority,
              deadline: string|null /* date */, assignee: UserPublic|null, created_by: UserPublic,
              position: number, created_at, updated_at, completed_at: string|null }
FileItem    { id, project_id, filename, size: number, content_type, uploader: UserPublic, created_at }
Message     { id, project_id, sender: UserPublic, body, created_at }
Notification { id, type: NotificationType, data: object, read_at: string|null, created_at }
ActivityLog { id, timestamp, user_id: string|null, username: string|null, action, description,
              entity_type: string|null, entity_id: string|null, result: 'success'|'failure', ip: string|null }
```

`avatar_url` is absolute and publicly fetchable (no auth header needed for `<img>`), unguessable path.

### Notification types and `data`
The backend stores type + data only; the frontend renders localized text.

| type | data |
|---|---|
| `task_assigned` | `{ task_id, task_title, project_id, project_name, actor: UserPublic }` |
| `task_updated` | `{ task_id, task_title, project_id, project_name, actor, changes: string[] /* field names */ }` |
| `task_status_changed` | `{ task_id, task_title, project_id, project_name, actor, status }` (to project managers) |
| `deadline_soon` | `{ task_id, task_title, project_id, project_name, deadline, hours_left }` |
| `task_overdue` | `{ task_id, task_title, project_id, project_name, deadline }` (assignee + project managers) |
| `team_invitation` | `{ invitation_id, team_id, team_name, actor }` |
| `invitation_accepted` / `invitation_rejected` | `{ team_id, team_name, actor }` |
| `project_added` | `{ project_id, project_name, actor }` |
| `team_removed` | `{ team_id, team_name, actor }` |

Never notify the actor about their own action. `deadline_soon` fires once per task when the deadline is ≤ 24 h away
and the task is not done; `task_overdue` once when it passes.

## 3. Endpoints

### Health
`GET /health` → `{ "status": "ok", "version": "1.0.0", "time": "..." }`

### Auth
| Method | Path | Body | Result |
|---|---|---|---|
| POST | `/auth/register` | `{ email, username, password, full_name?, language? }` | 201 `AuthResponse` |
| POST | `/auth/login` | `{ identifier /* email or username */, password }` | `AuthResponse` |
| POST | `/auth/refresh` | `{ refresh_token }` | `AuthResponse` (rotates the refresh token) |
| POST | `/auth/logout` | `{ refresh_token }` | 204 |
| POST | `/auth/demo` | `{ language? }` | 201 `AuthResponse` — fresh sandbox account, see §6 |
| POST | `/auth/forgot-password` | `{ email }` | 204 always (no account enumeration) |
| POST | `/auth/reset-password` | `{ token, new_password }` | 204 (400 `invalid_token` if unknown, used or expired) |
| GET | `/auth/sessions` | | `Session[]` |
| DELETE | `/auth/sessions/{id}` | | 204 |

Rules:
- username: 3–30 chars, `[a-zA-Z0-9_.]`; unique case-insensitively. Email unique case-insensitively.
- password: 8–128 chars, at least one letter and one digit → else `weak_password`.
- Passwords hashed with **Argon2id** (argon2-cffi). Never logged, never returned.
- Access token: JWT HS256, 15 min, claims `sub`, `sid` (session id), `role`. Refresh token: 256-bit random, opaque,
  stored as SHA-256 hash, 30 days, rotated on every refresh; presenting an already-rotated token revokes the session
  (except within 10 s of its rotation, so two tabs refreshing at the same moment both succeed). An invalid refresh
  token answers 401 `not_authenticated`.
- Every authenticated request checks the session is not revoked and the user is active.
- Login throttling: 5 failed attempts per (identifier, ip) in 15 min → 429 `too_many_attempts`.
- Activity log: register, login success, login failure (with attempted identifier), logout, password change/reset.
- Forgot password: creates a one-hour single-use token. If SMTP is configured it is emailed
  (`{FRONTEND_URL}/reset-password?token=...`); otherwise the request shows up in the admin panel
  (`GET /admin/password-resets`) where an admin can copy the link and hand it over.

### Current user & users
| Method | Path | Body | Result |
|---|---|---|---|
| GET | `/users/me` | | `User` |
| PATCH | `/users/me` | `{ full_name?, username?, email?, phone?, bio?, language? }` | `User` |
| POST | `/users/me/avatar` | multipart `file` (png/jpg/webp, ≤ 2 MB) | `User` |
| DELETE | `/users/me/avatar` | | `User` |
| POST | `/users/me/password` | `{ current_password, new_password }` | 204 (revokes all other sessions; wrong current password → 422 with `fields.current_password = invalid_value`) |
| GET | `/users?q=ali` | | `UserPublic[]` (≥ 2 chars, max 10, active users, excludes self) |
| GET | `/users/{id}` | | `UserPublic & { bio, role, created_at }` |

`phone` and `bio` are encrypted at rest (AES-256-GCM / Fernet, key from env) — FR-34.

### Teams & invitations
| Method | Path | Body | Result |
|---|---|---|---|
| GET | `/teams` | | `Team[]` (teams I belong to) |
| POST | `/teams` | `{ name, description? }` | 201 `TeamDetail` |
| GET | `/teams/{id}` | | `TeamDetail` |
| PATCH | `/teams/{id}` | `{ name?, description? }` | `TeamDetail` |
| DELETE | `/teams/{id}` | | 204 |
| GET | `/teams/{id}/invitations` | | `Invitation[]` (pending, team manager only) |
| POST | `/teams/{id}/invitations` | `{ user_id }` | 201 `Invitation` (409 `already_member` / `already_invited`) |
| DELETE | `/teams/{id}/invitations/{invitation_id}` | | 204 (cancel) |
| PATCH | `/teams/{id}/members/{user_id}` | `{ role }` | `TeamMember` |
| DELETE | `/teams/{id}/members/{user_id}` | | 204 (manager removes, or member leaves; last manager can't leave → 409 `last_manager`) |
| GET | `/invitations` | | `Invitation[]` (my pending) |
| POST | `/invitations/{id}/accept` | | `Invitation` |
| POST | `/invitations/{id}/reject` | | `Invitation` |

### Projects
| Method | Path | Body | Result |
|---|---|---|---|
| GET | `/projects?status=active` | | `Project[]` (everything I can access) |
| POST | `/projects` | `{ name, description?, start_date, deadline, color? }` | 201 `Project` |
| GET | `/projects/{id}` | | `Project` |
| PATCH | `/projects/{id}` | `{ name?, description?, start_date?, deadline?, color?, status? }` | `Project` |
| DELETE | `/projects/{id}` | | 204 (cascades tasks, files, messages) |
| GET | `/projects/{id}/members` | | `ProjectMember[]` (effective: direct + via teams, de-duplicated, direct wins) |
| POST | `/projects/{id}/members` | `{ user_id, role? }` | 201 `ProjectMember` |
| PATCH | `/projects/{id}/members/{user_id}` | `{ role }` | `ProjectMember` (409 `last_manager`) |
| DELETE | `/projects/{id}/members/{user_id}` | | 204 (manager removes, or a member leaves; unassigns their tasks in this project if they lose access; 409 `last_manager`) |
| GET | `/projects/{id}/teams` | | `Team[]` |
| POST | `/projects/{id}/teams` | `{ team_id }` | 201 `Team` (caller must manage the project and belong to the team, else 404; 409 `already_assigned`) |
| DELETE | `/projects/{id}/teams/{team_id}` | | 204 |
| GET | `/projects/{id}/dashboard` | | `Dashboard` |

`name` 2–120 chars, required. `start_date`, `deadline` required, `deadline >= start_date`.

```ts
Dashboard {
  progress: Progress,                                   // Progress = N_done / N_total * 100
  members: { user: UserPublic, role, progress: Progress }[],   // Member_done / Member_total * 100
  unassigned: Progress,
  by_priority: { low: number, medium: number, high: number },  // open tasks only
  completed_by_day: { date: string, count: number }[],  // last 14 days, zero-filled
  upcoming: Task[],                                     // open tasks with a deadline, soonest first, max 8
  days_left: number,                                    // until project deadline, negative when past
  expected_percent: number                              // share of the timeline elapsed, 0..100
}
```

### Tasks
| Method | Path | Body | Result |
|---|---|---|---|
| GET | `/projects/{id}/tasks?status=&priority=&assignee_id=&q=` | | `Task[]` ordered by status, position |
| POST | `/projects/{id}/tasks` | `{ title, description?, priority?, deadline?, assignee_id?, status? }` | 201 `Task` |
| POST | `/projects/{id}/tasks/bulk` | `{ tasks: TaskCreate[] }` (≤ 50) | 201 `Task[]` (single transaction) |
| GET | `/tasks/mine?status=&priority=&project_id=` | | `Task[]` assigned to me, across projects |
| GET | `/tasks/{id}` | | `Task` |
| PATCH | `/tasks/{id}` | `{ title?, description?, priority?, deadline?, assignee_id?, status? }` | `Task` |
| POST | `/tasks/{id}/move` | `{ status, position /* 0-based index in target column */ }` | `Task` |
| DELETE | `/tasks/{id}` | | 204 |

- `title` 1–200 chars. `assignee_id` must have project access → else 422 `invalid_value`.
- An assignee who is not a manager may only send `status` in PATCH (anything else → 403).
- Setting status `done` sets `completed_at`; leaving `done` clears it.
- Side effects: notifications per §2, activity log, WebSocket `task.*` events.

### Files
| Method | Path | Body | Result |
|---|---|---|---|
| GET | `/projects/{id}/files` | | `FileItem[]` newest first |
| POST | `/projects/{id}/files` | multipart `file` | 201 `FileItem` |
| GET | `/files/{id}/download` | | file bytes, `Content-Disposition: attachment` (Bearer auth; frontend downloads via blob) |
| DELETE | `/files/{id}` | | 204 |

Max 25 MB → 413 `file_too_large`. Allowed extensions: pdf doc docx xls xlsx ppt pptx txt md csv png jpg jpeg gif webp
svg zip rar 7z json py js ts html css java c cpp ipynb fig mp4 mp3 → else 415 `file_type_not_allowed`.
Stored on disk under random names outside the web root; original filename kept in DB only.

### Messages (project chat)
| Method | Path | Body | Result |
|---|---|---|---|
| GET | `/projects/{id}/messages?before=<message_id>&limit=50` | | `Message[]` oldest → newest |
| POST | `/projects/{id}/messages` | `{ body }` (1–4000 chars) | 201 `Message` |
| DELETE | `/messages/{id}` | | 204 (own message or project manager) |

Message bodies are encrypted at rest. New messages are pushed over WebSocket to everyone with project access.

### Notifications
| Method | Path | Result |
|---|---|---|
| GET | `/notifications?unread_only=false&limit=30` | `Notification[]` newest first |
| GET | `/notifications/unread-count` | `{ count }` |
| POST | `/notifications/{id}/read` | 204 |
| POST | `/notifications/read-all` | 204 |

### Search
`GET /search?q=&types=projects,tasks,users&status=&priority=&project_id=&mine_only=false`
→ `{ projects: Project[], tasks: Task[], users: UserPublic[] }` (max 10 / 30 / 10).
Only projects and tasks the caller can access (AC-15, AC-40). `q` ≥ 2 chars; case-insensitive substring
match on names/titles/descriptions/usernames (pg_trgm index). `status`/`priority`/`project_id`/`mine_only` filter tasks.
With filters and an empty `q`, tasks are still returned (filter-only browsing).

### Portfolio (global role manager or admin)
`GET /portfolio` →
```ts
{ projects: (Project & { overdue_tasks: number, days_left: number, expected_percent: number,
                         health: 'on_track'|'at_risk'|'off_track' })[],
  totals: { projects, tasks, done, overdue, members },
  overdue: Task[] /* max 20, most overdue first */,
  workload: { user: UserPublic, open_tasks: number, overdue: number }[] }
```
Only `active` projects. For a manager: projects where they are project manager. For admin: all projects.
`health`: `off_track` if past deadline with open tasks or progress is > 30 points behind `expected_percent`;
`at_risk` if > 10 points behind or any overdue task; else `on_track`.

### Admin (global admin only; everything here is written to the activity log)
| Method | Path | Body / query | Result |
|---|---|---|---|
| GET | `/admin/stats` | | `AdminStats` |
| GET | `/admin/users` | `?q=&role=&is_active=&page=&page_size=` | paginated `User` |
| POST | `/admin/users` | `{ email, username, password, full_name?, role? }` | 201 `User` |
| PATCH | `/admin/users/{id}` | `{ email?, username?, full_name?, role?, is_active? }` | `User` |
| DELETE | `/admin/users/{id}` | | 204 (can't delete self; owned projects are transferred to the admin) |
| POST | `/admin/users/{id}/reset-password` | | `{ temporary_password }` (revokes the user's sessions) |
| GET | `/admin/password-resets` | | `{ id, user: UserPublic, email, created_at, expires_at, reset_url }[]` (pending) |
| GET | `/admin/projects` | `?q=&page=&page_size=` | paginated `Project` (all projects) |
| GET | `/admin/logs` | `?user_id=&q=&action=&result=&date_from=&date_to=&page=&page_size=` | paginated `ActivityLog`, newest first |
| GET | `/admin/logs/actions` | | `string[]` distinct action types |
| GET | `/admin/logs/export` | same filters | `text/csv` |

Admins edit/delete any project through the normal `/projects/{id}` endpoints.
Deactivating a user (`is_active=false`) revokes their sessions; they get 403 `account_disabled` on login.
An admin cannot deactivate, demote or delete themself.

```ts
AdminStats {
  users: { total, active, new_7d, by_role: { member, manager, admin } },
  projects: { total, active, archived }, teams: { total }, tasks: { total, done, in_progress, not_done },
  messages: { total }, files: { total, bytes },
  activity: { events_24h, failed_logins_24h, by_day: { date, count }[] /* 14 days */ },
  signups_by_day: { date, count }[] /* 14 days */,
  ai: { requests_today, cost_today_usd, cost_total_usd }
}
```

Activity log actions (`action` values): `auth.register`, `auth.login`, `auth.login_failed`, `auth.logout`,
`auth.password_changed`, `auth.password_reset_requested`, `auth.password_reset`, `auth.session_revoked`,
`user.profile_updated`, `admin.user_created`, `admin.user_updated`, `admin.user_role_changed`,
`admin.user_deactivated`, `admin.user_activated`, `admin.user_deleted`, `admin.password_reset`,
`project.created`, `project.updated`, `project.deleted`, `project.member_added`, `project.member_removed`,
`project.team_assigned`, `project.team_unassigned`, `team.created`, `team.updated`, `team.deleted`,
`team.invitation_sent`, `team.invitation_accepted`, `team.invitation_rejected`, `team.member_removed`,
`task.created`, `task.updated`, `task.status_changed`, `task.deleted`, `file.uploaded`, `file.deleted`,
`ai.request`, `access.denied`.
The table is append-only: a PostgreSQL trigger rejects UPDATE and DELETE (NFR-11), and there is no API to modify it.

### AI (Claude)
All AI answers are written in the caller's interface language (`user.language`) unless the content language
obviously differs. Every call is metered in `ai_usage` (user, feature, model, tokens, cost).
Limits: per-user daily request cap and a global daily USD cap (env) → 429 `ai_limit_reached`.
Upstream failure → 503 `ai_unavailable`. The API key never leaves the server.

| Method | Path | Body | Result |
|---|---|---|---|
| GET | `/ai/usage` | | `{ used_today, daily_limit, enabled: boolean }` |
| POST | `/projects/{id}/ai/plan` | `{ brief: string /* 20–6000 chars */ }` | `AiPlan` — project manager only; nothing is saved |
| POST | `/projects/{id}/ai/chat` | `{ messages: { role: 'user'|'assistant', content: string }[] }` | SSE stream |
| GET | `/projects/{id}/ai/report` | | `AiReport | null` (latest stored) |
| POST | `/projects/{id}/ai/report` | | `AiReport` (generates and stores a new one) |
| POST | `/projects/{id}/ai/summarize-chat` | `{ limit?: number /* last N messages, default 80 */ }` | `{ summary: string, action_items: string[], decisions: string[] }` |
| POST | `/ai/task-draft` | `{ project_id, title }` | `{ description: string, priority: Priority, checklist: string[] }` — project manager |

```ts
AiPlan   { summary: string,
           tasks: { title, description, priority: Priority, deadline: string /* within project dates */,
                    assignee_id: string|null, estimate_hours: number }[] }   // 5–20 tasks, workload balanced
AiReport { id, generated_at, health: 'on_track'|'at_risk'|'off_track', summary: string,
           risks: { title, reason, severity: 'low'|'medium'|'high', recommendation }[],
           highlights: string[], next_steps: string[] }
```
The planner result is reviewed/edited in the UI and then saved through `POST /projects/{id}/tasks/bulk`.

`/ai/chat` SSE (`Content-Type: text/event-stream`), the request is a normal POST with Bearer auth
(the frontend reads it with `fetch` + `ReadableStream`):
```
event: delta
data: {"text":"Two tasks are overdue"}

event: done
data: {"usage":{"input_tokens":1234,"output_tokens":210}}

event: error
data: {"code":"ai_unavailable"}
```
The assistant gets project context (project info, members, all tasks with status/assignee/deadline, dashboard
numbers, last ~30 chat messages) and is read-only: it answers questions, it does not change data.

## 4. WebSocket

`wss://<host>/api/v1/ws?token=<access_token>` — one connection per browser tab. Close code 4401 = token invalid/expired
(client refreshes and reconnects with backoff). The server also closes with 4401 when the access token used for the
handshake expires or its session is revoked. Server pings every 25 s with `{ "type": "ping" }` (no reply needed).

Server → client, `{ "type": ..., "data": ... }`:

| type | data | recipients |
|---|---|---|
| `message.new` | `{ project_id, message: Message }` | everyone with project access |
| `message.deleted` | `{ project_id, message_id }` | 〃 |
| `task.created` / `task.updated` | `{ project_id, task: Task }` (after a move, also one `task.updated` per neighbour whose `position` changed) | 〃 |
| `task.deleted` | `{ project_id, task_id }` | 〃 |
| `file.created` / `file.deleted` | `{ project_id, file: FileItem }` / `{ project_id, file_id }` | 〃 |
| `project.updated` | `{ project_id }` (members/teams/details changed → refetch) | 〃 |
| `project.deleted` | `{ project_id }` | 〃 |
| `notification.new` | `{ notification: Notification }` | the user |
| `presence` | `{ project_id, online_user_ids: string[] }` | everyone with project access |

Client → server: `{ "type": "ping" }` → `{ "type": "pong" }`.

## 5. Security checklist (maps to FR-33…37, NFR-06…12)
- Argon2id hashes; constant-time compare; no plaintext anywhere.
- HTTPS only (nginx + Let's Encrypt), HSTS, `X-Content-Type-Options`, `Referrer-Policy`, strict CORS allow-list.
- Field-level encryption for phone, bio and chat messages; encrypted nightly DB backups (`gpg --symmetric AES256`), 14-day retention, restore script.
- Every route goes through a permission dependency; object access checked server-side (AC-39).
- Pydantic validation on all input; SQLAlchemy bound parameters only; React escapes output; uploaded files are never served inline from the API origin.
- Rate limits: login, register, demo, forgot-password, AI.
- Append-only activity log.

## 6. Demo sandbox & seed data
`POST /auth/demo` creates a throw-away user (`is_demo=true`, username `guest_xxxxxx`, role `manager` so the
Portfolio is visible) and clones a realistic sample workspace for them: a team, 2 projects with ~14 tasks spread
across the three columns and several assignees (fake teammates shared by all demo accounts, they cannot log in),
a few chat messages and one small file. Content language follows `language`. Rate-limited per IP (10/hour).
Demo accounts and their data are purged after 48 h by a background job. Demo users cannot change email/password
and cannot invite real users (search only returns the fake teammates) → 403 `demo_restricted`.

Seed (idempotent `python -m app.seed`): an admin account (credentials from env `ADMIN_EMAIL` / `ADMIN_PASSWORD`),
the shared fake teammates, and a couple of regular showcase accounts used in the live presentation.

## 7. Implementation notes (backend v1.0)
Clarifications of points the sections above leave open. Nothing here changes a path or a field name.

- **Timestamps** carry microseconds: `2026-12-09T10:15:00.123456Z`.
- **Validation**: unknown body keys are ignored, strings are trimmed (passwords are not). An unknown or ineligible
  `user_id` / `assignee_id` answers 422 with `fields.<name> = invalid_value`.
- **Search**: a `q` shorter than 2 characters is treated as empty (no error): `/users?q=a` → `[]`; `/search?q=a` returns
  only filter-based task results. `/search` users follow the same visibility rules as `/users` but include the caller.
- **Limits**: `page_size` ≤ 100 (admin lists), `limit` ≤ 100 (messages, notifications), AI chat ≤ 40 messages of
  ≤ 4000 characters each, the last one from the user.
- **Avatars** are re-encoded server-side to WebP (max 512 px) and served from
  `{PUBLIC_BASE_URL}/api/v1/media/avatars/<random>.webp`.
- **Logout** (`POST /auth/logout`) needs only the refresh token, no `Authorization` header.
- **Admin self-protection** (deactivate / demote / delete self) answers 403 `forbidden`. Sample teammates are not
  listed in `/admin/users`. Deleting a demo account removes its whole sandbox. Only state-changing admin calls are
  written to the activity log (not the read-only lists).
- **Notifications**: `deadline_soon` goes to the assignee (to the project managers if the task is unassigned); a task
  is due at the end of its deadline day (UTC) and overdue from the next day. `task_updated` goes to the assignee
  (and, with `changes: ["assignee_id"]`, to the previous assignee when a task is reassigned).
- **Losing access** through any path (removed from the project, team unassigned, removed from / leaving a team, team
  deleted) unassigns the user's tasks in the affected projects.
- **Demo sandbox**: invited sample teammates accept immediately (the 201 `Invitation` already has
  `status: "accepted"`).
- **AI**: `POST /projects/{id}/ai/report` is open to anyone with project access; `AiReport.health` is the same
  rule-based value as in `/portfolio`. `summarize-chat` on an empty chat returns an empty summary without calling
  the model. Planner deadlines are clamped to the project dates and unknown assignee ids become `null`.

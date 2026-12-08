# DreamTeam — API contract v2 (extensions)

Builds on `api-contract.md` (v1). Same conventions: base `/api/v1`, error envelope, 404-for-invisible,
UUID ids, UTC timestamps, permission model. Everything here is additive — v1 shapes only gain fields.
Feature tracks are lettered so that work can be split; each track lists its tables, endpoints, WS events,
notification types and activity-log actions.

Project access roles used below: **member** = anyone with project access, **manager** = project manager or admin.

---

## A. Rich tasks

### Shapes
```ts
Label        { id, project_id, name, color /* '#rrggbb' */ }
Subtask      { id, task_id, title, is_done: boolean, position: number }
TaskComment  { id, task_id, author: UserPublic, body, mentions: UserPublic[], created_at, edited_at: string|null }
TaskEvent    { id, task_id, actor: UserPublic|null, type: string, data: object, created_at }
// Task gains:
Task += { labels: Label[], subtasks_total: number, subtasks_done: number, comments_count: number,
          attachments_count: number, start_date: string|null, estimate_hours: number|null }
TaskDetail = Task & { subtasks: Subtask[], attachments: FileItem[] }
// FileItem gains: task_id: string|null
```
`TaskEvent.type`: `created`, `status_changed {from,to}`, `assigned {from,to}`, `priority_changed {from,to}`,
`deadline_changed {from,to}`, `title_changed`, `description_changed`, `label_added/label_removed {label}`,
`subtask_added/subtask_done/subtask_undone/subtask_removed {title}`, `comment_added`, `attachment_added/attachment_removed {filename}`.

### Endpoints
| Method | Path | Body | Result | Who |
|---|---|---|---|---|
| GET | `/projects/{id}/labels` | | `Label[]` | member |
| POST | `/projects/{id}/labels` | `{ name, color }` | 201 `Label` | manager |
| PATCH / DELETE | `/labels/{id}` | `{ name?, color? }` | `Label` / 204 | manager |
| GET | `/tasks/{id}` | | now returns `TaskDetail` | member |
| PATCH | `/tasks/{id}` | also accepts `label_ids?: string[]`, `start_date?`, `estimate_hours?` | `Task` | manager |
| POST | `/tasks/{id}/subtasks` | `{ title }` | 201 `Subtask` | manager or assignee |
| PATCH | `/subtasks/{id}` | `{ title?, is_done?, position? }` | `Subtask` | manager or assignee |
| DELETE | `/subtasks/{id}` | | 204 | manager or assignee |
| GET | `/tasks/{id}/comments` | | `TaskComment[]` oldest first | member |
| POST | `/tasks/{id}/comments` | `{ body /* 1–4000 */, mention_ids?: string[] }` | 201 `TaskComment` | member |
| PATCH / DELETE | `/comments/{id}` | `{ body }` | `TaskComment` / 204 | author (delete: also manager) |
| GET | `/tasks/{id}/events` | | `TaskEvent[]` newest first | member |
| POST | `/tasks/{id}/attachments` | multipart `file` (same rules as project files) | 201 `FileItem` (also listed in project files) | member |
| GET | `/projects/{id}/tasks` | new filters `label_id=`, `overdue=true`, `due_from=`, `due_to=` | `Task[]` | member |
| GET | `/tasks/mine` | new filter `due_from=`, `due_to=` | `Task[]` | |
| GET | `/calendar?from=&to=` | | `{ tasks: Task[], projects: {id,name,color,start_date,deadline}[] }` — my assigned tasks + deadlines of my projects in range | |

`POST /projects/{id}/tasks` and bulk also accept `label_ids`, `start_date`, `estimate_hours`, `subtasks: string[]`.
Comment bodies and subtask titles are plain text. Comment bodies are encrypted at rest like chat messages.

WS (project audience): `task.updated` is sent after any subtask/label/attachment change (carries the full `Task`);
`comment.created|updated|deleted { project_id, task_id, comment | comment_id }`.
Notifications: `task_comment { task_id, task_title, project_id, project_name, actor, excerpt }` → assignee + creator + earlier commenters;
`mention { where: 'task_comment'|'chat', task_id?, task_title?, project_id, project_name, actor, excerpt }` → mentioned users (instead of `task_comment` for them).
Log actions: `task.comment_added`, `label.created`, `label.deleted`.

---

## B. Chat upgrades

```ts
Message += { reply_to: { id, sender: UserPublic, excerpt } | null,
             reactions: { emoji: string, count: number, me: boolean, users: UserPublic[] }[],
             attachments: FileItem[], mentions: UserPublic[], edited_at: string|null,
             is_pinned: boolean, kind: 'user'|'ai'|'system' }
```
| Method | Path | Body | Result | Who |
|---|---|---|---|---|
| POST | `/projects/{id}/messages` | `{ body, reply_to_id?, mention_ids?, attachment_ids? /* FileItem ids uploaded to this project by the sender */ }` (body may be empty if there are attachments) | 201 `Message` | member |
| PATCH | `/messages/{id}` | `{ body }` | `Message` | author |
| POST | `/messages/{id}/reactions` | `{ emoji }` — toggles; emoji from a fixed set 👍 ❤️ 😂 🎉 👀 ✅ 🔥 🙏 | `Message` | member |
| POST | `/messages/{id}/pin` / DELETE | | `Message` | manager |
| GET | `/projects/{id}/messages/pinned` | | `Message[]` | member |
| GET | `/projects/{id}/messages/search?q=` | | `Message[]` (max 30, newest first; decrypt-and-filter over the last 2000 messages is acceptable) | member |
| POST | `/messages/{id}/translate` | `{ target: Lang }` | `{ text, source_lang, target }` — AI, cached per (message, target) | member |
| POST | `/projects/{id}/read` | `{ last_message_id }` | 204 — marks chat read | member |

`Project` gains `unread_messages: number` (for the caller). `GET /projects/{id}/messages` unchanged otherwise.

**`@ai` in chat**: when a message body contains the mention token `@ai` (case-insensitive, word boundary), the server,
after storing the message, asynchronously generates an answer with the same context as the project assistant plus the
last 30 messages, and posts it as a `Message` with `kind: 'ai'`, `sender` = the built-in bot user
(`username: "dreamteam_ai"`, `full_name: "DreamTeam AI"`, cannot log in), `reply_to` = the asking message.
Counts against the asker's AI quota; on quota/upstream failure a short `kind:'system'` message says so.

WS (project audience): `message.updated { project_id, message }` (edit, reaction, pin), `typing { project_id, user: UserPublic }`
(client → server `{ type: "typing", project_id }`, throttled server-side to 1 per 3 s per user, not echoed to sender),
`ai.typing { project_id }` while the bot is generating.
System messages (`kind:'system'`, `sender` = bot user, body is a machine string rendered by the client):
`{event:"member_joined"|"member_left"|"task_done"|"project_created", ...}` JSON in `body` — posted automatically for
member join/leave and when a task moves to done.

---

## C. AI upgrades

All metered/limited exactly as in v1.

### C1. Agentic assistant (replaces the read-only chat behaviour; endpoint stays `POST /projects/{id}/ai/chat`)
The assistant gets tools. Read tools run immediately server-side (`list_tasks(filters)`, `get_task(id)`, `get_dashboard()`,
`list_members()`, `search_messages(q)`, `list_files()`). **Write tools never execute directly** — the model's call is
turned into a *proposal* that the user must confirm in the UI:
`create_tasks`, `update_task` (fields incl. status/assignee/deadline/priority), `delete_task`, `add_subtasks`, `post_chat_message`.
Members without manager rights only get proposals they are themselves allowed to execute (e.g. status of own tasks,
posting a message).

SSE events (in addition to `delta`, `done`, `error`):
```
event: tool
data: {"name":"list_tasks","label":"Looking at tasks…"}          // progress hint while a read tool runs

event: proposal
data: {"id":"<proposal_id>","actions":[{"type":"create_task","summary":"Create “Write intro” → Aliya, due 12 Dec, high","payload":{...}}, ...]}
```
| Method | Path | Body | Result |
|---|---|---|---|
| POST | `/ai/proposals/{id}/apply` | `{ action_indexes?: number[] /* default all */ }` | `{ applied: { type, ok: boolean, task?: Task, error?: string }[] }` — permission-checked again as the caller, single transaction per action |
| POST | `/ai/proposals/{id}/dismiss` | | 204 |
Proposals expire after 1 h and belong to (user, project). Log action `ai.proposal_applied`.

`POST /projects/{id}/ai/chat` body gains `conversation_id?: string`; conversations are stored:
| GET | `/projects/{id}/ai/conversations` | | `{ id, title, updated_at }[]` (mine) |
| GET | `/ai/conversations/{id}` | | `{ id, title, messages: { role, content, proposal?: {...,status:'pending'|'applied'|'dismissed'|'expired'} }[] }` |
| DELETE | `/ai/conversations/{id}` | | 204 |
The first `done` event carries `conversation_id` and a generated short `title`.

### C2. Other AI endpoints
| Method | Path | Body | Result | Who |
|---|---|---|---|---|
| POST | `/projects/{id}/ai/notes-to-tasks` | `{ notes: string /* meeting notes, 20–8000 */ }` | `AiPlan` (same shape as planner; tasks extracted from the notes, assignee when the notes name one) | manager |
| POST | `/projects/{id}/ai/balance` | | `{ summary, moves: { task_id, task_title, from: UserPublic|null, to: UserPublic, reason }[] }` — workload rebalancing suggestion; applied client-side via PATCH | manager |
| POST | `/ai/briefing` | | `{ generated_at, greeting, focus: { task_id, title, project_name, why }[], warnings: string[], tip: string }` — personal "plan for today" from my tasks/deadlines/unread; cached 3 h per user (`GET /ai/briefing` returns cached or null) | any |
| POST | `/projects/{id}/ai/digest` | `{ period: 'day'|'week' }` | `{ period, summary, done: string[], in_progress: string[], blocked: string[], next: string[] }` | member |
| POST | `/portfolio/ai/report` | | `{ generated_at, summary, projects: { project_id, name, health, note }[], recommendations: string[] }` | global manager/admin |
| POST | `/ai/improve-text` | `{ text, mode: 'shorter'|'clearer'|'formal'|'fix' , language?: Lang }` | `{ text }` — used in task descriptions, notes, messages | any |

---

## D. Collaboration extras

### D1. Notes (project wiki)
```ts
Note { id, project_id, title, content /* markdown */, author: UserPublic, updated_by: UserPublic,
       is_pinned: boolean, created_at, updated_at }
NoteSummary = Omit<Note,'content'> & { excerpt }
```
`GET /projects/{id}/notes` → `NoteSummary[]`; `POST /projects/{id}/notes {title, content?}`; `GET/PATCH/DELETE /notes/{id}`
(`PATCH` takes `{title?, content?, is_pinned?, base_updated_at?}` → 409 `edit_conflict` if someone saved meanwhile).
Any member creates/edits; delete: author or manager. Content encrypted at rest. WS `note.updated|note.deleted { project_id, note_id }`.
`POST /notes/{id}/ai/summarize` → `{ summary, action_items: string[] }`.

### D2. Polls (in project chat)
```ts
Poll { id, project_id, question, options: { id, text, votes: number, voters: UserPublic[], me: boolean }[],
       multiple: boolean, closed: boolean, created_by: UserPublic, created_at, total_voters: number }
```
`POST /projects/{id}/polls {question, options: string[2..8], multiple?}` → creates the poll **and** a chat `Message`
with `kind:'user'` and `poll: Poll` embedded (`Message += { poll: Poll|null }`); `POST /polls/{id}/vote {option_ids}`;
`POST /polls/{id}/close` (creator/manager). WS: `poll.updated { project_id, poll }`.

### D3. Meeting time finder
```ts
Meeting { id, project_id, title, duration_minutes, slots: { id, starts_at, yes: UserPublic[], maybe: UserPublic[], me: 'yes'|'maybe'|'no'|null }[],
          chosen_slot_id: string|null, created_by: UserPublic, created_at }
```
`GET /projects/{id}/meetings`, `POST /projects/{id}/meetings {title, duration_minutes, slots: string[] /* ISO datetimes, 2..12 */}`,
`POST /meetings/{id}/respond {answers: {slot_id, answer}[]}`, `POST /meetings/{id}/choose {slot_id}` (creator/manager → notification
`meeting_scheduled {meeting_id, title, starts_at, project_id, project_name}` to all members), `DELETE /meetings/{id}`.
Chosen meetings appear in `/calendar` (`meetings: {...}[]`) and in the iCal feed.

### D4. Templates
`GET /templates` → `{ id, key, name, description, icon, tasks_count, duration_days }[]` — built-in, localized by `user.language`
(coursework, research paper, group presentation, hackathon, lab report, software project, event organisation).
`POST /projects` accepts `template_key?` → creates the project with the template's labels, tasks (deadlines spread
proportionally between start and deadline, unassigned), and a starter note.

### D5. Activity feed
`GET /projects/{id}/activity?before=&limit=30` → `{ id, actor: UserPublic|null, type, data, created_at }[]` — human-facing
feed of project events (task created/done/assigned, file uploaded, member joined, note updated, poll created…),
separate from the admin audit log. `GET /activity?limit=30` → the same across my projects (dashboard).

### D6. Contribution analytics + supervisor share link
`GET /projects/{id}/contribution` →
```ts
{ members: { user: UserPublic, tasks_done: number, tasks_total: number, tasks_overdue: number, on_time_rate: number /* 0..100 */,
             estimate_hours_done: number, comments: number, messages: number, files: number,
             share_percent: number /* weighted share of completed work */, last_active_at: string|null }[],
  timeline: { week_start: string, by_user: { user_id, done: number }[] }[],   // last 8 weeks
  fairness: { gini: number, verdict: 'balanced'|'uneven'|'very_uneven' } }
```
`POST /projects/{id}/ai/contribution-report` → `{ generated_at, summary, per_member: { user_id, note }[], suggestions: string[] }` (manager).

Share links (read-only page for a lecturer/supervisor, no account needed):
`GET /projects/{id}/share` → `ShareLink|null`; `POST /projects/{id}/share {include_contribution: boolean, expires_in_days?: number}` →
`ShareLink { token, url /* {FRONTEND_URL}/share/{token} */, include_contribution, expires_at, created_at, views }`; `DELETE /projects/{id}/share` (manager).
Public, unauthenticated, rate-limited: `GET /public/share/{token}` →
`{ project: {name, description, start_date, deadline, color}, progress: Progress, members: {user: UserPublic, progress: Progress}[],
   tasks: {title, status, priority, deadline, assignee: UserPublic|null}[], completed_by_day, contribution?: {...}, generated_at }`
— no chat, files, emails or notes. Log: `project.share_created`, `project.share_revoked`.

### D7. Exports & calendar feed
`GET /projects/{id}/export/tasks.csv`; `GET /projects/{id}/export/report.pdf` (cover, progress, per-member table, task list,
contribution if manager; generated server-side, localized; fonts must cover Cyrillic incl. Kazakh);
`POST /users/me/calendar-token` → `{ url }` (rotates) and public `GET /public/calendar/{token}.ics` — iCalendar feed of my task
deadlines, project deadlines and chosen meetings.

---

## E. Platform

### E1. Two-factor authentication (TOTP)
`POST /auth/2fa/setup` → `{ secret, otpauth_url }` (pending); `POST /auth/2fa/enable {code}` → `{ recovery_codes: string[10] }`;
`POST /auth/2fa/disable {password, code}`. `User += { two_factor_enabled: boolean }`.
Login for such a user: `POST /auth/login` → **200** `{ two_factor_required: true, challenge_token }` (5 min) and then
`POST /auth/2fa/verify {challenge_token, code /* TOTP or recovery code */}` → `AuthResponse`. Secret encrypted at rest;
recovery codes hashed. Log: `auth.2fa_enabled`, `auth.2fa_disabled`, `auth.2fa_failed`. Demo users cannot enable 2FA.

### E2. Web push + notification preferences
`GET /push/public-key` → `{ key }` (VAPID; generated on first start and stored in DB if env `VAPID_PRIVATE_KEY` is absent);
`POST /push/subscriptions {endpoint, keys:{p256dh,auth}}`; `DELETE /push/subscriptions {endpoint}`.
Every notification is also sent as a web push with a localized title/body and a `url` to open (payload `{title, body, url, tag}`).
`GET/PUT /users/me/notification-preferences` → `{ [NotificationType]: { in_app: boolean, push: boolean } }`.

### E3. Onboarding & achievements
`User += { onboarding: { created_project, created_task, invited_member, moved_task, used_ai, dismissed: boolean } }`
(computed from real data; `POST /users/me/onboarding/dismiss`).
`GET /users/me/achievements` → `{ key, unlocked_at: string|null, progress: number, goal: number }[]` — keys:
`first_task_done`, `ten_tasks_done`, `fifty_tasks_done`, `streak_3`, `streak_7` (days in a row with a completed task),
`early_bird` (done ≥ 2 days before deadline ×5), `team_player` (50 chat messages), `planner` (used AI planner),
`on_time_10`. Unlock → notification `achievement_unlocked {key}`. `GET /users/me/stats` →
`{ done_total, done_this_week, streak_days, on_time_rate, by_day: {date,count}[] /* 12 weeks, for a heatmap */ }`.

### E4. Admin extras
`GET /admin/ai-usage?days=14` → `{ by_day: {date, requests, cost_usd}[], by_feature: {feature, requests, cost_usd}[], top_users: {user: UserPublic, requests, cost_usd}[], budget: {daily_usd, spent_today_usd} }`;
`GET /admin/health` → `{ uptime_seconds, version, db_ms, ws_connections, online_users, disk_free_gb, uploads_bytes, last_backup_at, python, postgres }`;
Announcements: `GET /announcements/active` (any user) → `Announcement[]`; admin `GET/POST /admin/announcements {title, body, level: 'info'|'warning', starts_at?, ends_at?}`, `DELETE /admin/announcements/{id}`
(`Announcement { id, title, body, level, starts_at, ends_at, created_at }`), WS `announcement.new` to everyone.

### E5. Favourites & recent
`POST/DELETE /projects/{id}/star`; `Project += { is_starred: boolean }`; `GET /projects` sorts starred first.

---

## Notification types added in v2
`task_comment`, `mention`, `meeting_scheduled`, `achievement_unlocked`, `poll_created {poll_id, question, project_id, project_name, actor}`,
`note_updated` is NOT a notification (feed only).

---

## F. Global assistant

A site-wide helper available on every page, not tied to one project. Same machinery as C1 (SSE, tool loop,
stored conversations, confirm-to-apply proposals, metering, dash sanitiser, prompt caching). Usage feature
`assistant_global`; limits and error codes exactly as for the other AI features (daily per-user cap, demo cap,
global budget → 429 `ai_limit_reached`; AI off or upstream failure → 503 / `error {code: "ai_unavailable"}`).

| Method | Path | Body / query | Result |
|---|---|---|---|
| POST | `/ai/assistant/chat` | `{ messages: {role: 'user'|'assistant', content /* 1..4000 */}[] /* 1..40, last from user */, conversation_id?: string, page?: { path: string /* ≤300 */, project_id?: string } }` | `text/event-stream` |
| GET | `/ai/assistant/conversations` | | `{ id, title, updated_at }[]` (my global conversations, newest first) |
| GET | `/ai/conversations/{id}` | | as in C1, plus `scope: 'project'|'global'`; `project_id` is omitted for global conversations |
| DELETE | `/ai/conversations/{id}` | | 204 (works for both kinds) |
| GET | `/ai/assistant/suggestions?path=` | | `{ suggestions: string[] /* 3 or 4, user's language */ }`, no model call, no quota |

SSE events are those of C1: `delta {text}`, `tool {name, label}`, at most one `proposal {id, actions, expires_at}`,
then `done {usage: {input_tokens, output_tokens}, conversation_id, title}` or `error {code}`. After the first `done`
always send `conversation_id`. A global conversation cannot be continued through `/projects/{id}/ai/chat` and vice
versa (404).

`page` tells the assistant where the user is. If `page.project_id` (or a `/app/projects/{id}/...` path) names a
project the caller can open, that project's snapshot is added; otherwise it is ignored silently.

Tools (all scoped to the caller exactly like the HTTP endpoints; invisible things do not exist). Read:
`list_my_projects`, `get_project`, `list_tasks(project_id?, filters)`, `get_task`, `list_my_tasks`, `search`,
`list_invitations`, `get_dashboard(project_id)`. Write (proposal only): `create_project`, `create_tasks`
(only in a project the caller manages), `update_task`, `accept_invitation`, `reject_invitation`.

Proposals are applied/dismissed with the C1 endpoints. A global proposal has no project; new action types and
payloads: `create_project {name, description, start_date, deadline, template_key|null}`,
`accept_invitation` / `reject_invitation {invitation_id, team_id, team_name}`; `create_task` and `update_task`
payloads additionally carry `project_id` and `project_name`, and their `summary` names the project.
`applied[]` items (and stored `results`) gain `project_id` (`create_project`) and `team_id` (invitation actions).
Every action is re-checked as the caller when applied.

---

## § Implementation notes (backend v2.0)

Written by the backend lead after implementing everything above. This section lists every
deviation from, addition to and clarification of the text above. Where it disagrees with the
sections above, this section is what the server does. `GET /health` now reports `version: "2.0.0"`.
Interactive docs: `/api/v1/docs`.

### 0. Cross-cutting

- **House rule: no em dashes and no en dashes in user-visible text.** Server-written strings
  (seed, demo, templates, push, e-mail, PDF, errors, OpenAPI) contain none, and every piece of
  model output is sanitised server-side (both characters become `-`) before it is stored or
  streamed, per `delta`. The seed repairs v1 data (the showcase project is now called
  `BIS final exam: DreamTeam platform`).
- **`me` flags in WebSocket payloads.** A broadcast goes to many users, so in every WS event
  (`message.new`, `message.updated`, `poll.updated`) `reactions[].me` and `poll.options[].me` are
  always `false`; derive them from `reactions[].users` / `options[].voters`. HTTP responses carry
  the caller's real `me`.
- **System messages appear in `GET /projects/{id}/messages`** (`kind: "system"`, `sender` = the
  bot, `body` = JSON string). Events: `project_created {user}`, `member_joined {user}`,
  `member_left {user}`, `task_done {task_id, task_title, user}`,
  `ai_error {code, reply_to}`. `user` is a `UserPublic`. A client that does not know `kind` will
  show the raw JSON, so filter on `kind`. They do not count as unread and cannot be reacted to,
  pinned, edited or translated.
- **Bot account**: `username: "dreamteam_ai"`, `full_name: "DreamTeam AI"`; it is hidden from user
  search and the admin user list, and the username is reserved (409 `username_taken`).
- **Notification delivery** honours the per-user preferences for every type (E2); the web push is
  sent after the transaction commits and never delays or fails the request.
- **`Project` also gains** `template_key: string | null`.
- **`User.onboarding`** is computed for `/users/me`, auth responses and admin user endpoints.
  `invited_member` is true after a team invitation or a direct project member add; `moved_task`
  after any task status change by the user; `used_ai` after any metered AI call.
- **CORS** now allows `PUT`.
- New error codes: `edit_conflict` 409 (notes), `poll_closed` 409, `proposal_expired` 409.
  `event: error` in the assistant stream may also carry `internal_error`.
- New activity-log actions beyond those named above: `label.updated`, `note.created`,
  `note.deleted`, `meeting.created`, `meeting.scheduled`, `meeting.deleted`,
  `user.calendar_token_created`, `user.calendar_token_revoked`, `admin.user_2fa_disabled`,
  `admin.announcement_created`, `admin.announcement_deleted`.
- New WS events beyond those named above: `meeting.updated { project_id, meeting_id }`,
  `meeting.deleted { project_id, meeting_id }`, `announcement.deleted { id }`.

### A. Rich tasks

- **Labels**: name 1 to 40 chars, unique per project ignoring case (409 `conflict`); `color` is
  stored lower-case; lists are ordered by name. Every label create/edit/delete emits
  `project.updated`; edit and delete also push `task.updated` per affected task when there are at
  most 100 of them.
- **`label_ids`** (create, bulk, PATCH) is the complete set, at most 10; `null` or `[]` clears it;
  a label of another project answers 422 `fields.label_ids = invalid_value`. History entries
  `label_added` / `label_removed {label: name}` are written on PATCH only. A label-only change
  sends no `task_updated` notification.
- **`estimate_hours`**: 0 to 9999, one decimal. **`start_date` after `deadline`** answers 422
  `fields.deadline = deadline_before_start`. `subtasks` on create: at most 30 titles.
- **Extra `TaskEvent.type` values**: `start_date_changed {from,to}`, `estimate_changed {from,to}`;
  `assigned` carries `{from: UserPublic|null, to: UserPublic|null}`; `comment_added` carries
  `{comment_id}`. `GET /tasks/{id}/events` takes `limit` (default 200, max 500).
- **Subtasks**: `position` in PATCH is a 0-based index (clamped), siblings are renumbered. A
  member who is neither manager nor assignee gets 403.
- **Comments**: `mention_ids` at most 20, non-member → 422 `fields.mention_ids = invalid_value`.
  PATCH is author-only (also for managers) and does not change mentions. `task_comment` goes to
  assignee, creator and earlier commenters who still have access, minus mentioned users and the
  actor.
- **Attachments**: an attachment is a normal project file with `task_id` set; deleting it through
  `DELETE /files/{id}` records `attachment_removed` and pushes `task.updated`. If the task is
  deleted the file stays in the project with `task_id: null`.
- **Filters**: `overdue=true` = deadline before today (UTC) and not done; `due_from`/`due_to` are
  inclusive and drop undated tasks.
- **`GET /calendar`**: `from` and `to` are required, inclusive, span at most 366 days (else 422
  `fields.to = invalid_value`). Response
  `{ tasks: Task[], projects: {id,name,color,start_date,deadline}[], meetings: {id, project_id, project_name, title, starts_at, duration_minutes}[] }`.
  Tasks include done ones. Projects and meetings come from active projects the caller is a
  *member* of (an admin's calendar does not list every project in the system).

### B. Chat

- **Send**: `body` up to 4000 chars, may be empty only with attachments. Unknown or foreign
  `reply_to_id` → 422 `fields.reply_to_id`; non-member in `mention_ids` (max 20) → 422; an
  attachment id (max 10) that is unknown, of another project, uploaded by someone else or already
  attached → 422 `fields.attachment_ids` and nothing is stored.
- `mention` notification for chat: `{ where: 'chat', project_id, project_name, excerpt, message_id, actor }`.
- **Edit**: author only (managers too get 403), `kind: 'user'` and not a poll, else 422
  `fields.body = invalid_value`. An edit clears cached translations and never re-triggers `@ai`.
- **Reactions**: unknown emoji → 422 `fields.emoji`. **Pin/unpin** are idempotent;
  `GET .../messages/pinned` is most recently pinned first, max 100.
- **Search**: `q` 2 to 100 chars else 422 `fields.q = too_short`; only `user` and `ai` messages.
- **`POST /projects/{id}/read`**: unknown or foreign `last_message_id` → 422
  `fields.last_message_id = invalid_value`; the marker never moves backwards. A user who never
  called it has every message of other people counted as unread.
- **Translate**: `source_lang` is a lowercase language code or `"und"`. Cache hits cost no quota.
  Usage feature `translate`.
- **`@ai`**: the token must stand alone (`mail@ai.com`, `@aidan` do not trigger); only new
  messages trigger. Order of events: `message.new` (the question), `ai.typing { project_id }`,
  then `message.new` with `kind: 'ai'` and `reply_to` = the question. There is no "typing
  stopped" event: clear the indicator on the next bot message. On failure a system message
  `{"event":"ai_error","code":"ai_limit_reached"|"ai_unavailable","reply_to":"<message id>"}` is
  posted. Usage feature `chat_mention`, charged to the asker.
- **Typing**: `typing { project_id, user }` goes to the other members and admins, never to any
  tab of the sender; malformed or unauthorised frames are ignored silently.
- **Polls (D2)**: `POST /projects/{id}/polls` → 201 `Message` (`body: ""`, `poll` embedded).
  `question` 1 to 300; 2 to 8 options of 1 to 200 chars; duplicates → 422 `fields.options`.
  `POST /polls/{id}/vote { option_ids }` → `Poll`: the list is the caller's complete choice
  (empty retracts); a foreign option or more than one on a single-choice poll → 422
  `fields.option_ids`; closed → 409 `poll_closed`. `POST /polls/{id}/close` → `Poll`, creator or
  manager, idempotent. Deleting the message deletes the poll.

### C. AI

**C1 stream (`POST /projects/{id}/ai/chat`)**
```
event: delta     data: {"text": "..."}
event: tool      data: {"name": "list_tasks", "label": "Looking at tasks…"}
event: proposal  data: {"id": "<uuid>", "actions": [{"type","summary","payload"}], "expires_at": "<UTC ISO>"}
event: done      data: {"usage": {"input_tokens","output_tokens"}, "conversation_id": "<uuid>", "title": "..."}
event: error     data: {"code": "ai_unavailable" | "internal_error"}
```
- Exactly one `done` or one `error` ends the stream; `proposal` comes at most once, right before
  `done`. `tool` is sent for every tool call (read or write); labels are localized.
- **Conversations**: without `conversation_id` a new conversation is created from the supplied
  `messages`; with it the server-side history is authoritative and only the last user message of
  `messages` is used. So: after the first `done`, always send `conversation_id` (otherwise every
  turn creates a new conversation). `title` is the first user message cut to about 60 characters
  (no model call). On `error` nothing is stored.
- **Tools.** Read: `list_tasks`, `get_task`, `get_dashboard`, `list_members`, `search_messages`,
  `list_files`. Write (proposal only): `create_tasks`, `update_task`, `delete_task`,
  `add_subtasks`, `post_chat_message`. Non-managers are only offered `update_task` (status of
  their own tasks), `add_subtasks` (own tasks) and `post_chat_message`. No tool accepts a project
  id; everything is scoped server-side to the project in the URL and the caller's rights.
- **Proposal actions**: `create_task {title, description, priority, deadline|null, assignee_id|null}`
  (one action per task), `update_task {task_id, task_title, fields}`, `delete_task {task_id, task_title}`,
  `add_subtasks {task_id, task_title, titles[]}`, `post_chat_message {body}`. At most 30 actions.
  `summary` is a ready-to-show line in the user's language.
- **Apply**: body optional, `action_indexes` 0-based, unique, non-empty (else 422). Response
  `{ applied: [{ index, type, ok, task?, error? }] }` (`index` is an addition; `error` is a
  machine code: `forbidden`, `not_found`, `validation_error`, `internal_error`). Not the owner or
  project access lost → 404; expired → 409 `proposal_expired`; already applied/dismissed → 409
  `conflict`. A proposal is single use: applying a subset discards the rest. Every action runs as
  the caller through the normal task/chat logic, so notifications and WS events fire as usual.
- **Dismiss**: 204, idempotent; on an applied proposal → 409 `conflict`.
- `GET /ai/conversations/{id}` →
  `{ id, title, updated_at, project_id, messages: [{ role, content, created_at, proposal?: { id, actions, status, expires_at, results? } }] }`.
- Limits: at most 6 model rounds per request, 40 messages of 4000 chars in the body as in v1.

**C2**
- `notes-to-tasks` may return 0 tasks. `balance` returns `{summary: "", moves: []}` without a
  model call when there are fewer than 2 members or no open tasks; at most 10 moves.
- `briefing`: `POST` returns the cached briefing when it is under 3 h old and in the user's
  current language (no quota), else generates; `GET` returns it under the same rule, else `null`.
  At most 5 `focus` items, always the caller's own open tasks.
- `digest` windows: last 24 h / last 7 days; an idle project returns an empty digest.
- `portfolio/ai/report`: `name` and `health` are the platform's values (same as `GET /portfolio`),
  the model only writes `note`.
- `improve-text`: `text` 1 to 8000 chars.
- Usage feature names (see `GET /admin/ai-usage`): `chat`, `plan`, `report`, `summarize_chat`,
  `task_draft`, `notes_to_tasks`, `balance`, `briefing`, `digest`, `portfolio_report`,
  `improve_text`, `translate`, `chat_mention`, `summarize_note`, `contribution_report`.

### D. Collaboration

- **Notes**: `title` 1 to 200, `content` up to 50 000 chars. Any member may pin. `edit_conflict`
  is checked on any PATCH that sends `base_updated_at`. `updated_at`/`updated_by` change only when
  title or content change. List: pinned first, then `updated_at` descending; `excerpt` up to 160
  chars of plain text. `note.updated` is also sent on create and pin. `summarize` returns at most
  10 `action_items`; an empty note returns empty values.
- **Meetings**: `duration_minutes` 5 to 600; slots 2 to 12 distinct instants (naive = UTC),
  returned in UTC sorted by `starts_at`. `Meeting` also has no list of `no` answers: a `no` is only
  visible as the caller's own `me`. `respond` upserts only the listed slots; a foreign slot → 422
  `fields.answers`. `choose` may be repeated with another slot (notifies again). Any member may
  create and respond; choose and delete: creator or manager.
- **Templates**: keys `coursework`, `research_paper`, `group_presentation`, `hackathon`,
  `lab_report`, `software_project`, `event_organisation`; `id` equals `key`; `icon` is a lucide
  icon name. Unknown `template_key` → 422 `fields.template_key = invalid_value`. Template tasks
  also get `estimate_hours`, labels and subtasks; content is in the creator's language.
- **Feed** `data` per `type`: `project_created {project_name, template_key?}`,
  `member_joined {user}`, `member_left {user}`, `task_created {task_id, task_title}`,
  `task_assigned {task_id, task_title, assignee}`, `task_done {task_id, task_title}`,
  `task_deleted {task_title}`, `comment_added {task_id, task_title}`,
  `file_uploaded {file_id, filename}`, `note_created|note_updated {note_id, title}`,
  `poll_created {poll_id, question}`, `meeting_created {meeting_id, title}`,
  `meeting_scheduled {meeting_id, title, starts_at}`. `limit` 1 to 100; `before` is an event id
  (unknown → 422). Items of `GET /activity` also carry `project: {id, name, color}`.
  Repeated `note_updated` by one user on one note within 10 minutes are collapsed.
- **Contribution**: a task counts for its current assignee. Weight of a done task =
  `estimate_hours` when set and positive, else priority low 1 / medium 2 / high 3.
  `share_percent` has one decimal; `on_time_rate` is an integer; `fairness.gini` has two decimals;
  verdict `balanced` < 0.2 ≤ `uneven` < 0.4 ≤ `very_uneven`. `timeline` lists every member in
  every week.
- **Share links**: all three management calls are manager-only (member → 403). One link per
  project; `POST` replaces it with a new token and resets `views`. `expires_in_days` 1 to 365,
  omitted = never. Public page: `contribution` is absent unless enabled; tasks capped at 500;
  unknown, revoked and expired tokens answer the same 404; rate limit per IP
  (`PUBLIC_RATE_LIMIT_PER_MINUTE`, default 60) shared with the calendar feed → 429 `rate_limited`.
- **CSV** columns: `title, description, status, priority, assignee, labels, start_date, deadline,
  estimate_hours, subtasks_done, subtasks_total, created_at, completed_at` (UTF-8 with BOM, English
  headers and codes). **PDF** is in the caller's language; the contribution section only for
  managers.
- **Calendar feed**: `POST /users/me/calendar-token` → `{ url }` (shown once; rotating kills the
  old URL), plus **`DELETE /users/me/calendar-token`** → 204 to revoke (addition). The feed has
  all-day events for open assigned tasks and for deadlines of active projects the user is a member
  of, and timed events for chosen meetings.

### E. Platform

- **2FA**: `setup`/`enable` when already enabled, `enable` without setup, `disable` when not
  enabled → 409 `conflict`. Wrong code on `enable` → 422 `fields.code`; on `disable` a wrong
  password → 422 `fields.password`, a wrong code → 422 `fields.code`. `verify`: wrong code → 401
  `invalid_credentials`; expired or invalid challenge → 401 `not_authenticated`; 5 failures per
  account in 15 minutes → 429 `too_many_attempts`. Codes are accepted with spaces; recovery codes
  look like `abcde-fghjk`, are single use and case-insensitive. A TOTP code cannot be used twice.
  Addition: admin `POST /admin/users/{id}/disable-2fa` → 204.
- **Push**: `POST /push/subscriptions` → 201 `{id, endpoint, created_at}` for a new endpoint, 204
  when it was already known. Only `https` endpoints on public hosts are accepted (422
  `fields.endpoint`). Payload `{title, body, url, tag}`; `url` is a frontend path
  (`/app/projects/{id}/board?task={task_id}`, `/app/projects/{id}/chat`, `/app/invitations`,
  `/app/teams/{id}`, `/app/teams`, `/app/projects/{id}`, `/app`). If the frontend routes differ,
  tell the backend: they live in one module (`app/services/push_texts.py`).
- **Preferences**: `GET` always returns every type. `PUT` merges a partial map (a `PATCH` alias
  exists); unknown type → 422.
- **Achievements**: an unlocked item shows `progress == goal`. Existing users receive what they
  already earned on their first `GET /users/me/achievements` (without notifications).
  `GET /users/me/stats`: `by_day` has 84 days, oldest first.
- **Admin**: `ai-usage?days=` 1 to 90. `health.last_backup_at` needs env `BACKUP_DIR`.
  Announcements: `ends_at` must be after `starts_at`; `announcement.new { announcement }` is sent
  only when it is active at creation.
- **Stars**: both calls return the `Project` and are idempotent.

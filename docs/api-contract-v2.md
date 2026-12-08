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

# Acceptance pass (desktop), AC-01 to AC-45

Walked in the real UI with Playwright (Chromium 1280x720 and 1440x900; key flows repeated in
Firefox and WebKit) against the dev backend. Accounts: a fresh registration, a demo sandbox,
plain members, a project manager, a global manager and the admin. "Bug" ids refer to
`docs/qa/desktop-bugs.md`. Tests named `*.spec.ts` are in `frontend/e2e/desktop/`.

Result: **41 pass, 1 failed and fixed (AC-01), 3 not verifiable from the browser (AC-37, AC-38
partly, AC-43 partly; see notes).**

| AC | How verified | Result | Notes |
|---|---|---|---|
| AC-01 Registration | Registered through `/register`: empty, invalid, whitespace-only, weak password, taken email; then a valid form in three browsers | **Failed, fixed** | Account was created but no success message appeared (D-01). Fixed and covered by `auth.spec.ts`. Validation messages are correct and translated. Backend reports only one of two taken fields (B-03). |
| AC-02 Login | Wrong password, correct login (case and spaces in the identifier), deep link `/app/settings/security?x=1` while logged out | Pass | Redirects back to the requested page; error "Wrong email, username or password", focus returns to the password. Welcome toast was also missing (D-01, fixed). |
| AC-03 Language (guest) | Switched en / ru / kk on the auth pages and in the app, reloaded, navigated | Pass | `<html lang>` follows; choice survives reload. Automated scan of every screen in ru and kk found no untranslated UI strings. |
| AC-04 Project creation (user) | New project dialog: empty, 1 character, whitespace, deadline before start, deadline equal to start, multi-line description with HTML | Pass | Project appears in the list, sidebar and palette at once. HTML is shown as text. |
| AC-05 Team creation | Created a team, creator is shown as Manager; edit and remove actions present for the manager only | Pass | |
| AC-06 Invitation | Manager invites a user; invitee gets a live notification and a badge; declined (with confirm), invited again, accepted | Pass | Both sides update without reload; inviter is notified of the answer. |
| AC-07 Project access | Non-member opens every project tab by URL; member sees the project list | Pass | Non-members get the 404 page, nothing leaks (`guards.spec.ts`). |
| AC-08 Assigned tasks | "My tasks" as the assignee: title, description, priority, deadline, status; group by status / project / deadline, status filter | Pass | |
| AC-09 Status change | Assignee changes status from My tasks, the drawer, drag and drop and the keyboard; manager watches the board and overview in another session | Pass | Board and dashboard update live. A member cannot move or edit someone else's task (locked card, read-only drawer). |
| AC-10 Kanban board | Three columns with counts, cards in the right column, drag between columns in Chromium, Firefox, WebKit | Pass | |
| AC-11 Files | Upload txt / pdf / svg / html, `.exe`, empty file, 27 MB file, a very long Cyrillic name; second member sees the file live and downloads it; preview; delete | Pass | Unsupported, empty and oversized files are rejected with clear messages. SVG and HTML previews do not execute scripts. |
| AC-12 Messaging | Two members chat live; HTML and script input, multi-line, 600-character word, 4001 characters, double Enter; non-member opens the chat URL | Pass | No duplicates after navigating back and forth; non-member gets 404. |
| AC-13 Notifications | Task assigned to a member who is on another page | Pass | Toast, badge and list entry arrive live with task, project and actor; the link opens the task drawer. Overdue notification seen for an overdue task. |
| AC-14 Project dashboard | Overview with 0 tasks and with tasks; status changed in another session | Pass | 0% with no tasks; totals, per-member progress and the formula update live. |
| AC-15 Global search | Palette (Ctrl/Cmd+K) and search page: tasks, projects, people, no results, 1 character, foreign project name | Pass | Foreign projects are not found. "ё / е" mismatch reported as B-01. Long queries failed (D-04, fixed). |
| AC-16 Profile | Invalid username, email, phone; taken username; valid save with emoji and apostrophe; reload | Pass | Invalid data is not saved; the top bar name follows. Unsaved changes are lost silently on tab change (D-22, open). |
| AC-17 Password | Empty, wrong current, mismatch, weak, valid change with a second session open | Pass | Wrong current password blocks the change; the other session is signed out. Hashing itself: see AC-37. |
| AC-18 Language (user) | Switched language while logged in, reloaded, logged in again | Pass | Instant, no re-login, stored on the profile. |
| AC-19 Project creation (PM) | Same as AC-04 as a manager; creator is the project manager | Pass | Visible on the dashboard, project list and (global manager) portfolio. |
| AC-20 Edit / delete project | Rename, archive, restore, delete (asks to type the name); member tries the same | Pass | Members have no edit actions; the new name appears in the sidebar, palette, admin list. |
| AC-21 Team management | Edit team as manager; member view | Pass | Only managers see the actions. |
| AC-22 Team membership | Remove a member from the team and from the project while they have it open | Pass | The removed user lands on the 404 page, the project leaves their sidebar, their tasks are unassigned. |
| AC-23 Team assignment | Assigned a team to a project; a team member opens the project | Pass | Shown as "Team" access with the Member role. |
| AC-24 Task creation | Manager creates a task for a member (title validation, priority, deadline, assignee) | Pass | Appears in the member's list and triggers a notification, live. |
| AC-25 Task editing | Manager edits title, description, priority, deadline in the drawer while the member has it open | Pass | The other session updates without losing its own unsaved description draft. |
| AC-26 Task deletion | Delete from the drawer with confirmation, while another user has the task open | Pass | Card disappears for both; the other drawer closes with "deleted by someone else". |
| AC-27 Progress monitoring | Overview numbers against the API, formula "done ÷ total × 100" | Pass | |
| AC-28 Project notifications | Manager receives "moved to In progress" and "Overdue" notifications | Pass | |
| AC-29 Search and filtering | Board filters (assignee, priority, mine, overdue), search page filters (status, priority, project, only mine), garbage query strings | Pass | Garbage parameters are ignored without errors (`guards.spec.ts`). |
| AC-30 User administration | Admin: list, search, create (validation, duplicate), edit, change role, deactivate, activate, reset password, delete; member opens `/app/admin` | Pass | Self-destructive actions are disabled for the admin's own row. Out-of-range page bug D-05 fixed. |
| AC-31 Project administration | Admin edits and opens a project they do not belong to; delete asks to type the name | Pass | |
| AC-32 Role management | Changed a role; checked the activity log | Pass | Entry "Role changed" is written. The affected user's sidebar follows only after a refetch (D-20, open). |
| AC-33 Activity log | Logs page: timestamp, user, action, details, entity, result, IP; member opens the URL | Pass | Members get the 403 page. Details are English-only in ru / kk (B-02). |
| AC-34 Log filtering | By action, date range, text; no match; garbage parameters | Pass | Empty state "No entries match" with "Clear filters". |
| AC-35 System dashboard | Admin overview: users, projects, teams, tasks, messages, files, security, AI usage | Pass | Numbers match `/admin/stats`. |
| AC-36 Security logging | Failed and successful logins, role change, deactivation appear in the log; no UI or API to edit entries | Pass | Append-only enforcement in the database was not tested from the browser. |
| AC-37 Password hashing | Code inspection only (`backend/app/core/security.py` uses argon2) | Not verifiable in the UI | Passwords never appear in responses or the UI. |
| AC-38 Encryption | Code inspection (`backend/app/core/crypto.py`); production API URL is HTTPS | Partly verified | The dev environment runs over HTTP; TLS on the deployment was not tested. |
| AC-39 RBAC | Guest, member, global manager, admin typed protected URLs; malformed ids; API called with a member token | Pass | 403 / 404 pages, API answers 403 (`guards.spec.ts`). |
| AC-40 Search accuracy | See AC-15 | Pass | |
| AC-41 Multilingual | Automated scan of all screens, dialogs, menus, validation messages in ru and kk | Pass | Fixed: English screen-reader labels of toasts (D-09). Backend-generated log text is English (B-02). |
| AC-42 Performance | API timings 30 to 80 ms; Lighthouse on the production build | Pass | See `docs/qa/lighthouse.md`. |
| AC-43 Responsive | Desktop widths 900, 1280, 1440, 1920 and 200% zoom (640x360) in Russian: no horizontal overflow | Pass (desktop part) | Phones and tablets are covered by the mobile QA pass. |
| AC-44 Error handling | Every screen with the API returning 500 (HTML stack trace body), with the network down, and with broken tokens | Pass | No blank screen, nothing technical shown, retry works (`errors.spec.ts`). Fixed: crash on corrupted stored session (D-07), misleading "500" when offline (D-08). |
| AC-45 Data integrity | Removed a member (tasks unassigned), deleted a project (tasks gone, 404), deleted a user as admin, deleted a task while open | Pass | Checked through the UI and the API. |

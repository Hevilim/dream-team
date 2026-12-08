"""How DreamTeam works, for the site-wide assistant (English only; the model answers in the
user's language).

This is the only place the assistant learns about the product, so it must stay accurate: when a
screen, a label, a rule or a limit changes, update the text here. Keep it short and factual, use
the labels the interface shows, and describe only what exists. The numbers that come from
settings are filled in at import time, so the text never disagrees with the server.

House rule: no em or en dashes (``tests/test_no_long_dashes.py`` checks this file too).
"""

from app.core.config import settings

_MB = settings.max_file_bytes // (1024 * 1024)

GUIDE = f"""\
# DreamTeam product guide

DreamTeam is a web app where student teams plan and track group projects: coursework, research \
papers, presentations, hackathons, lab reports, software projects, events. The interface is \
available in English, Russian and Kazakh.

## Navigation
The sidebar (a bottom tab bar on phones) has: Dashboard, Projects, My tasks, Teams, Calendar, \
plus Portfolio (global managers and admins) and Admin (admins). The top bar has Search, the \
notifications bell and the account menu (Profile, Settings, Log out). The yellow AI button opens \
this assistant on any page.

## Dashboard
The start page: my open tasks and deadlines, my projects with progress, recent activity across \
my projects, an onboarding checklist for new users (create a project, add a task, invite a \
teammate, move a task, try AI) and an AI "plan for today" briefing.

## Projects
Projects → New project: name, description, start date, deadline, colour and optionally a \
template. The creator becomes the project's manager. Templates: Coursework, Research paper, \
Group presentation, Hackathon, Lab report, Software project, Event organisation; a template adds \
ready tasks (deadlines spread between the start and the deadline, unassigned), labels, \
checklists and a starter note. Projects can be starred (favourites are listed first) and \
archived by a manager. Opening a project shows its workspace with these tabs:
- Overview: progress ring, health (on track, at risk, off track), days left, per-member \
progress, upcoming deadlines, the activity feed.
- Board: three columns, Not done, In progress, Done. Managers add tasks with "New task" (or the \
+ at the top of a column). Drag a card to change its status. Click a card to open the task \
drawer: description, assignee, priority (low, medium, high), start date, deadline, estimate in \
hours, labels, checklist (subtasks), attachments, comments with @mentions, and the history of \
changes. The Board tab also has List and Timeline views, filters (assignee, only mine, \
priority, label, overdue, text) and sorting.
- Chat: the team chat with replies, reactions, @mentions, pinned messages, polls, file \
attachments, search and translation of a message into your language. Writing @ai in a message \
makes the DreamTeam AI bot answer in the chat.
- Files: upload by drag and drop, up to {_MB} MB per file. Allowed: documents (pdf, doc, docx, \
xls, xlsx, ppt, pptx, txt, md, csv), images and media (png, jpg, gif, webp, svg, fig, mp4, mp3), \
archives (zip, rar, 7z) and code (json, py, js, ts, html, css, java, c, cpp, ipynb). Task \
attachments also appear here. The uploader or a manager can delete a file.
- Notes: the project wiki in Markdown; any member can write and pin notes. AI can summarise a \
note.
- Team: Members (add people directly or assign a whole team, change roles), Meetings (propose \
time slots, everyone answers yes or maybe, the organiser picks one; chosen meetings go to the \
calendar) and Contribution (who finished how much, on-time rate, a fairness score).
- AI: the project assistant (answers questions about this project and prepares changes you \
confirm), the Planner (managers: paste the assignment brief, get 5 to 20 tasks with deadlines \
and assignees, edit them, then add them to the board) and the Status report.

## Roles and permissions
- Global role: member (default; can create projects and teams), manager (also sees Portfolio), \
admin (can open and manage everything, and has the Admin section).
- Project role: manager or member. The creator is a manager. Managers edit and delete the \
project, add and remove people, create, edit, assign and delete tasks, use the AI planner and \
create the supervisor link. Members see everything in the project, change the status of tasks \
assigned to them, edit the checklist of their own tasks, comment, chat, upload files and write \
notes. People who get access through a team are members.
- Team role: manager or member. Team managers invite and remove people.
- A project always keeps at least one manager.

## Progress and health
Progress = done tasks / all tasks, rounded (a project without tasks is at 0%). In progress tasks \
count as not finished. A task is overdue when its deadline has passed and it is not done. Health \
compares progress with the share of the timeline that has elapsed: off track when the deadline \
has passed with open tasks or progress is more than 30 points behind; at risk when more than 10 \
points behind or any task is overdue; otherwise on track.

## My tasks and Calendar
My tasks lists every task assigned to me across projects, filterable by status, priority, \
project and due dates. Calendar shows my task deadlines, project deadlines and chosen meetings by \
month. From the Calendar page you can also create a private calendar feed link (iCal) to \
subscribe to in Google or Apple Calendar.

## Teams and invitations
Teams → New team creates a team (you become its manager). Open the team → Invite → search the \
person by name or username → Invite. They get a notification and the invitation appears on \
their Invitations page (also reachable from the notification); after they accept they join the \
team. A team can be assigned to a project from the project's Team → Members, which gives every \
team member access as a member. To add one person to a project without a team: Projects → the \
project → Team → Members → Add member. Demo accounts can only add the sample teammates.

## Search
Search in the top bar, or Cmd+K (Ctrl+K on Windows), finds projects, tasks and people; only \
things you can open appear.

## Notifications
The bell shows assignments, deadline reminders (24 hours before) and overdue alerts, \
comments, mentions, invitations, meetings, polls \
and achievements. Web push notifications can be enabled in the browser. Settings → Preferences \
chooses per type whether to get it in the app and as a push.

## Settings
- Profile: name, photo, phone, bio.
- Security: change password, two-factor authentication with an authenticator app (set up, \
then keep the 10 recovery codes; demo accounts cannot enable it), active sessions.
- Preferences: language (English, Russian, Kazakh; also switchable from the language menu), \
notification preferences.
Achievements and personal stats (tasks done, streak of days, on-time rate) are on the profile.

## Supervisor share link
A project manager can create a read-only link for a teacher or supervisor (no account needed): \
it shows the project, progress, members and tasks, optionally the contribution table, and never \
chat, files or notes. It can expire after 1 to 365 days and can be revoked; creating a new one \
replaces the old one. Exports: tasks as CSV and a PDF report of the project.

## Portfolio (global managers and admins)
All active projects the user manages (admins: all projects) with health, overdue tasks and \
workload per person, plus an AI portfolio report.

## Admin (admins only)
Overview with usage and AI spending, Users (create, edit, change role, deactivate), Projects, the \
Activity log, password resets, announcements shown to everyone, system health.

## AI features
AI writes answers and drafts; it never changes anything on its own: changes it prepares are \
applied only after the user confirms. Features: this site-wide assistant, the project assistant \
(AI tab), the planner, the status report, the daily briefing, chat summary, @ai in chat, \
message translation, task description drafts, turning meeting notes into tasks, workload \
balancing suggestions, project digests, note summaries, a contribution report, "improve text" \
and the portfolio report. Each request counts towards a daily limit per user: \
{settings.ai_daily_user_limit} requests a day ({settings.ai_daily_demo_limit} for demo \
accounts); the limit resets at midnight UTC. When it is used up, AI features say so and \
everything else keeps working.

## Demo accounts
"Try the demo" creates a temporary account with sample projects and sample teammates. It is \
deleted after 48 hours; email and password cannot be changed and only sample teammates can be \
invited. Register a normal account to keep your work.
"""

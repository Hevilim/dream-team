"""Idempotent seed: ``python -m app.seed``.

Creates (or updates) what the platform needs to be shown:

* the administrator from ``ADMIN_EMAIL`` / ``ADMIN_USERNAME`` / ``ADMIN_PASSWORD``
* the sample teammates shared by all demo sandboxes
* showcase accounts with two teams and three realistic student projects (tasks in every state,
  some overdue, chat history, files), dated relative to today so dashboards always look alive
* the v2 showcase content of those projects: labels, checklists, comments with mentions,
  reactions, a pinned message, a poll, meeting polls, notes and a dated activity history

Running it again changes nothing that already exists; passwords of the seeded accounts are
re-synchronised with the environment. A database seeded by v1 is upgraded in place: the v2
content is added to the existing projects and texts that broke the "no long dashes" rule are
repaired.
"""

import asyncio
import logging
import uuid
from dataclasses import dataclass, field
from datetime import timedelta

from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import SessionLocal, engine
from app.core.security import hash_password, verify_password
from app.core.text import DASHES, has_dashes
from app.models import (
    Announcement,
    Message,
    Project,
    ProjectFile,
    ProjectMember,
    ProjectStar,
    ProjectTeam,
    Task,
    Team,
    TeamInvitation,
    TeamMember,
    User,
)
from app.models.base import utcnow
from app.models.enums import MemberRole, MessageKind, Role, TaskStatus
from app.services import access, activity, demo, showcase, storage
from app.services.bot import ensure_bot_user
from app.services.notifications import notify, task_data
from app.services.outbox import commit
from app.services.showcase import CommentSpec, MeetingSpec, NoteSpec, PollSpec, ShowcaseSpec

logger = logging.getLogger("dreamteam.seed")

DEV_SHOWCASE_PASSWORD = "DreamTeam2026!"
SHOWCASE_DOMAIN = "dreamteam.local"


@dataclass(frozen=True, slots=True)
class Account:
    username: str
    full_name: str
    role: str = Role.MEMBER.value
    bio: str | None = None
    phone: str | None = None


SHOWCASE_ACCOUNTS = (
    Account(
        "aliya",
        "Aliya Nurmagambetova",
        Role.MANAGER.value,
        "Team lead of DreamTeam. Third-year Business Information Systems student.",
        "+7 701 555 01 23",
    ),
    Account("daniyar", "Daniyar Seitkali", bio="Backend and API. Likes clean data models."),
    Account(
        "timur", "Timur Ospanov", bio="Databases, servers and everything that must not go down."
    ),
    Account("kamila", "Kamila Abenova", bio="Frontend and design."),
    Account("ruslan", "Ruslan Kim"),
    Account("emma", "Emma Schneider", bio="Exchange student from Munich, marketing major."),
)


@dataclass(frozen=True, slots=True)
class SeedTask:
    title: str
    status: str
    priority: str
    assignee: str | None
    due_in_days: int
    done_days_ago: int | None = None
    description: str = ""


@dataclass(frozen=True, slots=True)
class SeedProject:
    name: str
    description: str
    color: str
    owner: str
    started_days_ago: int
    deadline_in_days: int
    team: str | None
    direct_members: tuple[tuple[str, str], ...]  # (username, project role)
    tasks: tuple[SeedTask, ...]
    messages: tuple[tuple[str, float, str], ...]  # (username, hours ago, text)
    files: tuple[tuple[str, str, str], ...] = field(default=())  # (uploader, filename, content)
    # v2 content; tasks are referred to by title, messages by "m<index>" in ``messages``
    extras: ShowcaseSpec = field(default_factory=ShowcaseSpec)
    starred_by: tuple[str, ...] = ()


TEAMS = {
    "DreamTeam": (
        "The team behind the DreamTeam platform, our BIS final exam project.",
        "aliya",
        ("daniyar", "timur", "kamila"),
    ),
    "Marketing study group": (
        "Coursework group for the Marketing Research course.",
        "daniyar",
        ("aliya", "ruslan", "emma"),
    ),
}
# (team, inviter, invitee): left pending so the invitation screens have content.
PENDING_INVITATIONS = (
    ("DreamTeam", "aliya", "emma"),
    ("Marketing study group", "daniyar", "timur"),
)

DONE, DOING, TODO = TaskStatus.DONE.value, TaskStatus.IN_PROGRESS.value, TaskStatus.NOT_DONE.value

MAIN_PROJECT = "BIS final exam: DreamTeam platform"
EM_DASH, EN_DASH = DASHES
# Names and texts written by the v1 seed that are rewritten on an already seeded database.
RENAMED_PROJECTS = {f"BIS final exam {EM_DASH} DreamTeam platform": MAIN_PROJECT}
REPAIRED_TEAM_DESCRIPTIONS = {
    f"The team behind the DreamTeam platform {EM_DASH} BIS final exam project.": (
        "The team behind the DreamTeam platform, our BIS final exam project."
    ),
}

T_AI = "AI planner and project assistant"
T_ADMIN = "Admin panel and activity log"
T_LOAD = "Load test with 100 concurrent users"
T_REMARKS = "Fix the remarks from the supervisor"
T_SLIDES = "Prepare the presentation slides"
T_REHEARSE = "Rehearse the live demo"
T_SURVEY = "Survey of 50 respondents"
T_COMPETITORS = "Competitor analysis of three operators"
T_REPORT = "Write the project report"
T_DEFENCE = "Prepare for the oral defence"

MAIN_EXTRAS = ShowcaseSpec(
    labels=(
        ("backend", "Backend", "#6366f1"),
        ("frontend", "Frontend", "#ec4899"),
        ("infra", "Infrastructure", "#0ea5e9"),
        ("docs", "Documentation", "#10b981"),
        ("demo", "Demo day", "#f59e0b"),
    ),
    task_labels=(
        ("Collect and agree on requirements (FR/NFR)", ("docs",)),
        ("Design the database schema", ("backend",)),
        ("Write the API contract", ("backend", "docs")),
        ("Set up the server, domain and HTTPS", ("infra",)),
        ("Authentication: registration, login, sessions", ("backend",)),
        ("Kanban board with drag and drop", ("frontend",)),
        ("Project dashboard and progress charts", ("frontend",)),
        (T_AI, ("backend", "demo")),
        ("Translate the interface into Russian and Kazakh", ("frontend",)),
        (T_ADMIN, ("frontend", "backend")),
        (T_LOAD, ("infra",)),
        (T_REMARKS, ("backend",)),
        ("Write the user guide", ("docs",)),
        (T_SLIDES, ("demo", "docs")),
        (T_REHEARSE, ("demo",)),
    ),
    subtasks=(
        (
            T_AI,
            (
                ("Plan from a brief", True),
                ("Streaming assistant", True),
                ("Health report", True),
                ("Assistant proposes changes for confirmation", False),
            ),
        ),
        (
            T_LOAD,
            (
                ("Write the load script", True),
                ("Run it against the server", False),
                ("Put the numbers into the report", False),
            ),
        ),
        (
            T_SLIDES,
            (
                ("Slide structure", True),
                ("Architecture diagram", False),
                ("Screenshots of the main screens", False),
                ("Results and conclusions", False),
            ),
        ),
        (
            T_REHEARSE,
            (
                ("Write the demo script", False),
                ("Prepare the backup video", False),
                ("Time the full run", False),
            ),
        ),
    ),
    comments=(
        CommentSpec(
            T_LOAD,
            "daniyar",
            27,
            "@timur I can free the server tonight after 22:00 if that helps.",
            mentions=("timur",),
        ),
        CommentSpec(T_LOAD, "timur", 25, "Deal. I will run it at 22:30 and post the numbers here."),
        CommentSpec(
            T_REMARKS,
            "aliya",
            20,
            "@daniyar the supervisor also asked us to show the activity log export "
            "during the demo.",
            mentions=("daniyar",),
        ),
        CommentSpec(
            T_ADMIN,
            "kamila",
            10,
            "User table and filters are ready, the statistics charts are next.",
        ),
        CommentSpec(
            T_SLIDES,
            "kamila",
            4,
            "@aliya I can draw the architecture diagram, just send me the list of components.",
            mentions=("aliya",),
        ),
    ),
    reactions=(
        ("m1", "🎉", ("aliya", "daniyar")),
        ("m2", "👍", ("aliya", "timur", "kamila")),
        ("m3", "🔥", ("daniyar",)),
        ("m8", "👀", ("kamila", "timur")),
    ),
    replies=(("m4", "m3"), ("m9", "m8")),
    pinned_message=("m0", "aliya"),
    polls=(
        PollSpec(
            "aliya",
            22,
            "When do we rehearse the live demo?",
            ("Friday at 18:00", "Saturday at 11:00", "Sunday at 16:00"),
            votes=((0, ("timur",)), (1, ("aliya", "daniyar", "kamila"))),
        ),
    ),
    meetings=(
        MeetingSpec(
            "aliya",
            "Consultation with the supervisor",
            30,
            slots=((2, 5), (2, 9), (3, 6)),
            answers=(
                ("aliya", ("yes", "yes", "maybe")),
                ("daniyar", ("no", "yes", "yes")),
                ("timur", ("maybe", "yes", "no")),
                ("kamila", ("yes", "yes", "yes")),
            ),
            chosen_slot=1,
            created_hours_ago=50,
        ),
        MeetingSpec(
            "aliya",
            "Demo rehearsal",
            60,
            slots=((4, 13), (5, 6), (6, 11)),
            answers=(
                ("aliya", ("yes", "yes", "maybe")),
                ("daniyar", ("yes", "no", "yes")),
                ("kamila", ("maybe", "yes", "yes")),
            ),
            created_hours_ago=21,
        ),
    ),
    notes=(
        NoteSpec(
            "aliya",
            3,
            "Demo script",
            "## Before we start\n"
            "- Two laptops, both logged in with different accounts\n"
            "- The health page open in a tab\n\n"
            "## Run of show (10 minutes)\n"
            "1. Problem and idea, one slide\n"
            "2. Create a project from a template\n"
            "3. Board: drag a task, show the live update on the second laptop\n"
            "4. Dashboard and contribution charts\n"
            "5. AI assistant: ask what is at risk, let it propose tasks, confirm them\n"
            "6. Chat with a poll and a meeting time finder\n"
            "7. Admin panel and the activity log\n\n"
            "## If something breaks\n"
            "Switch to the backup video and keep talking.\n",
            pinned=True,
        ),
        NoteSpec(
            "daniyar",
            16,
            "Architecture decisions",
            "## Stack\n"
            "- Backend: FastAPI, PostgreSQL, SQLAlchemy\n"
            "- Frontend: React and TypeScript\n"
            "- Live updates over WebSocket\n\n"
            "## Why these choices\n"
            "- One API contract that both sides build against\n"
            "- All progress numbers are computed in SQL, so the dashboard stays fast\n"
            "- Chat messages and notes are encrypted in the database\n"
            "- The AI never changes data on its own: it proposes, a person confirms\n",
        ),
        NoteSpec(
            "aliya",
            1,
            "Meeting notes: supervisor consultation",
            "**Present:** Aliya, Daniyar, Kamila\n\n"
            "## Remarks\n"
            "- Error messages should say what to do next\n"
            "- Show the password reset flow during the demo\n"
            "- Add an export of the activity log\n\n"
            "## Agreed\n"
            "- Daniyar fixes the three remarks after the AI part\n"
            "- Kamila takes the user guide\n"
            "- Next consultation after the rehearsal\n",
        ),
    ),
)

MARKETING_EXTRAS = ShowcaseSpec(
    labels=(
        ("fieldwork", "Fieldwork", "#f59e0b"),
        ("analysis", "Analysis", "#6366f1"),
        ("writing", "Writing", "#10b981"),
    ),
    task_labels=(
        ("Literature review: 10 sources", ("writing",)),
        (T_SURVEY, ("fieldwork",)),
        (T_COMPETITORS, ("analysis",)),
        ("Interview a marketing manager", ("fieldwork",)),
        ("Analyse the survey data in Excel", ("analysis",)),
        ("Write chapter 2: analysis", ("writing",)),
        ("Recommendations and conclusion", ("writing",)),
        ("Format the paper to the university standard", ("writing",)),
    ),
    subtasks=(
        (
            T_SURVEY,
            (
                ("Create the form", True),
                ("Share the link in the faculty chats", True),
                ("Reach 50 complete answers", False),
            ),
        ),
        (
            T_COMPETITORS,
            (("Tariffs", True), ("Coverage", True), ("Student offers", False)),
        ),
    ),
    comments=(
        CommentSpec(
            T_SURVEY,
            "emma",
            28,
            "@ruslan I shared the link in the exchange students chat, eight more answers came in.",
            mentions=("ruslan",),
        ),
        CommentSpec(
            T_COMPETITORS,
            "daniyar",
            7,
            "@aliya no rush, but I need the table by Friday to start chapter 2.",
            mentions=("aliya",),
        ),
    ),
    reactions=(("m1", "👍", ("daniyar", "aliya")), ("m2", "🙏", ("emma",))),
    replies=(("m4", "m3"),),
    pinned_message=("m0", "daniyar"),
    meetings=(
        MeetingSpec(
            "daniyar",
            "Chapter 2 planning",
            45,
            slots=((3, 12), (4, 7), (4, 12)),
            answers=(
                ("daniyar", ("yes", "maybe", "yes")),
                ("emma", ("yes", "yes", "no")),
                ("ruslan", ("no", "yes", "yes")),
            ),
        ),
    ),
    notes=(
        NoteSpec(
            "ruslan",
            12,
            "Survey design",
            "## Target group\n"
            "Students of our university, all years, at least 50 complete answers.\n\n"
            "## Blocks of questions\n"
            "1. Current operator and monthly spend\n"
            "2. What matters when choosing\n"
            "3. Switching in the last two years and the reasons\n\n"
            "## Where we share the link\n"
            "- Faculty chats\n"
            "- Dormitory groups\n"
            "- Exchange students chat\n",
            pinned=True,
        ),
    ),
)

DATABASE_EXTRAS = ShowcaseSpec(
    labels=(
        ("design", "Design", "#0ea5e9"),
        ("sql", "SQL", "#8b5cf6"),
        ("report", "Report", "#10b981"),
    ),
    task_labels=(
        ("ER diagram for the library system", ("design",)),
        ("Normalise the schema to 3NF", ("design",)),
        ("Create tables and constraints", ("sql",)),
        ("Fill the tables with test data", ("sql",)),
        ("Write 15 SQL queries", ("sql",)),
        ("Indexes and query plans", ("sql",)),
        ("Stored procedure and trigger", ("sql",)),
        (T_REPORT, ("report",)),
        (T_DEFENCE, ("report",)),
    ),
    subtasks=(
        (
            T_REPORT,
            (
                ("Data model and design decisions", True),
                ("Queries with explanations", False),
                ("Conclusions", False),
            ),
        ),
    ),
    comments=(
        CommentSpec(
            T_DEFENCE,
            "ruslan",
            11,
            "@timur I wrote ten likely questions, could you review them before Friday?",
            mentions=("timur",),
        ),
    ),
    reactions=(("m0", "🔥", ("aliya", "kamila")), ("m2", "✅", ("timur",))),
    notes=(
        NoteSpec(
            "ruslan",
            1,
            "Defence questions",
            "1. Why is the schema in third normal form and where did we stop on purpose?\n"
            "2. Which index made the slowest query faster and why?\n"
            "3. What does the trigger on loans guarantee?\n"
            "4. How would the model change for several library branches?\n",
        ),
    ),
)

PROJECTS = (
    SeedProject(
        name=MAIN_PROJECT,
        extras=MAIN_EXTRAS,
        starred_by=("aliya", "daniyar"),
        description="Collaborative project-management web platform for student teams: Kanban "
        "board, dashboards, chat, files, AI planner. Final exam project for Business "
        "Information Systems, with a live demo in front of the commission.",
        color="#6366f1",
        owner="aliya",
        started_days_ago=28,
        deadline_in_days=14,
        team="DreamTeam",
        direct_members=(),
        tasks=(
            SeedTask(
                "Collect and agree on requirements (FR/NFR)",
                DONE,
                "high",
                "aliya",
                -26,
                27,
                "37 functional and 32 non-functional requirements, user stories and "
                "acceptance criteria in one document.",
            ),
            SeedTask(
                "Design the database schema",
                DONE,
                "high",
                "timur",
                -22,
                23,
                "Tables, foreign keys, ON DELETE rules and indexes for the main queries.",
            ),
            SeedTask(
                "Write the API contract",
                DONE,
                "high",
                "daniyar",
                -20,
                20,
                "One document both frontend and backend build against.",
            ),
            SeedTask("Set up the server, domain and HTTPS", DONE, "medium", "timur", -18, 19),
            SeedTask(
                "Authentication: registration, login, sessions",
                DONE,
                "high",
                "daniyar",
                -14,
                13,
                "Argon2id hashes, rotating refresh tokens, session list.",
            ),
            SeedTask("Kanban board with drag and drop", DONE, "high", "kamila", -8, 9),
            SeedTask(
                "Project dashboard and progress charts",
                DONE,
                "medium",
                "kamila",
                -4,
                3,
                "Overall and per-member progress, completed tasks per day.",
            ),
            SeedTask(
                "AI planner and project assistant",
                DOING,
                "high",
                "daniyar",
                1,
                description="Plan from a brief, streaming assistant, health report.",
            ),
            SeedTask(
                "Translate the interface into Russian and Kazakh", DOING, "medium", "aliya", 2
            ),
            SeedTask(
                "Admin panel and activity log",
                DOING,
                "medium",
                "kamila",
                0,
                description="User management, statistics, filterable audit log.",
            ),
            SeedTask(
                "Load test with 100 concurrent users",
                DOING,
                "medium",
                "timur",
                -1,
                description="Show p95 under 2 seconds for NFR-01 and NFR-04.",
            ),
            SeedTask(
                "Fix the remarks from the supervisor",
                TODO,
                "medium",
                "daniyar",
                -2,
                description="Three remarks from the last consultation, see the chat.",
            ),
            SeedTask("Write the user guide", TODO, "low", None, 5),
            SeedTask(
                "Prepare the presentation slides",
                TODO,
                "high",
                "aliya",
                6,
                description="12 slides: problem, solution, architecture, demo, results.",
            ),
            SeedTask(
                "Rehearse the live demo",
                TODO,
                "high",
                None,
                8,
                description="Full run-through with a timer, including the fallback plan.",
            ),
        ),
        messages=(
            (
                "aliya",
                170,
                "Team, the commission confirmed the date: two weeks from now. "
                "Let's keep the board honest so we see problems early.",
            ),
            ("timur", 168, "Server is up, HTTPS works. I'll write the deploy steps into Files."),
            ("daniyar", 96, "Auth is merged. Refresh tokens rotate, reuse kills the session."),
            (
                "kamila",
                74,
                "Dashboard charts are done. Aliya, can you check the colours on your laptop?",
            ),
            (
                "aliya",
                72,
                "Looks great. On a projector the grey text is a bit pale, make it darker please.",
            ),
            ("kamila", 50, "Fixed. I'm moving on to the admin panel."),
            (
                "timur",
                28,
                "Load test is late, sorry. The script is ready, I need a quiet hour on the server.",
            ),
            (
                "daniyar",
                26,
                "The supervisor asked for three things: clearer error messages, a password "
                "reset flow and an activity log export. I'll take them after the AI part.",
            ),
            (
                "aliya",
                5,
                "Slides: I have the structure, will share tomorrow. Who can write the user guide?",
            ),
            ("kamila", 3, "I can take the user guide after the admin panel if nobody else does."),
        ),
        files=(
            (
                "aliya",
                "requirements-summary.md",
                "# DreamTeam: requirements summary\n\n"
                "- 37 functional requirements (FR-01 to FR-37)\n"
                "- 32 non-functional requirements (NFR-01 to NFR-32)\n"
                "- 36 user stories, 45 acceptance criteria\n\n"
                "## Roles\nGuest, Team Member, Project Manager, Administrator\n\n"
                "## Dashboard formulas\n"
                "Progress = N_done / N_total * 100%\n"
                "Member progress = Member_done / Member_total * 100%\n",
            ),
            (
                "timur",
                "demo-checklist.txt",
                "Before the live demo\n"
                "1. Check the health endpoint and the certificate\n"
                "2. Run the seed, log in as every showcase account once\n"
                "3. Open the board on two laptops to show live updates\n"
                "4. Keep the load test results open in a tab\n"
                "5. Have the backup video ready\n",
            ),
        ),
    ),
    SeedProject(
        name="Marketing research coursework",
        extras=MARKETING_EXTRAS,
        starred_by=("daniyar",),
        description="Group coursework for Marketing Research: how students of our university "
        "choose a mobile operator. Survey, interviews, analysis and recommendations.",
        color="#f59e0b",
        owner="daniyar",
        started_days_ago=20,
        deadline_in_days=20,
        team="Marketing study group",
        direct_members=(),
        tasks=(
            SeedTask(
                "Choose the research topic and get it approved", DONE, "high", "daniyar", -18, 18
            ),
            SeedTask(
                "Literature review: 10 sources",
                DONE,
                "medium",
                "emma",
                -12,
                11,
                "At least four sources from the last three years.",
            ),
            SeedTask(
                "Survey of 50 respondents",
                DOING,
                "high",
                "ruslan",
                3,
                description="Google Forms, share in the faculty chats, 50 complete answers.",
            ),
            SeedTask(
                "Competitor analysis of three operators",
                DOING,
                "medium",
                "aliya",
                -3,
                description="Tariffs, coverage, student offers.",
            ),
            SeedTask("Interview a marketing manager", TODO, "medium", "emma", 6),
            SeedTask("Analyse the survey data in Excel", TODO, "medium", "ruslan", 9),
            SeedTask("Write chapter 2: analysis", TODO, "high", "daniyar", 12),
            SeedTask("Recommendations and conclusion", TODO, "medium", None, 16),
            SeedTask("Format the paper to the university standard", TODO, "low", None, 19),
        ),
        messages=(
            ("daniyar", 120, "Topic approved: “How students choose a mobile operator”."),
            ("emma", 60, "Literature review is uploaded. I found two good papers from 2025."),
            (
                "ruslan",
                30,
                "Survey has 31 answers so far. Please share the link in your group chats.",
            ),
            (
                "aliya",
                8,
                "Competitor table is half done, I will finish it tomorrow evening. "
                "Sorry for the delay.",
            ),
            ("daniyar", 6, "No problem. I need it before I start chapter 2."),
        ),
        files=(
            (
                "ruslan",
                "survey-questions.csv",
                "nr,question,type\n"
                "1,Which mobile operator do you use?,single choice\n"
                "2,How much do you pay per month?,number\n"
                "3,What matters most when choosing an operator?,multiple choice\n"
                "4,Have you changed operator in the last two years?,yes/no\n"
                "5,What would make you switch?,open\n",
            ),
        ),
    ),
    SeedProject(
        name="Database course project",
        extras=DATABASE_EXTRAS,
        description="Library management database for the Database Systems course: ER model, "
        "normalisation, SQL queries, indexes and a short report.",
        color="#10b981",
        owner="timur",
        started_days_ago=45,
        deadline_in_days=10,
        team=None,
        direct_members=(
            ("aliya", MemberRole.MANAGER.value),
            ("kamila", MemberRole.MEMBER.value),
            ("ruslan", MemberRole.MEMBER.value),
        ),
        tasks=(
            SeedTask("ER diagram for the library system", DONE, "high", "timur", -38, 39),
            SeedTask("Normalise the schema to 3NF", DONE, "high", "kamila", -32, 32),
            SeedTask("Create tables and constraints", DONE, "high", "timur", -26, 27),
            SeedTask("Fill the tables with test data", DONE, "low", "ruslan", -20, 19),
            SeedTask(
                "Write 15 SQL queries",
                DONE,
                "medium",
                "kamila",
                -12,
                12,
                "Joins, aggregates, subqueries and one window function.",
            ),
            SeedTask("Indexes and query plans", DONE, "medium", "timur", -6, 6),
            SeedTask("Stored procedure and trigger", DONE, "medium", "aliya", -3, 2),
            SeedTask(
                "Write the project report",
                DOING,
                "high",
                "aliya",
                4,
                description="10 pages: model, design decisions, queries, conclusions.",
            ),
            SeedTask("Prepare for the oral defence", TODO, "medium", None, 8),
        ),
        messages=(
            ("timur", 150, "Indexes are in. The slowest query went from 420 ms to 6 ms."),
            ("kamila", 100, "All 15 queries are in the repository with comments."),
            ("aliya", 40, "Trigger and procedure are done. Starting the report today."),
            ("ruslan", 12, "I can prepare the defence questions if someone reviews them."),
        ),
        files=(
            (
                "timur",
                "er-diagram-notes.txt",
                "Entities: Book, Author, Member, Loan, Reservation, Category\n"
                "Book N:M Author, Book N:1 Category, Member 1:N Loan, Book 1:N Loan\n"
                "Loan: due_date, returned_at (NULL while borrowed), fine\n",
            ),
        ),
    ),
)


async def _find_user(db: AsyncSession, *, username: str, email: str | None = None) -> User | None:
    user = await db.scalar(select(User).where(func.lower(User.username) == username.lower()))
    if user is None and email:
        user = await db.scalar(select(User).where(func.lower(User.email) == email.lower()))
    return user


async def _sync_password(user: User, password: str) -> None:
    if not await verify_password(user.password_hash, password):
        user.password_hash = await hash_password(password)


async def seed_admin(db: AsyncSession) -> User | None:
    if not (settings.admin_email and settings.admin_password):
        logger.warning("ADMIN_EMAIL / ADMIN_PASSWORD are not set: skipping the admin account")
        return None
    admin = await _find_user(db, username=settings.admin_username, email=settings.admin_email)
    if admin is None:
        admin = User(
            email=settings.admin_email.lower(),
            username=settings.admin_username,
            full_name="Administrator",
        )
        db.add(admin)
        logger.info("Created admin '%s'", settings.admin_username)
    admin.role = Role.ADMIN.value
    admin.is_active = True
    await _sync_password(admin, settings.admin_password)
    await db.flush()
    return admin


async def seed_showcase_accounts(db: AsyncSession, password: str) -> dict[str, User]:
    users: dict[str, User] = {}
    for account in SHOWCASE_ACCOUNTS:
        user = await _find_user(db, username=account.username)
        if user is None:
            user = User(
                email=f"{account.username}@{SHOWCASE_DOMAIN}",
                username=account.username,
                full_name=account.full_name,
                role=account.role,
                bio=account.bio,
                phone=account.phone,
                created_at=utcnow() - timedelta(days=40),
            )
            db.add(user)
            logger.info("Created showcase account '%s'", account.username)
        await _sync_password(user, password)
        users[account.username] = user
    await db.flush()
    return users


async def seed_teams(db: AsyncSession, users: dict[str, User]) -> dict[str, Team]:
    teams: dict[str, Team] = {}
    for name, (description, manager, members) in TEAMS.items():
        team = await db.scalar(
            select(Team).where(Team.name == name, Team.created_by_id == users[manager].id)
        )
        if team is None:
            joined = utcnow() - timedelta(days=36)
            team = Team(
                id=uuid.uuid4(),
                name=name,
                description=description,
                created_by_id=users[manager].id,
                created_at=joined,
            )
            db.add(team)
            await db.flush()
            db.add(
                TeamMember(
                    team_id=team.id,
                    user_id=users[manager].id,
                    role=MemberRole.MANAGER.value,
                    joined_at=joined,
                )
            )
            for username in members:
                db.add(TeamMember(team_id=team.id, user_id=users[username].id, joined_at=joined))
            activity.log(
                db,
                "team.created",
                f"Team '{name}' created",
                user=users[manager],
                entity_type="team",
                entity_id=team.id,
            )
            logger.info("Created team '%s'", name)
        teams[name] = team
    await db.flush()

    for team_name, inviter, invitee in PENDING_INVITATIONS:
        team = teams[team_name]
        already = await db.scalar(
            select(TeamInvitation.id).where(
                TeamInvitation.team_id == team.id, TeamInvitation.invitee_id == users[invitee].id
            )
        ) or await db.get(TeamMember, (team.id, users[invitee].id))
        if not already:
            invitation = TeamInvitation(
                id=uuid.uuid4(),
                team_id=team.id,
                inviter_id=users[inviter].id,
                invitee_id=users[invitee].id,
            )
            db.add(invitation)
            notify(
                db,
                [users[invitee].id],
                "team_invitation",
                {
                    "invitation_id": str(invitation.id),
                    "team_id": str(team.id),
                    "team_name": team.name,
                },
                actor=users[inviter],
            )
    return teams


async def seed_project(
    db: AsyncSession, spec: SeedProject, users: dict[str, User], teams: dict[str, Team]
) -> Project:
    owner = users[spec.owner]
    existing = await db.scalar(
        select(Project).where(Project.name == spec.name, Project.owner_id == owner.id)
    )
    if existing:
        return existing
    now = utcnow()
    today = now.date()
    started = now - timedelta(days=spec.started_days_ago)
    project = Project(
        id=uuid.uuid4(),
        name=spec.name,
        description=spec.description,
        color=spec.color,
        start_date=started.date(),
        deadline=today + timedelta(days=spec.deadline_in_days),
        owner_id=owner.id,
        created_at=started,
        updated_at=started,
    )
    db.add(project)
    await db.flush()
    db.add(
        ProjectMember(
            project_id=project.id,
            user_id=owner.id,
            role=MemberRole.MANAGER.value,
            joined_at=started,
        )
    )
    for username, role in spec.direct_members:
        db.add(
            ProjectMember(
                project_id=project.id, user_id=users[username].id, role=role, joined_at=started
            )
        )
    if spec.team:
        db.add(ProjectTeam(project_id=project.id, team_id=teams[spec.team].id, assigned_at=started))

    positions: dict[str, int] = {}
    newly_assigned: list[Task] = []
    for item in spec.tasks:
        done = item.status == DONE
        assignee = users[item.assignee] if item.assignee else None
        task = Task(
            id=uuid.uuid4(),
            project_id=project.id,
            title=item.title,
            description=item.description,
            status=item.status,
            priority=item.priority,
            deadline=today + timedelta(days=item.due_in_days),
            assignee_id=assignee.id if assignee else None,
            created_by_id=owner.id,
            position=positions.get(item.status, 0),
            created_at=started + timedelta(days=1),
            completed_at=now - timedelta(days=item.done_days_ago or 0, hours=3) if done else None,
        )
        positions[item.status] = task.position + 1
        db.add(task)
        if assignee and assignee is not owner and not done:
            newly_assigned.append(task)

    for username, hours_ago, body in spec.messages:
        db.add(
            Message(
                project_id=project.id,
                sender_id=users[username].id,
                body=body,
                created_at=now - timedelta(hours=hours_ago),
            )
        )
    for uploader, filename, content in spec.files:
        data = content.encode("utf-8")
        db.add(
            ProjectFile(
                project_id=project.id,
                filename=filename,
                storage_name=storage.write_project_file(data),
                size=len(data),
                content_type=storage.content_type_for(filename),
                uploader_id=users[uploader].id,
                created_at=now - timedelta(days=3),
            )
        )
    await db.flush()

    for task in newly_assigned:
        notify(db, [task.assignee_id], "task_assigned", task_data(task, project), actor=owner)
    activity.log(
        db,
        "project.created",
        f"Project '{project.name}' created",
        user=owner,
        entity_type="project",
        entity_id=project.id,
    )
    logger.info("Created project '%s' with %d tasks", spec.name, len(spec.tasks))
    return project


async def repair_v1_texts(db: AsyncSession, users: dict[str, User]) -> None:
    """Rewrite texts of an already seeded database that contain em or en dashes.

    Covers what the v1 seed and the v1 demo sandbox wrote (project and team texts, task texts,
    the seeded file) plus stored AI reports, and the copies of those names kept in notifications
    and feed entries. Texts typed by real users are left alone.
    """
    for old, new in RENAMED_PROJECTS.items():
        project = await db.scalar(select(Project).where(Project.name == old))
        if project is not None:
            project.name = new
            logger.info("Renamed project '%s' to '%s'", old, new)
            for table in ("notifications", "project_events"):
                await db.execute(
                    text(
                        f"UPDATE {table} SET data = replace(data::text, :old, :new)::jsonb "
                        "WHERE data::text LIKE '%' || :old || '%'"
                    ),
                    {"old": old, "new": new},
                )
    for old, new in REPAIRED_TEAM_DESCRIPTIONS.items():
        for team in await db.scalars(select(Team).where(Team.description == old)):
            team.description = new
    await db.flush()

    # Whatever else the seed or a sandbox wrote: " X — Y" becomes "X: Y", ranges get a hyphen.
    seeded_owner = "owner_id IN (SELECT id FROM users WHERE is_demo OR id = ANY(:ids))"
    ids = [user.id for user in users.values()]
    fix = (
        f"replace(replace(replace({{c}}, ' {EM_DASH} ', ': '), '{EM_DASH}', '-'), '{EN_DASH}', '-')"
    )
    dashed = f"({{c}} LIKE '%{EM_DASH}%' OR {{c}} LIKE '%{EN_DASH}%')"
    for column in ("name", "description"):
        await db.execute(
            text(
                f"UPDATE projects SET {column} = {fix.format(c=column)} "
                f"WHERE {seeded_owner} AND {dashed.format(c=column)}"
            ),
            {"ids": ids},
        )
    for column in ("title", "description"):
        await db.execute(
            text(
                f"UPDATE tasks SET {column} = {fix.format(c=column)} "
                f"WHERE project_id IN (SELECT id FROM projects WHERE {seeded_owner}) "
                f"AND {dashed.format(c=column)}"
            ),
            {"ids": ids},
        )
    summary_fix, summary_dashed = fix.format(c="summary"), dashed.format(c="summary")
    await db.execute(text(f"UPDATE ai_reports SET summary = {summary_fix} WHERE {summary_dashed}"))
    for column in ("risks", "highlights", "next_steps"):
        as_text = f"{column}::text"
        await db.execute(
            text(
                f"UPDATE ai_reports SET {column} = ({fix.format(c=as_text)})::jsonb "
                f"WHERE {dashed.format(c=as_text)}"
            )
        )

    # Seeded files keep their text on disk.
    seeded_files = {filename: content for spec in PROJECTS for _, filename, content in spec.files}
    files = await db.scalars(
        select(ProjectFile).where(
            ProjectFile.filename.in_(seeded_files),
            ProjectFile.uploader_id.in_(ids),
        )
    )
    for file in files:
        path = storage.file_path(file.storage_name)
        try:
            current = path.read_text(encoding="utf-8")
        except (OSError, UnicodeDecodeError):
            continue
        if has_dashes(current):
            data = seeded_files[file.filename].encode("utf-8")
            path.write_bytes(data)
            file.size = len(data)
            logger.info("Rewrote seeded file '%s'", file.filename)
    await db.flush()


async def seed_showcase_content(
    db: AsyncSession, spec: SeedProject, project: Project, users: dict[str, User]
) -> None:
    """Add the v2 content to a showcase project (new, or created by the v1 seed)."""
    now = utcnow()
    owner = users[spec.owner]
    member_ids = await access.project_member_ids(db, project.id)
    members = [user for user in users.values() if user.id in member_ids]
    system_line = await db.scalar(
        select(Message.id)
        .where(Message.project_id == project.id, Message.kind == MessageKind.SYSTEM.value)
        .limit(1)
    )
    if system_line is None:
        await showcase.welcome_message(db, project, owner)
    await showcase.add_history(db, project, owner=owner, members=members, now=now)
    if await showcase.has_showcase(db, project):
        return

    tasks = {
        task.title: task
        for task in await db.scalars(select(Task).where(Task.project_id == project.id))
    }
    stored = list(
        await db.scalars(
            select(Message).where(
                Message.project_id == project.id, Message.kind == MessageKind.USER.value
            )
        )
    )
    by_body = {message.body: message for message in stored}
    messages = {
        f"m{index}": by_body[body]
        for index, (_, _, body) in enumerate(spec.messages)
        if body in by_body
    }
    extras = spec.extras
    wanted_tasks = (
        {key for key, _ in extras.task_labels}
        | {key for key, _ in extras.subtasks}
        | {comment.task for comment in extras.comments}
    )
    wanted_messages = (
        {key for key, _, _ in extras.reactions}
        | {key for pair in extras.replies for key in pair}
        | ({extras.pinned_message[0]} if extras.pinned_message else set())
    )
    missing = sorted((wanted_tasks - set(tasks)) | (wanted_messages - set(messages)))
    if missing:
        # Showcase tasks or messages were renamed or deleted by hand: leave this project alone.
        logger.warning("Skipping v2 content of '%s': missing %s", project.name, missing)
        return
    await showcase.apply_showcase(
        db, project, extras, people=users, tasks=tasks, messages=messages, now=now
    )
    for username in spec.starred_by:
        if await db.get(ProjectStar, (project.id, users[username].id)) is None:
            db.add(ProjectStar(project_id=project.id, user_id=users[username].id))
    logger.info("Added v2 showcase content to '%s'", project.name)


WELCOME_ANNOUNCEMENT = (
    "DreamTeam 2.0 is here",
    "New in this release: task checklists, labels and comments, reactions and polls in the chat, "
    "project notes, a meeting time finder, an AI assistant that can prepare changes for you, "
    "and two-factor sign-in. Have a look around!",
)


async def seed_announcement(db: AsyncSession, admin: User | None) -> None:
    title, body = WELCOME_ANNOUNCEMENT
    if await db.scalar(select(Announcement.id).where(Announcement.title == title)) is None:
        now = utcnow()
        db.add(
            Announcement(
                title=title,
                body=body,
                level="info",
                starts_at=now,
                ends_at=now + timedelta(days=21),
                created_by_id=admin.id if admin else None,
            )
        )


async def run_seed() -> None:
    storage.ensure_directories()
    async with SessionLocal() as db:
        admin = await seed_admin(db)
        await demo.ensure_sample_teammates(db)
        await ensure_bot_user(db)
        await seed_announcement(db, admin)

        password = settings.showcase_password
        if not password and not settings.is_production:
            password = DEV_SHOWCASE_PASSWORD
        if not password:
            logger.warning("SHOWCASE_PASSWORD is not set: skipping the showcase accounts")
        else:
            users = await seed_showcase_accounts(db, password)
            await repair_v1_texts(db, users)
            teams = await seed_teams(db, users)
            for spec in PROJECTS:
                project = await seed_project(db, spec, users, teams)
                await seed_showcase_content(db, spec, project, users)
        await commit(db)
    await engine.dispose()
    logger.info("Seed finished")


def main() -> None:
    logging.basicConfig(level="INFO", format="%(levelname)s %(name)s: %(message)s")
    asyncio.run(run_seed())


if __name__ == "__main__":
    main()

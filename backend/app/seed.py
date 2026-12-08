"""Idempotent seed: ``python -m app.seed``.

Creates (or updates) what the platform needs to be shown:

* the administrator from ``ADMIN_EMAIL`` / ``ADMIN_USERNAME`` / ``ADMIN_PASSWORD``
* the sample teammates shared by all demo sandboxes
* showcase accounts with two teams and three realistic student projects (tasks in every state,
  some overdue, chat history, files), dated relative to today so dashboards always look alive

Running it again changes nothing that already exists; passwords of the seeded accounts are
re-synchronised with the environment. The one exception is ``repair_legacy_dashes``: texts that
an earlier version of the seed wrote with an em dash are rewritten in place.
"""

import asyncio
import logging
import uuid
from dataclasses import dataclass, field
from datetime import timedelta

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import SessionLocal, engine
from app.core.security import hash_password, verify_password
from app.models import (
    Message,
    Notification,
    Project,
    ProjectFile,
    ProjectMember,
    ProjectTeam,
    Task,
    Team,
    TeamInvitation,
    TeamMember,
    User,
)
from app.models.base import utcnow
from app.models.enums import MemberRole, Role, TaskStatus
from app.services import activity, demo, storage
from app.services.notifications import notify, task_data
from app.services.outbox import commit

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
# (team, inviter, invitee) — left pending so the invitation screens have content.
PENDING_INVITATIONS = (
    ("DreamTeam", "aliya", "emma"),
    ("Marketing study group", "daniyar", "timur"),
)

DONE, DOING, TODO = TaskStatus.DONE.value, TaskStatus.IN_PROGRESS.value, TaskStatus.NOT_DONE.value

PROJECTS = (
    SeedProject(
        name="BIS final exam: DreamTeam platform",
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
                "- 37 functional requirements (FR-01 … FR-37)\n"
                "- 32 non-functional requirements (NFR-01 … NFR-32)\n"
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


# Interface rule: no em or en dash in anything a user can see. Earlier versions of this seed
# wrote the texts below with an em dash (escaped here so the file itself stays clean);
# ``repair_legacy_dashes`` rewrites rows that still carry them. Maps old text to current text.
_EM_DASH = "\u2014"
LEGACY_TEXTS = {
    f"The team behind the DreamTeam platform {_EM_DASH} BIS final exam project.": (
        "The team behind the DreamTeam platform, our BIS final exam project."
    ),
    f"BIS final exam {_EM_DASH} DreamTeam platform": "BIS final exam: DreamTeam platform",
    f"# DreamTeam {_EM_DASH} requirements summary": "# DreamTeam: requirements summary",
}


def _without_legacy_dashes(text: str) -> str:
    for old, new in LEGACY_TEXTS.items():
        text = text.replace(old, new)
    return text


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


async def repair_legacy_dashes(db: AsyncSession, users: dict[str, User]) -> int:
    """Rewrite seeded rows created before the no-dash rule; returns how many were changed.

    Only rows this seed owns are touched, and only where they still hold the exact old text:
    team descriptions, project names (plus the copy of the name inside notifications) and the
    seeded files of those projects. Must run before ``seed_project``, which looks projects up
    by name. The activity log is append-only, so old records keep the old project name.
    """
    changed = 0
    for name, (_description, manager, _members) in TEAMS.items():
        team = await db.scalar(
            select(Team).where(Team.name == name, Team.created_by_id == users[manager].id)
        )
        if team is not None and team.description in LEGACY_TEXTS:
            team.description = LEGACY_TEXTS[team.description]
            changed += 1

    for spec in PROJECTS:
        owner = users[spec.owner]
        candidates = [spec.name, *(old for old, new in LEGACY_TEXTS.items() if new == spec.name)]
        project = await db.scalar(
            select(Project).where(Project.name.in_(candidates), Project.owner_id == owner.id)
        )
        if project is None:
            continue
        if project.name != spec.name:
            logger.info("Renamed project '%s' to '%s'", project.name, spec.name)
            project.name = spec.name
            changed += 1
            notifications = await db.scalars(
                select(Notification).where(
                    Notification.data["project_id"].astext == str(project.id)
                )
            )
            for notification in notifications:
                if notification.data.get("project_name") != spec.name:
                    notification.data = {**notification.data, "project_name": spec.name}
        seeded_files = {filename for _uploader, filename, _content in spec.files}
        files = await db.scalars(select(ProjectFile).where(ProjectFile.project_id == project.id))
        for file in files:
            if file.filename not in seeded_files:
                continue
            path = storage.file_path(file.storage_name)
            try:
                old_text = path.read_text(encoding="utf-8")
            except (OSError, UnicodeDecodeError):
                continue
            new_text = _without_legacy_dashes(old_text)
            if new_text != old_text:
                data = new_text.encode("utf-8")
                path.write_bytes(data)
                file.size = len(data)
                changed += 1
    await db.flush()
    if changed:
        logger.info("Repaired %d seeded text(s) that contained a dash", changed)
    return changed


async def seed_project(
    db: AsyncSession, spec: SeedProject, users: dict[str, User], teams: dict[str, Team]
) -> None:
    owner = users[spec.owner]
    exists = await db.scalar(
        select(Project.id).where(Project.name == spec.name, Project.owner_id == owner.id)
    )
    if exists:
        return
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

    for username, hours_ago, text in spec.messages:
        db.add(
            Message(
                project_id=project.id,
                sender_id=users[username].id,
                body=text,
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


async def run_seed() -> None:
    storage.ensure_directories()
    async with SessionLocal() as db:
        await seed_admin(db)
        await demo.ensure_sample_teammates(db)

        password = settings.showcase_password
        if not password and not settings.is_production:
            password = DEV_SHOWCASE_PASSWORD
        if not password:
            logger.warning("SHOWCASE_PASSWORD is not set: skipping the showcase accounts")
        else:
            users = await seed_showcase_accounts(db, password)
            teams = await seed_teams(db, users)
            await repair_legacy_dashes(db, users)
            for spec in PROJECTS:
                await seed_project(db, spec, users, teams)
        await commit(db)
    await engine.dispose()
    logger.info("Seed finished")


def main() -> None:
    logging.basicConfig(level="INFO", format="%(levelname)s %(name)s: %(message)s")
    asyncio.run(run_seed())


if __name__ == "__main__":
    main()

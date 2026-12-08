"""Demo sandbox: throw-away guest accounts with a cloned sample workspace (contract §6)."""

import logging
import secrets
import string
import uuid
from datetime import timedelta

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.demo.content import (
    ME,
    PROJECTS,
    SAMPLE_EMAIL_DOMAIN,
    SAMPLE_TEAMMATES,
    TEXTS,
    ProjectBlueprint,
)
from app.models import (
    Message,
    Project,
    ProjectFile,
    ProjectMember,
    ProjectTeam,
    Task,
    Team,
    TeamMember,
    User,
)
from app.models.base import utcnow
from app.models.enums import MemberRole, Role, TaskStatus
from app.services import showcase, storage
from app.services.notifications import notify, task_data
from app.services.outbox import commit, get_outbox
from app.services.showcase import CommentSpec, MeetingSpec, NoteSpec, PollSpec, ShowcaseSpec

logger = logging.getLogger("dreamteam.demo")

_GUEST_ALPHABET = string.ascii_lowercase + string.digits


async def ensure_sample_teammates(db: AsyncSession) -> dict[str, User]:
    """Get (or create on first use) the fake teammates shared by all sandboxes."""
    existing = {user.email: user for user in await db.scalars(select(User).where(User.is_sample))}
    teammates: dict[str, User] = {}
    for teammate in SAMPLE_TEAMMATES:
        email = f"{teammate.username}@{SAMPLE_EMAIL_DOMAIN}"
        user = existing.get(email)
        if user is None:
            user = User(
                id=uuid.uuid4(),
                email=email,
                username=teammate.username,
                full_name=teammate.full_name,
                password_hash=None,  # cannot log in
                is_sample=True,
            )
            db.add(user)
        teammates[teammate.key] = user
    await db.flush()
    return teammates


def _showcase_spec(blueprint: ProjectBlueprint, texts: dict, guest: User) -> ShowcaseSpec:
    """The v2 sample content of one sandbox project in the sandbox's language."""
    mention_me = f"@{guest.username}"
    return ShowcaseSpec(
        labels=tuple((key, texts["labels"][key], color) for key, color in blueprint.labels),
        task_labels=blueprint.task_labels,
        subtasks=tuple(
            (task, tuple(zip(texts["subtasks"][task], done, strict=True)))
            for task, done in blueprint.subtasks
        ),
        comments=tuple(
            CommentSpec(
                task=comment.task,
                author=comment.author,
                hours_ago=comment.hours_ago,
                body=texts["comments"][comment.key].replace("{me}", mention_me),
                mentions=comment.mentions,
            )
            for comment in blueprint.comments
        ),
        reactions=blueprint.reactions,
        replies=blueprint.replies,
        pinned_message=(blueprint.pinned_message, ME) if blueprint.pinned_message else None,
        polls=tuple(
            PollSpec(
                sender=poll.sender,
                hours_ago=poll.hours_ago,
                question=texts["polls"][poll.key][0],
                options=tuple(texts["polls"][poll.key][1]),
                votes=poll.votes,
            )
            for poll in blueprint.polls
        ),
        meetings=tuple(
            MeetingSpec(
                creator=meeting.creator,
                title=texts["meetings"][meeting.key],
                duration_minutes=meeting.duration_minutes,
                slots=meeting.slots,
                answers=meeting.answers,
                chosen_slot=meeting.chosen_slot,
            )
            for meeting in blueprint.meetings
        ),
        notes=tuple(
            NoteSpec(
                author=note.author,
                days_ago=note.days_ago,
                title=texts["notes"][note.key][0],
                content=texts["notes"][note.key][1],
                pinned=note.pinned,
            )
            for note in blueprint.notes
        ),
    )


async def create_sandbox(db: AsyncSession, language: str) -> User:
    """Create a guest account and clone the sample workspace for it (one transaction)."""
    texts = TEXTS.get(language, TEXTS["en"])
    people = await ensure_sample_teammates(db)
    now = utcnow()
    today = now.date()

    suffix = "".join(secrets.choice(_GUEST_ALPHABET) for _ in range(6))
    guest = User(
        id=uuid.uuid4(),
        email=f"guest_{suffix}@demo.dreamteam.local",
        username=f"guest_{suffix}",
        full_name=texts["guest_name"],
        password_hash=None,  # only reachable through the tokens returned by POST /auth/demo
        role=Role.MANAGER.value,  # so the Portfolio section is visible
        language=language,
        is_demo=True,
    )
    db.add(guest)
    await db.flush()  # parents first: the ORM does not order inserts across plain FK columns
    people[ME] = guest

    team_name, team_description = texts["team"]
    team = Team(
        id=uuid.uuid4(), name=team_name, description=team_description, created_by_id=guest.id
    )
    db.add(team)
    await db.flush()
    db.add(TeamMember(team_id=team.id, user_id=guest.id, role=MemberRole.MANAGER.value))
    for teammate in SAMPLE_TEAMMATES:
        db.add(
            TeamMember(
                team_id=team.id, user_id=people[teammate.key].id, joined_at=now - timedelta(days=17)
            )
        )

    first_assigned_task: tuple[Task, Project, User] | None = None
    for blueprint in PROJECTS:
        name, description = texts["projects"][blueprint.key]
        started = now - timedelta(days=blueprint.started_days_ago)
        project = Project(
            id=uuid.uuid4(),
            name=name,
            description=description,
            color=blueprint.color,
            start_date=started.date(),
            deadline=today + timedelta(days=blueprint.deadline_in_days),
            owner_id=guest.id,
            created_at=started,
            updated_at=started,
        )
        db.add(project)
        await db.flush()
        db.add(
            ProjectMember(
                project_id=project.id,
                user_id=guest.id,
                role=MemberRole.MANAGER.value,
                joined_at=started,
            )
        )
        if blueprint.via_team:
            db.add(ProjectTeam(project_id=project.id, team_id=team.id, assigned_at=started))
        for key in blueprint.direct_members:
            db.add(ProjectMember(project_id=project.id, user_id=people[key].id, joined_at=started))

        positions: dict[str, int] = {}
        tasks_by_key: dict[str, Task] = {}
        messages_by_key: dict[str, Message] = {}
        for spec in blueprint.tasks:
            title, task_description = texts["tasks"][spec.key]
            done = spec.status == TaskStatus.DONE
            assignee = people[spec.assignee] if spec.assignee else None
            task = Task(
                id=uuid.uuid4(),
                project_id=project.id,
                title=title,
                description=task_description,
                status=spec.status,
                priority=spec.priority,
                deadline=today + timedelta(days=spec.deadline_in_days),
                assignee_id=assignee.id if assignee else None,
                created_by_id=guest.id,
                position=positions.get(spec.status, 0),
                created_at=started + timedelta(hours=2),
                completed_at=now - timedelta(days=spec.completed_days_ago or 0) if done else None,
            )
            positions[spec.status] = task.position + 1
            db.add(task)
            tasks_by_key[spec.key] = task
            if first_assigned_task is None and assignee is guest and not done:
                first_assigned_task = (task, project, people["aigerim"])

        for spec in blueprint.messages:
            message = Message(
                id=uuid.uuid4(),
                project_id=project.id,
                sender_id=people[spec.sender].id,
                body=texts["messages"][spec.key],
                created_at=now - timedelta(hours=spec.hours_ago),
            )
            db.add(message)
            messages_by_key[spec.key] = message

        if blueprint.file_key:
            filename, content = texts["files"][blueprint.file_key]
            data = content.encode("utf-8")
            db.add(
                ProjectFile(
                    project_id=project.id,
                    filename=filename,
                    storage_name=storage.write_project_file(data),
                    size=len(data),
                    content_type=storage.content_type_for(filename),
                    uploader_id=people["aigerim"].id,
                    created_at=now - timedelta(hours=52),
                )
            )

        await db.flush()
        members = [people[t.key] for t in SAMPLE_TEAMMATES] if blueprint.via_team else []
        members += [people[key] for key in blueprint.direct_members]
        await showcase.welcome_message(db, project, guest)
        await showcase.add_history(db, project, owner=guest, members=members, now=now)
        await showcase.apply_showcase(
            db,
            project,
            _showcase_spec(blueprint, texts, guest),
            people=people,
            tasks=tasks_by_key,
            messages=messages_by_key,
            now=now,
        )

    await db.flush()
    if first_assigned_task:
        # Something waiting in the notification bell right after the first login.
        task, project, actor = first_assigned_task
        notify(db, [guest.id], "task_assigned", task_data(task, project), actor=actor)
    return guest


async def delete_sandbox(db: AsyncSession, guest: User) -> None:
    """Remove a demo account with everything it owns (caller commits)."""
    project_ids = list(await db.scalars(select(Project.id).where(Project.owner_id == guest.id)))
    outbox = get_outbox(db)
    if project_ids:
        stored = await db.scalars(
            select(ProjectFile.storage_name).where(ProjectFile.project_id.in_(project_ids))
        )
        outbox.files_to_delete.extend(storage.file_path(name) for name in stored)
        await db.execute(delete(Project).where(Project.id.in_(project_ids)))
    await db.execute(delete(Team).where(Team.created_by_id == guest.id))
    if guest.avatar_file:
        outbox.files_to_delete.append(storage.avatar_path(guest.avatar_file))
    outbox.closed_users.append(guest.id)
    await db.execute(delete(User).where(User.id == guest.id))


async def purge_expired_sandboxes(db: AsyncSession) -> int:
    """Delete demo accounts older than ``DEMO_TTL_HOURS`` (48 h). Returns how many were removed."""
    cutoff = utcnow() - timedelta(hours=settings.demo_ttl_hours)
    expired = list(await db.scalars(select(User).where(User.is_demo, User.created_at < cutoff)))
    purged = 0
    for guest in expired:
        try:
            await delete_sandbox(db, guest)
            await commit(db)
            purged += 1
        except Exception:
            await db.rollback()
            logger.exception("Could not purge demo account %s", guest.username)
    if purged:
        logger.info("Purged %d expired demo account(s)", purged)
    return purged

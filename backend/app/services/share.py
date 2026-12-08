"""Supervisor share links: a read-only public page of one project, no account needed.

The token in the link is the capability. It is 256 bits of randomness, looked up by its SHA-256
hash; the encrypted copy only lets the project's managers see their link again. A project has at
most one link, and creating a new one replaces the token, so the old URL stops working.

The public view is a whitelist by construction: every field of the response is copied
explicitly from a column chosen here. Nothing is serialised from whole ORM objects except
``UserPublic`` (id, username, full name, avatar), so e-mails, task ids and descriptions, chat,
files, notes and comments cannot leak into it.
"""

import uuid
from datetime import timedelta

from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.security import generate_token, hash_token
from app.models import Project, ShareLink, Task, User
from app.models.base import utcnow
from app.models.enums import TaskStatus
from app.schemas.contribution import (
    PublicMember,
    PublicProject,
    PublicShareOut,
    PublicTask,
    ShareLinkOut,
)
from app.schemas.projects import DayCount, Progress
from app.schemas.users import UserPublic
from app.services import activity, contribution, projects
from app.services.access import ProjectAccess
from app.services.tasks import STATUS_ORDER

PUBLIC_TASK_LIMIT = 500
COMPLETED_DAYS = 14
MAX_TOKEN_LENGTH = 128


def link_url(token: str) -> str:
    return f"{settings.frontend_url.rstrip('/')}/share/{token}"


def to_out(link: ShareLink) -> ShareLinkOut:
    return ShareLinkOut(
        token=link.token,
        url=link_url(link.token),
        include_contribution=link.include_contribution,
        expires_at=link.expires_at,
        created_at=link.created_at,
        views=link.views,
    )


async def get_link(db: AsyncSession, project_id: uuid.UUID) -> ShareLink | None:
    return await db.scalar(
        select(ShareLink)
        .where(ShareLink.project_id == project_id)
        .execution_options(populate_existing=True)
    )


async def create_link(
    db: AsyncSession,
    project_access: ProjectAccess,
    include_contribution: bool,
    expires_in_days: int | None,
) -> ShareLink:
    """Create the project's link, or replace the existing one with a new token (atomic upsert)."""
    project, user = project_access.project, project_access.user
    now = utcnow()
    token = generate_token()
    statement = insert(ShareLink).values(
        id=uuid.uuid4(),
        project_id=project.id,
        token_hash=hash_token(token),
        token=token,
        include_contribution=include_contribution,
        expires_at=now + timedelta(days=expires_in_days) if expires_in_days else None,
        created_by_id=user.id,
        created_at=now,
        views=0,
    )
    replaced = ("token_hash", "token", "include_contribution", "expires_at", "created_by_id")
    await db.execute(
        statement.on_conflict_do_update(
            index_elements=[ShareLink.project_id],
            set_={
                **{name: getattr(statement.excluded, name) for name in replaced},
                "created_at": statement.excluded.created_at,
                "views": 0,
            },
        )
    )
    expiry = f"expires in {expires_in_days} days" if expires_in_days else "no expiry"
    activity.log(
        db,
        "project.share_created",
        f"Share link created for project '{project.name}' "
        f"({'with' if include_contribution else 'without'} contribution, {expiry})",
        user=user,
        entity_type="project",
        entity_id=project.id,
    )
    link = await get_link(db, project.id)
    assert link is not None
    return link


async def revoke_link(db: AsyncSession, project_access: ProjectAccess) -> bool:
    """Delete the project's link; ``False`` when there was none."""
    project = project_access.project
    result = await db.execute(delete(ShareLink).where(ShareLink.project_id == project.id))
    if not result.rowcount:
        return False
    activity.log(
        db,
        "project.share_revoked",
        f"Share link revoked for project '{project.name}'",
        user=project_access.user,
        entity_type="project",
        entity_id=project.id,
    )
    return True


async def resolve(db: AsyncSession, token: str) -> ShareLink | None:
    """The live link behind a token; unknown, revoked and expired tokens all give ``None``."""
    if not token or len(token) > MAX_TOKEN_LENGTH:
        return None
    return await db.scalar(
        select(ShareLink).where(
            ShareLink.token_hash == hash_token(token),
            or_(ShareLink.expires_at.is_(None), ShareLink.expires_at > utcnow()),
        )
    )


async def count_view(db: AsyncSession, link: ShareLink) -> None:
    await db.execute(
        update(ShareLink).where(ShareLink.id == link.id).values(views=ShareLink.views + 1)
    )


async def build_public_view(db: AsyncSession, link: ShareLink) -> PublicShareOut | None:
    project = await db.get(Project, link.project_id)
    if project is None:
        return None

    per_assignee: dict[uuid.UUID | None, Progress] = {}
    totals = [0, 0, 0, 0, 0]
    rows = await db.execute(
        select(Task.assignee_id, *projects.progress_columns())
        .where(Task.project_id == project.id)
        .group_by(Task.assignee_id)
    )
    for assignee_id, *counts in rows:
        per_assignee[assignee_id] = Progress.of(*counts)
        totals = [total + count for total, count in zip(totals, counts, strict=True)]

    members = await projects.effective_members(db, project.id)

    # Only the columns that are shown, never whole tasks.
    task_rows = await db.execute(
        select(Task.title, Task.status, Task.priority, Task.deadline, User)
        .outerjoin(User, User.id == Task.assignee_id)
        .where(Task.project_id == project.id)
        .order_by(STATUS_ORDER, Task.position, Task.created_at)
        .limit(PUBLIC_TASK_LIMIT)
    )

    first_day = projects.today() - timedelta(days=COMPLETED_DAYS - 1)
    completed_day = func.date(func.timezone("UTC", Task.completed_at))
    completed_rows = await db.execute(
        select(completed_day, func.count())
        .where(
            Task.project_id == project.id,
            Task.status == TaskStatus.DONE.value,
            completed_day >= first_day,
        )
        .group_by(completed_day)
    )
    completed = dict(completed_rows.all())

    return PublicShareOut(
        project=PublicProject(
            name=project.name,
            description=project.description,
            start_date=project.start_date,
            deadline=project.deadline,
            color=project.color,
        ),
        progress=Progress.of(*totals),
        members=[
            PublicMember(
                user=_public_user(member.user),
                progress=per_assignee.get(member.user.id, Progress()),
            )
            for member in members
        ],
        tasks=[
            PublicTask(
                title=title,
                status=status,
                priority=priority,
                deadline=deadline,
                assignee=_public_user(assignee) if assignee is not None else None,
            )
            for title, status, priority, deadline, assignee in task_rows
        ],
        completed_by_day=[
            DayCount(date=day, count=completed.get(day, 0))
            for day in (first_day + timedelta(days=offset) for offset in range(COMPLETED_DAYS))
        ],
        contribution=(
            await contribution.build_contribution(db, project)
            if link.include_contribution
            else None
        ),
        generated_at=utcnow(),
    )


def _public_user(user) -> UserPublic:
    return UserPublic(
        id=user.id, username=user.username, full_name=user.full_name, avatar_url=user.avatar_url
    )

"""Project activity feed (v2, D5)."""

import uuid

from fastapi import APIRouter, Query
from sqlalchemy import Select, select, tuple_
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import DB, CurrentUser, ProjectView
from app.api.responses import AUTHENTICATED, PROTECTED
from app.core.errors import invalid_field
from app.models import Project, ProjectEvent
from app.schemas.collab import FeedEventOut, FeedEventWithProjectOut, ProjectRef
from app.services import access

router = APIRouter(tags=["Activity"])

_LIMIT = Query(30, ge=1, le=100)
_BEFORE = Query(None, description="Id of the last event of the previous page")


async def _page(
    db: AsyncSession, statement: Select, visible, before: uuid.UUID | None, limit: int
) -> Select:
    """Newest first, continuing after the event ``before`` (keyset on ``created_at, id``).

    ``visible`` restricts the cursor to events the caller may see, so the id of a foreign event
    is answered exactly like an unknown one.
    """
    if before is not None:
        cursor = (
            await db.execute(
                select(ProjectEvent.created_at, ProjectEvent.id).where(
                    ProjectEvent.id == before, visible
                )
            )
        ).first()
        if cursor is None:
            raise invalid_field("before", "invalid_value", "Unknown activity event")
        statement = statement.where(
            tuple_(ProjectEvent.created_at, ProjectEvent.id) < tuple_(*cursor)
        )
    return (
        statement.where(visible)
        .order_by(ProjectEvent.created_at.desc(), ProjectEvent.id.desc())
        .limit(limit)
    )


@router.get(
    "/projects/{project_id}/activity",
    response_model=list[FeedEventOut],
    summary="Activity feed of a project, newest first",
    description="Pass the id of the last received event as `before` to load the next page.",
    responses=PROTECTED,
)
async def project_activity(
    project_access: ProjectView,
    db: DB,
    before: uuid.UUID | None = _BEFORE,
    limit: int = _LIMIT,
) -> list[ProjectEvent]:
    visible = ProjectEvent.project_id == project_access.project.id
    return list(await db.scalars(await _page(db, select(ProjectEvent), visible, before, limit)))


@router.get(
    "/activity",
    response_model=list[FeedEventWithProjectOut],
    summary="Activity feed across all projects I can access, newest first",
    description="Same items as the project feed, each with its `project` (`id`, `name`, `color`).",
    responses=AUTHENTICATED,
)
async def my_activity(
    user: CurrentUser,
    db: DB,
    before: uuid.UUID | None = _BEFORE,
    limit: int = _LIMIT,
) -> list[FeedEventWithProjectOut]:
    visible = ProjectEvent.project_id.in_(access.accessible_project_ids(user))
    statement = select(ProjectEvent, Project).join(Project, Project.id == ProjectEvent.project_id)
    rows = await db.execute(await _page(db, statement, visible, before, limit))
    return [
        FeedEventWithProjectOut(
            id=event.id,
            actor=event.actor,
            type=event.type,
            data=event.data,
            created_at=event.created_at,
            project=ProjectRef.model_validate(project),
        )
        for event, project in rows
    ]

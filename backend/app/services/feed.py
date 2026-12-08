"""Project activity feed: the human-facing history of a project (contract v2, D5).

Unlike the admin audit log this is visible to every project member, is deleted with the project
and stores structured ``type`` + ``data`` that the frontend renders in the user's language.

Event types and their ``data``:

==================  ==========================================================
``project_created``  ``{project_name, template_key?}``
``member_joined``    ``{user: UserPublic}``
``member_left``      ``{user: UserPublic}``
``task_created``     ``{task_id, task_title}``
``task_assigned``    ``{task_id, task_title, assignee: UserPublic | null}``
``task_done``        ``{task_id, task_title}``
``task_deleted``     ``{task_title}``
``comment_added``    ``{task_id, task_title}``
``file_uploaded``    ``{file_id, filename}``
``note_created``     ``{note_id, title}``
``note_updated``     ``{note_id, title}``
``poll_created``     ``{poll_id, question}``
``meeting_created``  ``{meeting_id, title}``
``meeting_scheduled````{meeting_id, title, starts_at}``
==================  ==========================================================
"""

import uuid
from datetime import datetime

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import ProjectEvent, User
from app.models.base import utcnow
from app.realtime.events import to_json
from app.schemas.users import UserPublic


def public_user(user: User | None) -> dict | None:
    return None if user is None else UserPublic.model_validate(user).model_dump(mode="json")


def add(
    db: AsyncSession,
    project_id: uuid.UUID,
    actor: User | None,
    event_type: str,
    data: dict | None = None,
    *,
    created_at: datetime | None = None,
) -> ProjectEvent:
    """Append an event to a project's feed (written with the surrounding transaction)."""
    event = ProjectEvent(
        id=uuid.uuid4(),
        project_id=project_id,
        actor_id=actor.id if actor else None,
        type=event_type,
        data=to_json(data or {}),
        created_at=created_at or utcnow(),
    )
    db.add(event)
    return event

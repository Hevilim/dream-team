"""Building and queueing server → client WebSocket events (contract §4)."""

import uuid
from collections.abc import Iterable

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import User
from app.realtime.hub import hub
from app.services import access
from app.services.outbox import PendingEvent, get_outbox


def to_json(value):
    """Convert schemas / UUIDs nested in event data into JSON-ready primitives."""
    if isinstance(value, BaseModel):
        return value.model_dump(mode="json")
    if isinstance(value, dict):
        return {key: to_json(item) for key, item in value.items()}
    if isinstance(value, list | tuple | set | frozenset):
        return [to_json(item) for item in value]
    if isinstance(value, uuid.UUID):
        return str(value)
    return value


def emit_to_users(
    db: AsyncSession, user_ids: Iterable[uuid.UUID], event_type: str, data: dict
) -> None:
    """Queue an event for specific users; it is sent once the transaction commits."""
    get_outbox(db).events.append(
        PendingEvent(frozenset(user_ids), {"type": event_type, "data": to_json(data)})
    )


async def emit_to_project(
    db: AsyncSession,
    project_id: uuid.UUID,
    event_type: str,
    data: dict,
    *,
    audience: set[uuid.UUID] | None = None,
) -> None:
    """Queue an event for everyone with access to the project (members and admins).

    Pass ``audience`` when the member list must be captured *before* a change (e.g. a deletion).
    """
    if audience is None:
        audience = await access.project_member_ids(db, project_id)
    payload = {"project_id": project_id, **data}
    get_outbox(db).events.append(
        PendingEvent(
            frozenset(audience),
            {"type": event_type, "data": to_json(payload)},
            include_admins=True,
        )
    )


async def send_to_project_now(
    db: AsyncSession,
    project_id: uuid.UUID,
    event_type: str,
    data: dict | None = None,
    *,
    exclude: Iterable[uuid.UUID] = (),
) -> None:
    """Send an ephemeral event (``typing``, ``ai.typing``) to the project audience right away.

    Unlike :func:`emit_to_project` nothing waits for a commit: these events describe no stored
    change. ``exclude`` lists users who must not get it (the one who is typing).
    """
    audience = await access.project_member_ids(db, project_id)
    payload = {"project_id": project_id, **(data or {})}
    hub.send_to_users(
        audience,
        {"type": event_type, "data": to_json(payload)},
        include_admins=True,
        exclude=exclude,
    )


async def broadcast_presence(db: AsyncSession, project_ids: list[uuid.UUID]) -> None:
    """Send the current list of online members to each project's audience (immediately)."""
    if not project_ids:
        return
    online = hub.online_user_ids()
    audiences = await access.project_audiences(db, project_ids)
    for project_id, audience in audiences.items():
        event = {
            "type": "presence",
            "data": {
                "project_id": str(project_id),
                "online_user_ids": sorted(str(user_id) for user_id in audience & online),
            },
        }
        hub.send_to_users(audience, event, include_admins=True)


async def broadcast_user_presence(db: AsyncSession, user: User) -> None:
    """Refresh presence in every project the user is a member of (on connect / disconnect)."""
    project_ids = list(await db.scalars(select(access.member_project_ids(user.id).subquery())))
    await broadcast_presence(db, project_ids)

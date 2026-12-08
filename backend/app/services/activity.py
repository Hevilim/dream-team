"""Audit trail writer.

Two rules shape this module:

* The trail must also contain *failures* (wrong password, denied access), which happen in
  requests whose transaction is rolled back. Records are therefore written in their own short
  transaction, never in the request's one.
* Logging must never break the request it describes: every error is swallowed and reported to
  the server log instead.
"""

import logging
import uuid

from sqlalchemy import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import SessionLocal
from app.core.request_context import get_request_context
from app.models import ActivityLog, User
from app.models.base import utcnow
from app.models.enums import LogResult
from app.services.outbox import get_outbox

logger = logging.getLogger("dreamteam.activity")


def _entry(
    action: str,
    description: str,
    *,
    user: User | None = None,
    user_id: uuid.UUID | None = None,
    username: str | None = None,
    entity_type: str | None = None,
    entity_id: uuid.UUID | str | None = None,
    result: LogResult = LogResult.SUCCESS,
) -> dict:
    return {
        "id": uuid.uuid4(),
        "timestamp": utcnow(),
        "user_id": user.id if user else user_id,
        "username": (user.username if user else username or "")[:254] or None,
        "action": action,
        "description": description[:2000],
        "entity_type": entity_type,
        "entity_id": str(entity_id) if entity_id is not None else None,
        "result": result.value,
        "ip": get_request_context().ip,
    }


def log(db: AsyncSession, action: str, description: str, **kwargs) -> None:
    """Queue a record; it is written right after the surrounding transaction commits."""
    get_outbox(db).log_entries.append(_entry(action, description, **kwargs))


async def write(action: str, description: str, **kwargs) -> None:
    """Write a record immediately, independent of any request transaction."""
    await write_entries([_entry(action, description, **kwargs)])


async def write_entries(entries: list[dict]) -> None:
    try:
        async with SessionLocal() as session:
            await session.execute(insert(ActivityLog), entries)
            await session.commit()
    except Exception:
        logger.exception("Could not write %d activity log record(s)", len(entries))


async def deny(
    user: User,
    description: str,
    entity_type: str | None = None,
    entity_id: uuid.UUID | str | None = None,
) -> None:
    """Record a rejected attempt to do something the user is not allowed to (``access.denied``)."""
    await write(
        "access.denied",
        description,
        user=user,
        entity_type=entity_type,
        entity_id=entity_id,
        result=LogResult.FAILURE,
    )

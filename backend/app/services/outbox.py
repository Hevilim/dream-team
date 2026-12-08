"""Transactional outbox: side effects that must only happen after a successful commit.

Services queue WebSocket events, notifications, audit records and file deletions on the session
while they work. :func:`commit` commits the transaction and only then releases them, so clients
are never told about changes that were rolled back, and every multi-row operation stays atomic.
"""

import contextlib
import logging
import uuid
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path

from sqlalchemy.ext.asyncio import AsyncSession

from app.realtime.hub import hub
from app.services.push import PushItem

logger = logging.getLogger("dreamteam.outbox")


@dataclass
class PendingEvent:
    user_ids: frozenset[uuid.UUID]
    event: dict
    include_admins: bool = False


@dataclass
class PendingNotification:
    user_ids: frozenset[uuid.UUID]
    type: str
    data: dict


@dataclass
class Outbox:
    events: list[PendingEvent] = field(default_factory=list)
    notifications: list[PendingNotification] = field(default_factory=list)
    pushes: list[PushItem] = field(default_factory=list)
    log_entries: list[dict] = field(default_factory=list)
    files_to_delete: list[Path] = field(default_factory=list)
    closed_sessions: list[uuid.UUID] = field(default_factory=list)
    closed_users: list[uuid.UUID] = field(default_factory=list)
    # Plain callables run after the commit and after the events went out (e.g. to start a
    # background task); they must not raise.
    after_commit: list[Callable[[], None]] = field(default_factory=list)


def get_outbox(db: AsyncSession) -> Outbox:
    outbox = db.info.get("outbox")
    if outbox is None:
        outbox = db.info["outbox"] = Outbox()
    return outbox


async def commit(db: AsyncSession) -> None:
    """Commit, then publish everything queued during the transaction."""
    # Local imports: these modules depend on this one.
    from app.services import activity, notifications, push

    outbox = get_outbox(db)
    await notifications.flush_pending(db, outbox)
    db.info["outbox"] = Outbox()
    await db.commit()

    for pending in outbox.events:
        hub.send_to_users(pending.user_ids, pending.event, include_admins=pending.include_admins)
    for callback in outbox.after_commit:
        try:
            callback()
        except Exception:
            logger.exception("An after-commit callback failed")
    for session_id in outbox.closed_sessions:
        hub.close_session(session_id)
    for user_id in outbox.closed_users:
        hub.close_user(user_id)
    for path in outbox.files_to_delete:
        with contextlib.suppress(OSError):
            path.unlink(missing_ok=True)
    if outbox.pushes:
        try:
            push.dispatch(outbox.pushes)
        except Exception:  # a push problem must never surface in the request
            logger.exception("Could not dispatch %d web push(es)", len(outbox.pushes))
    if outbox.log_entries:
        await activity.write_entries(outbox.log_entries)

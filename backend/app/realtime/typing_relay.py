"""Typing indicators: client -> server ``{"type": "typing", "project_id": "<uuid>"}``.

The server relays ``typing { project_id, user }`` to the other people who can see the project.
Nothing is stored. Two limits keep a noisy or hostile client cheap:

* one indicator per :data:`TYPING_INTERVAL_SECONDS` per (user, project), checked *before* any
  database work, so holding a key down costs at most one access check every three seconds;
* one access check per :data:`LOOKUP_INTERVAL_SECONDS` per connection, so cycling through random
  project ids cannot turn a socket into a query generator.

Access is checked for every relayed indicator and never cached, so a removed member stops being
relayed at once. Everything invalid is ignored silently: the socket is never closed for it.
"""

import logging
import time
import uuid

from app.core.database import SessionLocal
from app.models import User
from app.realtime import events
from app.realtime.hub import Connection
from app.schemas.users import UserPublic
from app.services import access

logger = logging.getLogger("dreamteam.realtime")

TYPING_INTERVAL_SECONDS = 3.0
LOOKUP_INTERVAL_SECONDS = 0.2
_MAX_TRACKED = 2048


class TypingThrottle:
    """Remembers when each (user, project) pair and each connection was last served."""

    def __init__(self) -> None:
        self._last_sent: dict[tuple[uuid.UUID, uuid.UUID], float] = {}
        self._last_lookup: dict[int, float] = {}

    def allow(self, connection: Connection, project_id: uuid.UUID) -> bool:
        now = time.monotonic()
        key = (connection.user_id, project_id)
        last = self._last_sent.get(key)
        if last is not None and now - last < TYPING_INTERVAL_SECONDS:
            return False
        lookup = self._last_lookup.get(id(connection))
        if lookup is not None and now - lookup < LOOKUP_INTERVAL_SECONDS:
            return False
        if len(self._last_sent) >= _MAX_TRACKED:
            self._last_sent = {
                k: at for k, at in self._last_sent.items() if now - at < TYPING_INTERVAL_SECONDS
            }
        self._last_sent[key] = now
        self._last_lookup[id(connection)] = now
        return True

    def forget(self, connection: Connection) -> None:
        """Called when a connection closes."""
        self._last_lookup.pop(id(connection), None)

    def reset(self) -> None:
        self._last_sent.clear()
        self._last_lookup.clear()


throttle = TypingThrottle()


def _project_id(message: dict) -> uuid.UUID | None:
    raw = message.get("project_id")
    if not isinstance(raw, str):
        return None
    try:
        return uuid.UUID(raw)
    except ValueError:
        return None


async def handle_typing(connection: Connection, message: dict) -> None:
    """Relay one typing indicator; never raises."""
    try:
        project_id = _project_id(message)
        if project_id is None or not throttle.allow(connection, project_id):
            return
        async with SessionLocal() as db:
            user = await db.get(User, connection.user_id)
            if user is None or not user.is_active:
                return
            if await access.get_project_access(db, user, project_id) is None:
                return
            await events.send_to_project_now(
                db,
                project_id,
                "typing",
                {"user": UserPublic.model_validate(user)},
                exclude=[user.id],
            )
    except Exception:
        logger.exception("Could not relay a typing indicator")

"""WebSocket connection hub and presence.

The application talks to the abstract :class:`RealtimeHub` only. The default implementation keeps
connections in process memory, which is correct for the single-worker deployment; a Redis
pub/sub implementation could replace it without touching any caller.
"""

import asyncio
import contextlib
import logging
import uuid
from abc import ABC, abstractmethod
from collections import defaultdict
from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import datetime

from starlette.websockets import WebSocket, WebSocketState

logger = logging.getLogger("dreamteam.realtime")

CLOSE_UNAUTHORIZED = 4401
_QUEUE_SIZE = 256


@dataclass(eq=False)
class Connection:
    """One open WebSocket (one browser tab)."""

    websocket: WebSocket
    user_id: uuid.UUID
    session_id: uuid.UUID
    is_admin: bool
    token_expires_at: datetime
    queue: asyncio.Queue[dict | None] = field(default_factory=lambda: asyncio.Queue(_QUEUE_SIZE))
    close_code: int | None = None


class RealtimeHub(ABC):
    """Delivery of server → client events."""

    @abstractmethod
    def register(self, connection: Connection) -> None: ...

    @abstractmethod
    def unregister(self, connection: Connection) -> None: ...

    @abstractmethod
    def send_to_users(
        self,
        user_ids: Iterable[uuid.UUID],
        event: dict,
        *,
        include_admins: bool = False,
        exclude: Iterable[uuid.UUID] = (),
    ) -> None:
        """Queue ``event`` for every connection of the given users. Never blocks, never raises.

        Users listed in ``exclude`` get nothing, even when they are admins.
        """

    @abstractmethod
    def send_to_all(self, event: dict) -> None:
        """Queue ``event`` for every open connection (system-wide announcements)."""

    @abstractmethod
    def online_user_ids(self) -> set[uuid.UUID]: ...

    @abstractmethod
    def connection_count(self) -> int:
        """Number of open WebSocket connections (browser tabs)."""

    @abstractmethod
    def close(self, connection: Connection, code: int) -> None:
        """Unregister a connection and close its socket with ``code``."""

    @abstractmethod
    def close_session(self, session_id: uuid.UUID) -> None:
        """Drop the connections of a revoked session (close code 4401)."""

    @abstractmethod
    def close_user(self, user_id: uuid.UUID) -> None:
        """Drop every connection of a user (deactivated, deleted, password changed)."""


class InMemoryHub(RealtimeHub):
    def __init__(self) -> None:
        self._by_user: dict[uuid.UUID, set[Connection]] = defaultdict(set)

    def register(self, connection: Connection) -> None:
        self._by_user[connection.user_id].add(connection)

    def unregister(self, connection: Connection) -> None:
        connections = self._by_user.get(connection.user_id)
        if connections is None:
            return
        connections.discard(connection)
        if not connections:
            del self._by_user[connection.user_id]

    def _enqueue(self, connection: Connection, event: dict) -> None:
        try:
            connection.queue.put_nowait(event)
        except asyncio.QueueFull:
            # A client that cannot keep up is disconnected; it will reconnect and refetch.
            logger.warning("Dropping slow WebSocket client of user %s", connection.user_id)
            self.close(connection, 1013)

    def close(self, connection: Connection, code: int) -> None:
        connection.close_code = code
        self.unregister(connection)
        with contextlib.suppress(asyncio.QueueEmpty):
            while True:
                connection.queue.get_nowait()
        connection.queue.put_nowait(None)  # wakes the writer, which closes the socket

    def send_to_users(
        self,
        user_ids: Iterable[uuid.UUID],
        event: dict,
        *,
        include_admins: bool = False,
        exclude: Iterable[uuid.UUID] = (),
    ) -> None:
        targets: set[Connection] = set()
        for user_id in set(user_ids):
            targets.update(self._by_user.get(user_id, ()))
        if include_admins:
            for connections in self._by_user.values():
                targets.update(c for c in connections if c.is_admin)
        excluded = set(exclude)
        for connection in targets:
            if connection.user_id not in excluded:
                self._enqueue(connection, event)

    def send_to_all(self, event: dict) -> None:
        for connections in list(self._by_user.values()):
            for connection in list(connections):
                self._enqueue(connection, event)

    def online_user_ids(self) -> set[uuid.UUID]:
        return set(self._by_user)

    def connection_count(self) -> int:
        return sum(len(connections) for connections in self._by_user.values())

    def close_session(self, session_id: uuid.UUID) -> None:
        for connections in list(self._by_user.values()):
            for connection in [c for c in connections if c.session_id == session_id]:
                self.close(connection, CLOSE_UNAUTHORIZED)

    def close_user(self, user_id: uuid.UUID) -> None:
        for connection in list(self._by_user.get(user_id, ())):
            self.close(connection, CLOSE_UNAUTHORIZED)


async def run_writer(connection: Connection) -> None:
    """Drain a connection's queue into its socket until a ``None`` sentinel arrives."""
    websocket = connection.websocket
    while True:
        event = await connection.queue.get()
        if event is None:
            break
        await websocket.send_json(event)
    if websocket.application_state == WebSocketState.CONNECTED:
        with contextlib.suppress(Exception):
            await websocket.close(code=connection.close_code or 1000)


hub: RealtimeHub = InMemoryHub()

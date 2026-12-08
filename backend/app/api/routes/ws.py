"""WebSocket endpoint: live events and presence (contract §4)."""

import asyncio
import contextlib
import json
import logging

from fastapi import APIRouter, Query, WebSocket
from starlette.websockets import WebSocketDisconnect

from app.api.deps import authenticate_token
from app.core.config import settings
from app.core.database import SessionLocal
from app.core.errors import AppError
from app.core.security import decode_access_token
from app.models import User
from app.models.base import utcnow
from app.realtime import events, typing_relay
from app.realtime.hub import CLOSE_UNAUTHORIZED, Connection, hub, run_writer

router = APIRouter()
logger = logging.getLogger("dreamteam.realtime")


async def _keep_alive(connection: Connection) -> None:
    """Ping every 25 s; close with 4401 once the access token used for the handshake expires."""
    while True:
        await asyncio.sleep(settings.ws_ping_seconds)
        if utcnow() >= connection.token_expires_at:
            hub.close(connection, CLOSE_UNAUTHORIZED)
            return
        with contextlib.suppress(asyncio.QueueFull):
            connection.queue.put_nowait({"type": "ping"})


async def _announce_presence(user: User) -> None:
    try:
        async with SessionLocal() as db:
            await events.broadcast_user_presence(db, user)
    except Exception:
        logger.exception("Could not broadcast presence")


@router.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket, token: str = Query("")) -> None:
    """One connection per browser tab, authenticated with ``?token=<access_token>``."""
    await websocket.accept()
    try:
        async with SessionLocal() as db:
            session = await authenticate_token(db, token)
        claims = decode_access_token(token)
    except AppError:
        await websocket.close(code=CLOSE_UNAUTHORIZED)
        return

    user = session.user
    connection = Connection(
        websocket=websocket,
        user_id=user.id,
        session_id=session.id,
        is_admin=user.is_admin,
        token_expires_at=claims.expires_at,
    )
    hub.register(connection)
    writer = asyncio.create_task(run_writer(connection))
    keep_alive = asyncio.create_task(_keep_alive(connection))
    await _announce_presence(user)
    try:
        while True:
            raw = await websocket.receive_text()
            try:
                message = json.loads(raw)
            except ValueError:
                continue
            if not isinstance(message, dict):
                continue
            if message.get("type") == "ping":
                with contextlib.suppress(asyncio.QueueFull):
                    connection.queue.put_nowait({"type": "pong"})
            elif message.get("type") == "typing":
                await typing_relay.handle_typing(connection, message)
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        hub.unregister(connection)
        typing_relay.throttle.forget(connection)
        keep_alive.cancel()
        writer.cancel()
        with contextlib.suppress(asyncio.CancelledError, Exception):
            await writer
        await _announce_presence(user)

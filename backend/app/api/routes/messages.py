"""Project chat."""

import uuid

from fastapi import APIRouter, Query, Response, status
from sqlalchemy import select, tuple_

from app.api.deps import DB, MessageView, ProjectView
from app.api.responses import PROTECTED
from app.core.errors import forbidden
from app.models import Message
from app.models.base import utcnow
from app.realtime import events
from app.schemas.content import MessageIn, MessageOut
from app.services import achievements, activity, messages
from app.services.outbox import commit

router = APIRouter(tags=["Messages"])


@router.get(
    "/projects/{project_id}/messages",
    response_model=list[MessageOut],
    summary="Read the project chat",
    description="Returns up to `limit` messages, oldest first. Pass the id of the oldest loaded "
    "message as `before` to page backwards.",
    responses=PROTECTED,
)
async def list_messages(
    project_access: ProjectView,
    db: DB,
    before: uuid.UUID | None = None,
    limit: int = Query(50, ge=1, le=100),
) -> list[MessageOut]:
    project_id = project_access.project.id
    statement = select(Message).where(Message.project_id == project_id)
    if before is not None:
        anchor = await db.get(Message, before)
        if anchor is not None and anchor.project_id == project_id:
            statement = statement.where(
                tuple_(Message.created_at, Message.id) < (anchor.created_at, anchor.id)
            )
    newest_first = await db.scalars(
        statement.order_by(Message.created_at.desc(), Message.id.desc()).limit(limit)
    )
    return await messages.to_message_outs(db, list(newest_first)[::-1], project_access.user)


@router.post(
    "/projects/{project_id}/messages",
    response_model=MessageOut,
    status_code=status.HTTP_201_CREATED,
    summary="Send a chat message",
    description="The body is encrypted at rest and pushed to project members over WebSocket.",
    responses=PROTECTED,
)
async def send_message(payload: MessageIn, project_access: ProjectView, db: DB) -> MessageOut:
    message = Message(
        id=uuid.uuid4(),
        project_id=project_access.project.id,
        sender_id=project_access.user.id,
        body=payload.body,
        created_at=utcnow(),
    )
    db.add(message)
    await db.flush()
    await db.refresh(message)
    await messages.emit_message(db, message)
    await achievements.on_message_sent(db, message.sender_id)
    result = await messages.to_message_out(db, message, project_access.user)
    await commit(db)
    return result


@router.delete(
    "/messages/{message_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a message (author or project manager)",
    responses=PROTECTED,
)
async def delete_message(found: MessageView, db: DB) -> Response:
    message, project_access = found
    if message.sender_id != project_access.user.id and not project_access.is_manager:
        await activity.deny(
            project_access.user,
            "Tried to delete another member's chat message",
            "message",
            message.id,
        )
        raise forbidden("Only the author or a project manager can delete this message")
    await db.delete(message)
    await events.emit_to_project(
        db, message.project_id, "message.deleted", {"message_id": message.id}
    )
    await commit(db)
    return Response(status_code=status.HTTP_204_NO_CONTENT)

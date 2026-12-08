"""Project chat: messages, replies, reactions, pins, search, read marker and translation."""

import uuid

from fastapi import APIRouter, Query, Response, status
from sqlalchemy import select, tuple_

from app.api.deps import DB, MessageView, ProjectView, ensure_manager
from app.api.responses import AI_ERRORS, PROTECTED
from app.core.errors import forbidden, invalid_field
from app.models import Message, Poll
from app.models.enums import MessageKind
from app.realtime import events
from app.schemas.chat import ChatReadIn, ReactionIn, TranslateIn, TranslationOut
from app.schemas.content import MessageEditIn, MessageIn, MessageOut
from app.services import activity, chat_ai, messages
from app.services.outbox import commit
from app.services.text_search import MIN_QUERY_LENGTH

router = APIRouter(tags=["Messages"])


def _ensure_not_system(message: Message) -> None:
    """System events are not conversation: they cannot be reacted to or pinned."""
    if message.kind == MessageKind.SYSTEM.value:
        raise invalid_field("message", message="This is a system message")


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
    description="The body is encrypted at rest and pushed to project members over WebSocket. "
    "`reply_to_id` quotes a message of the same chat, `mention_ids` lists project members to "
    "notify, `attachment_ids` attaches files that the sender uploaded to this project and has "
    "not attached to anything yet (the body may then be empty). A message that contains `@ai` "
    "is answered by the assistant a moment later with a separate message.",
    responses=PROTECTED,
)
async def send_message(payload: MessageIn, project_access: ProjectView, db: DB) -> MessageOut:
    message = await messages.create_user_message(
        db,
        project_access,
        payload.body,
        reply_to_id=payload.reply_to_id,
        mention_ids=payload.mention_ids,
        attachment_ids=payload.attachment_ids,
    )
    result = await messages.to_message_out(db, message, project_access.user)
    await commit(db)
    return result


@router.get(
    "/projects/{project_id}/messages/pinned",
    response_model=list[MessageOut],
    summary="Pinned messages, most recently pinned first",
    responses=PROTECTED,
)
async def list_pinned_messages(project_access: ProjectView, db: DB) -> list[MessageOut]:
    pinned = await messages.pinned_messages(db, project_access.project.id)
    return await messages.to_message_outs(db, pinned, project_access.user)


@router.get(
    "/projects/{project_id}/messages/search",
    response_model=list[MessageOut],
    summary="Search the project chat",
    description="Case-insensitive substring search over the latest 2000 messages written by "
    "members or the assistant. Returns up to 30 matches, newest first.",
    responses=PROTECTED,
)
async def search_messages(
    project_access: ProjectView,
    db: DB,
    q: str = Query(min_length=MIN_QUERY_LENGTH, max_length=100),
) -> list[MessageOut]:
    query = q.strip()
    if len(query) < MIN_QUERY_LENGTH:
        raise invalid_field("q", "too_short", "Type at least 2 characters to search")
    found = await messages.search_messages(db, project_access.project.id, query)
    return await messages.to_message_outs(db, found, project_access.user)


@router.post(
    "/projects/{project_id}/read",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Mark the chat as read up to a message",
    description="Moves the caller's read marker to `last_message_id` (it never moves back). "
    "`Project.unread_messages` counts the messages of other people after the marker.",
    responses=PROTECTED,
)
async def mark_chat_read(payload: ChatReadIn, project_access: ProjectView, db: DB) -> Response:
    await messages.mark_read(db, project_access, payload.last_message_id)
    await commit(db)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.patch(
    "/messages/{message_id}",
    response_model=MessageOut,
    summary="Edit your own message",
    description="Only the author can edit, and only a text message: polls, assistant answers "
    "and system messages cannot be edited. Cached translations of the old text are dropped.",
    responses=PROTECTED,
)
async def edit_message(payload: MessageEditIn, found: MessageView, db: DB) -> MessageOut:
    message, project_access = found
    user = project_access.user
    if message.sender_id != user.id:
        await activity.deny(
            user, "Tried to edit another member's chat message", "message", message.id
        )
        raise forbidden("Only the author can edit this message")
    if message.kind != MessageKind.USER.value:
        raise invalid_field("body", message="This message cannot be edited")
    if await db.scalar(select(Poll.id).where(Poll.message_id == message.id)):
        raise invalid_field("body", message="A poll cannot be edited")
    await messages.edit_message(db, message, payload.body)
    result = await messages.to_message_out(db, message, user)
    await commit(db)
    return result


@router.post(
    "/messages/{message_id}/reactions",
    response_model=MessageOut,
    summary="Add or remove your reaction",
    description="Toggles the caller's reaction. `emoji` is one of 👍 ❤️ 😂 🎉 👀 ✅ 🔥 🙏.",
    responses=PROTECTED,
)
async def toggle_reaction(payload: ReactionIn, found: MessageView, db: DB) -> MessageOut:
    message, project_access = found
    _ensure_not_system(message)
    await messages.toggle_reaction(db, message, project_access.user, payload.emoji)
    result = await messages.to_message_out(db, message, project_access.user)
    await commit(db)
    return result


@router.post(
    "/messages/{message_id}/pin",
    response_model=MessageOut,
    summary="Pin a message (project manager)",
    responses=PROTECTED,
)
async def pin_message(found: MessageView, db: DB) -> MessageOut:
    message, project_access = found
    await ensure_manager(project_access, "pin a chat message")
    _ensure_not_system(message)
    await messages.set_pinned(db, message, project_access.user, True)
    result = await messages.to_message_out(db, message, project_access.user)
    await commit(db)
    return result


@router.delete(
    "/messages/{message_id}/pin",
    response_model=MessageOut,
    summary="Unpin a message (project manager)",
    responses=PROTECTED,
)
async def unpin_message(found: MessageView, db: DB) -> MessageOut:
    message, project_access = found
    await ensure_manager(project_access, "unpin a chat message")
    await messages.set_pinned(db, message, project_access.user, False)
    result = await messages.to_message_out(db, message, project_access.user)
    await commit(db)
    return result


@router.post(
    "/messages/{message_id}/translate",
    response_model=TranslationOut,
    summary="Translate a message",
    description="AI translation into `target`, cached per message and language: only the "
    "first request for a pair calls the model and counts against the caller's daily AI limit. "
    "System messages, polls and messages without text cannot be translated.",
    responses={**PROTECTED, **AI_ERRORS},
)
async def translate_message(payload: TranslateIn, found: MessageView, db: DB) -> TranslationOut:
    message, project_access = found
    result = await chat_ai.translate_message(db, project_access, message, payload.target)
    await commit(db)
    return result


@router.delete(
    "/messages/{message_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a message (author or project manager)",
    description="Works for every kind of message. A poll is deleted with its message; "
    "attached files stay in the project's file list.",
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

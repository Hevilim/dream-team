"""Chat messages: serialisation with replies, reactions, attachments, mentions and polls.

A page of messages is serialised with a fixed number of queries (one per kind of related data),
whatever its length.
"""

import json
import uuid
from collections import defaultdict
from collections.abc import Sequence

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    Message,
    MessageMention,
    MessageReaction,
    Poll,
    ProjectFile,
    User,
)
from app.models.base import utcnow
from app.models.enums import MessageKind
from app.realtime import events
from app.schemas.content import FileOut, MessageOut, ReactionOut, ReplyPreview
from app.schemas.users import UserPublic
from app.services import achievements, polls
from app.services.access import ProjectAccess
from app.services.bot import ensure_bot_user

EXCERPT_LENGTH = 140


def excerpt(text: str | None, limit: int = EXCERPT_LENGTH) -> str:
    """One-line preview of a text (reply quotes, notifications)."""
    flat = " ".join((text or "").split())
    return flat if len(flat) <= limit else f"{flat[: limit - 1]}…"


async def to_message_outs(
    db: AsyncSession, messages: list[Message], viewer: User | None
) -> list[MessageOut]:
    """Serialise messages, keeping their order.

    ``viewer`` drives the per-user ``me`` flags (reactions, poll votes). Broadcasts go to many
    users at once and pass ``None``: ``me`` is then ``false`` and clients derive it from the
    ``users`` / ``voters`` lists.
    """
    if not messages:
        return []
    ids = [message.id for message in messages]

    reply_ids = {message.reply_to_id for message in messages if message.reply_to_id}
    replies: dict[uuid.UUID, Message] = {}
    if reply_ids:
        found = await db.scalars(select(Message).where(Message.id.in_(reply_ids)))
        replies = {message.id: message for message in found}

    reactions: dict[uuid.UUID, dict[str, list[User]]] = defaultdict(dict)
    reaction_rows = await db.scalars(
        select(MessageReaction)
        .where(MessageReaction.message_id.in_(ids))
        .order_by(MessageReaction.created_at)
    )
    for reaction in reaction_rows:
        reactions[reaction.message_id].setdefault(reaction.emoji, []).append(reaction.user)

    mentions: dict[uuid.UUID, list[User]] = defaultdict(list)
    for mention in await db.scalars(
        select(MessageMention).where(MessageMention.message_id.in_(ids))
    ):
        mentions[mention.message_id].append(mention.user)

    attachments: dict[uuid.UUID, list[ProjectFile]] = defaultdict(list)
    files = await db.scalars(
        select(ProjectFile)
        .where(ProjectFile.message_id.in_(ids))
        .order_by(ProjectFile.created_at, ProjectFile.id)
    )
    for file in files:
        attachments[file.message_id].append(file)

    found_polls = list(await db.scalars(select(Poll).where(Poll.message_id.in_(ids))))
    poll_outs = await polls.to_poll_outs(db, found_polls, viewer)
    poll_by_message = {poll.message_id: poll_outs[poll.id] for poll in found_polls}

    result = []
    for message in messages:
        reply = replies.get(message.reply_to_id) if message.reply_to_id else None
        result.append(
            MessageOut(
                id=message.id,
                project_id=message.project_id,
                sender=UserPublic.model_validate(message.sender),
                body=message.body,
                created_at=message.created_at,
                reply_to=ReplyPreview(
                    id=reply.id,
                    sender=UserPublic.model_validate(reply.sender),
                    excerpt=excerpt(reply.body),
                )
                if reply
                else None,
                reactions=[
                    ReactionOut(
                        emoji=emoji,
                        count=len(users),
                        me=viewer is not None and any(user.id == viewer.id for user in users),
                        users=[UserPublic.model_validate(user) for user in users],
                    )
                    for emoji, users in reactions[message.id].items()
                ],
                attachments=[FileOut.model_validate(file) for file in attachments[message.id]],
                mentions=[UserPublic.model_validate(user) for user in mentions[message.id]],
                edited_at=message.edited_at,
                is_pinned=message.is_pinned,
                kind=message.kind,
                poll=poll_by_message.get(message.id),
            )
        )
    return result


async def to_message_out(db: AsyncSession, message: Message, viewer: User | None) -> MessageOut:
    return (await to_message_outs(db, [message], viewer))[0]


async def emit_message(db: AsyncSession, message: Message, event_type: str = "message.new") -> None:
    """Queue ``message.new`` / ``message.updated`` for the project audience."""
    await events.emit_to_project(
        db, message.project_id, event_type, {"message": await to_message_out(db, message, None)}
    )


async def create_user_message(
    db: AsyncSession,
    project_access: ProjectAccess,
    body: str,
    *,
    reply_to_id: uuid.UUID | None = None,
    mention_ids: Sequence[uuid.UUID] = (),
    attachment_ids: Sequence[uuid.UUID] = (),
) -> Message:
    """Store a chat message written by the caller and queue its ``message.new`` event.

    The single entry point for user messages (the HTTP route and the assistant's
    ``post_chat_message`` action both come through here).
    """
    message = Message(
        id=uuid.uuid4(),
        project_id=project_access.project.id,
        sender_id=project_access.user.id,
        body=body,
        kind=MessageKind.USER.value,
        created_at=utcnow(),
    )
    db.add(message)
    await db.flush()
    await db.refresh(message)
    await emit_message(db, message)
    await achievements.on_message_sent(db, message.sender_id)
    return message


async def post_bot_message(
    db: AsyncSession,
    project_id: uuid.UUID,
    body: str,
    kind: MessageKind,
    *,
    reply_to_id: uuid.UUID | None = None,
) -> Message:
    """Store a message sent by the bot account and queue its ``message.new`` event."""
    bot = await ensure_bot_user(db)
    message = Message(
        id=uuid.uuid4(),
        project_id=project_id,
        sender_id=bot.id,
        body=body,
        kind=kind.value,
        reply_to_id=reply_to_id,
        created_at=utcnow(),
    )
    db.add(message)
    await db.flush()
    await db.refresh(message)
    await emit_message(db, message)
    return message


async def post_system_message(
    db: AsyncSession, project_id: uuid.UUID, event: str, **data
) -> Message:
    """Post a ``kind: "system"`` message whose body is ``{"event": ..., ...}`` JSON.

    Events: ``member_joined`` / ``member_left`` ``{user}``, ``task_done``
    ``{task_id, task_title, user}``, ``project_created`` ``{user}``; plus ``ai_error``
    ``{code}`` when an ``@ai`` request could not be answered. The client renders the text.
    """
    body = json.dumps(events.to_json({"event": event, **data}), ensure_ascii=False)
    return await post_bot_message(db, project_id, body, MessageKind.SYSTEM)

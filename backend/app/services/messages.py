"""Chat messages: serialisation with replies, reactions, attachments, mentions and polls.

A page of messages is serialised with a fixed number of queries (one per kind of related data),
whatever its length.
"""

import json
import re
import uuid
from collections import defaultdict
from collections.abc import Sequence

from sqlalchemy import delete, func, insert, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import invalid_field
from app.models import (
    ChatRead,
    Message,
    MessageMention,
    MessageReaction,
    MessageTranslation,
    Poll,
    ProjectFile,
    User,
)
from app.models.base import utcnow
from app.models.enums import MessageKind
from app.realtime import events
from app.schemas.content import FileOut, MessageOut, ReactionOut, ReplyPreview
from app.schemas.users import UserPublic
from app.services import access, achievements, polls
from app.services.access import ProjectAccess
from app.services.bot import ensure_bot_user
from app.services.notifications import notify

EXCERPT_LENGTH = 140
SEARCH_WINDOW = 2000
SEARCH_RESULTS = 30
MAX_PINNED_LISTED = 100

# "@ai" as a word of its own: "hey @AI, ..." triggers the assistant, "mail@ai.com" does not.
_AI_MENTION = re.compile(r"(?<![\w@.+-])@ai\b(?!\.\w)", re.IGNORECASE)


def mentions_ai(body: str) -> bool:
    return bool(_AI_MENTION.search(body))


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
    project, user = project_access.project, project_access.user
    mention_ids = list(dict.fromkeys(mention_ids))
    attachment_ids = list(dict.fromkeys(attachment_ids))
    if not body and not attachment_ids:
        raise invalid_field("body", "too_short", "A message needs text or an attachment")

    if reply_to_id is not None:
        reply_to = await db.get(Message, reply_to_id)
        if reply_to is None or reply_to.project_id != project.id:
            raise invalid_field(
                "reply_to_id", message="The message you reply to is not in this chat"
            )
    if mention_ids:
        members = await access.project_member_ids(db, project.id)
        if not members.issuperset(mention_ids):
            raise invalid_field("mention_ids", message="Only project members can be mentioned")
    files = await _own_free_files(db, project_access, attachment_ids)

    message = Message(
        id=uuid.uuid4(),
        project_id=project.id,
        sender_id=user.id,
        body=body,
        kind=MessageKind.USER.value,
        reply_to_id=reply_to_id,
        created_at=utcnow(),
    )
    db.add(message)
    await db.flush()
    await db.refresh(message)
    for file in files:
        file.message_id = message.id
    if mention_ids:
        await db.execute(
            insert(MessageMention),
            [{"message_id": message.id, "user_id": user_id} for user_id in mention_ids],
        )
        notify(
            db,
            mention_ids,
            "mention",
            {
                "where": "chat",
                "project_id": project.id,
                "project_name": project.name,
                "excerpt": excerpt(body),
                "message_id": message.id,
            },
            actor=user,
        )
    await db.flush()
    await emit_message(db, message)
    await achievements.on_message_sent(db, message.sender_id)
    if mentions_ai(body):
        # Local import: the chat AI posts its answer through this module.
        from app.services import chat_ai

        chat_ai.schedule_answer(db, message)
    return message


async def _own_free_files(
    db: AsyncSession, project_access: ProjectAccess, file_ids: list[uuid.UUID]
) -> list[ProjectFile]:
    """The caller's own uploads in this project that are not attached to anything yet, or 422.

    One answer for "does not exist", "another project", "someone else's" and "already attached",
    so the ids of files the caller cannot see are not confirmed.
    """
    if not file_ids:
        return []
    found = list(
        await db.scalars(
            select(ProjectFile)
            .where(
                ProjectFile.id.in_(file_ids),
                ProjectFile.project_id == project_access.project.id,
                ProjectFile.uploader_id == project_access.user.id,
                ProjectFile.message_id.is_(None),
                ProjectFile.task_id.is_(None),
            )
            .with_for_update(of=ProjectFile)
        )
    )
    if len(found) != len(file_ids):
        raise invalid_field(
            "attachment_ids",
            message="Attach only files that you uploaded to this project and have not used yet",
        )
    order = {file_id: index for index, file_id in enumerate(file_ids)}
    return sorted(found, key=lambda file: order[file.id])


async def edit_message(db: AsyncSession, message: Message, body: str) -> Message:
    """Replace the text of a user message; cached translations of the old text are dropped."""
    if body != message.body:
        message.body = body
        message.edited_at = utcnow()
        await db.execute(
            delete(MessageTranslation).where(MessageTranslation.message_id == message.id)
        )
        await db.flush()
        await emit_message(db, message, "message.updated")
    return message


async def toggle_reaction(db: AsyncSession, message: Message, user: User, emoji: str) -> None:
    """Add the caller's reaction, or remove it when it is already there."""
    mine = (
        MessageReaction.message_id == message.id,
        MessageReaction.user_id == user.id,
        MessageReaction.emoji == emoji,
    )
    removed = await db.execute(delete(MessageReaction).where(*mine))
    if not removed.rowcount:
        await db.execute(
            pg_insert(MessageReaction)
            .values(message_id=message.id, user_id=user.id, emoji=emoji, created_at=utcnow())
            .on_conflict_do_nothing()
        )
    await emit_message(db, message, "message.updated")


async def set_pinned(db: AsyncSession, message: Message, user: User, pinned: bool) -> None:
    """Pin or unpin; repeating the current state changes nothing and emits nothing."""
    if pinned == message.is_pinned:
        return
    message.pinned_at = utcnow() if pinned else None
    message.pinned_by_id = user.id if pinned else None
    await db.flush()
    await emit_message(db, message, "message.updated")


async def pinned_messages(db: AsyncSession, project_id: uuid.UUID) -> list[Message]:
    """Pinned messages of a project, most recently pinned first."""
    found = await db.scalars(
        select(Message)
        .where(Message.project_id == project_id, Message.pinned_at.is_not(None))
        .order_by(Message.pinned_at.desc(), Message.id)
        .limit(MAX_PINNED_LISTED)
    )
    return list(found)


async def search_messages(db: AsyncSession, project_id: uuid.UUID, query: str) -> list[Message]:
    """Case-insensitive substring search, newest first.

    Bodies are encrypted, so the database cannot search them: the most recent
    ``SEARCH_WINDOW`` user/AI messages are decrypted and filtered here.
    """
    needle = query.casefold()
    recent = await db.scalars(
        select(Message)
        .where(
            Message.project_id == project_id,
            Message.kind.in_([MessageKind.USER.value, MessageKind.AI.value]),
        )
        .order_by(Message.created_at.desc(), Message.id.desc())
        .limit(SEARCH_WINDOW)
    )
    found = []
    for message in recent:
        if needle in message.body.casefold():
            found.append(message)
            if len(found) == SEARCH_RESULTS:
                break
    return found


async def mark_read(
    db: AsyncSession, project_access: ProjectAccess, last_message_id: uuid.UUID
) -> None:
    """Move the caller's read marker up to a message of this chat (it never moves back)."""
    message = await db.get(Message, last_message_id)
    if message is None or message.project_id != project_access.project.id:
        raise invalid_field("last_message_id", message="This message is not in this chat")
    statement = pg_insert(ChatRead).values(
        project_id=message.project_id,
        user_id=project_access.user.id,
        last_read_at=message.created_at,
    )
    await db.execute(
        statement.on_conflict_do_update(
            index_elements=[ChatRead.project_id, ChatRead.user_id],
            set_={
                "last_read_at": func.greatest(
                    ChatRead.last_read_at, statement.excluded.last_read_at
                )
            },
        )
    )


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
    ``{code, reply_to}`` (``ai_limit_reached`` / ``ai_unavailable``, id of the asking message)
    when an ``@ai`` request could not be answered. The client renders the text.
    """
    body = json.dumps(events.to_json({"event": event, **data}), ensure_ascii=False)
    return await post_bot_message(db, project_id, body, MessageKind.SYSTEM)

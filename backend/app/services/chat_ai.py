"""AI inside the project chat: answers to ``@ai`` mentions and message translation.

An ``@ai`` answer is produced by a background task that starts only after the asking message
was committed and pushed, so sending a message never waits for the model. The task works in
three steps, each with its own short database session, and holds no connection while the model
is generating:

1. announce ``ai.typing``, check the asker's quota and build the prompt;
2. call the model (metered against the asker);
3. post the answer as the bot (``kind: "ai"``, replying to the asking message), or a
   ``kind: "system"`` ``ai_error`` message when the quota is used up or the call failed.

Nothing raised in the task can reach the event loop: every failure is logged, and where possible
turned into the ``ai_error`` message so the chat does not wait for an answer that never comes.
"""

import asyncio
import logging
import uuid
from dataclasses import dataclass

from sqlalchemy import select, tuple_
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai import chat_ai as prompts
from app.ai import service, usage
from app.ai.context import build_project_context, clean
from app.core.config import settings
from app.core.database import SessionLocal
from app.core.errors import AppError, invalid_field
from app.core.text import plain_dashes
from app.models import Message, MessageTranslation, Poll, User
from app.models.base import utcnow
from app.models.enums import MessageKind
from app.realtime import events
from app.schemas.chat import TranslationOut
from app.services import access, messages
from app.services.access import ProjectAccess
from app.services.outbox import commit, get_outbox

logger = logging.getLogger("dreamteam.ai")

FEATURE_MENTION = "chat_mention"
FEATURE_TRANSLATE = "translate"
ERROR_LIMIT = "ai_limit_reached"
ERROR_UNAVAILABLE = "ai_unavailable"

# Strong references: the event loop keeps only weak ones, and a task that is garbage-collected
# mid-flight silently disappears.
_tasks: set[asyncio.Task] = set()


def schedule_answer(db: AsyncSession, message: Message) -> None:
    """Start the ``@ai`` answer once the transaction that stores ``message`` has committed."""
    message_id, asker_id = message.id, message.sender_id

    def start() -> None:
        task = asyncio.create_task(answer_mention(message_id, asker_id))
        _tasks.add(task)
        task.add_done_callback(_tasks.discard)

    get_outbox(db).after_commit.append(start)


async def wait_idle() -> None:
    """Wait until every scheduled answer has been posted (tests, graceful shutdown)."""
    while _tasks:
        await asyncio.gather(*list(_tasks), return_exceptions=True)


@dataclass(frozen=True, slots=True)
class _Request:
    asker: User
    project_id: uuid.UUID
    system: list[dict]
    content: str


async def answer_mention(message_id: uuid.UUID, asker_id: uuid.UUID) -> None:
    """Answer one ``@ai`` message. Safe to run as a detached task: it never raises."""
    answer: str | None = None
    error = ERROR_UNAVAILABLE
    try:
        request = await _prepare(message_id, asker_id)
        if request is None:  # the message, its author or their access is gone: nothing to do
            return
        answer = await service.generate_text(
            user=request.asker,
            project_id=request.project_id,
            feature=FEATURE_MENTION,
            model=settings.ai_model_smart,
            system=request.system,
            messages=[{"role": "user", "content": request.content}],
            max_tokens=prompts.MENTION_MAX_TOKENS,
        )
    except AppError as exc:
        error = ERROR_LIMIT if exc.code == ERROR_LIMIT else ERROR_UNAVAILABLE
    except Exception:
        logger.exception("Could not generate the answer to @ai message %s", message_id)
    try:
        await _post(message_id, answer, error)
    except Exception:
        logger.exception("Could not post the answer to @ai message %s", message_id)


async def _prepare(message_id: uuid.UUID, asker_id: uuid.UUID) -> _Request | None:
    async with SessionLocal() as db:
        message = await db.get(Message, message_id)
        asker = await db.get(User, asker_id)
        if message is None or asker is None or not asker.is_active:
            return None
        project_access = await access.get_project_access(db, asker, message.project_id)
        if project_access is None:
            return None
        await events.send_to_project_now(db, message.project_id, "ai.typing")
        await usage.ensure_available(db, asker)
        snapshot, _ = await build_project_context(db, project_access, with_chat=False)
        history = await _history(db, message)
        return _Request(
            asker=asker,
            project_id=message.project_id,
            # The snapshot is the large, stable part: as a cached block it is re-read cheaply
            # when the team asks several questions in a row.
            system=[
                {"type": "text", "text": prompts.mention_system(asker.language)},
                {"type": "text", "text": snapshot, "cache_control": {"type": "ephemeral"}},
            ],
            content=prompts.mention_content(asker.display_name, message.body, history),
        )


async def _history(db: AsyncSession, message: Message) -> list[str]:
    """The chat before ``message`` as ``- Name: text`` lines, oldest first, no system events."""
    newest_first = await db.scalars(
        select(Message)
        .where(
            Message.project_id == message.project_id,
            Message.kind != MessageKind.SYSTEM.value,
            tuple_(Message.created_at, Message.id) < (message.created_at, message.id),
        )
        .order_by(Message.created_at.desc(), Message.id.desc())
        .limit(prompts.HISTORY_MESSAGES)
    )
    return [
        f"- {clean(earlier.sender.display_name, 60)}: {clean(earlier.body, 500)}"
        for earlier in reversed(list(newest_first))
        if earlier.body
    ]


async def _post(message_id: uuid.UUID, answer: str | None, error: str) -> None:
    async with SessionLocal() as db:
        message = await db.get(Message, message_id)
        if message is None:  # deleted while the model was thinking
            return
        if answer:
            await messages.post_bot_message(
                db, message.project_id, plain_dashes(answer), MessageKind.AI, reply_to_id=message.id
            )
        else:
            await messages.post_system_message(
                db, message.project_id, "ai_error", code=error, reply_to=message.id
            )
        await commit(db)


def _language_code(raw: str) -> str:
    """A short lowercase code from the model's answer; ``und`` when it is not one."""
    code = raw.strip().lower().replace("_", "-")
    return code if code.replace("-", "").isalpha() and 2 <= len(code) <= 8 else "und"


async def translate_message(
    db: AsyncSession, project_access: ProjectAccess, message: Message, target: str
) -> TranslationOut:
    """Translate a message into ``target``; each (message, language) pair is translated once.

    A cached translation costs neither an AI call nor quota. The cache is encrypted like the
    message itself and is dropped when the message is edited or deleted.
    """
    is_poll = await db.scalar(select(Poll.id).where(Poll.message_id == message.id))
    if message.kind == MessageKind.SYSTEM.value or is_poll or not message.body.strip():
        raise invalid_field("message", message="This message has no text to translate")

    cached = await db.get(MessageTranslation, (message.id, target))
    if cached is not None:
        return TranslationOut(text=cached.text, source_lang=cached.source_lang, target=target)

    user, body = project_access.user, message.body
    await usage.ensure_available(db, user)
    output = await service.structured(
        user=user,
        project_id=message.project_id,
        feature=FEATURE_TRANSLATE,
        model=settings.ai_model_fast,
        system=prompts.translation_system(target),
        content=prompts.translation_content(body, target),
        output_type=prompts.TranslationOutput,
        thinking={"type": "disabled"},
        max_tokens=prompts.TRANSLATION_MAX_TOKENS,
    )
    text = plain_dashes(output.text.strip())
    if not text:
        raise usage.ai_unavailable("The AI could not produce a result for this request")
    source_lang = _language_code(output.source_lang)
    result = TranslationOut(text=text, source_lang=source_lang, target=target)
    # The model took a while: cache only if the message still has the text that was translated.
    current = await db.scalar(select(Message.body).where(Message.id == message.id))
    if current != body:
        return result
    await db.execute(
        pg_insert(MessageTranslation)
        .values(
            message_id=message.id,
            target=target,
            source_lang=source_lang,
            text=text,
            created_at=utcnow(),
        )
        .on_conflict_do_nothing()
    )
    return result

"""Stored assistant conversations and their serialisation.

A conversation belongs to one user and either to one project (the project assistant) or to no
project at all (``project_id`` null: the site-wide assistant).
"""

import uuid
from datetime import datetime

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import not_found
from app.core.text import plain_dashes
from app.models import AiConversation, AiConversationMessage, AiProposal, User
from app.models.base import utcnow
from app.models.enums import ProposalStatus
from app.schemas.ai_v2 import ConversationMessageOut, ConversationOut, ProposalOut

TITLE_LENGTH = 60


def make_title(text: str) -> str:
    """The first user message cut to about 60 characters at a word boundary (no model call)."""
    flat = plain_dashes(" ".join(text.split()))
    if len(flat) <= TITLE_LENGTH:
        return flat
    cut = flat[:TITLE_LENGTH]
    if " " in cut[TITLE_LENGTH // 2 :]:
        cut = cut[: cut.rindex(" ")]
    return cut.rstrip(" ,.;:!?-") + "…"


def proposal_status(proposal: AiProposal, now: datetime | None = None) -> str:
    """Stored status, except that a pending proposal past its expiry reads ``expired``."""
    if proposal.status == ProposalStatus.PENDING.value and proposal.expires_at <= (now or utcnow()):
        return "expired"
    return proposal.status


def to_proposal_out(proposal: AiProposal) -> ProposalOut:
    return ProposalOut(
        id=proposal.id,
        actions=proposal.actions,
        status=proposal_status(proposal),
        expires_at=proposal.expires_at,
        results=proposal.results,
    )


async def load_own(db: AsyncSession, user: User, conversation_id: uuid.UUID) -> AiConversation:
    """The caller's conversation, or 404 (someone else's looks exactly like a missing one)."""
    conversation = await db.get(AiConversation, conversation_id)
    if conversation is None or conversation.user_id != user.id:
        raise not_found("Conversation not found")
    return conversation


async def list_own(db: AsyncSession, user: User, project_id: uuid.UUID) -> list[AiConversation]:
    rows = await db.scalars(
        select(AiConversation)
        .where(AiConversation.user_id == user.id, AiConversation.project_id == project_id)
        .order_by(AiConversation.updated_at.desc(), AiConversation.id)
    )
    return list(rows)


async def list_global(db: AsyncSession, user: User) -> list[AiConversation]:
    """The caller's conversations with the site-wide assistant, newest first."""
    rows = await db.scalars(
        select(AiConversation)
        .where(AiConversation.user_id == user.id, AiConversation.project_id.is_(None))
        .order_by(AiConversation.updated_at.desc(), AiConversation.id)
    )
    return list(rows)


async def messages_of(
    db: AsyncSession, conversation_id: uuid.UUID, limit: int | None = None
) -> list[AiConversationMessage]:
    """Messages oldest first; with ``limit`` only the most recent ones."""
    statement = (
        select(AiConversationMessage)
        .where(AiConversationMessage.conversation_id == conversation_id)
        .order_by(AiConversationMessage.position.desc())
    )
    if limit:
        statement = statement.limit(limit)
    return list(await db.scalars(statement))[::-1]


async def next_position(db: AsyncSession, conversation_id: uuid.UUID) -> int:
    last = await db.scalar(
        select(func.max(AiConversationMessage.position)).where(
            AiConversationMessage.conversation_id == conversation_id
        )
    )
    return 0 if last is None else last + 1


async def to_conversation_out(db: AsyncSession, conversation: AiConversation) -> ConversationOut:
    """The whole conversation with the proposals attached to its answers (two queries)."""
    messages = await messages_of(db, conversation.id)
    proposal_ids = [message.proposal_id for message in messages if message.proposal_id]
    proposals: dict[uuid.UUID, AiProposal] = {}
    if proposal_ids:
        found = await db.scalars(select(AiProposal).where(AiProposal.id.in_(proposal_ids)))
        proposals = {proposal.id: proposal for proposal in found}
    return ConversationOut(
        id=conversation.id,
        title=conversation.title,
        updated_at=conversation.updated_at,
        scope="global" if conversation.project_id is None else "project",
        project_id=conversation.project_id,
        messages=[
            ConversationMessageOut(
                role=message.role,
                content=message.content,
                created_at=message.created_at,
                proposal=to_proposal_out(proposals[message.proposal_id])
                if message.proposal_id in proposals
                else None,
            )
            for message in messages
        ],
    )

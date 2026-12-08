"""AI metering and stored AI reports."""

import uuid
from datetime import datetime
from decimal import Decimal

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, Integer, Numeric, String, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.crypto import EncryptedText
from app.core.database import Base
from app.models.base import CreatedAt, UUIDPk, in_values
from app.models.enums import ProposalStatus, values


class AiUsage(Base):
    """One Claude API call: who, which feature and model, tokens and computed cost."""

    __tablename__ = "ai_usage"
    __table_args__ = (
        Index("ix_ai_usage_user_created", "user_id", "created_at"),
        Index("ix_ai_usage_created", "created_at"),
    )

    id: Mapped[UUIDPk]
    # SET NULL: spend history must survive account and project deletion.
    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    project_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("projects.id", ondelete="SET NULL")
    )
    feature: Mapped[str] = mapped_column(String(30))
    model: Mapped[str] = mapped_column(String(60))
    input_tokens: Mapped[int] = mapped_column(Integer, default=0)
    output_tokens: Mapped[int] = mapped_column(Integer, default=0)
    cache_read_tokens: Mapped[int] = mapped_column(Integer, default=0)
    cache_write_tokens: Mapped[int] = mapped_column(Integer, default=0)
    cost_usd: Mapped[Decimal] = mapped_column(Numeric(12, 6), default=Decimal("0"))
    created_at: Mapped[CreatedAt]


class AiReport(Base):
    """A generated project health report (the latest one is shown on the dashboard)."""

    __tablename__ = "ai_reports"
    __table_args__ = (Index("ix_ai_reports_project_generated", "project_id", "generated_at"),)

    id: Mapped[UUIDPk]
    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"))
    generated_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    health: Mapped[str] = mapped_column(String(10))
    summary: Mapped[str] = mapped_column(Text)
    risks: Mapped[list] = mapped_column(JSONB, default=list)
    highlights: Mapped[list] = mapped_column(JSONB, default=list)
    next_steps: Mapped[list] = mapped_column(JSONB, default=list)
    generated_at: Mapped[CreatedAt]


class AiConversation(Base):
    """A stored assistant conversation of one user: about one project, or global (no project).

    ``project_id`` is null for conversations with the site-wide assistant (``/ai/assistant``).
    """

    __tablename__ = "ai_conversations"
    __table_args__ = (Index("ix_ai_conversations_owner", "user_id", "project_id", "updated_at"),)

    id: Mapped[UUIDPk]
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    project_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE")
    )
    title: Mapped[str] = mapped_column(String(120), default="")
    created_at: Mapped[CreatedAt]
    updated_at: Mapped[CreatedAt]


class AiProposal(Base):
    """Changes the assistant wants to make; nothing happens until the user applies them.

    ``actions`` is a list of ``{"type", "summary", "payload"}``. Applying re-checks every action
    against the caller's permissions; ``results`` keeps the per-action outcome. A proposal of
    the site-wide assistant has no ``project_id``: each of its project actions names its own
    project in the payload.
    """

    __tablename__ = "ai_proposals"
    __table_args__ = (
        CheckConstraint(in_values("status", values(ProposalStatus)), name="status"),
        Index("ix_ai_proposals_user", "user_id", "created_at"),
    )

    id: Mapped[UUIDPk]
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    project_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE")
    )
    conversation_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("ai_conversations.id", ondelete="CASCADE")
    )
    actions: Mapped[list] = mapped_column(JSONB, default=list)
    status: Mapped[str] = mapped_column(String(10), default=ProposalStatus.PENDING.value)
    results: Mapped[list | None] = mapped_column(JSONB)
    created_at: Mapped[CreatedAt]
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class AiConversationMessage(Base):
    __tablename__ = "ai_conversation_messages"
    __table_args__ = (
        CheckConstraint("role IN ('user', 'assistant')", name="role"),
        Index("ix_ai_conversation_messages_order", "conversation_id", "position"),
    )

    id: Mapped[UUIDPk]
    conversation_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("ai_conversations.id", ondelete="CASCADE")
    )
    position: Mapped[int] = mapped_column(Integer)
    role: Mapped[str] = mapped_column(String(10))
    content: Mapped[str] = mapped_column(EncryptedText)
    proposal_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("ai_proposals.id", ondelete="SET NULL")
    )
    created_at: Mapped[CreatedAt]


class AiBriefing(Base):
    """The cached personal "plan for today" (one row per user, regenerated after 3 hours)."""

    __tablename__ = "ai_briefings"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    language: Mapped[str] = mapped_column(String(2))
    content: Mapped[dict] = mapped_column(JSONB)
    generated_at: Mapped[CreatedAt]

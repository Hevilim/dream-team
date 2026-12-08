"""AI metering and stored AI reports."""

import uuid
from decimal import Decimal

from sqlalchemy import ForeignKey, Index, Integer, Numeric, String, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.models.base import CreatedAt, UUIDPk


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

"""Append-only audit trail (FR-30, FR-37, NFR-11)."""

import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, Index, String, Text, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.models.base import UUIDPk, in_values, utcnow
from app.models.enums import LogResult, values


class ActivityLog(Base):
    """One audit record.

    Deliberately has **no foreign keys**: a record is an immutable snapshot (it keeps the user
    id and the username as they were), and a database trigger rejects every UPDATE and DELETE,
    so cascading or nulling references would be impossible anyway.
    """

    __tablename__ = "activity_logs"
    __table_args__ = (
        CheckConstraint(in_values("result", values(LogResult)), name="result"),
        Index("ix_activity_logs_timestamp", "timestamp"),
        Index("ix_activity_logs_user_timestamp", "user_id", "timestamp"),
        Index("ix_activity_logs_action_timestamp", "action", "timestamp"),
    )

    id: Mapped[UUIDPk]
    timestamp: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, server_default=func.now()
    )
    user_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    username: Mapped[str | None] = mapped_column(String(254))
    action: Mapped[str] = mapped_column(String(50))
    description: Mapped[str] = mapped_column(Text, default="")
    entity_type: Mapped[str | None] = mapped_column(String(30))
    entity_id: Mapped[str | None] = mapped_column(String(64))
    result: Mapped[str] = mapped_column(String(10), default=LogResult.SUCCESS.value)
    ip: Mapped[str | None] = mapped_column(String(45))

"""Platform features: web push, server-generated settings, achievements and announcements."""

import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.crypto import EncryptedText
from app.core.database import Base
from app.models.base import CreatedAt, UUIDPk, in_values
from app.models.enums import AnnouncementLevel, values


class PushSubscription(Base):
    """A browser's Web Push subscription (endpoint + keys)."""

    __tablename__ = "push_subscriptions"

    id: Mapped[UUIDPk]
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    endpoint: Mapped[str] = mapped_column(Text, unique=True)
    p256dh: Mapped[str] = mapped_column(String(255))
    auth: Mapped[str] = mapped_column(String(255))
    created_at: Mapped[CreatedAt]


class AppSetting(Base):
    """Server-generated configuration kept in the database (e.g. the VAPID key), encrypted."""

    __tablename__ = "app_settings"

    key: Mapped[str] = mapped_column(String(50), primary_key=True)
    value: Mapped[str] = mapped_column(EncryptedText)
    updated_at: Mapped[CreatedAt]


class UserAchievement(Base):
    __tablename__ = "user_achievements"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    key: Mapped[str] = mapped_column(String(30), primary_key=True)
    unlocked_at: Mapped[CreatedAt]


class Announcement(Base):
    """A banner shown to every user between ``starts_at`` and ``ends_at``."""

    __tablename__ = "announcements"
    __table_args__ = (
        CheckConstraint(in_values("level", values(AnnouncementLevel)), name="level"),
        Index("ix_announcements_created", "created_at"),
    )

    id: Mapped[UUIDPk]
    title: Mapped[str] = mapped_column(String(200))
    body: Mapped[str] = mapped_column(Text, default="", server_default="")
    level: Mapped[str] = mapped_column(String(10), default=AnnouncementLevel.INFO.value)
    starts_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    ends_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    created_at: Mapped[CreatedAt]

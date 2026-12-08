"""Collaboration extras: notes, meeting polls, the project activity feed and share links."""

import uuid
from datetime import datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.crypto import EncryptedText
from app.core.database import Base
from app.models.base import CreatedAt, UUIDPk, in_values, utcnow
from app.models.enums import MeetingAnswer, values
from app.models.user import User


class Note(Base):
    """A page of the project wiki (Markdown); the content is encrypted at rest."""

    __tablename__ = "notes"
    __table_args__ = (Index("ix_notes_project_updated", "project_id", "updated_at"),)

    id: Mapped[UUIDPk]
    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"))
    title: Mapped[str] = mapped_column(String(200))
    content: Mapped[str] = mapped_column(EncryptedText, default="")
    # RESTRICT: user deletion re-attributes notes first, like tasks (see the admin routes).
    author_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), index=True
    )
    updated_by_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), index=True
    )
    is_pinned: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    created_at: Mapped[CreatedAt]
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, server_default=func.now()
    )

    author: Mapped[User] = relationship(lazy="joined", innerjoin=True, foreign_keys=[author_id])
    updated_by: Mapped[User] = relationship(
        lazy="joined", innerjoin=True, foreign_keys=[updated_by_id]
    )


class Meeting(Base):
    """A "when can everyone meet" poll: candidate slots, answers, and the slot finally chosen."""

    __tablename__ = "meetings"

    id: Mapped[UUIDPk]
    project_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True
    )
    title: Mapped[str] = mapped_column(String(200))
    duration_minutes: Mapped[int] = mapped_column(Integer)
    chosen_slot_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey(
            "meeting_slots.id", ondelete="SET NULL", use_alter=True, name="fk_meetings_chosen_slot"
        )
    )
    created_by_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    created_at: Mapped[CreatedAt]

    created_by: Mapped[User] = relationship(lazy="joined", innerjoin=True)
    slots: Mapped[list["MeetingSlot"]] = relationship(
        lazy="selectin",
        order_by="MeetingSlot.starts_at",
        passive_deletes=True,
        foreign_keys="MeetingSlot.meeting_id",
    )


class MeetingSlot(Base):
    __tablename__ = "meeting_slots"

    id: Mapped[UUIDPk]
    meeting_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("meetings.id", ondelete="CASCADE"), index=True
    )
    starts_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))

    responses: Mapped[list["MeetingResponse"]] = relationship(lazy="selectin", passive_deletes=True)


class MeetingResponse(Base):
    __tablename__ = "meeting_responses"
    __table_args__ = (CheckConstraint(in_values("answer", values(MeetingAnswer)), name="answer"),)

    slot_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("meeting_slots.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    answer: Mapped[str] = mapped_column(String(5))

    user: Mapped[User] = relationship(lazy="joined", innerjoin=True)


class ProjectEvent(Base):
    """One entry of the human-facing project activity feed (not the admin audit log)."""

    __tablename__ = "project_events"
    __table_args__ = (
        Index("ix_project_events_project_created", "project_id", "created_at"),
        Index("ix_project_events_actor_created", "actor_id", "created_at"),
    )

    id: Mapped[UUIDPk]
    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"))
    actor_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    type: Mapped[str] = mapped_column(String(40))
    data: Mapped[dict] = mapped_column(JSONB, default=dict)
    created_at: Mapped[CreatedAt]

    actor: Mapped[User | None] = relationship(lazy="joined")


class ShareLink(Base):
    """Public read-only link to a project for a supervisor (one per project).

    The token is looked up by its SHA-256 hash; an encrypted copy lets managers see the link again.
    """

    __tablename__ = "share_links"

    id: Mapped[UUIDPk]
    project_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), unique=True
    )
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    token: Mapped[str] = mapped_column(EncryptedText)
    include_contribution: Mapped[bool] = mapped_column(
        Boolean, default=False, server_default="false"
    )
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    created_at: Mapped[CreatedAt]
    views: Mapped[int] = mapped_column(Integer, default=0, server_default="0")

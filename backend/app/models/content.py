"""Project content: shared files, chat messages and user notifications."""

import uuid
from datetime import datetime

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    func,
    select,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, column_property, mapped_column, relationship

from app.core.crypto import EncryptedText
from app.core.database import Base
from app.models.base import CreatedAt, UUIDPk, in_values
from app.models.enums import MessageKind, values
from app.models.task import Task
from app.models.user import User


class ProjectFile(Base):
    """Metadata of an uploaded file. Bytes live on disk under ``storage_name`` (random)."""

    __tablename__ = "files"
    __table_args__ = (
        Index("ix_files_project_created", "project_id", "created_at"),
        Index("ix_files_task", "task_id", postgresql_where=text("task_id IS NOT NULL")),
        Index("ix_files_message", "message_id", postgresql_where=text("message_id IS NOT NULL")),
    )

    id: Mapped[UUIDPk]
    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"))
    # Set when the file is a task attachment / a chat attachment. SET NULL: the file outlives
    # the task or message and stays in the project's file list.
    task_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("tasks.id", ondelete="SET NULL"))
    message_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("messages.id", ondelete="SET NULL")
    )
    filename: Mapped[str] = mapped_column(String(255))
    storage_name: Mapped[str] = mapped_column(String(64), unique=True)
    size: Mapped[int] = mapped_column(BigInteger)
    content_type: Mapped[str] = mapped_column(String(127))
    uploader_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), index=True
    )
    created_at: Mapped[CreatedAt]

    uploader: Mapped[User] = relationship(lazy="joined", innerjoin=True)


class Message(Base):
    """A project chat message; the body is encrypted at rest."""

    __tablename__ = "messages"
    __table_args__ = (
        CheckConstraint(in_values("kind", values(MessageKind)), name="kind"),
        Index("ix_messages_project_created", "project_id", "created_at", "id"),
        Index("ix_messages_pinned", "project_id", postgresql_where=text("pinned_at IS NOT NULL")),
    )

    id: Mapped[UUIDPk]
    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"))
    sender_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    body: Mapped[str] = mapped_column(EncryptedText)
    # ``user`` = written by a member, ``ai`` = answer of the assistant to an @ai mention,
    # ``system`` = machine event (JSON in ``body``); the last two are sent by the bot account.
    kind: Mapped[str] = mapped_column(
        String(8), default=MessageKind.USER.value, server_default=MessageKind.USER.value
    )
    reply_to_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("messages.id", ondelete="SET NULL")
    )
    created_at: Mapped[CreatedAt]
    edited_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    pinned_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    pinned_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )

    sender: Mapped[User] = relationship(lazy="joined", innerjoin=True, foreign_keys=[sender_id])

    @property
    def is_pinned(self) -> bool:
        return self.pinned_at is not None


class MessageReaction(Base):
    __tablename__ = "message_reactions"

    message_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("messages.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    emoji: Mapped[str] = mapped_column(String(16), primary_key=True)
    created_at: Mapped[CreatedAt]

    user: Mapped[User] = relationship(lazy="joined", innerjoin=True)


class MessageMention(Base):
    __tablename__ = "message_mentions"

    message_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("messages.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True
    )

    user: Mapped[User] = relationship(lazy="joined", innerjoin=True)


class MessageTranslation(Base):
    """Cached AI translation of a message, one per target language (dropped when it is edited)."""

    __tablename__ = "message_translations"

    message_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("messages.id", ondelete="CASCADE"), primary_key=True
    )
    target: Mapped[str] = mapped_column(String(2), primary_key=True)
    source_lang: Mapped[str] = mapped_column(String(8))
    text: Mapped[str] = mapped_column(EncryptedText)
    created_at: Mapped[CreatedAt]


class ChatRead(Base):
    """How far a user has read a project's chat (drives ``Project.unread_messages``)."""

    __tablename__ = "chat_reads"

    project_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    last_read_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class Poll(Base):
    """A poll posted in the project chat; it lives and dies with its chat message."""

    __tablename__ = "polls"

    id: Mapped[UUIDPk]
    project_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True
    )
    message_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("messages.id", ondelete="CASCADE"), unique=True
    )
    question: Mapped[str] = mapped_column(String(300))
    multiple: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_by_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    created_at: Mapped[CreatedAt]

    created_by: Mapped[User] = relationship(lazy="joined", innerjoin=True)
    options: Mapped[list["PollOption"]] = relationship(
        lazy="selectin", order_by="PollOption.position", passive_deletes=True
    )

    @property
    def closed(self) -> bool:
        return self.closed_at is not None


class PollOption(Base):
    __tablename__ = "poll_options"

    id: Mapped[UUIDPk]
    poll_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("polls.id", ondelete="CASCADE"), index=True
    )
    text: Mapped[str] = mapped_column(String(200))
    position: Mapped[int] = mapped_column(Integer, default=0)


class PollVote(Base):
    __tablename__ = "poll_votes"

    option_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("poll_options.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    poll_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("polls.id", ondelete="CASCADE"), index=True
    )
    created_at: Mapped[CreatedAt]

    user: Mapped[User] = relationship(lazy="joined", innerjoin=True)


class Notification(Base):
    """Type + structured data; the frontend renders the localized text."""

    __tablename__ = "notifications"
    __table_args__ = (
        Index("ix_notifications_user_created", "user_id", "created_at"),
        Index("ix_notifications_unread", "user_id", postgresql_where=text("read_at IS NULL")),
    )

    id: Mapped[UUIDPk]
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    type: Mapped[str] = mapped_column(String(40))
    data: Mapped[dict] = mapped_column(JSONB, default=dict)
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[CreatedAt]


Task.attachments_count = column_property(
    select(func.count())
    .select_from(ProjectFile)
    .where(ProjectFile.task_id == Task.id)
    .correlate(Task)
    .scalar_subquery(),
    expire_on_flush=False,
)

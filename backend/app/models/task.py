"""Tasks (Kanban cards)."""

import uuid
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    func,
    select,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, column_property, mapped_column, relationship

from app.core.crypto import EncryptedText
from app.core.database import Base
from app.models.base import CreatedAt, UUIDPk, in_values, utcnow
from app.models.enums import Priority, TaskStatus, values
from app.models.project import Project
from app.models.user import User


class Label(Base):
    """A coloured tag that belongs to one project."""

    __tablename__ = "labels"
    __table_args__ = (UniqueConstraint("project_id", "name", name="uq_labels_project_name"),)

    id: Mapped[UUIDPk]
    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(40))
    color: Mapped[str] = mapped_column(String(7))
    created_at: Mapped[CreatedAt]


class TaskLabel(Base):
    __tablename__ = "task_labels"

    task_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("tasks.id", ondelete="CASCADE"), primary_key=True
    )
    label_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("labels.id", ondelete="CASCADE"), primary_key=True, index=True
    )


class Task(Base):
    __tablename__ = "tasks"
    __table_args__ = (
        CheckConstraint(in_values("status", values(TaskStatus)), name="status"),
        CheckConstraint(in_values("priority", values(Priority)), name="priority"),
        # Board query: one project, grouped by column, ordered by position.
        Index("ix_tasks_board", "project_id", "status", "position"),
        # "My tasks" and per-member progress.
        Index("ix_tasks_assignee_status", "assignee_id", "status"),
        # Deadline scanner and overdue counters only look at open tasks.
        Index("ix_tasks_open_deadline", "deadline", postgresql_where=text("status <> 'done'")),
        Index(
            "ix_tasks_title_trgm",
            "title",
            postgresql_using="gin",
            postgresql_ops={"title": "gin_trgm_ops"},
        ),
        Index(
            "ix_tasks_description_trgm",
            "description",
            postgresql_using="gin",
            postgresql_ops={"description": "gin_trgm_ops"},
        ),
    )

    id: Mapped[UUIDPk]
    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"))
    title: Mapped[str] = mapped_column(String(200))
    description: Mapped[str] = mapped_column(Text, default="", server_default="")
    status: Mapped[str] = mapped_column(String(12), default=TaskStatus.NOT_DONE.value)
    priority: Mapped[str] = mapped_column(String(6), default=Priority.MEDIUM.value)
    deadline: Mapped[date | None] = mapped_column(Date)
    start_date: Mapped[date | None] = mapped_column(Date)
    estimate_hours: Mapped[Decimal | None] = mapped_column(Numeric(6, 1))
    assignee_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    # RESTRICT: user deletion re-attributes authored tasks first (see admin service).
    created_by_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), index=True
    )
    position: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[CreatedAt]
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, server_default=func.now()
    )
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Set once by the deadline scanner so each reminder is sent a single time per deadline.
    deadline_soon_notified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    overdue_notified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    project: Mapped[Project] = relationship(lazy="joined", innerjoin=True)
    assignee: Mapped[User | None] = relationship(lazy="joined", foreign_keys=[assignee_id])
    created_by: Mapped[User] = relationship(
        lazy="joined", innerjoin=True, foreign_keys=[created_by_id]
    )
    # One extra query per task list (never per task).
    labels: Mapped[list[Label]] = relationship(
        secondary="task_labels", lazy="selectin", order_by=Label.name, passive_deletes=True
    )

    @property
    def project_name(self) -> str:
        return self.project.name


class Subtask(Base):
    """A checklist item of a task."""

    __tablename__ = "subtasks"
    __table_args__ = (Index("ix_subtasks_task_position", "task_id", "position"),)

    id: Mapped[UUIDPk]
    task_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tasks.id", ondelete="CASCADE"))
    title: Mapped[str] = mapped_column(String(200))
    is_done: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    position: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[CreatedAt]


class CommentMention(Base):
    __tablename__ = "task_comment_mentions"

    comment_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("task_comments.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True
    )


class TaskComment(Base):
    """A comment on a task; the body is encrypted at rest like chat messages."""

    __tablename__ = "task_comments"
    __table_args__ = (Index("ix_task_comments_task_created", "task_id", "created_at"),)

    id: Mapped[UUIDPk]
    task_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tasks.id", ondelete="CASCADE"))
    author_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    body: Mapped[str] = mapped_column(EncryptedText)
    created_at: Mapped[CreatedAt]
    edited_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    author: Mapped[User] = relationship(lazy="joined", innerjoin=True)
    mentions: Mapped[list[User]] = relationship(
        secondary="task_comment_mentions", lazy="selectin", passive_deletes=True
    )


class TaskEvent(Base):
    """One entry of a task's history (who changed what), shown on the task card."""

    __tablename__ = "task_events"
    __table_args__ = (Index("ix_task_events_task_created", "task_id", "created_at"),)

    id: Mapped[UUIDPk]
    task_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tasks.id", ondelete="CASCADE"))
    actor_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), index=True
    )
    type: Mapped[str] = mapped_column(String(30))
    data: Mapped[dict] = mapped_column(JSONB, default=dict)
    created_at: Mapped[CreatedAt]

    actor: Mapped[User | None] = relationship(lazy="joined")


def _count(model, *conditions):
    return select(func.count()).select_from(model).where(*conditions).correlate(Task)


# Counters shown on every card are correlated sub-selects of the task query itself: a task list
# costs the same number of queries whatever its length. ``expire_on_flush=False``: editing a task
# must not blank them (a lazy reload is impossible in async code); services that change subtasks,
# comments or attachments re-read the task with ``reload_tasks`` before serialising it.
Task.subtasks_total = column_property(
    _count(Subtask, Subtask.task_id == Task.id).scalar_subquery(), expire_on_flush=False
)
Task.subtasks_done = column_property(
    _count(Subtask, Subtask.task_id == Task.id, Subtask.is_done).scalar_subquery(),
    expire_on_flush=False,
)
Task.comments_count = column_property(
    _count(TaskComment, TaskComment.task_id == Task.id).scalar_subquery(), expire_on_flush=False
)

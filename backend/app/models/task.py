"""Tasks (Kanban cards)."""

import uuid
from datetime import date, datetime

from sqlalchemy import (
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.base import CreatedAt, UUIDPk, in_values, utcnow
from app.models.enums import Priority, TaskStatus, values
from app.models.project import Project
from app.models.user import User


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

    @property
    def project_name(self) -> str:
        return self.project.name

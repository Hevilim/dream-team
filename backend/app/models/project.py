"""Projects, direct members and team assignments."""

import uuid
from datetime import date, datetime

from sqlalchemy import CheckConstraint, Date, DateTime, ForeignKey, Index, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.base import CreatedAt, UUIDPk, in_values, utcnow
from app.models.enums import MemberRole, ProjectStatus, values
from app.models.user import User

DEFAULT_COLOR = "#6366f1"


class Project(Base):
    __tablename__ = "projects"
    __table_args__ = (
        CheckConstraint(in_values("status", values(ProjectStatus)), name="status"),
        CheckConstraint("deadline >= start_date", name="deadline_after_start"),
        Index(
            "ix_projects_name_trgm",
            "name",
            postgresql_using="gin",
            postgresql_ops={"name": "gin_trgm_ops"},
        ),
        Index(
            "ix_projects_description_trgm",
            "description",
            postgresql_using="gin",
            postgresql_ops={"description": "gin_trgm_ops"},
        ),
    )

    id: Mapped[UUIDPk]
    name: Mapped[str] = mapped_column(String(120))
    description: Mapped[str] = mapped_column(Text, default="", server_default="")
    start_date: Mapped[date] = mapped_column(Date)
    deadline: Mapped[date] = mapped_column(Date)
    color: Mapped[str] = mapped_column(String(7), default=DEFAULT_COLOR)
    status: Mapped[str] = mapped_column(String(10), default=ProjectStatus.ACTIVE.value, index=True)
    # RESTRICT on purpose: deleting a user must first transfer or delete their projects.
    owner_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), index=True
    )
    # Key of the built-in template the project was created from, if any.
    template_key: Mapped[str | None] = mapped_column(String(40))
    created_at: Mapped[CreatedAt]
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, server_default=func.now()
    )

    owner: Mapped[User] = relationship(lazy="joined")


class ProjectMember(Base):
    """Direct project membership. Team-based access lives in :class:`ProjectTeam`."""

    __tablename__ = "project_members"
    __table_args__ = (CheckConstraint(in_values("role", values(MemberRole)), name="role"),)

    project_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    role: Mapped[str] = mapped_column(String(10), default=MemberRole.MEMBER.value)
    joined_at: Mapped[CreatedAt]

    user: Mapped[User] = relationship(lazy="joined")


class ProjectTeam(Base):
    """A team assigned to a project: every team member gets ``member`` access."""

    __tablename__ = "project_teams"

    project_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), primary_key=True
    )
    team_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("teams.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    assigned_at: Mapped[CreatedAt]


class ProjectStar(Base):
    """A project the user marked as a favourite."""

    __tablename__ = "project_stars"

    project_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    created_at: Mapped[CreatedAt]

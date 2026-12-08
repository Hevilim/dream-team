"""Teams, their members and invitations."""

import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, String, Text, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.base import CreatedAt, UUIDPk, in_values
from app.models.enums import InvitationStatus, MemberRole, values
from app.models.user import User


class Team(Base):
    __tablename__ = "teams"

    id: Mapped[UUIDPk]
    name: Mapped[str] = mapped_column(String(80))
    description: Mapped[str] = mapped_column(Text, default="", server_default="")
    created_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    created_at: Mapped[CreatedAt]


class TeamMember(Base):
    __tablename__ = "team_members"
    __table_args__ = (CheckConstraint(in_values("role", values(MemberRole)), name="role"),)

    team_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("teams.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    role: Mapped[str] = mapped_column(String(10), default=MemberRole.MEMBER.value)
    joined_at: Mapped[CreatedAt]

    user: Mapped[User] = relationship(lazy="joined")


class TeamInvitation(Base):
    __tablename__ = "team_invitations"
    __table_args__ = (
        CheckConstraint(in_values("status", values(InvitationStatus)), name="status"),
        # At most one pending invitation per (team, invitee).
        Index(
            "uq_team_invitations_pending",
            "team_id",
            "invitee_id",
            unique=True,
            postgresql_where=text("status = 'pending'"),
        ),
        Index("ix_team_invitations_invitee_status", "invitee_id", "status"),
    )

    id: Mapped[UUIDPk]
    team_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("teams.id", ondelete="CASCADE"))
    inviter_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    invitee_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    status: Mapped[str] = mapped_column(String(10), default=InvitationStatus.PENDING.value)
    created_at: Mapped[CreatedAt]
    responded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    team: Mapped[Team] = relationship(lazy="joined")
    inviter: Mapped[User] = relationship(lazy="joined", foreign_keys=[inviter_id])
    invitee: Mapped[User] = relationship(lazy="joined", foreign_keys=[invitee_id])

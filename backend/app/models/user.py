"""Users, login sessions and password-reset tokens."""

import uuid
from datetime import datetime

from sqlalchemy import Boolean, CheckConstraint, DateTime, ForeignKey, Index, String, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.config import API_PREFIX, settings
from app.core.crypto import EncryptedText
from app.core.database import Base
from app.models.base import CreatedAt, UUIDPk, in_values
from app.models.enums import Language, Role, values


class User(Base):
    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint(in_values("role", values(Role)), name="role"),
        CheckConstraint(in_values("language", values(Language)), name="language"),
        # E-mail and username are unique case-insensitively.
        Index("uq_users_email_lower", text("lower(email)"), unique=True),
        Index("uq_users_username_lower", text("lower(username)"), unique=True),
        # Trigram indexes back the substring search (GET /search, GET /users?q=).
        Index(
            "ix_users_username_trgm",
            "username",
            postgresql_using="gin",
            postgresql_ops={"username": "gin_trgm_ops"},
        ),
        Index(
            "ix_users_full_name_trgm",
            "full_name",
            postgresql_using="gin",
            postgresql_ops={"full_name": "gin_trgm_ops"},
        ),
    )

    id: Mapped[UUIDPk]
    email: Mapped[str] = mapped_column(String(254))
    username: Mapped[str] = mapped_column(String(30))
    # NULL for sample teammates: an account without a hash can never log in.
    password_hash: Mapped[str | None] = mapped_column(String(255))
    full_name: Mapped[str | None] = mapped_column(String(120))
    avatar_file: Mapped[str | None] = mapped_column(String(100))
    phone: Mapped[str | None] = mapped_column(EncryptedText)
    bio: Mapped[str | None] = mapped_column(EncryptedText)
    role: Mapped[str] = mapped_column(String(10), default=Role.MEMBER.value)
    language: Mapped[str] = mapped_column(String(2), default=Language.EN.value)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    # Throw-away sandbox account created by POST /auth/demo.
    is_demo: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    # Fake teammate shared by all demo sandboxes.
    is_sample: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    created_at: Mapped[CreatedAt]
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    @property
    def avatar_url(self) -> str | None:
        """Absolute public URL of the avatar; the random file name is the capability."""
        if not self.avatar_file:
            return None
        return f"{settings.public_origin}{API_PREFIX}/media/avatars/{self.avatar_file}"

    @property
    def is_admin(self) -> bool:
        return self.role == Role.ADMIN.value

    @property
    def display_name(self) -> str:
        return self.full_name or self.username


class Session(Base):
    """One logged-in browser/device. Access tokens carry its id (``sid``) and die with it."""

    __tablename__ = "sessions"

    id: Mapped[UUIDPk]
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    user_agent: Mapped[str | None] = mapped_column(String(300))
    ip: Mapped[str | None] = mapped_column(String(45))
    created_at: Mapped[CreatedAt]
    last_used_at: Mapped[CreatedAt]
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    user: Mapped[User] = relationship(lazy="joined")


class RefreshToken(Base):
    """A refresh token (hash only). ``used_at`` marks it as rotated; reuse revokes the session."""

    __tablename__ = "refresh_tokens"

    id: Mapped[UUIDPk]
    session_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("sessions.id", ondelete="CASCADE"), index=True
    )
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    created_at: Mapped[CreatedAt]
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class PasswordResetToken(Base):
    """Single-use, one-hour password reset token.

    The hash is what gets looked up. An encrypted copy is kept so an administrator can hand the
    link over when no SMTP server is configured (GET /admin/password-resets).
    """

    __tablename__ = "password_reset_tokens"

    id: Mapped[UUIDPk]
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    token: Mapped[str] = mapped_column(EncryptedText)
    created_at: Mapped[CreatedAt]
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    user: Mapped[User] = relationship(lazy="joined")

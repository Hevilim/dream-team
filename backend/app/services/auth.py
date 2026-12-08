"""Accounts, sessions and tokens (FR-01..03, FR-36)."""

import uuid
from datetime import timedelta

from sqlalchemy import func, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.errors import AppError, conflict
from app.core.request_context import get_request_context
from app.core.security import create_access_token, generate_token, hash_password, hash_token
from app.models import RefreshToken, Session, User
from app.models.base import utcnow
from app.models.enums import LogResult
from app.schemas.auth import AuthResponse
from app.schemas.users import UserOut
from app.services import activity, users
from app.services.bot import BOT_USERNAME
from app.services.outbox import commit, get_outbox


def invalid_refresh_token() -> AppError:
    return AppError(401, "not_authenticated", "Refresh token is invalid or has expired")


async def find_user_by_identifier(db: AsyncSession, identifier: str) -> User | None:
    """Look a user up by e-mail or username, case-insensitively."""
    value = identifier.strip().lower()
    return await db.scalar(
        select(User).where(or_(func.lower(User.email) == value, func.lower(User.username) == value))
    )


async def ensure_unique_identity(
    db: AsyncSession,
    *,
    email: str | None = None,
    username: str | None = None,
    exclude_user_id: uuid.UUID | None = None,
) -> None:
    """Raise 409 ``email_taken`` / ``username_taken`` if another account already uses them."""
    checks = []
    if email is not None:
        checks.append(("email", "email_taken", "Email is already registered", User.email, email))
    if username is not None:
        checks.append(
            ("username", "username_taken", "Username is already taken", User.username, username)
        )
    if username is not None and username.lower() == BOT_USERNAME:
        raise AppError(
            409,
            "username_taken",
            "Username is already taken",
            fields={"username": "username_taken"},
        )
    for field, code, message, column, value in checks:
        query = select(User.id).where(func.lower(column) == value.lower())
        if exclude_user_id is not None:
            query = query.where(User.id != exclude_user_id)
        if await db.scalar(query) is not None:
            raise AppError(409, code, message, fields={field: code})


async def create_user(
    db: AsyncSession,
    *,
    email: str,
    username: str,
    password: str,
    full_name: str | None = None,
    language: str = "en",
    role: str = "member",
) -> User:
    await ensure_unique_identity(db, email=email, username=username)
    user = User(
        email=email.lower(),
        username=username,
        password_hash=await hash_password(password),
        full_name=full_name,
        language=language,
        role=role,
    )
    db.add(user)
    try:
        await db.flush()
    except IntegrityError as exc:  # lost a race against a concurrent registration
        await db.rollback()
        raise conflict("conflict", "This e-mail or username was just taken") from exc
    return user


async def _issue_refresh_token(db: AsyncSession, session: Session) -> str:
    token = generate_token()
    db.add(RefreshToken(session_id=session.id, token_hash=hash_token(token)))
    return token


def _auth_response(user: User, session: Session, refresh_token: str) -> AuthResponse:
    return AuthResponse(
        user=UserOut.model_validate(user),
        access_token=create_access_token(user.id, session.id, user.role),
        refresh_token=refresh_token,
        expires_in=settings.access_token_minutes * 60,
    )


async def start_session(db: AsyncSession, user: User) -> AuthResponse:
    """Open a new session for the user and return its token pair (caller commits)."""
    context = get_request_context()
    now = utcnow()
    session = Session(
        id=uuid.uuid4(),
        user_id=user.id,
        user_agent=context.user_agent,
        ip=context.ip,
        created_at=now,
        last_used_at=now,
        expires_at=now + timedelta(days=settings.refresh_token_days),
    )
    db.add(session)
    user.last_login_at = now
    await db.flush()
    refresh_token = await _issue_refresh_token(db, session)
    await users.attach_onboarding(db, [user])
    return _auth_response(user, session, refresh_token)


async def refresh_session(db: AsyncSession, raw_token: str) -> AuthResponse:
    """Rotate a refresh token.

    Each token is single-use. Presenting one that was already rotated means it was copied, so the
    whole session is revoked. The only exception is a short grace window that tolerates two
    browser tabs refreshing at the same moment.
    """
    token = await db.scalar(
        select(RefreshToken)
        .where(RefreshToken.token_hash == hash_token(raw_token))
        .with_for_update()
    )
    if token is None:
        raise invalid_refresh_token()
    session = await db.get(Session, token.session_id)
    now = utcnow()
    if session is None or session.revoked_at is not None or session.expires_at <= now:
        raise invalid_refresh_token()
    user = session.user

    if token.used_at is not None:
        grace = timedelta(seconds=settings.refresh_reuse_grace_seconds)
        if now - token.used_at > grace:
            await revoke_session(db, session)
            await commit(db)
            await activity.write(
                "auth.session_revoked",
                "Session revoked: a rotated refresh token was presented again",
                user=user,
                entity_type="session",
                entity_id=session.id,
                result=LogResult.FAILURE,
            )
            raise invalid_refresh_token()
    else:
        token.used_at = now

    if not user.is_active:
        raise AppError(403, "account_disabled", "This account has been deactivated")

    session.last_used_at = now
    session.expires_at = now + timedelta(days=settings.refresh_token_days)
    refresh_token = await _issue_refresh_token(db, session)
    await commit(db)
    await users.attach_onboarding(db, [user])
    return _auth_response(user, session, refresh_token)


async def revoke_session(db: AsyncSession, session: Session) -> None:
    if session.revoked_at is None:
        session.revoked_at = utcnow()
    get_outbox(db).closed_sessions.append(session.id)


async def revoke_user_sessions(
    db: AsyncSession, user_id: uuid.UUID, *, except_session_id: uuid.UUID | None = None
) -> None:
    """Revoke all live sessions of a user (optionally keeping the current one)."""
    query = select(Session.id).where(Session.user_id == user_id, Session.revoked_at.is_(None))
    if except_session_id is not None:
        query = query.where(Session.id != except_session_id)
    session_ids = list(await db.scalars(query))
    if not session_ids:
        return
    await db.execute(update(Session).where(Session.id.in_(session_ids)).values(revoked_at=utcnow()))
    get_outbox(db).closed_sessions.extend(session_ids)

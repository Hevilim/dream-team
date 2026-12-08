"""Registration, login, token refresh, demo sandbox, password reset and session management."""

import asyncio
import uuid
from datetime import timedelta

from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy import delete, select

from app.api.deps import DB, CurrentSession
from app.api.responses import CONFLICT, NOT_FOUND, RATE_LIMITED, UNAUTHORIZED, VALIDATION
from app.core.config import settings
from app.core.errors import AppError, not_found
from app.core.rate_limit import limiter, rate_limit
from app.core.request_context import client_ip
from app.core.security import (
    create_two_factor_challenge,
    generate_token,
    hash_password,
    hash_token,
    verify_password,
)
from app.models import PasswordResetToken, RefreshToken, Session
from app.models.base import utcnow
from app.models.enums import LogResult
from app.schemas.auth import (
    AuthResponse,
    DemoIn,
    ForgotPasswordIn,
    LoginIn,
    RefreshIn,
    RegisterIn,
    ResetPasswordIn,
    SessionOut,
    TwoFactorChallenge,
)
from app.services import activity, auth, demo, mailer
from app.services.outbox import commit

router = APIRouter(prefix="/auth", tags=["Auth"])

# Keeps references to fire-and-forget tasks so they are not garbage-collected mid-flight.
_background_tasks: set[asyncio.Task] = set()


def _spawn(coroutine) -> None:
    task = asyncio.create_task(coroutine)
    _background_tasks.add(task)
    task.add_done_callback(_background_tasks.discard)


@router.post(
    "/register",
    response_model=AuthResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create an account",
    responses={**CONFLICT, **VALIDATION, **RATE_LIMITED},
    dependencies=[Depends(rate_limit("register", "register_rate_limit_per_hour"))],
)
async def register(payload: RegisterIn, db: DB) -> AuthResponse:
    user = await auth.create_user(
        db,
        email=payload.email,
        username=payload.username,
        password=payload.password,
        full_name=payload.full_name,
        language=payload.language,
    )
    response = await auth.start_session(db, user)
    activity.log(
        db,
        "auth.register",
        f"Account '{user.username}' registered",
        user=user,
        entity_type="user",
        entity_id=user.id,
    )
    await commit(db)
    return response


@router.post(
    "/login",
    response_model=AuthResponse | TwoFactorChallenge,
    summary="Log in with e-mail or username",
    description="An account with two-factor authentication gets `{ two_factor_required: true, "
    "challenge_token }` instead of tokens; finish the login with `POST /auth/2fa/verify`.",
    responses={
        **UNAUTHORIZED,
        **VALIDATION,
        **RATE_LIMITED,
        403: {"description": "The account is deactivated (`account_disabled`)"},
    },
)
async def login(payload: LoginIn, request: Request, db: DB) -> AuthResponse | TwoFactorChallenge:
    throttle_key = f"login:{payload.identifier.lower()}:{client_ip(request)}"
    window = settings.login_failure_window_minutes * 60
    if (
        settings.rate_limit_enabled
        and limiter.count(throttle_key, window) >= settings.login_max_failures
    ):
        raise AppError(
            429,
            "too_many_attempts",
            "Too many failed login attempts. Try again in a few minutes.",
            headers={"Retry-After": str(window)},
        )

    user = await auth.find_user_by_identifier(db, payload.identifier)
    password_ok = await verify_password(user.password_hash if user else None, payload.password)
    if user is None or not password_ok:
        limiter.hit(throttle_key)
        await activity.write(
            "auth.login_failed",
            f"Failed login attempt for '{payload.identifier}'",
            user_id=user.id if user else None,
            username=payload.identifier,
            result=LogResult.FAILURE,
        )
        raise AppError(401, "invalid_credentials", "Incorrect e-mail/username or password")
    if not user.is_active:
        await activity.write(
            "auth.login_failed",
            f"Login rejected: account '{user.username}' is deactivated",
            user=user,
            result=LogResult.FAILURE,
        )
        raise AppError(403, "account_disabled", "This account has been deactivated")

    limiter.reset(throttle_key)
    if user.totp_enabled:
        # No session yet: the login is completed (and logged) by POST /auth/2fa/verify.
        return TwoFactorChallenge(challenge_token=create_two_factor_challenge(user.id))
    response = await auth.start_session(db, user)
    activity.log(db, "auth.login", "Successful login", user=user)
    await commit(db)
    return response


@router.post(
    "/refresh",
    response_model=AuthResponse,
    summary="Exchange a refresh token for a new token pair",
    description="The refresh token is rotated on every call. Re-using an already rotated token "
    "revokes the whole session.",
    responses={**UNAUTHORIZED, **VALIDATION},
)
async def refresh(payload: RefreshIn, db: DB) -> AuthResponse:
    return await auth.refresh_session(db, payload.refresh_token)


@router.post(
    "/logout",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Log out (revoke the session of this refresh token)",
    responses=VALIDATION,
)
async def logout(payload: RefreshIn, db: DB) -> Response:
    token = await db.scalar(
        select(RefreshToken).where(RefreshToken.token_hash == hash_token(payload.refresh_token))
    )
    session = await db.get(Session, token.session_id) if token else None
    if session is not None and session.revoked_at is None:
        await auth.revoke_session(db, session)
        activity.log(db, "auth.logout", "Logged out", user=session.user)
        await commit(db)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/demo",
    response_model=AuthResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create a throw-away demo sandbox account",
    description="Creates a guest account with a pre-filled sample workspace in the requested "
    "language. Demo accounts and their data are purged after 48 hours.",
    responses={**VALIDATION, **RATE_LIMITED},
    dependencies=[Depends(rate_limit("demo", "demo_rate_limit_per_hour"))],
)
async def start_demo(db: DB, payload: DemoIn | None = None) -> AuthResponse:
    language = payload.language if payload else "en"
    user = await demo.create_sandbox(db, language)
    response = await auth.start_session(db, user)
    activity.log(
        db,
        "auth.register",
        f"Demo sandbox '{user.username}' created",
        user=user,
        entity_type="user",
        entity_id=user.id,
    )
    await commit(db)
    return response


@router.post(
    "/forgot-password",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Request a password reset link",
    description="Always answers 204, whether or not the e-mail is registered.",
    responses={**VALIDATION, **RATE_LIMITED},
    dependencies=[Depends(rate_limit("forgot", "forgot_rate_limit_per_hour"))],
)
async def forgot_password(payload: ForgotPasswordIn, db: DB) -> Response:
    user = await auth.find_user_by_identifier(db, payload.email)
    if (
        user
        and user.is_active
        and user.password_hash
        and not user.is_demo
        and user.email == payload.email
    ):
        # A new request supersedes any earlier unused link.
        await db.execute(
            delete(PasswordResetToken).where(
                PasswordResetToken.user_id == user.id, PasswordResetToken.used_at.is_(None)
            )
        )
        token = generate_token()
        db.add(
            PasswordResetToken(
                user_id=user.id,
                token_hash=hash_token(token),
                token=token,
                expires_at=utcnow() + timedelta(minutes=settings.password_reset_minutes),
            )
        )
        activity.log(db, "auth.password_reset_requested", "Password reset requested", user=user)
        await commit(db)
        _spawn(mailer.send_password_reset(user.email, token, user.language))
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/reset-password",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Set a new password with a reset token",
    responses={
        400: {"description": "The token is invalid, used or expired (`invalid_token`)"},
        **VALIDATION,
    },
)
async def reset_password(payload: ResetPasswordIn, db: DB) -> Response:
    reset = await db.scalar(
        select(PasswordResetToken)
        .where(PasswordResetToken.token_hash == hash_token(payload.token))
        .with_for_update(of=PasswordResetToken)
    )
    now = utcnow()
    if (
        reset is None
        or reset.used_at is not None
        or reset.expires_at <= now
        or not reset.user.is_active
    ):
        raise AppError(400, "invalid_token", "The reset link is invalid or has expired")

    user = reset.user
    user.password_hash = await hash_password(payload.new_password)
    reset.used_at = now
    await auth.revoke_user_sessions(db, user.id)
    activity.log(db, "auth.password_reset", "Password was reset with a reset link", user=user)
    await commit(db)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get(
    "/sessions",
    response_model=list[SessionOut],
    summary="List my active sessions",
    responses=UNAUTHORIZED,
)
async def list_sessions(current: CurrentSession, db: DB) -> list[SessionOut]:
    sessions = await db.scalars(
        select(Session)
        .where(
            Session.user_id == current.user_id,
            Session.revoked_at.is_(None),
            Session.expires_at > utcnow(),
        )
        .order_by(Session.last_used_at.desc())
    )
    return [
        SessionOut(
            id=s.id,
            user_agent=s.user_agent,
            ip=s.ip,
            created_at=s.created_at,
            last_used_at=s.last_used_at,
            current=s.id == current.id,
        )
        for s in sessions.unique()
    ]


@router.delete(
    "/sessions/{session_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Revoke one of my sessions",
    responses={**UNAUTHORIZED, **NOT_FOUND},
)
async def revoke_session(session_id: uuid.UUID, current: CurrentSession, db: DB) -> Response:
    session = await db.get(Session, session_id)
    if session is None or session.user_id != current.user_id or session.revoked_at is not None:
        raise not_found("Session not found")
    await auth.revoke_session(db, session)
    activity.log(
        db,
        "auth.session_revoked",
        "Session revoked by its owner",
        user=current.user,
        entity_type="session",
        entity_id=session.id,
    )
    await commit(db)
    return Response(status_code=status.HTTP_204_NO_CONTENT)

"""Two-factor authentication with TOTP (contract v2, E1).

The shared secret lives in an encrypted column, recovery codes only as SHA-256 hashes. A TOTP
code is accepted within one time step of the server clock and never twice: the last accepted
step is remembered per user, so a code that was observed cannot be replayed.
"""

import hmac
import secrets
import time
import uuid

import pyotp
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.errors import AppError
from app.core.rate_limit import limiter
from app.core.security import hash_token
from app.models import User
from app.models.enums import LogResult
from app.services import activity

ISSUER = "DreamTeam"
STEP_SECONDS = 30
# Accept the previous and the next step as well (clock drift between phone and server).
STEP_TOLERANCE = 1
RECOVERY_CODE_COUNT = 10
_RECOVERY_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"  # no look-alikes (0/o, 1/l/i)


def _now() -> float:
    return time.time()


def generate_secret() -> str:
    return pyotp.random_base32()


def provisioning_uri(secret: str, email: str) -> str:
    """``otpauth://`` URL that authenticator apps read from a QR code."""
    return pyotp.TOTP(secret).provisioning_uri(name=email, issuer_name=ISSUER)


def _normalize(code: str) -> str:
    return "".join(code.split()).lower()


def generate_recovery_codes() -> list[str]:
    """Ten single-use codes of the form ``abcde-fghjk`` (about 50 bits each)."""

    def part() -> str:
        return "".join(secrets.choice(_RECOVERY_ALPHABET) for _ in range(5))

    return [f"{part()}-{part()}" for _ in range(RECOVERY_CODE_COUNT)]


def hash_recovery_code(code: str) -> str:
    return hash_token(_normalize(code))


def check_totp(user: User, code: str) -> bool:
    """Verify a TOTP code against the user's secret and burn its time step."""
    code = _normalize(code)
    if not user.totp_secret or len(code) != 6 or not code.isdigit():
        return False
    totp = pyotp.TOTP(user.totp_secret)
    current = int(_now()) // STEP_SECONDS
    matched: int | None = None
    # No early exit: every candidate step is compared, in constant time.
    for step in range(current - STEP_TOLERANCE, current + STEP_TOLERANCE + 1):
        if hmac.compare_digest(totp.at(step * STEP_SECONDS), code) and matched is None:
            matched = step
    if matched is None:
        return False
    if user.totp_last_step is not None and matched <= user.totp_last_step:
        return False  # this code (or a newer one) was already used
    user.totp_last_step = matched
    return True


def consume_recovery_code(user: User, code: str) -> bool:
    """Accept a recovery code once: its hash is removed from the stored list."""
    stored = list(user.totp_recovery_codes or [])
    candidate = hash_recovery_code(code)
    found = None
    for item in stored:
        if hmac.compare_digest(str(item), candidate):
            found = item
    if found is None:
        return False
    stored.remove(found)
    user.totp_recovery_codes = stored  # a new list, so the JSONB column is written
    return True


def check_second_factor(user: User, code: str) -> bool:
    """A current TOTP code or an unused recovery code."""
    return check_totp(user, code) or consume_recovery_code(user, code)


async def lock_user(db: AsyncSession, user_id: uuid.UUID) -> User | None:
    """Load the account with a row lock, so two requests cannot spend the same code.

    ``FOR NO KEY UPDATE``: audit records (which reference the user) can still be written.
    """
    return await db.scalar(
        select(User)
        .where(User.id == user_id)
        .with_for_update(key_share=True)
        .execution_options(populate_existing=True)
    )


# --- Throttling of wrong codes (per account, same limits as the login throttle) -----------------


def _throttle_key(user_id: uuid.UUID) -> str:
    return f"2fa:{user_id}"


def ensure_not_throttled(user_id: uuid.UUID) -> None:
    window = settings.login_failure_window_minutes * 60
    if (
        settings.rate_limit_enabled
        and limiter.count(_throttle_key(user_id), window) >= settings.login_max_failures
    ):
        raise AppError(
            429,
            "too_many_attempts",
            "Too many wrong verification codes. Try again in a few minutes.",
            headers={"Retry-After": str(window)},
        )


async def record_failure(user: User, description: str) -> None:
    limiter.hit(_throttle_key(user.id))
    await activity.write("auth.2fa_failed", description, user=user, result=LogResult.FAILURE)


def clear_failures(user_id: uuid.UUID) -> None:
    limiter.reset(_throttle_key(user_id))


def clear(user: User) -> None:
    """Switch two-factor authentication off and forget every secret."""
    user.totp_enabled = False
    user.totp_secret = None
    user.totp_recovery_codes = None
    user.totp_last_step = None

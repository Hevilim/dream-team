"""Password hashing (Argon2id), JWT access tokens and opaque random tokens."""

import asyncio
import hashlib
import secrets
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError
from argon2.low_level import Type

from app.core.config import settings

JWT_ALGORITHM = "HS256"

_hasher = PasswordHasher(
    time_cost=settings.argon2_time_cost,
    memory_cost=settings.argon2_memory_kib,
    parallelism=settings.argon2_parallelism,
    type=Type.ID,
)
# Verified against when the account does not exist, so both paths cost the same time.
_DUMMY_HASH = _hasher.hash(secrets.token_urlsafe(16))


def _verify(password_hash: str, password: str) -> bool:
    try:
        return _hasher.verify(password_hash, password)
    except (VerificationError, InvalidHashError):
        return False


async def hash_password(password: str) -> str:
    """Hash a password with Argon2id (salted). Runs in a worker thread: it is CPU-bound."""
    return await asyncio.to_thread(_hasher.hash, password)


async def verify_password(password_hash: str | None, password: str) -> bool:
    """Constant-time verification; a missing hash still burns the same CPU time."""
    ok = await asyncio.to_thread(_verify, password_hash or _DUMMY_HASH, password)
    return ok and password_hash is not None


def needs_rehash(password_hash: str) -> bool:
    return _hasher.check_needs_rehash(password_hash)


@dataclass(frozen=True, slots=True)
class AccessTokenClaims:
    user_id: uuid.UUID
    session_id: uuid.UUID
    role: str
    expires_at: datetime


class TokenExpiredError(Exception):
    pass


class TokenInvalidError(Exception):
    pass


# Purpose claim of the short-lived token handed out between the password and the second factor.
TWO_FACTOR_PURPOSE = "2fa_challenge"
TWO_FACTOR_CHALLENGE_MINUTES = 5


def create_access_token(user_id: uuid.UUID, session_id: uuid.UUID, role: str) -> str:
    now = datetime.now(UTC)
    payload = {
        "sub": str(user_id),
        "sid": str(session_id),
        "role": role,
        "iat": now,
        "exp": now + timedelta(minutes=settings.access_token_minutes),
    }
    return jwt.encode(payload, settings.jwt_secret, algorithm=JWT_ALGORITHM)


def decode_access_token(token: str) -> AccessTokenClaims:
    try:
        payload = jwt.decode(
            token,
            settings.jwt_secret,
            algorithms=[JWT_ALGORITHM],
            options={"require": ["sub", "sid", "exp"]},
        )
        if payload.get("purpose") is not None:
            # Tokens issued for another purpose (2FA challenge) are never access tokens.
            raise TokenInvalidError
        return AccessTokenClaims(
            user_id=uuid.UUID(payload["sub"]),
            session_id=uuid.UUID(payload["sid"]),
            role=str(payload.get("role", "member")),
            expires_at=datetime.fromtimestamp(payload["exp"], UTC),
        )
    except jwt.ExpiredSignatureError as exc:
        raise TokenExpiredError from exc
    except (jwt.PyJWTError, ValueError, KeyError) as exc:
        raise TokenInvalidError from exc


def create_two_factor_challenge(user_id: uuid.UUID) -> str:
    """Signed proof that the password was correct; only ``POST /auth/2fa/verify`` accepts it.

    It carries no session id and a distinct ``purpose`` claim, so it can never pass as an access
    token (and an access token, which has no purpose claim, can never pass as a challenge).
    """
    now = datetime.now(UTC)
    payload = {
        "sub": str(user_id),
        "purpose": TWO_FACTOR_PURPOSE,
        "iat": now,
        "exp": now + timedelta(minutes=TWO_FACTOR_CHALLENGE_MINUTES),
    }
    return jwt.encode(payload, settings.jwt_secret, algorithm=JWT_ALGORITHM)


def decode_two_factor_challenge(token: str) -> uuid.UUID:
    """Return the user id of a valid challenge token."""
    try:
        payload = jwt.decode(
            token,
            settings.jwt_secret,
            algorithms=[JWT_ALGORITHM],
            options={"require": ["sub", "purpose", "exp"]},
        )
        if payload["purpose"] != TWO_FACTOR_PURPOSE or "sid" in payload:
            raise TokenInvalidError
        return uuid.UUID(payload["sub"])
    except jwt.ExpiredSignatureError as exc:
        raise TokenExpiredError from exc
    except (jwt.PyJWTError, ValueError, KeyError) as exc:
        raise TokenInvalidError from exc


def generate_token() -> str:
    """256 bits of randomness, URL-safe. Used for refresh and password-reset tokens."""
    return secrets.token_urlsafe(32)


def hash_token(token: str) -> str:
    """SHA-256 of an opaque token. Only hashes are stored, so a DB leak reveals no usable token."""
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def generate_temporary_password() -> str:
    """Readable temporary password that satisfies the password policy."""
    alphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ"
    letters = "".join(secrets.choice(alphabet) for _ in range(8))
    digits = "".join(secrets.choice("23456789") for _ in range(4))
    return f"{letters}-{digits}"

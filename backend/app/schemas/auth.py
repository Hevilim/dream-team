"""Authentication schemas."""

import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import Field, StringConstraints

from app.models.enums import Language
from app.schemas.common import (
    ApiModel,
    Email,
    LanguageLiteral,
    OptionalText,
    Password,
    RequestModel,
    Username,
)
from app.schemas.users import UserOut

RawSecret = Annotated[str, StringConstraints(strip_whitespace=False, min_length=1, max_length=512)]


class RegisterIn(RequestModel):
    email: Email
    username: Username
    password: Password
    full_name: OptionalText = Field(default=None, max_length=120)
    language: LanguageLiteral = Language.EN


class LoginIn(RequestModel):
    identifier: Annotated[str, StringConstraints(min_length=1, max_length=254)] = Field(
        description="E-mail or username"
    )
    password: RawSecret


class RefreshIn(RequestModel):
    refresh_token: RawSecret


class DemoIn(RequestModel):
    language: LanguageLiteral = Language.EN


class ForgotPasswordIn(RequestModel):
    email: Email


class ResetPasswordIn(RequestModel):
    token: RawSecret
    new_password: Password


class AuthResponse(ApiModel):
    user: UserOut
    access_token: str
    refresh_token: str
    expires_in: int = Field(description="Access token lifetime in seconds")


class TwoFactorChallenge(ApiModel):
    """Answer of ``POST /auth/login`` for an account with two-factor authentication."""

    two_factor_required: Literal[True] = True
    challenge_token: str = Field(description="Valid for 5 minutes; pass it to /auth/2fa/verify")


# A TOTP code ("123456", "123 456") or a recovery code ("abcde-fghjk").
SecondFactorCode = Annotated[str, StringConstraints(min_length=6, max_length=32)]


class TwoFactorSetupOut(ApiModel):
    secret: str = Field(description="Base32 secret for manual entry")
    otpauth_url: str = Field(description="otpauth:// URL to show as a QR code")


class TwoFactorEnableIn(RequestModel):
    code: SecondFactorCode


class RecoveryCodesOut(ApiModel):
    recovery_codes: list[str] = Field(description="Shown once; each code works a single time")


class TwoFactorDisableIn(RequestModel):
    password: RawSecret
    code: SecondFactorCode


class TwoFactorVerifyIn(RequestModel):
    challenge_token: Annotated[str, StringConstraints(min_length=1, max_length=2048)]
    code: SecondFactorCode


class SessionOut(ApiModel):
    id: uuid.UUID
    user_agent: str | None
    ip: str | None
    created_at: datetime
    last_used_at: datetime
    current: bool

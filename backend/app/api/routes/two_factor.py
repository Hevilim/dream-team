"""Two-factor authentication with TOTP (v2, E1)."""

from fastapi import APIRouter, Response, status

from app.api.deps import DB, CurrentUser, demo_restricted, not_authenticated
from app.api.responses import AUTHENTICATED, CONFLICT, FORBIDDEN, RATE_LIMITED, VALIDATION
from app.core.errors import AppError, conflict, invalid_field
from app.core.security import (
    TokenExpiredError,
    TokenInvalidError,
    decode_two_factor_challenge,
    verify_password,
)
from app.schemas.auth import (
    AuthResponse,
    RecoveryCodesOut,
    TwoFactorDisableIn,
    TwoFactorEnableIn,
    TwoFactorSetupOut,
    TwoFactorVerifyIn,
)
from app.services import activity, auth, two_factor
from app.services.outbox import commit

router = APIRouter(prefix="/auth/2fa", tags=["Auth"])


@router.post(
    "/setup",
    response_model=TwoFactorSetupOut,
    summary="Start setting up two-factor authentication",
    description="Returns a new secret for the authenticator app. Nothing changes for the login "
    "until the secret is confirmed with `POST /auth/2fa/enable`; calling this again replaces "
    "the pending secret.",
    responses={**AUTHENTICATED, **FORBIDDEN, **CONFLICT},
)
async def setup(current: CurrentUser, db: DB) -> TwoFactorSetupOut:
    if current.is_demo:
        raise demo_restricted("Demo accounts cannot use two-factor authentication")
    user = await two_factor.lock_user(db, current.id)
    if user.totp_enabled:
        raise conflict(message="Two-factor authentication is already enabled")
    secret = two_factor.generate_secret()
    user.totp_secret = secret
    user.totp_last_step = None
    await commit(db)
    return TwoFactorSetupOut(
        secret=secret, otpauth_url=two_factor.provisioning_uri(secret, user.email)
    )


@router.post(
    "/enable",
    response_model=RecoveryCodesOut,
    summary="Confirm the setup with a code and switch two-factor authentication on",
    description="Returns ten recovery codes. They are shown only this once.",
    responses={**AUTHENTICATED, **FORBIDDEN, **CONFLICT},
)
async def enable(payload: TwoFactorEnableIn, current: CurrentUser, db: DB) -> RecoveryCodesOut:
    if current.is_demo:
        raise demo_restricted("Demo accounts cannot use two-factor authentication")
    user = await two_factor.lock_user(db, current.id)
    if user.totp_enabled:
        raise conflict(message="Two-factor authentication is already enabled")
    if not user.totp_secret:
        raise conflict(message="Start the setup first")
    if not two_factor.check_totp(user, payload.code):
        raise invalid_field("code", "invalid_value", "The code is incorrect")
    codes = two_factor.generate_recovery_codes()
    user.totp_recovery_codes = [two_factor.hash_recovery_code(code) for code in codes]
    user.totp_enabled = True
    two_factor.clear_failures(user.id)
    activity.log(db, "auth.2fa_enabled", "Two-factor authentication enabled", user=user)
    await commit(db)
    return RecoveryCodesOut(recovery_codes=codes)


@router.post(
    "/disable",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Switch two-factor authentication off",
    description="Requires the password and a current code from the app or a recovery code.",
    responses={**AUTHENTICATED, **CONFLICT, **RATE_LIMITED},
)
async def disable(payload: TwoFactorDisableIn, current: CurrentUser, db: DB) -> Response:
    user = await two_factor.lock_user(db, current.id)
    if not user.totp_enabled:
        raise conflict(message="Two-factor authentication is not enabled")
    two_factor.ensure_not_throttled(user.id)
    if not await verify_password(user.password_hash, payload.password):
        await two_factor.record_failure(user, "Wrong password while disabling 2FA")
        raise invalid_field("password", "invalid_value", "The password is incorrect")
    if not two_factor.check_second_factor(user, payload.code):
        await two_factor.record_failure(user, "Wrong code while disabling 2FA")
        raise invalid_field("code", "invalid_value", "The code is incorrect")
    two_factor.clear(user)
    two_factor.clear_failures(user.id)
    activity.log(db, "auth.2fa_disabled", "Two-factor authentication disabled", user=user)
    await commit(db)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/verify",
    response_model=AuthResponse,
    summary="Finish a login with the second factor",
    description="Takes the `challenge_token` from `POST /auth/login` and a code from the "
    "authenticator app or an unused recovery code.",
    responses={
        401: {
            "description": "The challenge is invalid or expired (`not_authenticated`) or the "
            "code is wrong (`invalid_credentials`)"
        },
        403: {"description": "The account is deactivated (`account_disabled`)"},
        **VALIDATION,
        **RATE_LIMITED,
    },
)
async def verify(payload: TwoFactorVerifyIn, db: DB) -> AuthResponse:
    try:
        user_id = decode_two_factor_challenge(payload.challenge_token)
    except (TokenExpiredError, TokenInvalidError) as exc:
        raise not_authenticated("The login challenge is invalid or has expired") from exc
    user = await two_factor.lock_user(db, user_id)
    if user is None or not user.totp_enabled:
        raise not_authenticated("The login challenge is invalid or has expired")
    if not user.is_active:
        raise AppError(403, "account_disabled", "This account has been deactivated")
    two_factor.ensure_not_throttled(user.id)
    if not two_factor.check_second_factor(user, payload.code):
        await two_factor.record_failure(user, "Wrong two-factor code at login")
        raise AppError(401, "invalid_credentials", "The verification code is incorrect")

    two_factor.clear_failures(user.id)
    response = await auth.start_session(db, user)
    activity.log(db, "auth.login", "Successful login", user=user)
    await commit(db)
    return response

"""Two-factor authentication: setup, login challenge, replay protection, recovery, throttling."""

import hashlib
import re
from datetime import UTC, datetime, timedelta
from urllib.parse import parse_qs, unquote, urlparse

import jwt
import pyotp
import pytest

from app.core.config import settings
from app.core.security import (
    TokenInvalidError,
    create_two_factor_challenge,
    decode_access_token,
    decode_two_factor_challenge,
)
from app.services import two_factor
from tests.utils import (
    API,
    PASSWORD,
    Account,
    demo,
    error_code,
    execute,
    login,
    logs_for,
    make_admin,
    register,
)

STEP = 30


class Clock:
    """The server's idea of "now" for TOTP, moved by the tests instead of waiting."""

    def __init__(self) -> None:
        self.now = 1_800_000_010.0  # ten seconds into a time step

    def advance(self, steps: int = 1) -> None:
        self.now += steps * STEP

    def code(self, secret: str, steps_ago: int = 0) -> str:
        return pyotp.TOTP(secret).at(int(self.now) - steps_ago * STEP)


@pytest.fixture(autouse=True)
def clock(monkeypatch) -> Clock:
    fake = Clock()
    monkeypatch.setattr(two_factor, "_now", lambda: fake.now)
    return fake


async def setup(client, account: Account) -> str:
    response = await client.post(f"{API}/auth/2fa/setup", headers=account.headers)
    assert response.status_code == 200, response.text
    return response.json()["secret"]


async def enable(client, account: Account, clock: Clock) -> tuple[str, list[str]]:
    """Switch 2FA on; the clock is moved on so the confirmation code is not the current one."""
    secret = await setup(client, account)
    response = await client.post(
        f"{API}/auth/2fa/enable", json={"code": clock.code(secret)}, headers=account.headers
    )
    assert response.status_code == 200, response.text
    clock.advance()
    return secret, response.json()["recovery_codes"]


async def challenge(client, account: Account) -> str:
    response = await client.post(
        f"{API}/auth/login", json={"identifier": account.user["username"], "password": PASSWORD}
    )
    assert response.status_code == 200, response.text
    assert response.json()["two_factor_required"] is True
    return response.json()["challenge_token"]


async def verify(client, token: str, code: str):
    return await client.post(
        f"{API}/auth/2fa/verify", json={"challenge_token": token, "code": code}
    )


async def stored(account: Account):
    rows = await execute(
        "SELECT totp_secret, totp_enabled, totp_recovery_codes, totp_last_step "
        "FROM users WHERE id = :id",
        id=account.id,
    )
    return rows[0]


# --- Setup and enabling -------------------------------------------------------------------------


async def test_setup_returns_secret_and_otpauth_url_but_does_not_enable(client):
    account = await register(client)
    response = await client.post(f"{API}/auth/2fa/setup", headers=account.headers)
    assert response.status_code == 200
    body = response.json()
    assert set(body) == {"secret", "otpauth_url"}
    assert re.fullmatch(r"[A-Z2-7]{32}", body["secret"])

    url = urlparse(body["otpauth_url"])
    assert (url.scheme, url.netloc) == ("otpauth", "totp")
    assert unquote(url.path) == f"/DreamTeam:{account.user['email']}"
    query = parse_qs(url.query)
    assert query["secret"] == [body["secret"]] and query["issuer"] == ["DreamTeam"]

    me = (await client.get(f"{API}/users/me", headers=account.headers)).json()
    assert me["two_factor_enabled"] is False
    # A pending secret changes nothing about the login.
    assert (await login(client, account.user["username"])).access_token


async def test_setup_again_replaces_the_pending_secret(client, clock):
    account = await register(client)
    first = await setup(client, account)
    second = await setup(client, account)
    assert first != second
    old = await client.post(
        f"{API}/auth/2fa/enable", json={"code": clock.code(first)}, headers=account.headers
    )
    assert old.status_code == 422
    new = await client.post(
        f"{API}/auth/2fa/enable", json={"code": clock.code(second)}, headers=account.headers
    )
    assert new.status_code == 200


async def test_enable_rejects_a_wrong_code_and_needs_a_setup(client, clock):
    account = await register(client)
    no_setup = await client.post(
        f"{API}/auth/2fa/enable", json={"code": "123456"}, headers=account.headers
    )
    assert no_setup.status_code == 409 and error_code(no_setup) == "conflict"

    secret = await setup(client, account)
    wrong = str((int(clock.code(secret)) + 1) % 1_000_000).zfill(6)
    response = await client.post(
        f"{API}/auth/2fa/enable", json={"code": wrong}, headers=account.headers
    )
    assert response.status_code == 422
    assert response.json()["error"]["fields"] == {"code": "invalid_value"}
    assert (await stored(account)).totp_enabled is False

    missing = await client.post(f"{API}/auth/2fa/enable", json={}, headers=account.headers)
    assert missing.status_code == 422
    assert missing.json()["error"]["fields"] == {"code": "required"}


async def test_enable_returns_ten_recovery_codes_once_and_logs(client, clock):
    account = await register(client)
    _, codes = await enable(client, account, clock)
    assert len(codes) == len(set(codes)) == 10
    assert all(re.fullmatch(r"[a-z2-9]{5}-[a-z2-9]{5}", code) for code in codes)

    me = (await client.get(f"{API}/users/me", headers=account.headers)).json()
    assert me["two_factor_enabled"] is True
    assert [row.action for row in await logs_for(account.id, "auth.2fa_enabled")] == [
        "auth.2fa_enabled"
    ]
    for path, body in (("setup", None), ("enable", {"code": "123456"})):
        again = await client.post(f"{API}/auth/2fa/{path}", json=body, headers=account.headers)
        assert again.status_code == 409 and error_code(again) == "conflict"


async def test_secret_and_recovery_codes_are_not_stored_in_plaintext(client, clock):
    account = await register(client)
    secret, codes = await enable(client, account, clock)
    rows = await execute(
        "SELECT totp_secret, totp_recovery_codes::text AS codes FROM users WHERE id = :id",
        id=account.id,
    )
    raw_secret, raw_codes = rows[0].totp_secret, rows[0].codes
    assert secret not in raw_secret and raw_secret.startswith("gAAAA")  # a Fernet token
    hashes = (await stored(account)).totp_recovery_codes
    assert len(hashes) == 10
    for code in codes:
        assert code not in raw_codes
        assert hashlib.sha256(code.encode()).hexdigest() in hashes


async def test_demo_accounts_cannot_use_two_factor(client):
    guest = await demo(client)
    for path, body in (("setup", None), ("enable", {"code": "123456"})):
        response = await client.post(f"{API}/auth/2fa/{path}", json=body, headers=guest.headers)
        assert response.status_code == 403 and error_code(response) == "demo_restricted"


async def test_two_factor_endpoints_require_authentication(client):
    for path in ("setup", "enable", "disable"):
        response = await client.post(f"{API}/auth/2fa/{path}", json={})
        assert response.status_code == 401, path


# --- Login --------------------------------------------------------------------------------------


async def test_login_without_two_factor_keeps_the_v1_shape(client):
    account = await register(client)
    response = await client.post(
        f"{API}/auth/login", json={"identifier": account.user["username"], "password": PASSWORD}
    )
    assert response.status_code == 200
    assert list(response.json()) == ["user", "access_token", "refresh_token", "expires_in"]


async def test_login_answers_with_a_challenge_and_opens_no_session(client, clock):
    account = await register(client)
    await enable(client, account, clock)
    sessions_before = await execute("SELECT count(*) FROM sessions")
    logins_before = len(await logs_for(account.id, "auth.login"))

    response = await client.post(
        f"{API}/auth/login", json={"identifier": account.user["email"], "password": PASSWORD}
    )
    assert response.status_code == 200
    body = response.json()
    assert set(body) == {"two_factor_required", "challenge_token"}
    assert body["two_factor_required"] is True

    assert await execute("SELECT count(*) FROM sessions") == sessions_before
    assert len(await logs_for(account.id, "auth.login")) == logins_before


async def test_verify_completes_the_login(client, clock):
    account = await register(client)
    secret, _ = await enable(client, account, clock)
    token = await challenge(client, account)
    logins_before = len(await logs_for(account.id, "auth.login"))

    response = await verify(client, token, clock.code(secret))
    assert response.status_code == 200, response.text
    body = response.json()
    assert list(body) == ["user", "access_token", "refresh_token", "expires_in"]
    assert body["user"]["id"] == account.id and body["user"]["two_factor_enabled"] is True
    me = await client.get(
        f"{API}/users/me", headers={"Authorization": f"Bearer {body['access_token']}"}
    )
    assert me.status_code == 200
    refreshed = await client.post(
        f"{API}/auth/refresh", json={"refresh_token": body["refresh_token"]}
    )
    assert refreshed.status_code == 200
    assert len(await logs_for(account.id, "auth.login")) == logins_before + 1


async def test_code_may_be_written_with_a_space(client, clock):
    account = await register(client)
    secret, _ = await enable(client, account, clock)
    code = clock.code(secret)
    response = await verify(client, await challenge(client, account), f"{code[:3]} {code[3:]}")
    assert response.status_code == 200


async def test_wrong_password_never_reveals_two_factor(client, clock):
    account = await register(client)
    await enable(client, account, clock)
    response = await client.post(
        f"{API}/auth/login", json={"identifier": account.user["username"], "password": "Wrong123"}
    )
    assert response.status_code == 401 and error_code(response) == "invalid_credentials"
    assert "challenge_token" not in response.text


async def test_password_throttle_still_applies_to_two_factor_accounts(client, clock):
    account = await register(client)
    await enable(client, account, clock)
    payload = {"identifier": account.user["username"], "password": "Wrong123"}
    for _ in range(settings.login_max_failures):
        assert (await client.post(f"{API}/auth/login", json=payload)).status_code == 401
    locked = await client.post(f"{API}/auth/login", json={**payload, "password": PASSWORD})
    assert locked.status_code == 429 and error_code(locked) == "too_many_attempts"


# --- Token separation ---------------------------------------------------------------------------


async def test_challenge_token_is_not_an_access_token(client, clock):
    account = await register(client)
    await enable(client, account, clock)
    token = await challenge(client, account)
    for path in ("/users/me", "/projects", "/auth/sessions"):
        response = await client.get(f"{API}{path}", headers={"Authorization": f"Bearer {token}"})
        assert response.status_code == 401 and error_code(response) == "not_authenticated"
    with pytest.raises(TokenInvalidError):
        decode_access_token(token)


async def test_challenge_with_a_forged_session_claim_is_still_rejected(client):
    """Even a token carrying both a session id and a purpose is no access token."""
    account = await register(client)
    claims = jwt.decode(account.access_token, settings.jwt_secret, algorithms=["HS256"])
    hybrid = jwt.encode({**claims, "purpose": "2fa_challenge"}, settings.jwt_secret, "HS256")
    response = await client.get(f"{API}/users/me", headers={"Authorization": f"Bearer {hybrid}"})
    assert response.status_code == 401
    with pytest.raises(TokenInvalidError):
        decode_two_factor_challenge(hybrid)


async def test_access_token_is_not_a_challenge(client, clock):
    account = await register(client)
    secret, _ = await enable(client, account, clock)
    with pytest.raises(TokenInvalidError):
        decode_two_factor_challenge(account.access_token)
    response = await verify(client, account.access_token, clock.code(secret))
    assert response.status_code == 401 and error_code(response) == "not_authenticated"
    # The good code was not spent on the rejected request.
    assert (
        await verify(client, await challenge(client, account), clock.code(secret))
    ).status_code == 200


async def test_invalid_and_expired_challenges_are_rejected(client, clock):
    account = await register(client)
    secret, _ = await enable(client, account, clock)
    code = clock.code(secret)

    now = datetime.now(UTC)
    expired = jwt.encode(
        {
            "sub": account.id,
            "purpose": "2fa_challenge",
            "iat": now - timedelta(minutes=6),
            "exp": now - timedelta(minutes=1),
        },
        settings.jwt_secret,
        "HS256",
    )
    forged = jwt.encode(
        {"sub": account.id, "purpose": "2fa_challenge", "exp": now + timedelta(minutes=5)},
        "another-secret-another-secret-another-secret",
        "HS256",
    )
    other_purpose = jwt.encode(
        {"sub": account.id, "purpose": "other", "exp": now + timedelta(minutes=5)},
        settings.jwt_secret,
        "HS256",
    )
    for token in (expired, forged, other_purpose, "not-a-token"):
        response = await verify(client, token, code)
        assert response.status_code == 401, token
        assert error_code(response) == "not_authenticated"
    assert await logs_for(account.id, "auth.2fa_failed") == []


async def test_challenge_lives_five_minutes():
    import uuid

    token = create_two_factor_challenge(uuid.uuid4())
    claims = jwt.decode(token, settings.jwt_secret, algorithms=["HS256"])
    assert claims["exp"] - claims["iat"] == 300
    assert "sid" not in claims and "role" not in claims


async def test_challenge_of_an_account_without_two_factor_is_useless(client):
    import uuid

    account = await register(client)
    token = create_two_factor_challenge(uuid.UUID(account.id))
    response = await verify(client, token, "123456")
    assert response.status_code == 401 and error_code(response) == "not_authenticated"


async def test_deactivated_account_cannot_finish_the_login(client, clock):
    account = await register(client)
    secret, _ = await enable(client, account, clock)
    token = await challenge(client, account)
    await execute("UPDATE users SET is_active = false WHERE id = :id", id=account.id)
    response = await verify(client, token, clock.code(secret))
    assert response.status_code == 403 and error_code(response) == "account_disabled"


# --- Replay protection and clock drift ----------------------------------------------------------


async def test_a_code_cannot_be_replayed(client, clock):
    account = await register(client)
    secret, _ = await enable(client, account, clock)
    code = clock.code(secret)
    assert (await verify(client, await challenge(client, account), code)).status_code == 200

    replay = await verify(client, await challenge(client, account), code)
    assert replay.status_code == 401 and error_code(replay) == "invalid_credentials"
    # The next time step gives a fresh, valid code.
    clock.advance()
    fresh = await verify(client, await challenge(client, account), clock.code(secret))
    assert fresh.status_code == 200


async def test_the_code_that_enabled_two_factor_cannot_log_in(client, clock):
    account = await register(client)
    secret = await setup(client, account)
    code = clock.code(secret)
    enabled = await client.post(
        f"{API}/auth/2fa/enable", json={"code": code}, headers=account.headers
    )
    assert enabled.status_code == 200
    response = await verify(client, await challenge(client, account), code)
    assert response.status_code == 401


async def test_one_step_of_clock_drift_is_tolerated(client, clock):
    account = await register(client)
    secret, _ = await enable(client, account, clock)
    clock.advance(5)

    too_old = await verify(client, await challenge(client, account), clock.code(secret, 2))
    assert too_old.status_code == 401
    too_new = await verify(client, await challenge(client, account), clock.code(secret, -2))
    assert too_new.status_code == 401

    behind = await verify(client, await challenge(client, account), clock.code(secret, 1))
    assert behind.status_code == 200
    ahead = await verify(client, await challenge(client, account), clock.code(secret, -1))
    assert ahead.status_code == 200
    # Accepting the newer step burned the ones before it.
    current = await verify(client, await challenge(client, account), clock.code(secret))
    assert current.status_code == 401


# --- Recovery codes -----------------------------------------------------------------------------


async def test_recovery_code_works_exactly_once(client, clock):
    account = await register(client)
    _, codes = await enable(client, account, clock)

    first = await verify(client, await challenge(client, account), codes[0].upper())
    assert first.status_code == 200
    assert len((await stored(account)).totp_recovery_codes) == 9

    again = await verify(client, await challenge(client, account), codes[0])
    assert again.status_code == 401 and error_code(again) == "invalid_credentials"
    other = await verify(client, await challenge(client, account), codes[1])
    assert other.status_code == 200
    assert len((await stored(account)).totp_recovery_codes) == 8


async def test_recovery_codes_of_another_user_do_not_work(client, clock):
    alice, bob = await register(client), await register(client)
    _, alice_codes = await enable(client, alice, clock)
    await enable(client, bob, clock)
    response = await verify(client, await challenge(client, bob), alice_codes[0])
    assert response.status_code == 401
    assert len((await stored(alice)).totp_recovery_codes) == 10


# --- Failures: audit and throttling -------------------------------------------------------------


async def test_wrong_code_is_logged_and_throttled(client, clock):
    account = await register(client)
    secret, codes = await enable(client, account, clock)
    token = await challenge(client, account)

    for attempt in range(settings.login_max_failures):
        response = await verify(client, token, "000000" if attempt else "wrong-code")
        assert response.status_code == 401, attempt
        assert error_code(response) == "invalid_credentials"
    failures = await logs_for(account.id, "auth.2fa_failed")
    assert len(failures) == settings.login_max_failures
    assert {row.result for row in failures} == {"failure"}

    for code in (clock.code(secret), codes[0]):  # even correct ones are refused now
        locked = await verify(client, token, code)
        assert locked.status_code == 429 and error_code(locked) == "too_many_attempts"
        assert locked.headers["Retry-After"] == str(settings.login_failure_window_minutes * 60)
    assert len((await stored(account)).totp_recovery_codes) == 10
    # Another account is not affected.
    other = await register(client)
    other_secret, _ = await enable(client, other, clock)
    ok = await verify(client, await challenge(client, other), clock.code(other_secret))
    assert ok.status_code == 200


async def test_a_successful_login_clears_the_failure_count(client, clock):
    account = await register(client)
    secret, _ = await enable(client, account, clock)
    for _ in range(settings.login_max_failures - 1):
        assert (await verify(client, await challenge(client, account), "000000")).status_code == 401
    assert (
        await verify(client, await challenge(client, account), clock.code(secret))
    ).status_code == 200
    clock.advance()
    for _ in range(settings.login_max_failures - 1):
        assert (await verify(client, await challenge(client, account), "000000")).status_code == 401
    assert (
        await verify(client, await challenge(client, account), clock.code(secret))
    ).status_code == 200


# --- Disabling ----------------------------------------------------------------------------------


async def test_disable_needs_password_and_code(client, clock):
    account = await register(client)
    secret, _ = await enable(client, account, clock)
    url = f"{API}/auth/2fa/disable"

    wrong_password = await client.post(
        url, json={"password": "Wrong123", "code": clock.code(secret)}, headers=account.headers
    )
    assert wrong_password.status_code == 422
    assert wrong_password.json()["error"]["fields"] == {"password": "invalid_value"}
    wrong_code = await client.post(
        url, json={"password": PASSWORD, "code": "000000"}, headers=account.headers
    )
    assert wrong_code.status_code == 422
    assert wrong_code.json()["error"]["fields"] == {"code": "invalid_value"}
    assert (await stored(account)).totp_enabled is True
    assert len(await logs_for(account.id, "auth.2fa_failed")) == 2

    done = await client.post(
        url, json={"password": PASSWORD, "code": clock.code(secret)}, headers=account.headers
    )
    assert done.status_code == 204
    row = await stored(account)
    assert (row.totp_secret, row.totp_enabled, row.totp_recovery_codes, row.totp_last_step) == (
        None,
        False,
        None,
        None,
    )
    assert len(await logs_for(account.id, "auth.2fa_disabled")) == 1
    # Back to a one-step login.
    assert (await login(client, account.user["username"])).access_token
    again = await client.post(
        url, json={"password": PASSWORD, "code": "123456"}, headers=account.headers
    )
    assert again.status_code == 409


async def test_disable_accepts_a_recovery_code(client, clock):
    account = await register(client)
    _, codes = await enable(client, account, clock)
    response = await client.post(
        f"{API}/auth/2fa/disable",
        json={"password": PASSWORD, "code": codes[3]},
        headers=account.headers,
    )
    assert response.status_code == 204


async def test_disable_is_throttled_like_the_login(client, clock):
    account = await register(client)
    secret, _ = await enable(client, account, clock)
    url = f"{API}/auth/2fa/disable"
    for _ in range(settings.login_max_failures):
        response = await client.post(
            url, json={"password": PASSWORD, "code": "000000"}, headers=account.headers
        )
        assert response.status_code == 422
    locked = await client.post(
        url, json={"password": PASSWORD, "code": clock.code(secret)}, headers=account.headers
    )
    assert locked.status_code == 429 and error_code(locked) == "too_many_attempts"


# --- Administrator rescue -----------------------------------------------------------------------


async def test_admin_can_switch_off_a_users_two_factor(client, clock):
    admin = await make_admin(client)
    account = await register(client)
    await enable(client, account, clock)
    url = f"{API}/admin/users/{account.id}/disable-2fa"

    denied = await client.post(url, headers=account.headers)
    assert denied.status_code == 403
    assert (await stored(account)).totp_enabled is True

    response = await client.post(url, headers=admin.headers)
    assert response.status_code == 204
    row = await stored(account)
    assert row.totp_enabled is False and row.totp_secret is None
    assert row.totp_recovery_codes is None
    logged = await logs_for(admin.id, "admin.user_2fa_disabled")
    assert len(logged) == 1 and logged[0].entity_id == account.id
    assert (await login(client, account.user["username"])).access_token

    # Idempotent, and unknown users are a 404.
    assert (await client.post(url, headers=admin.headers)).status_code == 204
    assert len(await logs_for(admin.id, "admin.user_2fa_disabled")) == 1
    missing = await client.post(
        f"{API}/admin/users/00000000-0000-0000-0000-000000000000/disable-2fa",
        headers=admin.headers,
    )
    assert missing.status_code == 404

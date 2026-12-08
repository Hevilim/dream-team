"""Registration, login, token rotation, sessions and password flows."""

from datetime import UTC, datetime, timedelta
from urllib.parse import parse_qs, urlparse

import jwt
import pytest

from app.core.config import settings
from tests.utils import (
    API,
    PASSWORD,
    error_code,
    execute,
    login,
    logs_for,
    make_admin,
    register,
    unique,
)


async def test_register_returns_tokens_and_user(client):
    account = await register(client, "Alice_01", full_name="Alice A", language="ru")
    assert account.user["username"] == "Alice_01"
    assert account.user["email"] == "alice_01@example.com"
    assert account.user["role"] == "member"
    assert account.user["language"] == "ru"
    assert account.user["is_demo"] is False
    assert "password" not in account.user and "password_hash" not in account.user
    me = await client.get(f"{API}/users/me", headers=account.headers)
    assert me.status_code == 200 and me.json()["id"] == account.id


@pytest.mark.parametrize(
    ("payload", "field", "code"),
    [
        ({"email": "not-an-email"}, "email", "invalid_email"),
        ({"username": "ab"}, "username", "too_short"),
        ({"username": "a" * 31}, "username", "too_long"),
        ({"username": "bad name!"}, "username", "invalid_format"),
        ({"password": "Ab1"}, "password", "too_short"),
        ({"password": "onlyletters"}, "password", "weak_password"),
        ({"password": "1234567890"}, "password", "weak_password"),
        ({"language": "de"}, "language", "invalid_value"),
    ],
)
async def test_register_validation_codes(client, payload, field, code):
    body = {"email": "ok@example.com", "username": "okuser", "password": PASSWORD, **payload}
    response = await client.post(f"{API}/auth/register", json=body)
    assert response.status_code == 422
    error = response.json()["error"]
    assert error["code"] == "validation_error"
    assert error["fields"] == {field: code}


async def test_register_missing_fields_are_required(client):
    response = await client.post(f"{API}/auth/register", json={})
    assert response.status_code == 422
    assert response.json()["error"]["fields"] == {
        "email": "required",
        "username": "required",
        "password": "required",
    }


async def test_register_duplicates_are_case_insensitive(client):
    await register(client, "Dana")
    same_email = await client.post(
        f"{API}/auth/register",
        json={"email": "DANA@Example.com", "username": "other1", "password": PASSWORD},
    )
    assert same_email.status_code == 409
    assert error_code(same_email) == "email_taken"
    assert same_email.json()["error"]["fields"] == {"email": "email_taken"}
    same_username = await client.post(
        f"{API}/auth/register",
        json={"email": "other@example.com", "username": "dANA", "password": PASSWORD},
    )
    assert same_username.status_code == 409
    assert error_code(same_username) == "username_taken"


async def test_password_is_stored_as_argon2id_hash(client):
    account = await register(client)
    ((stored,),) = await execute("SELECT password_hash FROM users WHERE id = :id", id=account.id)
    assert stored.startswith("$argon2id$")
    assert PASSWORD not in stored


async def test_login_by_email_and_username(client):
    account = await register(client, "Timur")
    by_email = await login(client, "TIMUR@example.com")
    by_username = await login(client, "timur")
    assert by_email.id == by_username.id == account.id
    assert by_email.user["last_login_at"] is not None
    assert [row.action for row in await logs_for(account.id, "auth.login")] == ["auth.login"] * 2


async def test_login_wrong_password_and_unknown_user(client):
    account = await register(client, "karina")
    wrong = await client.post(
        f"{API}/auth/login", json={"identifier": "karina", "password": "Wrong12345"}
    )
    assert wrong.status_code == 401 and error_code(wrong) == "invalid_credentials"
    unknown = await client.post(
        f"{API}/auth/login", json={"identifier": "nobody_here", "password": PASSWORD}
    )
    assert unknown.status_code == 401 and error_code(unknown) == "invalid_credentials"
    failed = await logs_for(account.id, "auth.login_failed")
    assert len(failed) == 1
    assert failed[0].result == "failure" and failed[0].username == "karina"


async def test_failed_login_is_logged_with_attempted_identifier(client):
    identifier = unique("ghost")
    await client.post(f"{API}/auth/login", json={"identifier": identifier, "password": PASSWORD})
    rows = await execute(
        "SELECT action, result, user_id, description FROM activity_logs WHERE username = :u",
        u=identifier,
    )
    assert len(rows) == 1
    assert rows[0].action == "auth.login_failed" and rows[0].result == "failure"
    assert rows[0].user_id is None and identifier in rows[0].description


async def test_login_throttling_after_five_failures(client):
    await register(client, "victim")
    for _ in range(5):
        response = await client.post(
            f"{API}/auth/login", json={"identifier": "victim", "password": "Wrong12345"}
        )
        assert response.status_code == 401
    blocked = await client.post(
        f"{API}/auth/login", json={"identifier": "victim", "password": PASSWORD}
    )
    assert blocked.status_code == 429
    assert error_code(blocked) == "too_many_attempts"
    assert "retry-after" in blocked.headers


async def test_successful_login_resets_failure_counter(client):
    await register(client, "resetme")
    for _ in range(4):
        await client.post(
            f"{API}/auth/login", json={"identifier": "resetme", "password": "Wrong12345"}
        )
    await login(client, "resetme")
    for _ in range(4):
        response = await client.post(
            f"{API}/auth/login", json={"identifier": "resetme", "password": "Wrong12345"}
        )
        assert response.status_code == 401


async def test_deactivated_account_cannot_log_in_or_use_token(client):
    account = await register(client, "sleepy")
    await execute("UPDATE users SET is_active = false WHERE id = :id", id=account.id)
    response = await client.post(
        f"{API}/auth/login", json={"identifier": "sleepy", "password": PASSWORD}
    )
    assert response.status_code == 403 and error_code(response) == "account_disabled"
    me = await client.get(f"{API}/users/me", headers=account.headers)
    assert me.status_code == 403 and error_code(me) == "account_disabled"


async def test_requests_without_or_with_garbage_token(client):
    missing = await client.get(f"{API}/users/me")
    assert missing.status_code == 401 and error_code(missing) == "not_authenticated"
    garbage = await client.get(f"{API}/users/me", headers={"Authorization": "Bearer abc.def.ghi"})
    assert garbage.status_code == 401 and error_code(garbage) == "not_authenticated"


async def test_expired_and_forged_access_tokens(client):
    account = await register(client)
    claims = jwt.decode(account.access_token, settings.jwt_secret, algorithms=["HS256"])
    assert {"sub", "sid", "role", "exp"} <= set(claims)
    expired = jwt.encode(
        {**claims, "exp": datetime.now(UTC) - timedelta(minutes=1)}, settings.jwt_secret, "HS256"
    )
    response = await client.get(f"{API}/users/me", headers={"Authorization": f"Bearer {expired}"})
    assert response.status_code == 401 and error_code(response) == "token_expired"
    forged = jwt.encode({**claims, "role": "admin"}, "x" * 40, "HS256")
    response = await client.get(f"{API}/users/me", headers={"Authorization": f"Bearer {forged}"})
    assert response.status_code == 401 and error_code(response) == "not_authenticated"


async def test_role_claim_in_token_cannot_escalate(client):
    """The role is read from the database, not trusted from the token."""
    account = await register(client)
    claims = jwt.decode(account.access_token, settings.jwt_secret, algorithms=["HS256"])
    assert claims["role"] == "member"
    response = await client.get(f"{API}/admin/stats", headers=account.headers)
    assert response.status_code == 403


async def test_refresh_rotates_token(client):
    account = await register(client)
    first = await client.post(f"{API}/auth/refresh", json={"refresh_token": account.refresh_token})
    assert first.status_code == 200
    body = first.json()
    assert body["refresh_token"] != account.refresh_token
    assert body["expires_in"] == settings.access_token_minutes * 60
    me = await client.get(
        f"{API}/users/me", headers={"Authorization": f"Bearer {body['access_token']}"}
    )
    assert me.status_code == 200
    second = await client.post(f"{API}/auth/refresh", json={"refresh_token": body["refresh_token"]})
    assert second.status_code == 200


async def test_refresh_token_is_stored_hashed(client):
    account = await register(client)
    rows = await execute("SELECT token_hash FROM refresh_tokens")
    assert rows and all(row.token_hash != account.refresh_token for row in rows)
    assert all(len(row.token_hash) == 64 for row in rows)


async def test_refresh_token_reuse_revokes_session(client, monkeypatch):
    monkeypatch.setattr(settings, "refresh_reuse_grace_seconds", 0)
    account = await register(client)
    rotated = await client.post(
        f"{API}/auth/refresh", json={"refresh_token": account.refresh_token}
    )
    assert rotated.status_code == 200
    new_tokens = rotated.json()

    reuse = await client.post(f"{API}/auth/refresh", json={"refresh_token": account.refresh_token})
    assert reuse.status_code == 401 and error_code(reuse) == "not_authenticated"
    # The whole session is dead: neither the new refresh token nor the access tokens work.
    again = await client.post(
        f"{API}/auth/refresh", json={"refresh_token": new_tokens["refresh_token"]}
    )
    assert again.status_code == 401
    me = await client.get(
        f"{API}/users/me", headers={"Authorization": f"Bearer {new_tokens['access_token']}"}
    )
    assert me.status_code == 401
    revoked = await logs_for(account.id, "auth.session_revoked")
    assert len(revoked) == 1 and revoked[0].result == "failure"


async def test_refresh_reuse_inside_grace_window_is_tolerated(client, monkeypatch):
    monkeypatch.setattr(settings, "refresh_reuse_grace_seconds", 30)
    account = await register(client)
    first = await client.post(f"{API}/auth/refresh", json={"refresh_token": account.refresh_token})
    second = await client.post(f"{API}/auth/refresh", json={"refresh_token": account.refresh_token})
    assert first.status_code == 200 and second.status_code == 200
    assert first.json()["refresh_token"] != second.json()["refresh_token"]
    me = await client.get(
        f"{API}/users/me", headers={"Authorization": f"Bearer {second.json()['access_token']}"}
    )
    assert me.status_code == 200


async def test_refresh_with_unknown_token(client):
    response = await client.post(f"{API}/auth/refresh", json={"refresh_token": "nope"})
    assert response.status_code == 401 and error_code(response) == "not_authenticated"


async def test_logout_revokes_session(client):
    account = await register(client)
    response = await client.post(
        f"{API}/auth/logout", json={"refresh_token": account.refresh_token}
    )
    assert response.status_code == 204
    me = await client.get(f"{API}/users/me", headers=account.headers)
    assert me.status_code == 401 and error_code(me) == "not_authenticated"
    refresh = await client.post(
        f"{API}/auth/refresh", json={"refresh_token": account.refresh_token}
    )
    assert refresh.status_code == 401
    assert len(await logs_for(account.id, "auth.logout")) == 1
    # Logging out twice (or with garbage) is still a 204.
    again = await client.post(f"{API}/auth/logout", json={"refresh_token": "garbage"})
    assert again.status_code == 204


async def test_sessions_list_and_revoke(client):
    first = await register(client, "multi")
    second = await login(client, "multi")
    listing = await client.get(f"{API}/auth/sessions", headers=second.headers)
    assert listing.status_code == 200
    sessions = listing.json()
    assert len(sessions) == 2
    assert [s["current"] for s in sessions].count(True) == 1
    other = next(s for s in sessions if not s["current"])
    assert set(other) == {"id", "user_agent", "ip", "created_at", "last_used_at", "current"}

    revoked = await client.delete(f"{API}/auth/sessions/{other['id']}", headers=second.headers)
    assert revoked.status_code == 204
    assert (await client.get(f"{API}/users/me", headers=first.headers)).status_code == 401
    assert (await client.get(f"{API}/users/me", headers=second.headers)).status_code == 200
    assert len((await client.get(f"{API}/auth/sessions", headers=second.headers)).json()) == 1


async def test_cannot_revoke_another_users_session(client):
    alice = await register(client)
    bob = await register(client)
    bob_session = (await client.get(f"{API}/auth/sessions", headers=bob.headers)).json()[0]
    response = await client.delete(
        f"{API}/auth/sessions/{bob_session['id']}", headers=alice.headers
    )
    assert response.status_code == 404
    assert (await client.get(f"{API}/users/me", headers=bob.headers)).status_code == 200


async def test_change_password_revokes_other_sessions(client):
    first = await register(client, "changer")
    second = await login(client, "changer")
    wrong = await client.post(
        f"{API}/users/me/password",
        json={"current_password": "Wrong12345", "new_password": "NewPassw0rd"},
        headers=second.headers,
    )
    assert wrong.status_code == 422
    assert wrong.json()["error"]["fields"] == {"current_password": "invalid_value"}
    weak = await client.post(
        f"{API}/users/me/password",
        json={"current_password": PASSWORD, "new_password": "weakpassword"},
        headers=second.headers,
    )
    assert weak.json()["error"]["fields"] == {"new_password": "weak_password"}

    ok = await client.post(
        f"{API}/users/me/password",
        json={"current_password": PASSWORD, "new_password": "NewPassw0rd"},
        headers=second.headers,
    )
    assert ok.status_code == 204
    assert (await client.get(f"{API}/users/me", headers=second.headers)).status_code == 200
    assert (await client.get(f"{API}/users/me", headers=first.headers)).status_code == 401
    old = await client.post(
        f"{API}/auth/login", json={"identifier": "changer", "password": PASSWORD}
    )
    assert old.status_code == 401
    await login(client, "changer", "NewPassw0rd")
    assert len(await logs_for(first.id, "auth.password_changed")) == 1


async def test_forgot_password_never_reveals_accounts(client):
    response = await client.post(
        f"{API}/auth/forgot-password", json={"email": "nobody@example.com"}
    )
    assert response.status_code == 204
    assert await execute("SELECT id FROM password_reset_tokens") == []


async def test_password_reset_flow_is_single_use(client):
    admin = await make_admin(client)
    user = await register(client, "forgetful")
    assert (
        await client.post(f"{API}/auth/forgot-password", json={"email": "Forgetful@example.com"})
    ).status_code == 204

    pending = await client.get(f"{API}/admin/password-resets", headers=admin.headers)
    assert pending.status_code == 200
    (request,) = pending.json()
    assert request["user"]["id"] == user.id and request["email"] == "forgetful@example.com"
    assert request["reset_url"].startswith("http://localhost:5173/reset-password?token=")
    token = parse_qs(urlparse(request["reset_url"]).query)["token"][0]
    # Only a hash (plus an encrypted copy for the admin panel) is stored.
    ((token_hash, stored),) = await execute("SELECT token_hash, token FROM password_reset_tokens")
    assert token not in (token_hash, stored)

    weak = await client.post(
        f"{API}/auth/reset-password", json={"token": token, "new_password": "short"}
    )
    assert weak.status_code == 422
    done = await client.post(
        f"{API}/auth/reset-password", json={"token": token, "new_password": "Brandnew123"}
    )
    assert done.status_code == 204
    # Old sessions are revoked, the new password works, the old one does not.
    assert (await client.get(f"{API}/users/me", headers=user.headers)).status_code == 401
    await login(client, "forgetful", "Brandnew123")
    again = await client.post(
        f"{API}/auth/reset-password", json={"token": token, "new_password": "Another1234"}
    )
    assert again.status_code == 400 and error_code(again) == "invalid_token"
    assert (await client.get(f"{API}/admin/password-resets", headers=admin.headers)).json() == []
    actions = [row.action for row in await logs_for(user.id)]
    assert "auth.password_reset_requested" in actions and "auth.password_reset" in actions


async def test_expired_reset_token_is_rejected(client):
    admin = await make_admin(client)
    await register(client, "slowpoke")
    await client.post(f"{API}/auth/forgot-password", json={"email": "slowpoke@example.com"})
    (request,) = (await client.get(f"{API}/admin/password-resets", headers=admin.headers)).json()
    token = parse_qs(urlparse(request["reset_url"]).query)["token"][0]
    await execute("UPDATE password_reset_tokens SET expires_at = now() - interval '1 minute'")
    response = await client.post(
        f"{API}/auth/reset-password", json={"token": token, "new_password": "Brandnew123"}
    )
    assert response.status_code == 400 and error_code(response) == "invalid_token"


async def test_endpoint_rate_limit_per_ip(client, monkeypatch):
    monkeypatch.setattr(settings, "forgot_rate_limit_per_hour", 2)
    for _ in range(2):
        ok = await client.post(f"{API}/auth/forgot-password", json={"email": "x@example.com"})
        assert ok.status_code == 204
    limited = await client.post(f"{API}/auth/forgot-password", json={"email": "x@example.com"})
    assert limited.status_code == 429 and error_code(limited) == "rate_limited"

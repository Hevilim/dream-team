"""Cross-cutting behaviour: error envelope, security headers, CORS, audit immutability, demo."""

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

from app.core.config import settings
from app.core.database import SessionLocal
from app.services import demo as demo_service
from tests.utils import API, create_project, demo, error_code, execute, register

# --- Health, docs, error envelope --------------------------------------------------------------


async def test_health(client):
    response = await client.get(f"{API}/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok" and body["version"] == "2.0.0" and body["time"].endswith("Z")


async def test_openapi_documents_the_api(client):
    schema = (await client.get(f"{API}/openapi.json")).json()
    assert schema["info"]["title"] == "DreamTeam API"
    assert "HTTPBearer" in schema["components"]["securitySchemes"]
    paths = schema["paths"]
    for path in (
        "/api/v1/auth/login",
        "/api/v1/projects/{project_id}/dashboard",
        "/api/v1/tasks/{task_id}/move",
        "/api/v1/admin/logs",
        "/api/v1/search",
    ):
        assert path in paths, path
    for operations in paths.values():
        for operation in operations.values():
            assert operation.get("summary"), operation
            assert operation.get("tags"), operation
    assert (await client.get(f"{API}/docs")).status_code == 200


async def test_unknown_route_and_wrong_method_use_the_envelope(client):
    missing = await client.get(f"{API}/does-not-exist")
    assert missing.status_code == 404
    assert set(missing.json()) == {"error"} and error_code(missing) == "not_found"
    wrong = await client.put(f"{API}/auth/login", json={})
    assert wrong.status_code == 405 and error_code(wrong) == "method_not_allowed"


async def test_malformed_bodies_use_the_envelope(client):
    account = await register(client)
    broken = await client.post(
        f"{API}/auth/login", content=b"{not json", headers={"Content-Type": "application/json"}
    )
    assert broken.status_code == 422 and error_code(broken) == "validation_error"
    assert "fields" in broken.json()["error"]
    wrong_type = await client.post(f"{API}/auth/login", json=["a", "list"])
    assert wrong_type.status_code == 422 and error_code(wrong_type) == "validation_error"
    bad_uuid = await client.get(f"{API}/projects/not-a-uuid", headers=account.headers)
    assert bad_uuid.status_code == 422
    assert bad_uuid.json()["error"]["fields"] == {"project_id": "invalid_format"}


async def test_unexpected_errors_do_not_leak_internals(client, monkeypatch):
    account = await register(client)

    async def boom(*args, **kwargs):
        raise RuntimeError("SELECT secret FROM vault -- /srv/app/internal.py")

    monkeypatch.setattr("app.services.projects.list_projects", boom)
    response = await client.get(
        f"{API}/projects", headers={**account.headers, "Origin": "http://localhost:5173"}
    )
    assert response.status_code == 500
    assert response.json() == {
        "error": {
            "code": "internal_error",
            "message": "Something went wrong. Please try again later.",
        }
    }
    assert "vault" not in response.text and "Traceback" not in response.text
    # Even a crash is readable by the browser (CORS headers are still attached).
    assert response.headers["access-control-allow-origin"] == "http://localhost:5173"
    monkeypatch.undo()
    assert (await client.get(f"{API}/projects", headers=account.headers)).status_code == 200


async def test_sql_injection_attempts_are_just_text(client):
    account = await register(client)
    await create_project(client, account, name="Robert'); DROP TABLE projects;--")
    for payload in (
        "' OR '1'='1",
        "'; DROP TABLE users;--",
        "%' UNION SELECT password_hash FROM users--",
    ):
        search = await client.get(f"{API}/search", params={"q": payload}, headers=account.headers)
        assert search.status_code == 200 and search.json()["users"] == []
        login = await client.post(
            f"{API}/auth/login", json={"identifier": payload, "password": payload}
        )
        assert login.status_code == 401
    assert len((await client.get(f"{API}/projects", headers=account.headers)).json()) == 1


# --- Security headers and CORS -----------------------------------------------------------------


async def test_security_headers(client):
    response = await client.get(f"{API}/health")
    headers = response.headers
    assert headers["x-content-type-options"] == "nosniff"
    assert headers["x-frame-options"] == "DENY"
    assert headers["referrer-policy"] == "strict-origin-when-cross-origin"
    assert "default-src 'none'" in headers["content-security-policy"]
    assert headers["cache-control"] == "no-store"
    error = await client.get(f"{API}/users/me")
    assert error.headers["x-content-type-options"] == "nosniff"
    assert error.headers["www-authenticate"] == "Bearer"


async def test_hsts_only_in_production(client, monkeypatch):
    assert "strict-transport-security" not in (await client.get(f"{API}/health")).headers
    monkeypatch.setattr(settings, "env", "production")
    assert "max-age" in (await client.get(f"{API}/health")).headers["strict-transport-security"]


async def test_cors_allow_list(client):
    preflight = {
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "authorization,content-type",
    }
    allowed = await client.options(
        f"{API}/projects", headers={"Origin": "http://localhost:5173", **preflight}
    )
    assert allowed.status_code == 200
    assert allowed.headers["access-control-allow-origin"] == "http://localhost:5173"
    assert "authorization" in allowed.headers["access-control-allow-headers"].lower()

    denied = await client.options(
        f"{API}/projects", headers={"Origin": "https://evil.example", **preflight}
    )
    assert denied.status_code == 400
    assert "access-control-allow-origin" not in denied.headers
    simple = await client.get(f"{API}/health", headers={"Origin": "https://evil.example"})
    assert "access-control-allow-origin" not in simple.headers
    ok = await client.get(f"{API}/health", headers={"Origin": "http://localhost:5173"})
    assert ok.headers["access-control-allow-origin"] == "http://localhost:5173"


# --- Audit trail immutability (NFR-11) ---------------------------------------------------------


@pytest.mark.parametrize(
    "statement",
    [
        "UPDATE activity_logs SET description = 'tampered'",
        "UPDATE activity_logs SET result = 'success' WHERE result = 'failure'",
        "DELETE FROM activity_logs",
        "TRUNCATE activity_logs",
    ],
)
async def test_activity_log_is_append_only(client, statement):
    account = await register(client)
    before = await execute("SELECT count(*) FROM activity_logs WHERE user_id = :id", id=account.id)
    assert before == [(1,)]
    async with SessionLocal() as session:
        with pytest.raises(DBAPIError, match="append-only"):
            await session.execute(text(statement))
        await session.rollback()
    after = await execute(
        "SELECT description FROM activity_logs WHERE user_id = :id", id=account.id
    )
    assert len(after) == 1 and after[0].description != "tampered"


async def test_failed_request_does_not_lose_its_audit_record(client):
    """Failure records are written outside the (rolled back) request transaction."""
    account = await register(client)
    await client.get(f"{API}/admin/users", headers=account.headers)
    rows = await execute(
        "SELECT action, result, ip FROM activity_logs "
        "WHERE user_id = :id AND action = 'access.denied'",
        id=account.id,
    )
    assert len(rows) == 1 and rows[0].result == "failure" and rows[0].ip


async def test_logging_failure_never_breaks_the_request(client, monkeypatch):
    def broken_session():
        raise RuntimeError("log database is down")

    monkeypatch.setattr("app.services.activity.SessionLocal", broken_session)
    account = await register(client)  # writes auth.register → logger fails silently
    assert (await client.get(f"{API}/users/me", headers=account.headers)).status_code == 200
    denied = await client.get(f"{API}/admin/users", headers=account.headers)
    assert denied.status_code == 403


# --- Demo sandbox ------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("language", "expected_word"),
    [("en", "Marketing"), ("ru", "Маркетинговое"), ("kk", "Маркетингтік")],
)
async def test_demo_sandbox_content(client, language, expected_word):
    guest = await demo(client, language)
    user = guest.user
    assert user["is_demo"] is True and user["role"] == "manager" and user["language"] == language
    assert user["username"].startswith("guest_") and len(user["username"]) == 12

    projects = (await client.get(f"{API}/projects", headers=guest.headers)).json()
    assert len(projects) == 2
    assert any(expected_word in p["name"] for p in projects)
    assert all(p["my_role"] == "manager" and p["member_count"] >= 4 for p in projects)

    tasks, messages, files = [], [], []
    for project in projects:
        tasks += (
            await client.get(f"{API}/projects/{project['id']}/tasks", headers=guest.headers)
        ).json()
        messages += (
            await client.get(f"{API}/projects/{project['id']}/messages", headers=guest.headers)
        ).json()
        files += (
            await client.get(f"{API}/projects/{project['id']}/files", headers=guest.headers)
        ).json()
    assert len(tasks) == 14
    assert {t["status"] for t in tasks} == {"not_done", "in_progress", "done"}
    assert len({t["assignee"]["id"] for t in tasks if t["assignee"]}) >= 4
    assert any(t["assignee"] and t["assignee"]["id"] == guest.id for t in tasks)
    assert sum(p["progress"]["overdue"] for p in projects) >= 1
    written = [m for m in messages if m["kind"] == "user" and m["poll"] is None]
    assert len(written) == 9 and all(m["sender"]["id"] != guest.id for m in written)
    # v2 showcase content: a system line per chat, a poll, a pinned message, reactions, a reply
    assert sum(m["kind"] == "system" for m in messages) == 2
    (poll_message,) = [m for m in messages if m["poll"]]
    assert poll_message["poll"]["total_voters"] == 4 and len(poll_message["poll"]["options"]) == 3
    assert sum(m["is_pinned"] for m in messages) == 1
    assert any(m["reactions"] for m in messages) and any(m["reply_to"] for m in messages)
    assert any(r["me"] for m in messages for r in m["reactions"])
    assert sum(bool(t["labels"]) for t in tasks) == 14
    assert sum(t["subtasks_total"] for t in tasks) == 9
    assert sum(t["comments_count"] for t in tasks) == 4
    assert all(t["estimate_hours"] and t["start_date"] for t in tasks)
    assert len(files) == 1
    download = await client.get(f"{API}/files/{files[0]['id']}/download", headers=guest.headers)
    assert download.status_code == 200 and download.content.startswith(b"# ")
    if language != "en":
        cyrillic = sum(any("а" <= ch <= "я" for ch in t["title"].lower()) for t in tasks)
        assert cyrillic >= 12

    assert len((await client.get(f"{API}/teams", headers=guest.headers)).json()) == 1
    assert (await client.get(f"{API}/portfolio", headers=guest.headers)).status_code == 200
    assert (await client.get(f"{API}/notifications/unread-count", headers=guest.headers)).json()[
        "count"
    ] == 1
    # The guest can keep the session alive with the refresh token.
    refreshed = await client.post(
        f"{API}/auth/refresh", json={"refresh_token": guest.refresh_token}
    )
    assert refreshed.status_code == 200


async def test_demo_sandboxes_are_isolated_and_share_teammates(client):
    first = await demo(client, "en")
    second = await demo(client, "ru")
    first_projects = (await client.get(f"{API}/projects", headers=first.headers)).json()
    second_projects = (await client.get(f"{API}/projects", headers=second.headers)).json()
    assert not {p["id"] for p in first_projects} & {p["id"] for p in second_projects}
    foreign = await client.get(f"{API}/projects/{second_projects[0]['id']}", headers=first.headers)
    assert foreign.status_code == 404
    assert await execute("SELECT count(*) FROM users WHERE is_sample") == [(5,)]
    assert await execute(
        "SELECT count(*) FROM users WHERE is_sample AND password_hash IS NOT NULL"
    ) == [(0,)]


async def test_demo_defaults_to_english_and_is_rate_limited(client, monkeypatch):
    monkeypatch.setattr(settings, "demo_rate_limit_per_hour", 2)
    no_body = await client.post(f"{API}/auth/demo")
    assert no_body.status_code == 201 and no_body.json()["user"]["language"] == "en"
    bad = await client.post(f"{API}/auth/demo", json={"language": "xx"})
    assert bad.status_code == 422
    limited = await client.post(f"{API}/auth/demo", json={"language": "en"})
    assert limited.status_code == 429 and error_code(limited) == "rate_limited"


async def test_demo_purge_after_48_hours(client, upload_dir):
    old = await demo(client)
    fresh = await demo(client)
    real = await register(client)
    await create_project(client, real)
    # The old guest also made things of their own.
    await create_project(client, old, name="Guest's own project")
    await client.post(f"{API}/teams", json={"name": "Guest team"}, headers=old.headers)
    assert len(list((upload_dir / "files").iterdir())) == 2

    async with SessionLocal() as session:
        assert await demo_service.purge_expired_sandboxes(session) == 0
    await execute(
        "UPDATE users SET created_at = now() - interval '49 hours' WHERE id = :id", id=old.id
    )
    async with SessionLocal() as session:
        assert await demo_service.purge_expired_sandboxes(session) == 1

    assert (await client.get(f"{API}/users/me", headers=old.headers)).status_code == 401
    assert await execute("SELECT 1 FROM users WHERE id = :id", id=old.id) == []
    assert await execute("SELECT count(*) FROM projects") == [
        (3,)
    ]  # fresh guest's 2 + the real one
    assert await execute("SELECT count(*) FROM teams") == [(1,)]
    assert await execute("SELECT count(*) FROM users WHERE is_sample") == [(5,)]
    assert len(list((upload_dir / "files").iterdir())) == 1
    assert len((await client.get(f"{API}/projects", headers=fresh.headers)).json()) == 2
    assert len((await client.get(f"{API}/projects", headers=real.headers)).json()) == 1

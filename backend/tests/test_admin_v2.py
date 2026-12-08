"""Admin extras: AI usage report, system health and announcements."""

import os
import uuid
from datetime import UTC, datetime, timedelta

import pytest
from starlette.testclient import TestClient

from app.core.config import APP_VERSION, settings
from app.main import app
from app.realtime.hub import hub
from tests.utils import (
    API,
    PASSWORD,
    Account,
    create_project,
    error_code,
    execute,
    logs_for,
    make_admin,
    register,
    set_role,
    unique,
)

ANNOUNCEMENTS = f"{API}/admin/announcements"


async def add_usage(
    user: Account | None, feature: str, cost: float, days_ago: int = 0, count: int = 1
) -> None:
    created = datetime.now(UTC).replace(hour=12, minute=0) - timedelta(days=days_ago)
    for _ in range(count):
        await execute(
            "INSERT INTO ai_usage (id, user_id, feature, model, input_tokens, output_tokens, "
            "cache_read_tokens, cache_write_tokens, cost_usd, created_at) VALUES "
            "(gen_random_uuid(), :user, :feature, 'm', 10, 10, 0, 0, :cost, :created)",
            user=user.id if user else None,
            feature=feature,
            cost=cost,
            created=created,
        )


def iso(moment: datetime) -> str:
    return moment.isoformat()


def now() -> datetime:
    return datetime.now(UTC)


class Broadcasts:
    def __init__(self, monkeypatch) -> None:
        self.events: list[dict] = []
        monkeypatch.setattr(hub, "send_to_all", self.events.append)


@pytest.fixture
def broadcasts(monkeypatch) -> Broadcasts:
    return Broadcasts(monkeypatch)


# --- Access control -----------------------------------------------------------------------------


async def test_admin_extras_are_for_admins_only(client):
    admin = await make_admin(client)
    created = await client.post(ANNOUNCEMENTS, json={"title": "Hello"}, headers=admin.headers)
    announcement_id = created.json()["id"]
    member = await register(client)
    manager = await set_role(await register(client), "manager")
    calls = [
        ("GET", f"{API}/admin/ai-usage", None),
        ("GET", f"{API}/admin/health", None),
        ("GET", ANNOUNCEMENTS, None),
        ("POST", ANNOUNCEMENTS, {"title": "Mine"}),
        ("DELETE", f"{ANNOUNCEMENTS}/{announcement_id}", None),
        ("POST", f"{API}/admin/users/{admin.id}/disable-2fa", None),
    ]
    for method, url, body in calls:
        for account in (member, manager):
            response = await client.request(method, url, json=body, headers=account.headers)
            assert response.status_code == 403, (method, url)
            assert error_code(response) == "forbidden"
        anonymous = await client.request(method, url, json=body)
        assert anonymous.status_code == 401, (method, url)
    assert len(await logs_for(member.id, "access.denied")) == len(calls)
    # Nothing was created or deleted by the rejected calls.
    listed = (await client.get(ANNOUNCEMENTS, headers=admin.headers)).json()
    assert [item["title"] for item in listed] == ["Hello"]


# --- AI usage -----------------------------------------------------------------------------------


async def test_ai_usage_of_an_empty_system(client):
    admin = await make_admin(client)
    response = await client.get(f"{API}/admin/ai-usage", headers=admin.headers)
    assert response.status_code == 200
    body = response.json()
    assert set(body) == {"by_day", "by_feature", "top_users", "budget"}
    today = now().date()
    assert [day["date"] for day in body["by_day"]] == [
        (today - timedelta(days=offset)).isoformat() for offset in range(13, -1, -1)
    ]
    assert all(day == {**day, "requests": 0, "cost_usd": 0} for day in body["by_day"])
    assert body["by_feature"] == [] and body["top_users"] == []
    assert body["budget"] == {"daily_usd": settings.ai_daily_budget_usd, "spent_today_usd": 0}


async def test_ai_usage_report(client):
    admin = await make_admin(client)
    heavy = await register(client, full_name="Heavy User")
    light = await register(client)
    await add_usage(heavy, "plan", 0.5, days_ago=0, count=2)
    await add_usage(heavy, "assistant", 0.25, days_ago=1)
    await add_usage(light, "plan", 0.1, days_ago=2)
    await add_usage(light, "plan", 9.0, days_ago=20)  # outside the default window
    await add_usage(None, "report", 0.2, days_ago=0)  # the account was deleted since

    body = (await client.get(f"{API}/admin/ai-usage", headers=admin.headers)).json()
    days = {day["date"]: day for day in body["by_day"]}
    today = now().date()
    assert len(days) == 14
    assert days[today.isoformat()] == {
        "date": today.isoformat(),
        "requests": 3,
        "cost_usd": 1.2,
    }
    assert days[(today - timedelta(days=1)).isoformat()]["requests"] == 1
    assert days[(today - timedelta(days=2)).isoformat()]["cost_usd"] == 0.1
    assert sum(day["requests"] for day in body["by_day"]) == 5

    assert body["by_feature"] == [
        {"feature": "plan", "requests": 3, "cost_usd": 1.1},
        {"feature": "assistant", "requests": 1, "cost_usd": 0.25},
        {"feature": "report", "requests": 1, "cost_usd": 0.2},
    ]
    assert [(row["user"]["id"], row["requests"], row["cost_usd"]) for row in body["top_users"]] == [
        (heavy.id, 3, 1.25),
        (light.id, 1, 0.1),
    ]
    assert set(body["top_users"][0]["user"]) == {"id", "username", "full_name", "avatar_url"}
    assert body["budget"]["spent_today_usd"] == 1.2

    wide = (await client.get(f"{API}/admin/ai-usage?days=30", headers=admin.headers)).json()
    assert len(wide["by_day"]) == 30
    assert wide["top_users"][0]["user"]["id"] == light.id  # 9.1 USD in the wider window
    one = (await client.get(f"{API}/admin/ai-usage?days=1", headers=admin.headers)).json()
    assert len(one["by_day"]) == 1 and one["by_day"][0]["requests"] == 3


async def test_ai_usage_lists_at_most_ten_users(client):
    admin = await make_admin(client)
    for index in range(12):
        await add_usage(await register(client), "plan", 0.01 * (index + 1))
    body = (await client.get(f"{API}/admin/ai-usage", headers=admin.headers)).json()
    costs = [row["cost_usd"] for row in body["top_users"]]
    assert len(costs) == 10 and costs == sorted(costs, reverse=True) and costs[0] == 0.12


@pytest.mark.parametrize("days", ["0", "91", "-1", "abc"])
async def test_ai_usage_validates_days(client, days):
    admin = await make_admin(client)
    response = await client.get(f"{API}/admin/ai-usage?days={days}", headers=admin.headers)
    assert response.status_code == 422
    assert "days" in response.json()["error"]["fields"]


async def test_ai_usage_accepts_the_longest_window(client):
    admin = await make_admin(client)
    body = (await client.get(f"{API}/admin/ai-usage?days=90", headers=admin.headers)).json()
    assert len(body["by_day"]) == 90


# --- Health -------------------------------------------------------------------------------------


async def test_health_report(client, monkeypatch, tmp_path):
    admin = await make_admin(client)
    project = await create_project(client, admin)
    for size in (1000, 234):
        await execute(
            "INSERT INTO files (id, project_id, filename, storage_name, size, content_type, "
            "uploader_id) VALUES (gen_random_uuid(), :project, 'a.txt', :name, :size, "
            "'text/plain', :user)",
            project=project["id"],
            name=unique("file"),
            size=size,
            user=admin.id,
        )
    monkeypatch.setattr(settings, "backup_dir", "")
    response = await client.get(f"{API}/admin/health", headers=admin.headers)
    assert response.status_code == 200
    body = response.json()
    assert set(body) == {
        "uptime_seconds",
        "version",
        "db_ms",
        "ws_connections",
        "online_users",
        "disk_free_gb",
        "uploads_bytes",
        "last_backup_at",
        "python",
        "postgres",
    }
    assert body["version"] == APP_VERSION
    assert isinstance(body["uptime_seconds"], int) and body["uptime_seconds"] >= 0
    assert 0 < body["db_ms"] < 5000
    assert (body["ws_connections"], body["online_users"]) == (0, 0)
    assert body["disk_free_gb"] > 0
    assert body["uploads_bytes"] == 1234
    assert body["last_backup_at"] is None
    assert body["python"].count(".") == 2 and body["postgres"][0].isdigit()


async def test_health_reports_the_newest_backup(client, monkeypatch, tmp_path):
    admin = await make_admin(client)
    monkeypatch.setattr(settings, "backup_dir", str(tmp_path))
    url = f"{API}/admin/health"
    assert (await client.get(url, headers=admin.headers)).json()["last_backup_at"] is None

    old, new = tmp_path / "db-old.sql.gz", tmp_path / "db-new.sql.gz"
    old.write_bytes(b"x")
    new.write_bytes(b"x")
    (tmp_path / "folder").mkdir()
    os.utime(old, (1_700_000_000, 1_700_000_000))
    os.utime(new, (1_750_000_000, 1_750_000_000))
    reported = (await client.get(url, headers=admin.headers)).json()["last_backup_at"]
    assert datetime.fromisoformat(reported) == datetime.fromtimestamp(1_750_000_000, UTC)

    monkeypatch.setattr(settings, "backup_dir", str(tmp_path / "missing"))
    assert (await client.get(url, headers=admin.headers)).json()["last_backup_at"] is None


def test_health_counts_websocket_connections():
    with TestClient(app) as http:
        username = unique("wsadmin")
        created = http.post(
            f"{API}/auth/register",
            json={"email": f"{username}@example.com", "username": username, "password": PASSWORD},
        ).json()
        headers = {"Authorization": f"Bearer {created['access_token']}"}
        token = created["access_token"]
        with (
            http.websocket_connect(f"{API}/ws?token={token}") as first,
            http.websocket_connect(f"{API}/ws?token={token}") as second,
        ):
            for socket in (first, second):
                socket.send_json({"type": "ping"})
                while socket.receive_json() != {"type": "pong"}:
                    pass
            assert hub.connection_count() == 2 and len(hub.online_user_ids()) == 1
    assert headers and hub.connection_count() == 0


# --- Announcements ------------------------------------------------------------------------------


async def test_create_announcement(client, broadcasts):
    admin = await make_admin(client)
    response = await client.post(
        ANNOUNCEMENTS,
        json={"title": "  Maintenance tonight ", "body": "Back at 23:00", "level": "warning"},
        headers=admin.headers,
    )
    assert response.status_code == 201, response.text
    created = response.json()
    assert set(created) == {"id", "title", "body", "level", "starts_at", "ends_at", "created_at"}
    assert (created["title"], created["body"], created["level"]) == (
        "Maintenance tonight",
        "Back at 23:00",
        "warning",
    )
    assert created["starts_at"] is None and created["ends_at"] is None

    logged = await logs_for(admin.id, "admin.announcement_created")
    assert len(logged) == 1 and logged[0].entity_id == created["id"]
    assert broadcasts.events == [{"type": "announcement.new", "data": {"announcement": created}}]

    member = await register(client)
    active = await client.get(f"{API}/announcements/active", headers=member.headers)
    assert active.status_code == 200 and active.json() == [created]
    assert (await client.get(ANNOUNCEMENTS, headers=admin.headers)).json() == [created]


async def test_announcement_defaults(client, broadcasts):
    admin = await make_admin(client)
    created = (await client.post(ANNOUNCEMENTS, json={"title": "Hi"}, headers=admin.headers)).json()
    assert (created["body"], created["level"]) == ("", "info")


@pytest.mark.parametrize(
    ("payload", "field", "code"),
    [
        ({}, "title", "required"),
        ({"title": "   "}, "title", "too_short"),
        ({"title": "x" * 201}, "title", "too_long"),
        ({"title": "ok", "body": "x" * 2001}, "body", "too_long"),
        ({"title": "ok", "level": "critical"}, "level", "invalid_value"),
        ({"title": "ok", "starts_at": "tomorrow"}, "starts_at", "invalid_format"),
        (
            {"title": "ok", "starts_at": "2030-01-02T00:00:00Z", "ends_at": "2030-01-01T00:00:00Z"},
            "ends_at",
            "invalid_value",
        ),
        (
            {"title": "ok", "starts_at": "2030-01-01T00:00:00Z", "ends_at": "2030-01-01T00:00:00Z"},
            "ends_at",
            "invalid_value",
        ),
    ],
)
async def test_announcement_validation(client, broadcasts, payload, field, code):
    admin = await make_admin(client)
    response = await client.post(ANNOUNCEMENTS, json=payload, headers=admin.headers)
    assert response.status_code == 422, payload
    assert response.json()["error"]["fields"] == {field: code}
    assert broadcasts.events == []
    assert (await client.get(ANNOUNCEMENTS, headers=admin.headers)).json() == []


async def test_announcement_limits_are_inclusive(client, broadcasts):
    admin = await make_admin(client)
    response = await client.post(
        ANNOUNCEMENTS, json={"title": "x" * 200, "body": "y" * 2000}, headers=admin.headers
    )
    assert response.status_code == 201


async def test_only_announcements_inside_their_window_are_active(client, broadcasts):
    admin = await make_admin(client)
    hour = timedelta(hours=1)
    windows = {
        "open": {},
        "started": {"starts_at": iso(now() - hour)},
        "running": {"starts_at": iso(now() - hour), "ends_at": iso(now() + hour)},
        "until": {"ends_at": iso(now() + hour)},
        "scheduled": {"starts_at": iso(now() + hour)},
        "later": {"starts_at": iso(now() + hour), "ends_at": iso(now() + 2 * hour)},
        "over": {"ends_at": iso(now() - hour)},
        "past": {"starts_at": iso(now() - 2 * hour), "ends_at": iso(now() - hour)},
    }
    for title, window in windows.items():
        created = await client.post(
            ANNOUNCEMENTS, json={"title": title, **window}, headers=admin.headers
        )
        assert created.status_code == 201, created.text

    member = await register(client)
    active = (await client.get(f"{API}/announcements/active", headers=member.headers)).json()
    assert [item["title"] for item in active] == ["until", "running", "started", "open"]
    # Only the ones that are visible right now were broadcast.
    assert [event["data"]["announcement"]["title"] for event in broadcasts.events] == [
        "open",
        "started",
        "running",
        "until",
    ]
    everything = (await client.get(ANNOUNCEMENTS, headers=admin.headers)).json()
    assert [item["title"] for item in everything] == list(reversed(windows))


async def test_timestamps_without_an_offset_are_utc(client, broadcasts):
    admin = await make_admin(client)
    created = await client.post(
        ANNOUNCEMENTS,
        json={"title": "Naive", "starts_at": "2030-05-01T10:00:00", "ends_at": "2030-05-02T10:00"},
        headers=admin.headers,
    )
    assert created.status_code == 201
    assert datetime.fromisoformat(created.json()["starts_at"]) == datetime(
        2030, 5, 1, 10, tzinfo=UTC
    )


async def test_active_announcements_require_login(client):
    assert (await client.get(f"{API}/announcements/active")).status_code == 401


async def test_delete_announcement(client, broadcasts):
    admin = await make_admin(client)
    keep = (await client.post(ANNOUNCEMENTS, json={"title": "Keep"}, headers=admin.headers)).json()
    drop = (await client.post(ANNOUNCEMENTS, json={"title": "Drop"}, headers=admin.headers)).json()
    broadcasts.events.clear()

    response = await client.delete(f"{ANNOUNCEMENTS}/{drop['id']}", headers=admin.headers)
    assert response.status_code == 204
    assert broadcasts.events == [{"type": "announcement.deleted", "data": {"id": drop["id"]}}]
    logged = await logs_for(admin.id, "admin.announcement_deleted")
    assert len(logged) == 1 and logged[0].entity_id == drop["id"]

    member = await register(client)
    active = (await client.get(f"{API}/announcements/active", headers=member.headers)).json()
    assert [item["id"] for item in active] == [keep["id"]]
    assert (
        await client.delete(f"{ANNOUNCEMENTS}/{drop['id']}", headers=admin.headers)
    ).status_code == 404
    assert (
        await client.delete(f"{ANNOUNCEMENTS}/{uuid.uuid4()}", headers=admin.headers)
    ).status_code == 404
    assert (await client.delete(f"{ANNOUNCEMENTS}/nope", headers=admin.headers)).status_code == 422


async def test_announcement_survives_the_deletion_of_its_author(client, broadcasts):
    admin, other_admin = await make_admin(client), await make_admin(client)
    await client.post(ANNOUNCEMENTS, json={"title": "Stays"}, headers=other_admin.headers)
    removed = await client.delete(f"{API}/admin/users/{other_admin.id}", headers=admin.headers)
    assert removed.status_code == 204
    listed = (await client.get(ANNOUNCEMENTS, headers=admin.headers)).json()
    assert [item["title"] for item in listed] == ["Stays"]


def test_new_announcement_reaches_every_connected_client():
    """End to end over a real WebSocket: members hear about it, whoever published it."""
    with TestClient(app) as http:

        def signup(prefix: str) -> dict:
            username = unique(prefix)
            body = http.post(
                f"{API}/auth/register",
                json={
                    "email": f"{username}@example.com",
                    "username": username,
                    "password": PASSWORD,
                },
            ).json()
            return {"id": body["user"]["id"], "token": body["access_token"]}

        def drain(socket) -> list[dict]:
            socket.send_json({"type": "ping"})
            received = []
            while (event := socket.receive_json()) != {"type": "pong"}:
                received.append(event)
            return received

        admin, member = signup("boss"), signup("member")
        headers = {"Authorization": f"Bearer {admin['token']}"}
        # The role is read from the database on every request, so the token stays valid.
        http.portal.call(_make_admin, admin["id"])
        with http.websocket_connect(f"{API}/ws?token={member['token']}") as socket:
            drain(socket)
            created = http.post(ANNOUNCEMENTS, json={"title": "Live"}, headers=headers)
            assert created.status_code == 201, created.text
            scheduled = http.post(
                ANNOUNCEMENTS,
                json={"title": "Later", "starts_at": iso(now() + timedelta(days=1))},
                headers=headers,
            )
            assert scheduled.status_code == 201
            events = [e for e in drain(socket) if e["type"].startswith("announcement.")]
            assert events == [
                {"type": "announcement.new", "data": {"announcement": created.json()}}
            ]
            deleted = http.delete(f"{ANNOUNCEMENTS}/{created.json()['id']}", headers=headers)
            assert deleted.status_code == 204
            events = [e for e in drain(socket) if e["type"].startswith("announcement.")]
            assert events == [
                {"type": "announcement.deleted", "data": {"id": created.json()["id"]}}
            ]


async def _make_admin(user_id: str) -> None:
    await execute("UPDATE users SET role = 'admin' WHERE id = :id", id=user_id)

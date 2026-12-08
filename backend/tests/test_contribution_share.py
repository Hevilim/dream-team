"""Contribution analytics, the AI contribution report and supervisor share links (v2, D6)."""

import hashlib
import json
import uuid
from datetime import timedelta

import pytest
from sqlalchemy import event

from app.ai.contribution_ai import ContributionReportOutput, MemberNoteOutput
from app.core.config import settings
from app.core.database import SessionLocal, engine
from app.models import TaskComment
from app.services import contribution as contribution_service
from tests.utils import (
    API,
    add_member,
    create_project,
    create_task,
    create_team,
    error_code,
    execute,
    join_team,
    logs_for,
    make_admin,
    register,
    utc_today,
)

PROGRESS_KEYS = {
    "total": None,
    "done": None,
    "in_progress": None,
    "not_done": None,
    "overdue": None,
    "progress_percent": None,
}
USER_KEYS = {"id": None, "username": None, "full_name": None, "avatar_url": None}
CONTRIBUTION_KEYS = {
    "members": [
        {
            "user": USER_KEYS,
            "tasks_done": None,
            "tasks_total": None,
            "tasks_overdue": None,
            "on_time_rate": None,
            "estimate_hours_done": None,
            "comments": None,
            "messages": None,
            "files": None,
            "share_percent": None,
            "last_active_at": None,
        }
    ],
    "timeline": [{"week_start": None, "by_user": [{"user_id": None, "done": None}]}],
    "fairness": {"gini": None, "verdict": None},
}
# The complete public contract of GET /public/share/{token}: nothing else may ever appear.
PUBLIC_KEYS = {
    "project": {
        "name": None,
        "description": None,
        "start_date": None,
        "deadline": None,
        "color": None,
    },
    "progress": PROGRESS_KEYS,
    "members": [{"user": USER_KEYS, "progress": PROGRESS_KEYS}],
    "tasks": [
        {"title": None, "status": None, "priority": None, "deadline": None, "assignee": USER_KEYS}
    ],
    "completed_by_day": [{"date": None, "count": None}],
    "generated_at": None,
}


def assert_only_keys(value, spec, path="$") -> None:
    """Recursively require that ``value`` has exactly the keys of ``spec`` at every level."""
    if spec is None:
        assert not isinstance(value, dict | list), f"{path}: unexpected nested value {value!r}"
        return
    if isinstance(spec, list):
        assert isinstance(value, list), path
        for index, item in enumerate(value):
            assert_only_keys(item, spec[0], f"{path}[{index}]")
        return
    if value is None:  # a nullable object (an unassigned task)
        return
    assert isinstance(value, dict), path
    assert set(value) == set(spec), f"{path}: {sorted(set(value) ^ set(spec))}"
    for key, item in value.items():
        assert_only_keys(item, spec[key], f"{path}.{key}")


async def add_comment(task_id: str, author_id: str, body: str = "Looks good") -> None:
    async with SessionLocal() as session:
        session.add(
            TaskComment(task_id=uuid.UUID(task_id), author_id=uuid.UUID(author_id), body=body)
        )
        await session.commit()


async def set_task(task_id: str, **columns) -> None:
    assignments = ", ".join(f"{name} = :{name}" for name in columns)
    await execute(f"UPDATE tasks SET {assignments} WHERE id = :id", id=task_id, **columns)


async def complete(client, account, task_id: str) -> None:
    response = await client.patch(
        f"{API}/tasks/{task_id}", json={"status": "done"}, headers=account.headers
    )
    assert response.status_code == 200, response.text


async def post_message(client, account, project_id: str, body: str) -> None:
    response = await client.post(
        f"{API}/projects/{project_id}/messages", json={"body": body}, headers=account.headers
    )
    assert response.status_code == 201, response.text


async def upload(client, account, project_id: str, name: str = "notes.txt") -> None:
    response = await client.post(
        f"{API}/projects/{project_id}/files",
        files={"file": (name, b"hello", "text/plain")},
        headers=account.headers,
    )
    assert response.status_code == 201, response.text


async def team_project(client):
    """A project with a manager and two members: ``(manager, alice, bob, project)``."""
    manager = await register(client)
    alice = await register(client, full_name="Alice A")
    bob = await register(client, full_name="Bob B")
    project = await create_project(client, manager, name="Thesis")
    await add_member(client, manager, project["id"], alice.id)
    await add_member(client, manager, project["id"], bob.id)
    return manager, alice, bob, project


async def worked_project(client):
    """The scenario most tests use; see ``test_contribution_numbers`` for the expected values."""
    manager, alice, bob, project = await team_project(client)
    pid = project["id"]
    today = utc_today()

    hours = await create_task(client, manager, pid, "Write chapter", assignee_id=alice.id)
    await set_task(hours["id"], estimate_hours=6, deadline=today + timedelta(days=1))
    await complete(client, alice, hours["id"])

    late = await create_task(
        client, manager, pid, "Collect data", assignee_id=alice.id, priority="high"
    )
    await complete(client, alice, late["id"])
    await set_task(late["id"], deadline=today - timedelta(days=1))

    overdue = await create_task(client, manager, pid, "Slides", assignee_id=alice.id)
    await set_task(overdue["id"], deadline=today - timedelta(days=2))

    old = await create_task(client, manager, pid, "Survey", assignee_id=bob.id, priority="low")
    await complete(client, bob, old["id"])
    await execute(
        "UPDATE tasks SET completed_at = now() - interval '14 days' WHERE id = :id", id=old["id"]
    )

    nobody = await create_task(
        client, manager, pid, "Secret plan", priority="high", description="internal details"
    )
    await complete(client, manager, nobody["id"])

    await post_message(client, alice, pid, "First message")
    await post_message(client, alice, pid, "Second message")
    await upload(client, bob, pid)
    await add_comment(hours["id"], manager.id)
    return manager, alice, bob, project


async def get_contribution(client, account, project_id: str) -> dict:
    response = await client.get(
        f"{API}/projects/{project_id}/contribution", headers=account.headers
    )
    assert response.status_code == 200, response.text
    return response.json()


async def create_link(client, manager, project_id: str, **payload) -> dict:
    payload.setdefault("include_contribution", False)
    response = await client.post(
        f"{API}/projects/{project_id}/share", json=payload, headers=manager.headers
    )
    assert response.status_code == 201, response.text
    return response.json()


# --- contribution ---


async def test_contribution_numbers(client):
    manager, alice, bob, project = await worked_project(client)
    body = await get_contribution(client, bob, project["id"])  # any member may read it
    assert_only_keys(body, CONTRIBUTION_KEYS)

    members = {row["user"]["id"]: row for row in body["members"]}
    assert set(members) == {manager.id, alice.id, bob.id}

    a = members[alice.id]
    assert (a["tasks_total"], a["tasks_done"], a["tasks_overdue"]) == (3, 2, 1)
    assert a["on_time_rate"] == 50  # two done tasks with a deadline, one of them late
    assert a["estimate_hours_done"] == 6.0
    assert (a["comments"], a["messages"], a["files"]) == (0, 2, 0)
    assert a["share_percent"] == 90.0  # weights: 6 h + high (3) against Bob's low (1)
    assert a["last_active_at"] is not None

    b = members[bob.id]
    assert (b["tasks_total"], b["tasks_done"], b["tasks_overdue"]) == (1, 1, 0)
    assert b["on_time_rate"] == 0  # no done task with a deadline
    assert (b["comments"], b["messages"], b["files"]) == (0, 0, 1)
    assert b["share_percent"] == 10.0

    m = members[manager.id]
    assert (m["tasks_total"], m["tasks_done"], m["share_percent"]) == (0, 0, 0.0)
    assert m["comments"] == 1
    assert m["last_active_at"] is not None  # the comment counts as activity

    assert sum(row["share_percent"] for row in body["members"]) == pytest.approx(100, abs=0.2)
    assert body["fairness"] == {"gini": 0.6, "verdict": "very_uneven"}


async def test_contribution_timeline_is_eight_zero_filled_weeks(client):
    _, alice, bob, project = await worked_project(client)
    body = await get_contribution(client, alice, project["id"])
    timeline = body["timeline"]
    assert len(timeline) == 8
    this_monday = utc_today() - timedelta(days=utc_today().weekday())
    assert [week["week_start"] for week in timeline] == [
        (this_monday - timedelta(weeks=7 - index)).isoformat() for index in range(8)
    ]
    for week in timeline:
        assert len(week["by_user"]) == 3  # every member in every week

    def done(week: dict, user_id: str) -> int:
        return next(entry["done"] for entry in week["by_user"] if entry["user_id"] == user_id)

    assert done(timeline[-1], alice.id) == 2
    old_week = utc_today() - timedelta(days=14)
    old_monday = (old_week - timedelta(days=old_week.weekday())).isoformat()
    assert sum(done(week, bob.id) for week in timeline) == 1
    assert done(next(w for w in timeline if w["week_start"] == old_monday), bob.id) == 1
    assert sum(entry["done"] for week in timeline for entry in week["by_user"]) == 3


async def test_contribution_without_completed_work_is_balanced(client):
    manager, alice, _, project = await team_project(client)
    await create_task(client, manager, project["id"], "Open task", assignee_id=alice.id)
    body = await get_contribution(client, manager, project["id"])
    assert [row["share_percent"] for row in body["members"]] == [0.0, 0.0, 0.0]
    assert [row["on_time_rate"] for row in body["members"]] == [0, 0, 0]
    assert all(row["last_active_at"] is None for row in body["members"])
    assert body["fairness"] == {"gini": 0.0, "verdict": "balanced"}


async def test_single_member_project_is_balanced(client):
    owner = await register(client)
    project = await create_project(client, owner)
    task = await create_task(client, owner, project["id"], "Solo", assignee_id=owner.id)
    await complete(client, owner, task["id"])
    body = await get_contribution(client, owner, project["id"])
    assert body["members"][0]["share_percent"] == 100.0
    assert body["fairness"] == {"gini": 0.0, "verdict": "balanced"}


async def test_contribution_counts_team_members_and_ignores_system_messages(client):
    manager = await register(client)
    teammate = await register(client)
    team = await create_team(client, manager)
    await join_team(client, manager, team["id"], teammate)
    project = await create_project(client, manager)
    response = await client.post(
        f"{API}/projects/{project['id']}/teams",
        json={"team_id": team["id"]},
        headers=manager.headers,
    )
    assert response.status_code == 201, response.text
    await post_message(client, teammate, project["id"], "Hello")
    await execute("UPDATE messages SET kind = 'system' WHERE project_id = :pid", pid=project["id"])
    body = await get_contribution(client, manager, project["id"])
    members = {row["user"]["id"]: row for row in body["members"]}
    assert set(members) == {manager.id, teammate.id}
    assert members[teammate.id]["messages"] == 0  # only user-kind messages count


def test_gini_and_verdict():
    assert contribution_service.gini([]) == 0.0
    assert contribution_service.gini([100.0]) == 0.0
    assert contribution_service.gini([0.0, 0.0]) == 0.0
    assert contribution_service.gini([50.0, 50.0]) == 0.0
    assert contribution_service.gini([100.0, 0.0]) == 0.5
    assert contribution_service.gini([40.0, 30.0, 30.0]) == 0.07
    assert contribution_service.verdict_for(0.19) == "balanced"
    assert contribution_service.verdict_for(0.2) == "uneven"
    assert contribution_service.verdict_for(0.39) == "uneven"
    assert contribution_service.verdict_for(0.4) == "very_uneven"


async def test_contribution_access_control(client):
    manager, alice, _, project = await team_project(client)
    outsider = await register(client)
    url = f"{API}/projects/{project['id']}/contribution"
    assert (await client.get(url)).status_code == 401
    assert (await client.get(url, headers=outsider.headers)).status_code == 404
    assert (await client.get(url, headers=alice.headers)).status_code == 200
    missing = f"{API}/projects/{uuid.uuid4()}/contribution"
    assert (await client.get(missing, headers=manager.headers)).status_code == 404


class StatementCounter:
    def __init__(self) -> None:
        self.count = 0

    def __call__(self, *_) -> None:
        self.count += 1

    def __enter__(self):
        event.listen(engine.sync_engine, "before_cursor_execute", self)
        return self

    def __exit__(self, *_) -> None:
        event.remove(engine.sync_engine, "before_cursor_execute", self)


async def test_contribution_and_public_page_use_a_fixed_number_of_queries(client):
    manager, _alice, _bob, project = await worked_project(client)
    pid = project["id"]
    link = await create_link(client, manager, pid, include_contribution=True)

    async def measure() -> tuple[int, int]:
        with StatementCounter() as analytics:
            await get_contribution(client, manager, pid)
        with StatementCounter() as public:
            assert (await client.get(f"{API}/public/share/{link['token']}")).status_code == 200
        return analytics.count, public.count

    before = await measure()
    for index in range(12):
        newcomer = await register(client)
        await add_member(client, manager, pid, newcomer.id)
        task = await create_task(client, manager, pid, f"Extra {index}", assignee_id=newcomer.id)
        await complete(client, newcomer, task["id"])
        await post_message(client, newcomer, pid, "hi")
        await add_comment(task["id"], newcomer.id)
    assert await measure() == before


# --- AI contribution report ---


async def test_ai_contribution_report(client, ai):
    manager, alice, bob, project = await worked_project(client)
    stranger_id = str(uuid.uuid4())
    ai.outputs[ContributionReportOutput] = ContributionReportOutput(
        summary="Alice carries most of the work — Bob has done less.",
        per_member=[
            MemberNoteOutput(user_id=alice.id, note="Did 90% – two tasks."),
            MemberNoteOutput(user_id=stranger_id, note="Not a member."),
            MemberNoteOutput(user_id="not-a-uuid", note="Garbage."),
            MemberNoteOutput(user_id=bob.id, note="One small task."),
            MemberNoteOutput(user_id=bob.id, note="Duplicate."),
        ],
        suggestions=["Move the slides task to Bob.", "  "],
    )
    response = await client.post(
        f"{API}/projects/{project['id']}/ai/contribution-report", headers=manager.headers
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert set(body) == {"generated_at", "summary", "per_member", "suggestions"}
    assert body["summary"] == "Alice carries most of the work - Bob has done less."
    assert body["per_member"] == [
        {"user_id": alice.id, "note": "Did 90% - two tasks."},
        {"user_id": bob.id, "note": "One small task."},
    ]
    assert body["suggestions"] == ["Move the slides task to Bob."]

    call = ai.calls[-1]
    assert call["model"] == settings.ai_model_smart
    content = call["messages"][0]["content"]
    assert "<project_data>" in content and alice.id in content
    assert "share of completed work 90.0%" in content
    assert "@example.com" not in content  # numbers and names only
    assert "internal details" not in content
    usage = await execute("SELECT feature FROM ai_usage WHERE user_id = :uid", uid=manager.id)
    assert [row.feature for row in usage] == ["contribution_report"]


async def test_ai_contribution_report_is_manager_only(client, ai):
    _manager, alice, _, project = await team_project(client)
    outsider = await register(client)
    url = f"{API}/projects/{project['id']}/ai/contribution-report"
    denied = await client.post(url, headers=alice.headers)
    assert denied.status_code == 403
    assert (await client.post(url, headers=outsider.headers)).status_code == 404
    assert ai.calls == []
    assert await logs_for(alice.id, "access.denied")


async def test_ai_contribution_report_needs_ai(client):
    manager, _, _, project = await team_project(client)
    response = await client.post(
        f"{API}/projects/{project['id']}/ai/contribution-report", headers=manager.headers
    )
    assert response.status_code == 503
    assert error_code(response) == "ai_unavailable"


# --- share links: management ---


async def test_share_link_lifecycle(client):
    manager, _, _, project = await team_project(client)
    url = f"{API}/projects/{project['id']}/share"

    empty = await client.get(url, headers=manager.headers)
    assert empty.status_code == 200 and empty.json() is None

    link = await create_link(client, manager, project["id"], expires_in_days=7)
    assert set(link) == {
        "token",
        "url",
        "include_contribution",
        "expires_at",
        "created_at",
        "views",
    }
    assert link["url"] == f"{settings.frontend_url}/share/{link['token']}"
    assert link["include_contribution"] is False
    assert link["views"] == 0
    assert link["expires_at"] is not None
    assert len(link["token"]) >= 43  # 32 random bytes, URL-safe base64

    shown = await client.get(url, headers=manager.headers)
    assert shown.json() == link

    # Only the hash and an encrypted copy are stored.
    row = (
        await execute(
            "SELECT token, token_hash FROM share_links WHERE project_id = :pid", pid=project["id"]
        )
    )[0]
    assert row.token_hash == hashlib.sha256(link["token"].encode()).hexdigest()
    assert link["token"] not in row.token

    deleted = await client.delete(url, headers=manager.headers)
    assert deleted.status_code == 204
    assert (await client.get(url, headers=manager.headers)).json() is None
    assert (await client.delete(url, headers=manager.headers)).status_code == 204  # idempotent

    assert len(await logs_for(manager.id, "project.share_created")) == 1
    assert len(await logs_for(manager.id, "project.share_revoked")) == 1


async def test_share_link_management_is_manager_only(client):
    manager, alice, _, project = await team_project(client)
    outsider = await register(client)
    admin = await make_admin(client)
    url = f"{API}/projects/{project['id']}/share"
    link = await create_link(client, manager, project["id"])

    # A plain member must not even learn the token.
    for method, kwargs in (
        ("GET", {}),
        ("POST", {"json": {"include_contribution": True}}),
        ("DELETE", {}),
    ):
        denied = await client.request(method, url, headers=alice.headers, **kwargs)
        assert denied.status_code == 403, method
        assert link["token"] not in denied.text
        hidden = await client.request(method, url, headers=outsider.headers, **kwargs)
        assert hidden.status_code == 404, method
        assert (await client.request(method, url, **kwargs)).status_code == 401
    assert len(await logs_for(alice.id, "access.denied")) == 3

    # Nothing changed, and an admin passes as a manager.
    assert (await client.get(url, headers=admin.headers)).json() == link
    assert (await client.get(f"{API}/public/share/{link['token']}")).status_code == 200


async def test_share_link_validation(client):
    manager, _, _, project = await team_project(client)
    url = f"{API}/projects/{project['id']}/share"
    for payload, field in (
        ({}, "include_contribution"),
        ({"include_contribution": True, "expires_in_days": 0}, "expires_in_days"),
        ({"include_contribution": True, "expires_in_days": 366}, "expires_in_days"),
    ):
        response = await client.post(url, json=payload, headers=manager.headers)
        assert response.status_code == 422, payload
        assert field in response.json()["error"]["fields"]
    unlimited = await create_link(client, manager, project["id"])
    assert unlimited["expires_at"] is None


async def test_replacing_the_link_invalidates_the_old_token(client):
    manager, _, _, project = await team_project(client)
    first = await create_link(client, manager, project["id"])
    assert (await client.get(f"{API}/public/share/{first['token']}")).status_code == 200

    second = await create_link(client, manager, project["id"], include_contribution=True)
    assert second["token"] != first["token"]
    assert second["views"] == 0
    assert (await client.get(f"{API}/public/share/{first['token']}")).status_code == 404
    assert (await client.get(f"{API}/public/share/{second['token']}")).status_code == 200
    rows = await execute("SELECT id FROM share_links WHERE project_id = :pid", pid=project["id"])
    assert len(rows) == 1


# --- share links: the public page ---


async def test_public_page_contains_only_whitelisted_fields(client):
    manager, alice, bob, project = await worked_project(client)
    await client.patch(
        f"{API}/users/me",
        json={"phone": "+7 701 000 00 00", "bio": "private bio"},
        headers=alice.headers,
    )
    link = await create_link(client, manager, project["id"])

    response = await client.get(f"{API}/public/share/{link['token']}")  # no Authorization
    assert response.status_code == 200, response.text
    body = response.json()

    assert_only_keys(body, PUBLIC_KEYS)
    assert "contribution" not in body
    assert body["project"] == {
        "name": "Thesis",
        "description": project["description"],
        "start_date": project["start_date"],
        "deadline": project["deadline"],
        "color": project["color"],
    }
    assert body["progress"]["total"] == 5 and body["progress"]["done"] == 4
    assert {m["user"]["id"] for m in body["members"]} == {manager.id, alice.id, bob.id}
    assert len(body["completed_by_day"]) == 14
    assert len(body["tasks"]) == 5
    # Board order: open tasks first, done ones last.
    assert [task["status"] for task in body["tasks"]] == [
        "not_done",
        "done",
        "done",
        "done",
        "done",
    ]
    assert body["tasks"][0]["assignee"]["id"] == alice.id
    assert any(task["assignee"] is None for task in body["tasks"])

    # Nothing private anywhere in the raw body.
    raw = response.text
    assert "@" not in raw
    for secret in (
        "example.com",
        "internal details",  # a task description
        "First message",  # chat
        "notes.txt",  # files
        "Looks good",  # a comment
        "private bio",
        "701 000",
        link["token"],
        project["id"],
    ):
        assert secret not in raw, secret
    task_ids = [row.id for row in await execute("SELECT id FROM tasks")]
    assert not any(str(task_id) in raw for task_id in task_ids)

    assert response.headers["cache-control"] == "no-store"
    assert response.headers["x-robots-tag"] == "noindex"


async def test_public_page_contribution_only_when_enabled(client):
    manager, _, _, project = await worked_project(client)
    without = await create_link(client, manager, project["id"], include_contribution=False)
    body = (await client.get(f"{API}/public/share/{without['token']}")).json()
    assert "contribution" not in body

    with_it = await create_link(client, manager, project["id"], include_contribution=True)
    response = await client.get(f"{API}/public/share/{with_it['token']}")
    body = response.json()
    assert_only_keys(body, {**PUBLIC_KEYS, "contribution": CONTRIBUTION_KEYS})
    assert body["contribution"]["fairness"]["verdict"] == "very_uneven"
    assert body["contribution"] == json.loads(
        json.dumps(await get_contribution(client, manager, project["id"]))
    )
    assert "@" not in response.text


async def test_unknown_revoked_and_expired_tokens_are_indistinguishable(client):
    manager, _, _, project = await team_project(client)
    link = await create_link(client, manager, project["id"], expires_in_days=1)
    public = f"{API}/public/share/{link['token']}"
    assert (await client.get(public)).status_code == 200

    unknown = await client.get(f"{API}/public/share/{'x' * 43}")
    assert unknown.status_code == 404 and error_code(unknown) == "not_found"
    assert unknown.headers["x-robots-tag"] == "noindex"
    assert (await client.get(f"{API}/public/share/{'y' * 5000}")).status_code == 404
    # The stored hash itself is not a token.
    token_hash = hashlib.sha256(link["token"].encode()).hexdigest()
    assert (await client.get(f"{API}/public/share/{token_hash}")).status_code == 404

    await execute(
        "UPDATE share_links SET expires_at = now() - interval '1 second' WHERE project_id = :pid",
        pid=project["id"],
    )
    expired = await client.get(public)
    assert expired.status_code == 404
    assert expired.json() == unknown.json()
    # An expired link is still visible to the manager, who can replace it.
    shown = await client.get(f"{API}/projects/{project['id']}/share", headers=manager.headers)
    assert shown.json()["token"] == link["token"]

    await execute(
        "UPDATE share_links SET expires_at = now() + interval '1 hour' WHERE project_id = :pid",
        pid=project["id"],
    )
    assert (await client.get(public)).status_code == 200
    await client.delete(f"{API}/projects/{project['id']}/share", headers=manager.headers)
    revoked = await client.get(public)
    assert revoked.status_code == 404
    assert revoked.json() == unknown.json()


async def test_public_page_counts_views_and_serves_archived_projects(client):
    manager, _, _, project = await team_project(client)
    link = await create_link(client, manager, project["id"])
    public = f"{API}/public/share/{link['token']}"
    for _ in range(3):
        assert (await client.get(public)).status_code == 200
    await client.get(f"{API}/public/share/{'z' * 43}")  # a miss is not a view
    shown = await client.get(f"{API}/projects/{project['id']}/share", headers=manager.headers)
    assert shown.json()["views"] == 3

    archived = await client.patch(
        f"{API}/projects/{project['id']}", json={"status": "archived"}, headers=manager.headers
    )
    assert archived.status_code == 200
    assert (await client.get(public)).status_code == 200

    deleted = await client.delete(f"{API}/projects/{project['id']}", headers=manager.headers)
    assert deleted.status_code == 204
    assert (await client.get(public)).status_code == 404


async def test_public_page_is_rate_limited_per_ip(client, monkeypatch):
    manager, _, _, project = await team_project(client)
    link = await create_link(client, manager, project["id"])
    monkeypatch.setattr(settings, "public_rate_limit_per_minute", 3)
    public = f"{API}/public/share/{link['token']}"
    for _ in range(3):
        assert (await client.get(public)).status_code == 200
    limited = await client.get(public)
    assert limited.status_code == 429
    assert error_code(limited) == "rate_limited"
    assert "retry-after" in limited.headers
    # Guessing tokens is throttled by the same budget.
    assert (await client.get(f"{API}/public/share/{'q' * 43}")).status_code == 429
    shown = await client.get(f"{API}/projects/{project['id']}/share", headers=manager.headers)
    assert shown.json()["views"] == 3


async def test_public_page_limits_the_task_list(client, monkeypatch):
    from app.services import share

    manager, _, _, project = await team_project(client)
    for index in range(4):
        await create_task(client, manager, project["id"], f"Task {index}")
    monkeypatch.setattr(share, "PUBLIC_TASK_LIMIT", 3)
    link = await create_link(client, manager, project["id"])
    body = (await client.get(f"{API}/public/share/{link['token']}")).json()
    assert len(body["tasks"]) == 3
    assert body["progress"]["total"] == 4

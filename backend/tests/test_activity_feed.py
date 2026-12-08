"""Activity feed: one project and across projects, pagination and isolation."""

import uuid
from contextlib import contextmanager

import pytest
from sqlalchemy import event

from app.core.database import engine
from tests.utils import (
    API,
    add_member,
    create_project,
    create_task,
    create_team,
    error_code,
    execute,
    join_team,
    make_admin,
    register,
    unique,
)


@contextmanager
def count_queries():
    statements = []

    def record(conn, cursor, statement, *args):
        statements.append(statement)

    event.listen(engine.sync_engine, "before_cursor_execute", record)
    try:
        yield statements
    finally:
        event.remove(engine.sync_engine, "before_cursor_execute", record)


@pytest.fixture
async def setup(client):
    owner = await register(client, unique("feed_owner"))
    member = await register(client, unique("feed_member"))
    outsider = await register(client, unique("feed_outsider"))
    project = await create_project(client, owner, name="Alpha", color="#10b981")
    await add_member(client, owner, project["id"], member.id)
    return owner, member, outsider, project


async def feed(client, account, project_id=None, **params) -> list[dict]:
    path = f"/projects/{project_id}/activity" if project_id else "/activity"
    response = await client.get(f"{API}{path}", params=params, headers=account.headers)
    assert response.status_code == 200, response.text
    return response.json()


async def test_project_feed_shape_and_order(client, setup):
    owner, member, _, project = setup
    task = await create_task(client, owner, project["id"], "Write intro", assignee_id=member.id)
    moved = await client.patch(
        f"{API}/tasks/{task['id']}", json={"status": "done"}, headers=member.headers
    )
    assert moved.status_code == 200

    events = await feed(client, member, project["id"])
    assert [item["type"] for item in events] == [
        "task_done",
        "task_created",
        "member_joined",
        "project_created",
    ]
    for item in events:
        assert set(item) == {"id", "actor", "type", "data", "created_at"}
    assert events[0]["actor"]["id"] == member.id
    assert set(events[0]["actor"]) == {"id", "username", "full_name", "avatar_url"}
    assert events[0]["data"] == {"task_id": task["id"], "task_title": "Write intro"}
    assert events[3]["actor"]["id"] == owner.id
    assert events[3]["data"] == {"project_name": "Alpha"}
    stamps = [item["created_at"] for item in events]
    assert stamps == sorted(stamps, reverse=True)


async def test_event_of_a_deleted_user_keeps_a_null_actor(client, setup):
    owner, _, _, project = setup
    await execute(
        "INSERT INTO project_events (id, project_id, actor_id, type, data) "
        "VALUES (:id, :pid, NULL, 'task_deleted', '{\"task_title\": \"Old\"}')",
        id=str(uuid.uuid4()),
        pid=project["id"],
    )
    events = await feed(client, owner, project["id"])
    by_type = {item["type"]: item for item in events}
    assert by_type["task_deleted"]["actor"] is None
    assert by_type["task_deleted"]["data"] == {"task_title": "Old"}


async def test_pagination_with_before_and_limit(client, setup):
    owner, _, _, project = setup
    pid = project["id"]
    for index in range(8):
        await create_task(client, owner, pid, f"Task {index}")
    everything = await feed(client, owner, pid, limit=100)
    assert len(everything) == 10  # 8 tasks + member_joined + project_created

    collected, before = [], None
    while True:
        params = {"limit": 3, **({"before": before} if before else {})}
        page = await feed(client, owner, pid, **params)
        if not page:
            break
        assert len(page) <= 3
        collected += page
        before = page[-1]["id"]
    assert collected == everything

    assert len(await feed(client, owner, pid)) == 10  # default limit 30
    assert await feed(client, owner, pid, before=everything[-1]["id"]) == []
    assert len(await feed(client, owner, pid, limit=1)) == 1

    for params in ({"limit": 0}, {"limit": 101}, {"limit": "many"}, {"before": "nope"}):
        response = await client.get(
            f"{API}/projects/{pid}/activity", params=params, headers=owner.headers
        )
        assert response.status_code == 422, params
        assert list(response.json()["error"]["fields"]) == [next(iter(params))]
    unknown = await client.get(
        f"{API}/projects/{pid}/activity",
        params={"before": str(uuid.uuid4())},
        headers=owner.headers,
    )
    assert unknown.status_code == 422
    assert unknown.json()["error"]["fields"] == {"before": "invalid_value"}


async def test_pagination_is_stable_when_timestamps_are_equal(client, setup):
    owner, _, _, project = setup
    for index in range(7):
        await create_task(client, owner, project["id"], f"Task {index}")
    await execute(
        "UPDATE project_events SET created_at = '2026-01-01T00:00:00Z' WHERE project_id = :pid",
        pid=project["id"],
    )
    everything = await feed(client, owner, project["id"], limit=100)
    assert len(everything) == 9
    for path_project in (project["id"], None):
        collected, before = [], None
        for _ in range(6):
            params = {"limit": 2, **({"before": before} if before else {})}
            page = await feed(client, owner, path_project, **params)
            if not page:
                break
            collected += page
            before = page[-1]["id"]
        assert [item["id"] for item in collected] == [item["id"] for item in everything]


async def test_project_feed_is_closed_to_outsiders(client, setup):
    owner, _, outsider, project = setup
    url = f"{API}/projects/{project['id']}/activity"
    response = await client.get(url, headers=outsider.headers)
    assert response.status_code == 404
    assert error_code(response) == "not_found"
    assert (await client.get(url)).status_code == 401
    assert (await client.get(f"{API}/activity")).status_code == 401
    missing = await client.get(f"{API}/projects/{uuid.uuid4()}/activity", headers=owner.headers)
    assert missing.status_code == 404


async def test_cursor_from_a_foreign_project_is_rejected(client, setup):
    owner, _, outsider, project = setup
    foreign_project = await create_project(client, outsider, name="Foreign")
    await create_task(client, outsider, foreign_project["id"], "Secret task")
    foreign_event = (await feed(client, outsider, foreign_project["id"]))[0]

    for path in (f"/projects/{project['id']}/activity", "/activity"):
        response = await client.get(
            f"{API}{path}", params={"before": foreign_event["id"]}, headers=owner.headers
        )
        # Exactly the answer an unknown id gets: the event's existence is not revealed.
        assert response.status_code == 422, path
        assert response.json()["error"]["fields"] == {"before": "invalid_value"}

    # A cursor from another of my own projects is fine for the global feed only.
    second = await create_project(client, owner, name="Beta")
    own_event = (await feed(client, owner, second["id"]))[0]
    assert (await feed(client, owner, before=own_event["id"])) != []
    wrong_project = await client.get(
        f"{API}/projects/{project['id']}/activity",
        params={"before": own_event["id"]},
        headers=owner.headers,
    )
    assert wrong_project.status_code == 422


async def test_global_feed_covers_only_my_projects(client, setup):
    owner, member, outsider, project = setup
    second = await create_project(client, owner, name="Beta", color="#ef4444")
    foreign = await create_project(client, outsider, name="Foreign secret")
    await create_task(client, owner, project["id"], "Alpha task")
    await create_task(client, owner, second["id"], "Beta task")
    await create_task(client, outsider, foreign["id"], "Secret task")

    mine = await feed(client, owner)
    for item in mine:
        assert set(item) == {"id", "actor", "type", "data", "created_at", "project"}
        assert set(item["project"]) == {"id", "name", "color"}
    assert {item["project"]["name"] for item in mine} == {"Alpha", "Beta"}
    assert [(item["type"], item["project"]["name"]) for item in mine[:2]] == [
        ("task_created", "Beta"),
        ("task_created", "Alpha"),
    ]
    assert mine[0]["project"] == {"id": second["id"], "name": "Beta", "color": "#ef4444"}
    assert "Secret" not in str(mine)
    stamps = [item["created_at"] for item in mine]
    assert stamps == sorted(stamps, reverse=True)

    # The member sees Alpha only, the outsider only their own project.
    assert {item["project"]["name"] for item in await feed(client, member)} == {"Alpha"}
    theirs = await feed(client, outsider)
    assert {item["project"]["id"] for item in theirs} == {foreign["id"]}
    assert "Alpha" not in str(theirs) and "Beta" not in str(theirs)

    newcomer = await register(client)
    assert await feed(client, newcomer) == []

    # Paging through the global feed returns each event once.
    collected, before = [], None
    for _ in range(10):
        params = {"limit": 2, **({"before": before} if before else {})}
        page = await feed(client, owner, **params)
        if not page:
            break
        collected += page
        before = page[-1]["id"]
    assert collected == mine


async def test_global_feed_follows_access_changes(client, setup):
    owner, member, outsider, project = setup
    # Access through a team counts.
    team = await create_team(client, owner)
    await join_team(client, owner, team["id"], outsider)
    assigned = await client.post(
        f"{API}/projects/{project['id']}/teams", json={"team_id": team["id"]}, headers=owner.headers
    )
    assert assigned.status_code == 201, assigned.text
    assert {item["project"]["id"] for item in await feed(client, outsider)} == {project["id"]}
    assert len(await feed(client, outsider, project["id"])) >= 2

    # Removed from the project: its events are gone from my feed at once.
    removed = await client.delete(
        f"{API}/projects/{project['id']}/members/{member.id}", headers=owner.headers
    )
    assert removed.status_code == 204, removed.text
    assert await feed(client, member) == []
    assert (
        await client.get(f"{API}/projects/{project['id']}/activity", headers=member.headers)
    ).status_code == 404

    # Administrators can open every project, so their feed covers all of them.
    hidden = await create_project(client, member, name="Member's own")
    admin = await make_admin(client)
    assert {item["project"]["id"] for item in await feed(client, admin)} == {
        project["id"],
        hidden["id"],
    }


async def test_feeds_use_a_fixed_number_of_queries(client, setup):
    owner, member, _, project = setup
    second = await create_project(client, owner, name="Beta")
    await create_task(client, owner, project["id"], "First", assignee_id=member.id)
    with count_queries() as few_project:
        await feed(client, owner, project["id"])
    with count_queries() as few_global:
        await feed(client, owner)

    for index in range(12):
        target = project["id"] if index % 2 else second["id"]
        await create_task(client, owner, target, f"Task {index}", assignee_id=owner.id)
    with count_queries() as many_project:
        assert len(await feed(client, owner, project["id"])) > 6
    with count_queries() as many_global:
        assert len(await feed(client, owner)) > 12

    assert len(many_project) == len(few_project)
    assert len(many_global) == len(few_global)

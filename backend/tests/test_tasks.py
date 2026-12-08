"""Tasks, board ordering, progress maths, dashboard and portfolio."""

from datetime import UTC, datetime, timedelta

import pytest

from tests.utils import (
    API,
    add_member,
    create_project,
    create_task,
    execute,
    logs_for,
    register,
    set_role,
)

TODAY = datetime.now(UTC).date()  # the server counts days in UTC


def day(offset: int) -> str:
    return (TODAY + timedelta(days=offset)).isoformat()


@pytest.fixture
async def setup(client):
    owner = await register(client, "task_owner")
    member = await register(client, "task_member")
    project = await create_project(client, owner)
    await add_member(client, owner, project["id"], member.id)
    return owner, member, project


async def board(client, account, pid) -> list[dict]:
    response = await client.get(f"{API}/projects/{pid}/tasks", headers=account.headers)
    assert response.status_code == 200
    return response.json()


async def test_create_task_shape_and_defaults(client, setup):
    owner, member, project = setup
    task = await create_task(
        client,
        owner,
        project["id"],
        "Write report",
        description="Chapter 1",
        priority="high",
        deadline=day(3),
        assignee_id=member.id,
    )
    assert set(task) == {
        "id",
        "project_id",
        "project_name",
        "title",
        "description",
        "status",
        "priority",
        "deadline",
        "assignee",
        "created_by",
        "position",
        "created_at",
        "updated_at",
        "completed_at",
        # v2 additions
        "labels",
        "subtasks_total",
        "subtasks_done",
        "comments_count",
        "attachments_count",
        "start_date",
        "estimate_hours",
    }
    assert task["project_id"] == project["id"] and task["project_name"] == project["name"]
    assert (task["status"], task["priority"], task["deadline"]) == ("not_done", "high", day(3))
    assert task["assignee"]["id"] == member.id and task["created_by"]["id"] == owner.id
    assert task["completed_at"] is None and task["position"] == 0
    plain = await create_task(client, owner, project["id"], "Plain")
    assert (plain["priority"], plain["assignee"], plain["deadline"], plain["position"]) == (
        "medium",
        None,
        None,
        1,
    )
    fetched = await client.get(f"{API}/tasks/{task['id']}", headers=member.headers)
    assert fetched.status_code == 200 and fetched.json()["title"] == "Write report"
    assert len(await logs_for(owner.id, "task.created")) == 2


async def test_task_validation(client, setup):
    owner, _, project = setup
    outsider = await register(client)
    url = f"{API}/projects/{project['id']}/tasks"
    cases = [
        ({"title": ""}, {"title": "too_short"}),
        ({"title": "t" * 201}, {"title": "too_long"}),
        ({}, {"title": "required"}),
        ({"title": "x", "priority": "urgent"}, {"priority": "invalid_value"}),
        ({"title": "x", "status": "blocked"}, {"status": "invalid_value"}),
        ({"title": "x", "deadline": "tomorrow"}, {"deadline": "invalid_format"}),
        ({"title": "x", "assignee_id": outsider.id}, {"assignee_id": "invalid_value"}),
    ]
    for body, fields in cases:
        response = await client.post(url, json=body, headers=owner.headers)
        assert response.status_code == 422, body
        assert response.json()["error"]["fields"] == fields
    assert await board(client, owner, project["id"]) == []


async def test_bulk_create_is_atomic(client, setup):
    owner, member, project = setup
    outsider = await register(client)
    url = f"{API}/projects/{project['id']}/tasks/bulk"
    bad = await client.post(
        url,
        json={
            "tasks": [
                {"title": "ok 1"},
                {"title": "ok 2", "assignee_id": member.id},
                {"title": "bad", "assignee_id": outsider.id},
            ]
        },
        headers=owner.headers,
    )
    assert bad.status_code == 422
    assert await board(client, owner, project["id"]) == []
    assert await execute("SELECT 1 FROM tasks") == []
    nested = await client.post(
        url, json={"tasks": [{"title": "ok"}, {"title": ""}]}, headers=owner.headers
    )
    assert nested.json()["error"]["fields"] == {"tasks.1.title": "too_short"}
    too_many = await client.post(
        url, json={"tasks": [{"title": f"t{i}"} for i in range(51)]}, headers=owner.headers
    )
    assert too_many.status_code == 422
    assert (await client.post(url, json={"tasks": []}, headers=owner.headers)).status_code == 422

    good = await client.post(
        url,
        json={
            "tasks": [
                {"title": "a"},
                {"title": "b", "status": "done"},
                {"title": "c", "assignee_id": member.id, "priority": "high"},
            ]
        },
        headers=owner.headers,
    )
    assert good.status_code == 201
    created = good.json()
    assert [t["title"] for t in created] == ["a", "b", "c"]
    assert created[1]["completed_at"] is not None
    assert [t["position"] for t in created] == [0, 0, 1]
    assert len(await board(client, owner, project["id"])) == 3


async def test_list_filters_and_board_order(client, setup):
    owner, member, project = setup
    pid = project["id"]
    await create_task(client, owner, pid, "Alpha design", priority="high", assignee_id=member.id)
    await create_task(
        client, owner, pid, "Beta", status="done", description="contains DESIGN notes"
    )
    await create_task(client, owner, pid, "Gamma", status="in_progress", priority="low")
    await create_task(client, owner, pid, "Delta")

    assert [t["title"] for t in await board(client, owner, pid)] == [
        "Alpha design",
        "Delta",
        "Gamma",
        "Beta",
    ]

    async def titles(**params):
        response = await client.get(
            f"{API}/projects/{pid}/tasks", params=params, headers=owner.headers
        )
        assert response.status_code == 200
        return [t["title"] for t in response.json()]

    assert await titles(status="not_done") == ["Alpha design", "Delta"]
    assert await titles(priority="low") == ["Gamma"]
    assert await titles(assignee_id=member.id) == ["Alpha design"]
    assert await titles(q="design") == ["Alpha design", "Beta"]
    assert await titles(q="design", status="done") == ["Beta"]
    bad = await client.get(
        f"{API}/projects/{pid}/tasks", params={"status": "x"}, headers=owner.headers
    )
    assert bad.status_code == 422


async def test_my_tasks_across_projects(client, setup):
    owner, member, project = setup
    second = await create_project(client, owner, name="Second")
    await add_member(client, owner, second["id"], member.id)
    await create_task(client, owner, project["id"], "One", assignee_id=member.id, priority="high")
    await create_task(
        client, owner, second["id"], "Two", assignee_id=member.id, status="in_progress"
    )
    await create_task(client, owner, second["id"], "Not mine", assignee_id=owner.id)

    async def mine(**params):
        response = await client.get(f"{API}/tasks/mine", params=params, headers=member.headers)
        return sorted(t["title"] for t in response.json())

    assert await mine() == ["One", "Two"]
    assert await mine(status="in_progress") == ["Two"]
    assert await mine(priority="high") == ["One"]
    assert await mine(project_id=second["id"]) == ["Two"]


async def test_update_task_and_completed_at(client, setup):
    owner, member, project = setup
    task = await create_task(client, owner, project["id"], "Edit me", deadline=day(5))
    tid = task["id"]
    edited = await client.patch(
        f"{API}/tasks/{tid}",
        json={
            "title": "Edited",
            "description": "d",
            "priority": "low",
            "deadline": None,
            "assignee_id": member.id,
        },
        headers=owner.headers,
    )
    assert edited.status_code == 200
    body = edited.json()
    assert (body["title"], body["priority"], body["deadline"]) == ("Edited", "low", None)
    assert body["assignee"]["id"] == member.id

    done = await client.patch(f"{API}/tasks/{tid}", json={"status": "done"}, headers=member.headers)
    assert done.json()["status"] == "done" and done.json()["completed_at"] is not None
    reopened = await client.patch(
        f"{API}/tasks/{tid}", json={"status": "in_progress"}, headers=member.headers
    )
    assert reopened.json()["completed_at"] is None
    unassigned = await client.patch(
        f"{API}/tasks/{tid}", json={"assignee_id": None}, headers=owner.headers
    )
    assert unassigned.json()["assignee"] is None
    null_title = await client.patch(
        f"{API}/tasks/{tid}", json={"title": None}, headers=owner.headers
    )
    assert null_title.status_code == 422
    actions = [row.action for row in await logs_for(owner.id)]
    assert "task.updated" in actions
    assert len(await logs_for(member.id, "task.status_changed")) == 2


async def test_move_reorders_columns(client, setup):
    owner, _, project = setup
    pid = project["id"]
    a, b, c = [await create_task(client, owner, pid, name) for name in "ABC"]
    d = await create_task(client, owner, pid, "D", status="in_progress")

    async def columns() -> dict[str, list[str]]:
        result: dict[str, list[str]] = {"not_done": [], "in_progress": [], "done": []}
        for task in await board(client, owner, pid):
            result[task["status"]].append(task["title"])
        return result

    async def move(task, status, position):
        response = await client.post(
            f"{API}/tasks/{task['id']}/move",
            json={"status": status, "position": position},
            headers=owner.headers,
        )
        assert response.status_code == 200, response.text
        return response.json()

    moved = await move(c, "not_done", 0)  # reorder inside a column
    assert moved["position"] == 0
    assert (await columns())["not_done"] == ["C", "A", "B"]
    moved = await move(a, "in_progress", 0)  # to the top of another column
    assert moved["status"] == "in_progress" and moved["completed_at"] is None
    assert await columns() == {"not_done": ["C", "B"], "in_progress": ["A", "D"], "done": []}
    moved = await move(b, "in_progress", 1)  # into the middle
    assert await columns() == {"not_done": ["C"], "in_progress": ["A", "B", "D"], "done": []}
    moved = await move(d, "done", 99)  # index past the end is clamped
    assert moved["position"] == 0 and moved["completed_at"] is not None
    moved = await move(a, "done", 5)
    assert await columns() == {"not_done": ["C"], "in_progress": ["B"], "done": ["D", "A"]}
    positions = [t["position"] for t in await board(client, owner, pid) if t["status"] == "done"]
    assert positions == [0, 1]
    bad = await client.post(
        f"{API}/tasks/{a['id']}/move",
        json={"status": "done", "position": -1},
        headers=owner.headers,
    )
    assert bad.status_code == 422


async def test_delete_task(client, setup):
    owner, _, project = setup
    task = await create_task(client, owner, project["id"])
    assert (
        await client.delete(f"{API}/tasks/{task['id']}", headers=owner.headers)
    ).status_code == 204
    assert (await client.get(f"{API}/tasks/{task['id']}", headers=owner.headers)).status_code == 404
    assert await board(client, owner, project["id"]) == []
    assert len(await logs_for(owner.id, "task.deleted")) == 1


# --- Progress and dashboard --------------------------------------------------------------------


async def test_dashboard_with_no_tasks_is_zero_percent(client, setup):
    _owner, member, project = setup
    response = await client.get(f"{API}/projects/{project['id']}/dashboard", headers=member.headers)
    assert response.status_code == 200
    dashboard = response.json()
    zero = {
        "total": 0,
        "done": 0,
        "in_progress": 0,
        "not_done": 0,
        "overdue": 0,
        "progress_percent": 0,
    }
    assert dashboard["progress"] == zero and dashboard["unassigned"] == zero
    assert [m["progress"] for m in dashboard["members"]] == [zero, zero]
    assert dashboard["by_priority"] == {"low": 0, "medium": 0, "high": 0}
    assert dashboard["upcoming"] == []
    assert len(dashboard["completed_by_day"]) == 14
    assert all(point["count"] == 0 for point in dashboard["completed_by_day"])
    assert dashboard["completed_by_day"][-1]["date"] == TODAY.isoformat()
    assert dashboard["days_left"] == 10 and dashboard["expected_percent"] == 50


async def test_progress_maths(client, setup):
    owner, member, project = setup
    pid = project["id"]
    # Member: 3 tasks, 1 done, 1 overdue.  Owner: 2 tasks, both done.  Unassigned: 2 open.
    await create_task(
        client, owner, pid, "m1", assignee_id=member.id, status="done", deadline=day(-3)
    )
    await create_task(
        client, owner, pid, "m2", assignee_id=member.id, deadline=day(-1), priority="high"
    )
    await create_task(
        client, owner, pid, "m3", assignee_id=member.id, status="in_progress", deadline=day(2)
    )
    await create_task(client, owner, pid, "o1", assignee_id=owner.id, status="done")
    await create_task(client, owner, pid, "o2", assignee_id=owner.id, status="done")
    await create_task(client, owner, pid, "u1", deadline=day(0), priority="low")
    await create_task(client, owner, pid, "u2", deadline=day(1))

    project_view = (await client.get(f"{API}/projects/{pid}", headers=owner.headers)).json()
    assert project_view["progress"] == {
        "total": 7,
        "done": 3,
        "in_progress": 1,
        "not_done": 3,
        "overdue": 1,
        "progress_percent": 43,
    }
    listed = (await client.get(f"{API}/projects", headers=member.headers)).json()[0]
    assert listed["progress"] == project_view["progress"]

    dashboard = (await client.get(f"{API}/projects/{pid}/dashboard", headers=owner.headers)).json()
    assert dashboard["progress"] == project_view["progress"]
    by_user = {m["user"]["id"]: m for m in dashboard["members"]}
    assert by_user[member.id]["role"] == "member" and by_user[owner.id]["role"] == "manager"
    assert by_user[member.id]["progress"] == {
        "total": 3,
        "done": 1,
        "in_progress": 1,
        "not_done": 1,
        "overdue": 1,
        "progress_percent": 33,
    }
    assert by_user[owner.id]["progress"]["progress_percent"] == 100
    assert (
        dashboard["unassigned"]["total"] == 2 and dashboard["unassigned"]["progress_percent"] == 0
    )
    assert dashboard["by_priority"] == {"low": 1, "medium": 2, "high": 1}  # open tasks only
    assert [t["title"] for t in dashboard["upcoming"]] == ["m2", "u1", "u2", "m3"]
    assert dashboard["completed_by_day"][-1] == {"date": TODAY.isoformat(), "count": 3}
    assert sum(point["count"] for point in dashboard["completed_by_day"]) == 3


async def test_dashboard_reflects_status_changes(client, setup):
    owner, _, project = setup
    pid = project["id"]
    task = await create_task(client, owner, pid)
    await create_task(client, owner, pid)

    async def percent() -> int:
        dashboard = (
            await client.get(f"{API}/projects/{pid}/dashboard", headers=owner.headers)
        ).json()
        return dashboard["progress"]["progress_percent"]

    assert await percent() == 0
    await client.patch(f"{API}/tasks/{task['id']}", json={"status": "done"}, headers=owner.headers)
    assert await percent() == 50
    await client.patch(
        f"{API}/tasks/{task['id']}", json={"status": "not_done"}, headers=owner.headers
    )
    assert await percent() == 0
    await client.delete(f"{API}/tasks/{task['id']}", headers=owner.headers)
    assert await percent() == 0


async def test_dashboard_timeline_edges(client):
    owner = await register(client)
    past = await create_project(client, owner, start_date=day(-20), deadline=day(-5))
    future = await create_project(client, owner, start_date=day(5), deadline=day(25))
    one_day = await create_project(client, owner, start_date=day(0), deadline=day(0))

    async def timeline(project):
        body = (
            await client.get(f"{API}/projects/{project['id']}/dashboard", headers=owner.headers)
        ).json()
        return body["days_left"], body["expected_percent"]

    assert await timeline(past) == (-5, 100)
    assert await timeline(future) == (25, 0)
    assert await timeline(one_day) == (0, 100)


async def test_portfolio_health_totals_and_workload(client):
    manager = await set_role(await register(client, "portfolio_pm"), "manager")
    helper = await register(client, "portfolio_helper")

    on_track = await create_project(
        client, manager, name="On track", start_date=day(-10), deadline=day(10)
    )
    await create_task(client, manager, on_track["id"], "done1", status="done")
    await create_task(
        client, manager, on_track["id"], "open1", assignee_id=manager.id, deadline=day(4)
    )

    at_risk = await create_project(
        client, manager, name="At risk", start_date=day(-2), deadline=day(18)
    )
    await add_member(client, manager, at_risk["id"], helper.id)
    await create_task(
        client, manager, at_risk["id"], "late", assignee_id=helper.id, deadline=day(-2)
    )
    await create_task(client, manager, at_risk["id"], "fine", assignee_id=helper.id)

    off_track = await create_project(
        client, manager, name="Off track", start_date=day(-30), deadline=day(-1)
    )
    await create_task(
        client, manager, off_track["id"], "very late", assignee_id=manager.id, deadline=day(-9)
    )

    behind = await create_project(
        client, manager, name="Behind", start_date=day(-18), deadline=day(2)
    )
    await create_task(client, manager, behind["id"], "b1", status="done")
    await create_task(client, manager, behind["id"], "b2")

    archived = await create_project(client, manager, name="Archived")
    await client.patch(
        f"{API}/projects/{archived['id']}", json={"status": "archived"}, headers=manager.headers
    )
    # A project the manager only participates in (as a member) is not part of the portfolio.
    foreign = await create_project(client, helper, name="Foreign")
    await add_member(client, helper, foreign["id"], manager.id)

    response = await client.get(f"{API}/portfolio", headers=manager.headers)
    assert response.status_code == 200
    portfolio = response.json()
    health = {p["name"]: p["health"] for p in portfolio["projects"]}
    assert health == {
        "On track": "on_track",
        "At risk": "at_risk",
        "Off track": "off_track",
        "Behind": "off_track",
    }
    by_name = {p["name"]: p for p in portfolio["projects"]}
    assert (
        by_name["Off track"]["days_left"] == -1 and by_name["Off track"]["expected_percent"] == 100
    )
    assert by_name["At risk"]["overdue_tasks"] == 1 and by_name["At risk"]["expected_percent"] == 10
    assert by_name["Behind"]["progress"]["progress_percent"] == 50
    assert portfolio["totals"] == {"projects": 4, "tasks": 7, "done": 2, "overdue": 2, "members": 2}
    assert [t["title"] for t in portfolio["overdue"]] == ["very late", "late"]
    workload = {w["user"]["id"]: (w["open_tasks"], w["overdue"]) for w in portfolio["workload"]}
    assert workload == {manager.id: (2, 1), helper.id: (2, 1)}

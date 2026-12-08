"""Administration API: users, projects, statistics and the audit log."""

import csv
import io
from datetime import timedelta

import pytest

from tests.utils import (
    API,
    PASSWORD,
    add_member,
    create_project,
    create_task,
    create_team,
    demo,
    error_code,
    execute,
    join_team,
    login,
    logs_for,
    make_admin,
    register,
    unique,
    utc_today,
)


@pytest.fixture
async def admin(client):
    return await make_admin(client)


async def test_stats_shape_and_numbers(client, admin):
    user = await register(client)
    project = await create_project(client, user)
    archived = await create_project(client, user, name="Old one")
    await client.patch(
        f"{API}/projects/{archived['id']}", json={"status": "archived"}, headers=user.headers
    )
    await create_task(client, user, project["id"], status="done")
    await create_task(client, user, project["id"], status="in_progress")
    await create_task(client, user, project["id"])
    await create_team(client, user)
    await client.post(
        f"{API}/projects/{project['id']}/messages", json={"body": "hi"}, headers=user.headers
    )
    await client.post(
        f"{API}/projects/{project['id']}/files",
        files={"file": ("a.txt", b"12345", "text/plain")},
        headers=user.headers,
    )
    await client.post(f"{API}/auth/login", json={"identifier": "nobody", "password": "Wrong12345"})
    await demo(client)  # sample teammates must not be counted as users

    response = await client.get(f"{API}/admin/stats", headers=admin.headers)
    assert response.status_code == 200
    stats = response.json()
    assert stats["users"] == {
        "total": 3,
        "active": 3,
        "new_7d": 3,
        "by_role": {"member": 1, "manager": 1, "admin": 1},
    }
    assert stats["projects"] == {"total": 4, "active": 3, "archived": 1}
    assert stats["teams"] == {"total": 2}
    assert stats["tasks"]["total"] == 3 + 14
    assert stats["tasks"]["done"] + stats["tasks"]["in_progress"] + stats["tasks"]["not_done"] == 17
    assert stats["messages"]["total"] == 1 + 9 + 1  # the sandbox chat also has a poll
    assert stats["files"]["total"] == 2 and stats["files"]["bytes"] > 5
    assert stats["activity"]["events_24h"] > 0 and stats["activity"]["failed_logins_24h"] >= 1
    assert len(stats["activity"]["by_day"]) == 14 and len(stats["signups_by_day"]) == 14
    assert stats["signups_by_day"][-1] == {"date": utc_today().isoformat(), "count": 3}
    assert stats["ai"] == {"requests_today": 0, "cost_today_usd": 0, "cost_total_usd": 0}


async def test_list_users_filters_and_pagination(client, admin):
    names = [unique("pag") for _ in range(5)]
    for name in names:
        await register(client, name)
    manager = await register(client, "the_manager", full_name="Findable Person")
    await client.patch(
        f"{API}/admin/users/{manager.id}", json={"role": "manager"}, headers=admin.headers
    )
    await demo(client)

    page = (await client.get(f"{API}/admin/users?page=1&page_size=3", headers=admin.headers)).json()
    assert set(page) == {"items", "total", "page", "page_size"}
    assert (page["total"], page["page"], page["page_size"], len(page["items"])) == (8, 1, 3, 3)
    assert "email" in page["items"][0] and "password_hash" not in page["items"][0]
    last = (await client.get(f"{API}/admin/users?page=3&page_size=3", headers=admin.headers)).json()
    assert len(last["items"]) == 2
    everyone = (await client.get(f"{API}/admin/users?page_size=100", headers=admin.headers)).json()[
        "items"
    ]
    assert not any(u["username"] == "aigerim_s" for u in everyone)  # sample teammates are hidden
    assert sum(u["is_demo"] for u in everyone) == 1

    async def usernames(**params):
        body = (await client.get(f"{API}/admin/users", params=params, headers=admin.headers)).json()
        return sorted(u["username"] for u in body["items"])

    assert await usernames(q="findable") == ["the_manager"]
    assert await usernames(q="the_manager@EXAMPLE") == ["the_manager"]
    assert await usernames(role="admin") == [admin.user["username"]]
    assert await usernames(role="manager", is_active="true") != []
    assert await usernames(is_active="false") == []
    assert (await client.get(f"{API}/admin/users?page=0", headers=admin.headers)).status_code == 422
    assert (
        await client.get(f"{API}/admin/users?page_size=1000", headers=admin.headers)
    ).status_code == 422


async def test_admin_creates_user(client, admin):
    response = await client.post(
        f"{API}/admin/users",
        json={
            "email": "created@example.com",
            "username": "created_by_admin",
            "password": PASSWORD,
            "full_name": "Created",
            "role": "manager",
        },
        headers=admin.headers,
    )
    assert response.status_code == 201
    assert response.json()["role"] == "manager"
    await login(client, "created_by_admin")
    duplicate = await client.post(
        f"{API}/admin/users",
        json={"email": "created@example.com", "username": "another_name", "password": PASSWORD},
        headers=admin.headers,
    )
    assert duplicate.status_code == 409 and error_code(duplicate) == "email_taken"
    weak = await client.post(
        f"{API}/admin/users",
        json={"email": "w@example.com", "username": "weak_one", "password": "weakweakweak"},
        headers=admin.headers,
    )
    assert weak.json()["error"]["fields"] == {"password": "weak_password"}
    (entry,) = await logs_for(admin.id, "admin.user_created")
    assert entry.entity_id == response.json()["id"]


async def test_role_change_is_applied_and_logged(client, admin):
    user = await register(client, "promote_me")
    assert (await client.get(f"{API}/portfolio", headers=user.headers)).status_code == 403
    response = await client.patch(
        f"{API}/admin/users/{user.id}", json={"role": "manager"}, headers=admin.headers
    )
    assert response.status_code == 200 and response.json()["role"] == "manager"
    # Effective immediately, with the token issued before the change.
    assert (await client.get(f"{API}/portfolio", headers=user.headers)).status_code == 200
    (entry,) = await logs_for(admin.id, "admin.user_role_changed")
    assert "member" in entry.description and "manager" in entry.description
    assert entry.entity_id == user.id and entry.result == "success"

    await client.patch(
        f"{API}/admin/users/{user.id}", json={"role": "admin"}, headers=admin.headers
    )
    assert (await client.get(f"{API}/admin/stats", headers=user.headers)).status_code == 200
    bad = await client.patch(
        f"{API}/admin/users/{user.id}", json={"role": "root"}, headers=admin.headers
    )
    assert bad.status_code == 422


async def test_admin_edits_user_profile_fields(client, admin):
    user = await register(client, "edit_target")
    other = await register(client, "edit_other")
    response = await client.patch(
        f"{API}/admin/users/{user.id}",
        json={"full_name": "New Name", "username": "edited_target", "email": "edited@example.com"},
        headers=admin.headers,
    )
    assert response.status_code == 200
    assert (response.json()["username"], response.json()["email"]) == (
        "edited_target",
        "edited@example.com",
    )
    conflict = await client.patch(
        f"{API}/admin/users/{user.id}",
        json={"username": other.user["username"]},
        headers=admin.headers,
    )
    assert conflict.status_code == 409 and error_code(conflict) == "username_taken"
    assert len(await logs_for(admin.id, "admin.user_updated")) == 1
    missing = await client.patch(
        f"{API}/admin/users/00000000-0000-0000-0000-000000000000",
        json={"role": "admin"},
        headers=admin.headers,
    )
    assert missing.status_code == 404


async def test_deactivation_revokes_sessions_and_blocks_login(client, admin):
    user = await register(client, "to_disable")
    response = await client.patch(
        f"{API}/admin/users/{user.id}", json={"is_active": False}, headers=admin.headers
    )
    assert response.status_code == 200 and response.json()["is_active"] is False
    assert (await client.get(f"{API}/users/me", headers=user.headers)).status_code in (401, 403)
    refresh = await client.post(f"{API}/auth/refresh", json={"refresh_token": user.refresh_token})
    assert refresh.status_code == 401
    blocked = await client.post(
        f"{API}/auth/login", json={"identifier": "to_disable", "password": PASSWORD}
    )
    assert blocked.status_code == 403 and error_code(blocked) == "account_disabled"

    await client.patch(
        f"{API}/admin/users/{user.id}", json={"is_active": True}, headers=admin.headers
    )
    await login(client, "to_disable")
    actions = [row.action for row in await logs_for(admin.id)]
    assert "admin.user_deactivated" in actions and "admin.user_activated" in actions


async def test_admin_cannot_harm_own_account(client, admin):
    url = f"{API}/admin/users/{admin.id}"
    assert (
        await client.patch(url, json={"is_active": False}, headers=admin.headers)
    ).status_code == 403
    assert (
        await client.patch(url, json={"role": "member"}, headers=admin.headers)
    ).status_code == 403
    assert (await client.delete(url, headers=admin.headers)).status_code == 403
    me = (await client.get(f"{API}/users/me", headers=admin.headers)).json()
    assert me["role"] == "admin" and me["is_active"] is True
    # Harmless self-edits still work.
    assert (
        await client.patch(url, json={"full_name": "The Admin"}, headers=admin.headers)
    ).status_code == 200


async def test_delete_user_transfers_owned_projects(client, admin):
    user = await register(client, "leaving")
    colleague = await register(client, "staying")
    project = await create_project(client, user, name="Orphan-to-be")
    pid = project["id"]
    await add_member(client, user, pid, colleague.id)
    task = await create_task(client, user, pid, "Authored", assignee_id=user.id)
    await client.post(
        f"{API}/projects/{pid}/files",
        files={"file": ("a.txt", b"x", "text/plain")},
        headers=user.headers,
    )
    await client.post(f"{API}/projects/{pid}/messages", json={"body": "bye"}, headers=user.headers)
    # A team where the user is the only manager is handed to the next member; a solo team goes.
    team = await create_team(client, user, "Shared")
    await join_team(client, user, team["id"], colleague)
    await create_team(client, user, "Solo")

    response = await client.delete(f"{API}/admin/users/{user.id}", headers=admin.headers)
    assert response.status_code == 204, response.text
    assert await execute("SELECT 1 FROM users WHERE id = :id", id=user.id) == []
    assert (await client.get(f"{API}/users/me", headers=user.headers)).status_code == 401

    after = (await client.get(f"{API}/projects/{pid}", headers=colleague.headers)).json()
    assert after["owner"]["id"] == admin.id
    members = (await client.get(f"{API}/projects/{pid}/members", headers=colleague.headers)).json()
    assert {(m["user"]["id"], m["role"]) for m in members} == {
        (admin.id, "manager"),
        (colleague.id, "member"),
    }
    kept = (await client.get(f"{API}/tasks/{task['id']}", headers=colleague.headers)).json()
    assert kept["created_by"]["id"] == admin.id and kept["assignee"] is None
    files = (await client.get(f"{API}/projects/{pid}/files", headers=colleague.headers)).json()
    assert files[0]["uploader"]["id"] == admin.id
    teams = (await client.get(f"{API}/teams", headers=colleague.headers)).json()
    assert [(t["name"], t["my_role"]) for t in teams] == [("Shared", "manager")]
    assert await execute("SELECT name FROM teams") == [("Shared",)]
    (entry,) = await logs_for(admin.id, "admin.user_deleted")
    assert "leaving" in entry.description
    # The audit trail of the deleted user survives.
    assert len(await logs_for(user.id, "project.created")) == 1


async def test_delete_demo_user_removes_sandbox(client, admin):
    guest = await demo(client)
    assert (
        await client.delete(f"{API}/admin/users/{guest.id}", headers=admin.headers)
    ).status_code == 204
    assert await execute("SELECT 1 FROM projects") == []
    assert await execute("SELECT 1 FROM users WHERE is_demo") == []
    assert len(await execute("SELECT 1 FROM users WHERE is_sample")) == 5


async def test_admin_password_reset_gives_temporary_password(client, admin):
    user = await register(client, "locked_out")
    response = await client.post(
        f"{API}/admin/users/{user.id}/reset-password", headers=admin.headers
    )
    assert response.status_code == 200
    temporary = response.json()["temporary_password"]
    assert len(temporary) >= 8
    assert (await client.get(f"{API}/users/me", headers=user.headers)).status_code == 401
    old = await client.post(
        f"{API}/auth/login", json={"identifier": "locked_out", "password": PASSWORD}
    )
    assert old.status_code == 401
    await login(client, "locked_out", temporary)
    (entry,) = await logs_for(admin.id, "admin.password_reset")
    assert temporary not in entry.description


async def test_admin_project_list(client, admin):
    user = await register(client)
    await create_project(client, user, name="Alpha thesis")
    await create_project(client, user, name="Beta coursework")
    page = (await client.get(f"{API}/admin/projects", headers=admin.headers)).json()
    assert page["total"] == 2 and {p["name"] for p in page["items"]} == {
        "Alpha thesis",
        "Beta coursework",
    }
    assert all(p["my_role"] == "manager" for p in page["items"])
    found = (await client.get(f"{API}/admin/projects?q=THESIS", headers=admin.headers)).json()
    assert [p["name"] for p in found["items"]] == ["Alpha thesis"]
    paged = (
        await client.get(f"{API}/admin/projects?page=2&page_size=1", headers=admin.headers)
    ).json()
    assert len(paged["items"]) == 1 and paged["page"] == 2


async def test_logs_filtering_and_pagination(client, admin):
    user = await register(client, unique("logged"))
    project = await create_project(client, user, name="Logged project")
    await create_task(client, user, project["id"], "Logged task")
    await client.post(
        f"{API}/auth/login", json={"identifier": user.user["username"], "password": "Wrong12345"}
    )
    await client.get(f"{API}/admin/stats", headers=user.headers)  # access.denied

    async def logs(**params) -> dict:
        response = await client.get(f"{API}/admin/logs", params=params, headers=admin.headers)
        assert response.status_code == 200, response.text
        return response.json()

    mine = await logs(user_id=user.id, page_size=100)
    assert mine["total"] == 5
    actions = [entry["action"] for entry in mine["items"]]
    assert set(actions) == {
        "auth.register",
        "project.created",
        "task.created",
        "auth.login_failed",
        "access.denied",
    }
    entry = mine["items"][0]
    assert set(entry) == {
        "id",
        "timestamp",
        "user_id",
        "username",
        "action",
        "description",
        "entity_type",
        "entity_id",
        "result",
        "ip",
    }
    timestamps = [e["timestamp"] for e in mine["items"]]
    assert timestamps == sorted(timestamps, reverse=True)  # newest first
    assert all(e["username"] == user.user["username"] and e["ip"] for e in mine["items"])

    assert [e["action"] for e in (await logs(user_id=user.id, action="task.created"))["items"]] == [
        "task.created"
    ]
    failures = await logs(user_id=user.id, result="failure")
    assert {e["action"] for e in failures["items"]} == {"auth.login_failed", "access.denied"}
    assert (await logs(user_id=user.id, result="success"))["total"] == 3
    assert (await logs(user_id=user.id, q="LOGGED PROJ"))[
        "total"
    ] == 2  # project + task descriptions
    assert (await logs(q=user.user["username"]))["total"] == 5

    today = utc_today()
    assert (await logs(user_id=user.id, date_from=today.isoformat(), date_to=today.isoformat()))[
        "total"
    ] == 5
    assert (await logs(user_id=user.id, date_to=(today - timedelta(days=1)).isoformat()))[
        "total"
    ] == 0
    assert (await logs(user_id=user.id, date_from=(today + timedelta(days=1)).isoformat()))[
        "total"
    ] == 0

    first = await logs(user_id=user.id, page=1, page_size=2)
    second = await logs(user_id=user.id, page=2, page_size=2)
    third = await logs(user_id=user.id, page=3, page_size=2)
    assert (len(first["items"]), len(second["items"]), len(third["items"])) == (2, 2, 1)
    ids = [e["id"] for page in (first, second, third) for e in page["items"]]
    assert len(set(ids)) == 5
    bad = await client.get(f"{API}/admin/logs", params={"result": "maybe"}, headers=admin.headers)
    assert bad.status_code == 422


async def test_log_actions_and_csv_export(client, admin):
    user = await register(client, unique("csv"))
    await create_project(client, user, name="=HYPERLINK(evil)")
    actions = (await client.get(f"{API}/admin/logs/actions", headers=admin.headers)).json()
    assert actions == sorted(actions)
    assert {
        "auth.login",
        "auth.login_failed",
        "admin.user_role_changed",
        "access.denied",
        "task.status_changed",
        "ai.request",
    } <= set(actions)

    export = await client.get(
        f"{API}/admin/logs/export", params={"user_id": user.id}, headers=admin.headers
    )
    assert export.status_code == 200
    assert export.headers["content-type"].startswith("text/csv")
    assert export.headers["content-disposition"].startswith("attachment")
    rows = list(csv.DictReader(io.StringIO(export.text)))
    assert len(rows) == 2
    assert {row["action"] for row in rows} == {"auth.register", "project.created"}
    assert all(row["user_id"] == user.id for row in rows)
    assert list(rows[0]) == [
        "id",
        "timestamp",
        "user_id",
        "username",
        "action",
        "description",
        "entity_type",
        "entity_id",
        "result",
        "ip",
    ]


async def test_there_is_no_api_to_modify_logs(client, admin):
    entry = (await client.get(f"{API}/admin/logs?page_size=1", headers=admin.headers)).json()[
        "items"
    ][0]
    for method in ("DELETE", "PATCH", "PUT", "POST"):
        for path in (f"/admin/logs/{entry['id']}", "/admin/logs"):
            response = await client.request(method, f"{API}{path}", json={}, headers=admin.headers)
            assert response.status_code in (404, 405), (method, path)

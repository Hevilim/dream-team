"""Attempts to break access control (AC-39): outsiders, plain members, non-admins, demo guests."""

import uuid

import pytest

from tests.utils import (
    API,
    add_member,
    create_project,
    create_task,
    create_team,
    demo,
    error_code,
    execute,
    join_team,
    logs_for,
    make_admin,
    register,
    set_role,
)


@pytest.fixture
async def world(client):
    """An owner with a project (task, file, message), a plain member and an outsider."""
    owner = await register(client, "owner_w")
    member = await register(client, "member_w")
    outsider = await register(client, "outsider_w")
    project = await create_project(client, owner, name="Secret thesis")
    await add_member(client, owner, project["id"], member.id)
    task = await create_task(
        client, owner, project["id"], "Confidential task", assignee_id=member.id
    )
    other_task = await create_task(
        client, owner, project["id"], "Owner's own task", assignee_id=owner.id
    )
    upload = await client.post(
        f"{API}/projects/{project['id']}/files",
        files={"file": ("plan.txt", b"top secret", "text/plain")},
        headers=owner.headers,
    )
    message = await client.post(
        f"{API}/projects/{project['id']}/messages",
        json={"body": "private talk"},
        headers=owner.headers,
    )
    return {
        "owner": owner,
        "member": member,
        "outsider": outsider,
        "project": project,
        "task": task,
        "other_task": other_task,
        "file": upload.json(),
        "message": message.json(),
    }


async def test_outsider_gets_404_everywhere(client, world):
    headers = world["outsider"].headers
    pid, tid = world["project"]["id"], world["task"]["id"]
    fid, mid = world["file"]["id"], world["message"]["id"]
    attempts = [
        ("GET", f"/projects/{pid}", None),
        ("PATCH", f"/projects/{pid}", {"name": "Hacked"}),
        ("DELETE", f"/projects/{pid}", None),
        ("GET", f"/projects/{pid}/dashboard", None),
        ("GET", f"/projects/{pid}/members", None),
        ("POST", f"/projects/{pid}/members", {"user_id": world["outsider"].id}),
        ("GET", f"/projects/{pid}/teams", None),
        ("GET", f"/projects/{pid}/tasks", None),
        ("POST", f"/projects/{pid}/tasks", {"title": "Injected"}),
        ("POST", f"/projects/{pid}/tasks/bulk", {"tasks": [{"title": "Injected"}]}),
        ("GET", f"/tasks/{tid}", None),
        ("PATCH", f"/tasks/{tid}", {"status": "done"}),
        ("POST", f"/tasks/{tid}/move", {"status": "done", "position": 0}),
        ("DELETE", f"/tasks/{tid}", None),
        ("GET", f"/projects/{pid}/files", None),
        ("GET", f"/files/{fid}/download", None),
        ("DELETE", f"/files/{fid}", None),
        ("GET", f"/projects/{pid}/messages", None),
        ("POST", f"/projects/{pid}/messages", {"body": "hi"}),
        ("DELETE", f"/messages/{mid}", None),
        ("GET", f"/projects/{pid}/ai/report", None),
    ]
    for method, path, body in attempts:
        response = await client.request(method, f"{API}{path}", json=body, headers=headers)
        assert response.status_code == 404, (method, path, response.status_code, response.text)
        assert error_code(response) == "not_found"
    upload = await client.post(
        f"{API}/projects/{pid}/files",
        files={"file": ("x.txt", b"x", "text/plain")},
        headers=headers,
    )
    assert upload.status_code == 404
    # Nothing changed and nothing leaked.
    project = await client.get(f"{API}/projects/{pid}", headers=world["owner"].headers)
    assert project.json()["name"] == "Secret thesis"
    assert project.json()["progress"]["total"] == 2
    assert (await client.get(f"{API}/projects", headers=headers)).json() == []
    assert (await client.get(f"{API}/tasks/mine", headers=headers)).json() == []


async def test_foreign_and_missing_resources_look_identical(client, world):
    headers = world["outsider"].headers
    foreign = await client.get(f"{API}/projects/{world['project']['id']}", headers=headers)
    missing = await client.get(f"{API}/projects/{uuid.uuid4()}", headers=headers)
    assert foreign.status_code == missing.status_code == 404
    assert foreign.json() == missing.json()


async def test_anonymous_requests_are_rejected(client, world):
    pid = world["project"]["id"]
    for method, path in [
        ("GET", "/projects"),
        ("GET", f"/projects/{pid}"),
        ("GET", f"/projects/{pid}/tasks"),
        ("GET", f"/files/{world['file']['id']}/download"),
        ("GET", "/search?q=secret"),
        ("GET", "/notifications"),
        ("GET", "/teams"),
        ("GET", "/admin/users"),
        ("GET", "/portfolio"),
        ("GET", "/ai/usage"),
    ]:
        response = await client.request(method, f"{API}{path}")
        assert response.status_code == 401, path
        assert error_code(response) == "not_authenticated"


async def test_member_cannot_do_manager_actions(client, world):
    headers = world["member"].headers
    pid, tid = world["project"]["id"], world["task"]["id"]
    attempts = [
        ("PATCH", f"/projects/{pid}", {"name": "Mine now"}),
        ("DELETE", f"/projects/{pid}", None),
        ("POST", f"/projects/{pid}/members", {"user_id": world["outsider"].id}),
        ("PATCH", f"/projects/{pid}/members/{world['member'].id}", {"role": "manager"}),
        ("DELETE", f"/projects/{pid}/members/{world['owner'].id}", None),
        ("POST", f"/projects/{pid}/teams", {"team_id": str(uuid.uuid4())}),
        ("DELETE", f"/projects/{pid}/teams/{uuid.uuid4()}", None),
        ("POST", f"/projects/{pid}/tasks", {"title": "Sneaky"}),
        ("POST", f"/projects/{pid}/tasks/bulk", {"tasks": [{"title": "Sneaky"}]}),
        ("DELETE", f"/tasks/{tid}", None),
        ("DELETE", f"/files/{world['file']['id']}", None),
        ("DELETE", f"/messages/{world['message']['id']}", None),
        ("POST", f"/projects/{pid}/ai/plan", {"brief": "x" * 30}),
    ]
    for method, path, body in attempts:
        response = await client.request(method, f"{API}{path}", json=body, headers=headers)
        assert response.status_code == 403, (method, path, response.status_code, response.text)
        assert error_code(response) == "forbidden"
    # ...but can read everything.
    for path in (
        f"/projects/{pid}",
        f"/projects/{pid}/tasks",
        f"/projects/{pid}/dashboard",
        f"/projects/{pid}/members",
        f"/projects/{pid}/files",
        f"/projects/{pid}/messages",
    ):
        assert (await client.get(f"{API}{path}", headers=headers)).status_code == 200
    view = (await client.get(f"{API}/projects/{pid}", headers=headers)).json()
    assert view["my_role"] == "member"
    denied = await logs_for(world["member"].id, "access.denied")
    assert denied and all(row.result == "failure" for row in denied)


async def test_assignee_may_only_change_status(client, world):
    headers = world["member"].headers
    tid = world["task"]["id"]
    for body in (
        {"title": "Renamed"},
        {"priority": "high"},
        {"deadline": "2030-01-01"},
        {"assignee_id": None},
        {"status": "done", "description": "smuggled"},
    ):
        response = await client.patch(f"{API}/tasks/{tid}", json=body, headers=headers)
        assert response.status_code == 403, body
    unchanged = (await client.get(f"{API}/tasks/{tid}", headers=headers)).json()
    assert unchanged["title"] == "Confidential task" and unchanged["status"] == "not_done"

    ok = await client.patch(f"{API}/tasks/{tid}", json={"status": "in_progress"}, headers=headers)
    assert ok.status_code == 200 and ok.json()["status"] == "in_progress"
    moved = await client.post(
        f"{API}/tasks/{tid}/move", json={"status": "done", "position": 0}, headers=headers
    )
    assert moved.status_code == 200 and moved.json()["status"] == "done"


async def test_member_cannot_change_status_of_someone_elses_task(client, world):
    headers = world["member"].headers
    tid = world["other_task"]["id"]
    patch = await client.patch(f"{API}/tasks/{tid}", json={"status": "done"}, headers=headers)
    assert patch.status_code == 403
    move = await client.post(
        f"{API}/tasks/{tid}/move", json={"status": "done", "position": 0}, headers=headers
    )
    assert move.status_code == 403
    task = (await client.get(f"{API}/tasks/{tid}", headers=headers)).json()
    assert task["status"] == "not_done"


async def test_non_admin_is_locked_out_of_admin_api(client, world):
    manager = await set_role(await register(client), "manager")
    target = world["outsider"].id
    routes = [
        ("GET", "/admin/stats", None),
        ("GET", "/admin/users", None),
        (
            "POST",
            "/admin/users",
            {"email": "n@example.com", "username": "newbie", "password": "Passw0rd1"},
        ),
        ("PATCH", f"/admin/users/{target}", {"role": "admin"}),
        ("DELETE", f"/admin/users/{target}", None),
        ("POST", f"/admin/users/{target}/reset-password", None),
        ("GET", "/admin/password-resets", None),
        ("GET", "/admin/projects", None),
        ("GET", "/admin/logs", None),
        ("GET", "/admin/logs/actions", None),
        ("GET", "/admin/logs/export", None),
    ]
    for account in (world["member"], manager):
        for method, path, body in routes:
            response = await client.request(
                method, f"{API}{path}", json=body, headers=account.headers
            )
            assert response.status_code == 403, (method, path)
            assert error_code(response) == "forbidden"
    ((role,),) = await execute("SELECT role FROM users WHERE id = :id", id=target)
    assert role == "member"
    assert await logs_for(manager.id, "access.denied")


async def test_user_cannot_promote_themself_through_profile(client):
    account = await register(client)
    response = await client.patch(
        f"{API}/users/me",
        json={"role": "admin", "is_active": True, "is_demo": False},
        headers=account.headers,
    )
    assert response.status_code == 200 and response.json()["role"] == "member"


async def test_portfolio_requires_manager_role(client, world):
    response = await client.get(f"{API}/portfolio", headers=world["owner"].headers)
    assert response.status_code == 403 and error_code(response) == "forbidden"
    await set_role(world["owner"], "manager")
    response = await client.get(f"{API}/portfolio", headers=world["owner"].headers)
    assert response.status_code == 200
    assert [p["id"] for p in response.json()["projects"]] == [world["project"]["id"]]
    # A global manager who manages nothing sees nothing.
    other = await set_role(await register(client), "manager")
    empty = (await client.get(f"{API}/portfolio", headers=other.headers)).json()
    assert empty["projects"] == [] and empty["overdue"] == [] and empty["totals"]["tasks"] == 0


async def test_search_never_returns_foreign_data(client, world):
    for account, visible in ((world["outsider"], False), (world["member"], True)):
        response = await client.get(
            f"{API}/search", params={"q": "secret"}, headers=account.headers
        )
        assert bool(response.json()["projects"]) is visible
        response = await client.get(
            f"{API}/search", params={"q": "confidential"}, headers=account.headers
        )
        assert bool(response.json()["tasks"]) is visible
    # Filter-only browsing and an explicit foreign project id do not leak either.
    filtered = await client.get(
        f"{API}/search",
        params={"status": "not_done", "project_id": world["project"]["id"]},
        headers=world["outsider"].headers,
    )
    assert filtered.json()["tasks"] == []


async def test_team_based_access_and_loss_of_access(client, world):
    owner, outsider = world["owner"], world["outsider"]
    pid = world["project"]["id"]
    team = await create_team(client, owner, "Thesis team")
    await join_team(client, owner, team["id"], outsider)
    assert (await client.get(f"{API}/projects/{pid}", headers=outsider.headers)).status_code == 404

    assigned = await client.post(
        f"{API}/projects/{pid}/teams", json={"team_id": team["id"]}, headers=owner.headers
    )
    assert assigned.status_code == 201
    view = await client.get(f"{API}/projects/{pid}", headers=outsider.headers)
    assert view.status_code == 200 and view.json()["my_role"] == "member"
    # Team access is member access: no manager actions.
    assert (
        await client.post(
            f"{API}/projects/{pid}/tasks", json={"title": "x"}, headers=outsider.headers
        )
    ).status_code == 403
    task = await create_task(client, owner, pid, "For the team member", assignee_id=outsider.id)
    assert len((await client.get(f"{API}/tasks/mine", headers=outsider.headers)).json()) == 1

    removed = await client.delete(
        f"{API}/teams/{team['id']}/members/{outsider.id}", headers=owner.headers
    )
    assert removed.status_code == 204
    assert (await client.get(f"{API}/projects/{pid}", headers=outsider.headers)).status_code == 404
    assert (
        await client.get(f"{API}/tasks/{task['id']}", headers=outsider.headers)
    ).status_code == 404
    after = (await client.get(f"{API}/tasks/{task['id']}", headers=owner.headers)).json()
    assert after["assignee"] is None
    kinds = [
        n["type"]
        for n in (await client.get(f"{API}/notifications", headers=outsider.headers)).json()
    ]
    assert "team_removed" in kinds and "project_added" in kinds


async def test_removed_project_member_loses_access_and_tasks(client, world):
    owner, member = world["owner"], world["member"]
    pid = world["project"]["id"]
    response = await client.delete(
        f"{API}/projects/{pid}/members/{member.id}", headers=owner.headers
    )
    assert response.status_code == 204
    assert (await client.get(f"{API}/projects/{pid}", headers=member.headers)).status_code == 404
    task = (await client.get(f"{API}/tasks/{world['task']['id']}", headers=owner.headers)).json()
    assert task["assignee"] is None


async def test_admin_passes_every_project_check(client, world):
    admin = await make_admin(client)
    pid = world["project"]["id"]
    view = await client.get(f"{API}/projects/{pid}", headers=admin.headers)
    assert view.status_code == 200 and view.json()["my_role"] == "manager"
    edit = await client.patch(
        f"{API}/projects/{pid}", json={"name": "Moderated"}, headers=admin.headers
    )
    assert edit.status_code == 200
    created = await client.post(
        f"{API}/projects/{pid}/tasks", json={"title": "Admin task"}, headers=admin.headers
    )
    assert created.status_code == 201
    download = await client.get(
        f"{API}/files/{world['file']['id']}/download", headers=admin.headers
    )
    assert download.status_code == 200
    listed = await client.get(f"{API}/projects", headers=admin.headers)
    assert pid in [p["id"] for p in listed.json()]
    assert (await client.delete(f"{API}/projects/{pid}", headers=admin.headers)).status_code == 204
    assert (
        await client.get(f"{API}/projects/{pid}", headers=world["owner"].headers)
    ).status_code == 404


async def test_team_is_invisible_to_non_members(client):
    owner = await register(client)
    stranger = await register(client)
    team = await create_team(client, owner)
    for method, path, body in [
        ("GET", f"/teams/{team['id']}", None),
        ("PATCH", f"/teams/{team['id']}", {"name": "Taken over"}),
        ("DELETE", f"/teams/{team['id']}", None),
        ("GET", f"/teams/{team['id']}/invitations", None),
        ("POST", f"/teams/{team['id']}/invitations", {"user_id": stranger.id}),
        ("DELETE", f"/teams/{team['id']}/members/{owner.id}", None),
    ]:
        response = await client.request(method, f"{API}{path}", json=body, headers=stranger.headers)
        assert response.status_code == 404, (method, path)
    assert (await client.get(f"{API}/teams", headers=stranger.headers)).json() == []


async def test_team_member_cannot_manage_team(client):
    owner = await register(client)
    member = await register(client)
    third = await register(client)
    team = await create_team(client, owner)
    await join_team(client, owner, team["id"], member)
    for method, path, body in [
        ("PATCH", f"/teams/{team['id']}", {"name": "Renamed"}),
        ("DELETE", f"/teams/{team['id']}", None),
        ("GET", f"/teams/{team['id']}/invitations", None),
        ("POST", f"/teams/{team['id']}/invitations", {"user_id": third.id}),
        ("PATCH", f"/teams/{team['id']}/members/{member.id}", {"role": "manager"}),
        ("DELETE", f"/teams/{team['id']}/members/{owner.id}", None),
    ]:
        response = await client.request(method, f"{API}{path}", json=body, headers=member.headers)
        assert response.status_code == 403, (method, path)
    assert (
        await client.get(f"{API}/teams/{team['id']}", headers=member.headers)
    ).status_code == 200


async def test_cannot_assign_team_one_does_not_belong_to(client, world):
    stranger = await register(client)
    foreign_team = await create_team(client, stranger, "Foreign")
    response = await client.post(
        f"{API}/projects/{world['project']['id']}/teams",
        json={"team_id": foreign_team["id"]},
        headers=world["owner"].headers,
    )
    assert response.status_code == 404


async def test_invitation_belongs_to_invitee_only(client):
    owner = await register(client)
    invitee = await register(client)
    thief = await register(client)
    team = await create_team(client, owner)
    invitation = (
        await client.post(
            f"{API}/teams/{team['id']}/invitations",
            json={"user_id": invitee.id},
            headers=owner.headers,
        )
    ).json()
    for action in ("accept", "reject"):
        response = await client.post(
            f"{API}/invitations/{invitation['id']}/{action}", headers=thief.headers
        )
        assert response.status_code == 404
    assert (await client.get(f"{API}/invitations", headers=thief.headers)).json() == []
    assert len((await client.get(f"{API}/invitations", headers=invitee.headers)).json()) == 1


async def test_demo_restrictions(client):
    real = await register(client, "realperson", full_name="Real Person")
    guest = await demo(client)
    assert guest.user["is_demo"] is True and guest.user["role"] == "manager"

    email = await client.patch(
        f"{API}/users/me", json={"email": "mine@example.com"}, headers=guest.headers
    )
    assert email.status_code == 403 and error_code(email) == "demo_restricted"
    password = await client.post(
        f"{API}/users/me/password",
        json={"current_password": "whatever1", "new_password": "Newpassw0rd"},
        headers=guest.headers,
    )
    assert password.status_code == 403 and error_code(password) == "demo_restricted"
    # Other profile fields are fine.
    assert (
        await client.patch(f"{API}/users/me", json={"full_name": "Visitor"}, headers=guest.headers)
    ).status_code == 200

    team = (await client.get(f"{API}/teams", headers=guest.headers)).json()[0]
    project = (await client.get(f"{API}/projects", headers=guest.headers)).json()[0]
    invite = await client.post(
        f"{API}/teams/{team['id']}/invitations", json={"user_id": real.id}, headers=guest.headers
    )
    assert invite.status_code == 403 and error_code(invite) == "demo_restricted"
    add = await client.post(
        f"{API}/projects/{project['id']}/members", json={"user_id": real.id}, headers=guest.headers
    )
    assert add.status_code == 403 and error_code(add) == "demo_restricted"

    # Directory and search only show the sample teammates to a guest.
    assert (
        await client.get(f"{API}/users", params={"q": "real"}, headers=guest.headers)
    ).json() == []
    found = (
        await client.get(f"{API}/users", params={"q": "aigerim"}, headers=guest.headers)
    ).json()
    assert [u["username"] for u in found] == ["aigerim_s"]
    search = (await client.get(f"{API}/search", params={"q": "real"}, headers=guest.headers)).json()
    assert search["users"] == []
    # And real users can neither find nor add guests / sample teammates.
    search = (
        await client.get(f"{API}/search", params={"q": "guest_"}, headers=real.headers)
    ).json()
    assert search["users"] == []
    search = (
        await client.get(f"{API}/search", params={"q": "aigerim"}, headers=real.headers)
    ).json()
    assert search["users"] == []
    mine = await create_project(client, real)
    for user_id in (guest.id, found[0]["id"]):
        response = await client.post(
            f"{API}/projects/{mine['id']}/members", json={"user_id": user_id}, headers=real.headers
        )
        assert response.status_code == 422
    # A guest's forgotten-password request creates nothing.
    await client.post(f"{API}/auth/forgot-password", json={"email": guest.user["email"]})
    assert await execute("SELECT id FROM password_reset_tokens") == []


async def test_sample_teammates_cannot_log_in(client):
    await demo(client)
    for password in ("", "password", "Passw0rd123"):
        response = await client.post(
            f"{API}/auth/login", json={"identifier": "aigerim_s", "password": password or "x"}
        )
        assert response.status_code == 401

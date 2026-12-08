"""Projects, membership, teams and invitations."""

from datetime import timedelta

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
    notifications,
    project_payload,
    register,
    utc_today,
)

# --- Projects --------------------------------------------------------------------------------


async def test_create_project_makes_creator_owner_and_manager(client):
    owner = await register(client, "pm_owner")
    project = await create_project(client, owner, name="DB course project", color="#10B981")
    assert project["owner"]["id"] == owner.id
    assert project["my_role"] == "manager" and project["member_count"] == 1
    assert project["status"] == "active" and project["color"] == "#10B981"
    assert project["progress"] == {
        "total": 0,
        "done": 0,
        "in_progress": 0,
        "not_done": 0,
        "overdue": 0,
        "progress_percent": 0,
    }
    listed = (await client.get(f"{API}/projects", headers=owner.headers)).json()
    assert [p["id"] for p in listed] == [project["id"]]
    members = (
        await client.get(f"{API}/projects/{project['id']}/members", headers=owner.headers)
    ).json()
    assert [(m["user"]["id"], m["role"], m["source"], m["team"]) for m in members] == [
        (owner.id, "manager", "direct", None)
    ]
    assert len(await logs_for(owner.id, "project.created")) == 1


async def test_project_validation(client):
    owner = await register(client)
    cases = [
        ({"name": "x"}, {"name": "too_short"}),
        ({"name": "n" * 121}, {"name": "too_long"}),
        (
            {"deadline": "2020-01-01", "start_date": "2020-02-01"},
            {"deadline": "deadline_before_start"},
        ),
        ({"start_date": "soon"}, {"start_date": "invalid_format"}),
        ({"color": "red"}, {"color": "invalid_format"}),
    ]
    for override, fields in cases:
        response = await client.post(
            f"{API}/projects", json=project_payload(**override), headers=owner.headers
        )
        assert response.status_code == 422, override
        assert response.json()["error"]["fields"] == fields
    missing = await client.post(f"{API}/projects", json={"name": "No dates"}, headers=owner.headers)
    assert missing.json()["error"]["fields"] == {"start_date": "required", "deadline": "required"}
    assert (await client.get(f"{API}/projects", headers=owner.headers)).json() == []


async def test_update_project_and_status_filter(client):
    owner = await register(client)
    project = await create_project(client, owner)
    other = await create_project(client, owner, name="Second")
    pid = project["id"]
    updated = await client.patch(
        f"{API}/projects/{pid}",
        json={"name": "Renamed", "description": "New", "status": "archived"},
        headers=owner.headers,
    )
    assert updated.status_code == 200
    assert (updated.json()["name"], updated.json()["status"]) == ("Renamed", "archived")
    bad = await client.patch(
        f"{API}/projects/{pid}",
        json={"deadline": (utc_today() - timedelta(days=30)).isoformat()},
        headers=owner.headers,
    )
    assert bad.status_code == 422
    assert bad.json()["error"]["fields"] == {"deadline": "deadline_before_start"}
    active = (await client.get(f"{API}/projects?status=active", headers=owner.headers)).json()
    archived = (await client.get(f"{API}/projects?status=archived", headers=owner.headers)).json()
    assert [p["id"] for p in active] == [other["id"]]
    assert [p["id"] for p in archived] == [pid]
    assert (
        await client.get(f"{API}/projects?status=bogus", headers=owner.headers)
    ).status_code == 422
    assert len(await logs_for(owner.id, "project.updated")) == 1


async def test_delete_project_cascades_and_removes_files(client, upload_dir):
    owner = await register(client)
    project = await create_project(client, owner)
    pid = project["id"]
    await create_task(client, owner, pid)
    await client.post(f"{API}/projects/{pid}/messages", json={"body": "bye"}, headers=owner.headers)
    await client.post(
        f"{API}/projects/{pid}/files",
        files={"file": ("a.txt", b"data", "text/plain")},
        headers=owner.headers,
    )
    ((storage_name,),) = await execute("SELECT storage_name FROM files")
    assert (upload_dir / "files" / storage_name).is_file()

    assert (await client.delete(f"{API}/projects/{pid}", headers=owner.headers)).status_code == 204
    assert (await client.get(f"{API}/projects/{pid}", headers=owner.headers)).status_code == 404
    for table in ("projects", "project_members", "tasks", "messages", "files"):
        assert await execute(f"SELECT 1 FROM {table}") == [], table
    assert not (upload_dir / "files" / storage_name).exists()
    assert len(await logs_for(owner.id, "project.deleted")) == 1


async def test_project_members_management(client):
    owner = await register(client)
    bob = await register(client, "bob_pm")
    project = await create_project(client, owner)
    pid = project["id"]

    added = await add_member(client, owner, pid, bob.id)
    assert added["role"] == "member" and added["source"] == "direct"
    duplicate = await client.post(
        f"{API}/projects/{pid}/members", json={"user_id": bob.id}, headers=owner.headers
    )
    assert duplicate.status_code == 409 and error_code(duplicate) == "already_member"
    unknown = await client.post(
        f"{API}/projects/{pid}/members",
        json={"user_id": "00000000-0000-0000-0000-000000000000"},
        headers=owner.headers,
    )
    assert unknown.status_code == 422
    assert [n["type"] for n in await notifications(client, bob)] == ["project_added"]
    assert (await client.get(f"{API}/projects/{pid}", headers=bob.headers)).json()[
        "member_count"
    ] == 2

    promoted = await client.patch(
        f"{API}/projects/{pid}/members/{bob.id}", json={"role": "manager"}, headers=owner.headers
    )
    assert promoted.status_code == 200 and promoted.json()["role"] == "manager"
    # Now bob manages: he can demote the owner, but then he is the last manager.
    demoted = await client.patch(
        f"{API}/projects/{pid}/members/{owner.id}", json={"role": "member"}, headers=bob.headers
    )
    assert demoted.status_code == 200
    last = await client.patch(
        f"{API}/projects/{pid}/members/{bob.id}", json={"role": "member"}, headers=bob.headers
    )
    assert last.status_code == 409 and error_code(last) == "last_manager"
    leave = await client.delete(f"{API}/projects/{pid}/members/{bob.id}", headers=bob.headers)
    assert leave.status_code == 409 and error_code(leave) == "last_manager"
    # A plain member may leave on their own.
    left = await client.delete(f"{API}/projects/{pid}/members/{owner.id}", headers=owner.headers)
    assert left.status_code == 204
    assert (await client.get(f"{API}/projects/{pid}", headers=owner.headers)).status_code == 404
    actions = {row.action for row in await logs_for(owner.id)}
    assert {"project.member_added", "project.member_removed"} <= actions


async def test_effective_members_deduplicate_direct_wins(client):
    owner = await register(client)
    both = await register(client, "both_ways")
    team_only = await register(client, "team_only")
    project = await create_project(client, owner)
    pid = project["id"]
    team = await create_team(client, owner, "Dev team")
    await join_team(client, owner, team["id"], both)
    await join_team(client, owner, team["id"], team_only)
    await add_member(client, owner, pid, both.id, role="manager")
    assigned = await client.post(
        f"{API}/projects/{pid}/teams", json={"team_id": team["id"]}, headers=owner.headers
    )
    assert assigned.status_code == 201 and assigned.json()["member_count"] == 3
    again = await client.post(
        f"{API}/projects/{pid}/teams", json={"team_id": team["id"]}, headers=owner.headers
    )
    assert again.status_code == 409 and error_code(again) == "already_assigned"

    members = (await client.get(f"{API}/projects/{pid}/members", headers=owner.headers)).json()
    by_user = {m["user"]["id"]: m for m in members}
    assert len(members) == 3
    assert (by_user[both.id]["source"], by_user[both.id]["role"]) == ("direct", "manager")
    assert by_user[team_only.id]["source"] == "team" and by_user[team_only.id]["role"] == "member"
    assert by_user[team_only.id]["team"] == {"id": team["id"], "name": "Dev team"}
    assert (await client.get(f"{API}/projects/{pid}", headers=owner.headers)).json()[
        "member_count"
    ] == 3
    teams = (await client.get(f"{API}/projects/{pid}/teams", headers=team_only.headers)).json()
    assert [t["id"] for t in teams] == [team["id"]]
    detail = (await client.get(f"{API}/teams/{team['id']}", headers=owner.headers)).json()
    assert [p["id"] for p in detail["projects"]] == [pid]
    assert "project_added" in [n["type"] for n in await notifications(client, team_only)]

    # Unassigning the team: team-only member is out, the direct one stays.
    task = await create_task(client, owner, pid, assignee_id=team_only.id)
    removed = await client.delete(f"{API}/projects/{pid}/teams/{team['id']}", headers=owner.headers)
    assert removed.status_code == 204
    assert (await client.get(f"{API}/projects/{pid}", headers=team_only.headers)).status_code == 404
    assert (await client.get(f"{API}/projects/{pid}", headers=both.headers)).status_code == 200
    assert (await client.get(f"{API}/tasks/{task['id']}", headers=owner.headers)).json()[
        "assignee"
    ] is None
    actions = {row.action for row in await logs_for(owner.id)}
    assert {"project.team_assigned", "project.team_unassigned"} <= actions


# --- Teams -----------------------------------------------------------------------------------


async def test_team_crud(client):
    owner = await register(client, "team_owner")
    team = await create_team(client, owner, "Study group")
    assert team["my_role"] == "manager" and team["member_count"] == 1
    assert [m["user"]["id"] for m in team["members"]] == [owner.id] and team["projects"] == []
    short = await client.post(f"{API}/teams", json={"name": "x"}, headers=owner.headers)
    assert short.json()["error"]["fields"] == {"name": "too_short"}

    updated = await client.patch(
        f"{API}/teams/{team['id']}",
        json={"name": "Renamed", "description": "New"},
        headers=owner.headers,
    )
    assert updated.status_code == 200 and updated.json()["name"] == "Renamed"
    assert [
        t["name"] for t in (await client.get(f"{API}/teams", headers=owner.headers)).json()
    ] == ["Renamed"]

    assert (
        await client.delete(f"{API}/teams/{team['id']}", headers=owner.headers)
    ).status_code == 204
    assert (await client.get(f"{API}/teams/{team['id']}", headers=owner.headers)).status_code == 404
    assert await execute("SELECT 1 FROM team_members") == []
    actions = [row.action for row in await logs_for(owner.id)]
    assert {"team.created", "team.updated", "team.deleted"} <= set(actions)


async def test_invitation_accept_flow(client):
    owner = await register(client, "inviter")
    invitee = await register(client, "invitee")
    team = await create_team(client, owner)
    tid = team["id"]

    response = await client.post(
        f"{API}/teams/{tid}/invitations", json={"user_id": invitee.id}, headers=owner.headers
    )
    assert response.status_code == 201
    invitation = response.json()
    assert invitation["status"] == "pending"
    assert invitation["team"] == {"id": tid, "name": "Team"}
    assert invitation["inviter"]["id"] == owner.id and invitation["invitee"]["id"] == invitee.id

    again = await client.post(
        f"{API}/teams/{tid}/invitations", json={"user_id": invitee.id}, headers=owner.headers
    )
    assert again.status_code == 409 and error_code(again) == "already_invited"
    myself = await client.post(
        f"{API}/teams/{tid}/invitations", json={"user_id": owner.id}, headers=owner.headers
    )
    assert myself.status_code == 422
    pending = (await client.get(f"{API}/teams/{tid}/invitations", headers=owner.headers)).json()
    assert [i["id"] for i in pending] == [invitation["id"]]
    (notification,) = await notifications(client, invitee)
    assert notification["type"] == "team_invitation"
    assert notification["data"]["invitation_id"] == invitation["id"]
    assert notification["data"]["team_name"] == "Team"
    assert notification["data"]["actor"]["id"] == owner.id

    accepted = await client.post(
        f"{API}/invitations/{invitation['id']}/accept", headers=invitee.headers
    )
    assert accepted.status_code == 200 and accepted.json()["status"] == "accepted"
    detail = (await client.get(f"{API}/teams/{tid}", headers=invitee.headers)).json()
    assert detail["my_role"] == "member" and detail["member_count"] == 2
    assert (await client.get(f"{API}/invitations", headers=invitee.headers)).json() == []
    assert [n["type"] for n in await notifications(client, owner)] == ["invitation_accepted"]
    twice = await client.post(
        f"{API}/invitations/{invitation['id']}/accept", headers=invitee.headers
    )
    assert twice.status_code == 404
    member_again = await client.post(
        f"{API}/teams/{tid}/invitations", json={"user_id": invitee.id}, headers=owner.headers
    )
    assert member_again.status_code == 409 and error_code(member_again) == "already_member"
    assert len(await logs_for(owner.id, "team.invitation_sent")) == 1
    assert len(await logs_for(invitee.id, "team.invitation_accepted")) == 1


async def test_invitation_reject_and_cancel(client):
    owner = await register(client)
    first = await register(client)
    second = await register(client)
    team = await create_team(client, owner)
    tid = team["id"]

    one = (
        await client.post(
            f"{API}/teams/{tid}/invitations", json={"user_id": first.id}, headers=owner.headers
        )
    ).json()
    rejected = await client.post(f"{API}/invitations/{one['id']}/reject", headers=first.headers)
    assert rejected.status_code == 200 and rejected.json()["status"] == "rejected"
    assert [n["type"] for n in await notifications(client, owner)] == ["invitation_rejected"]
    assert (await client.get(f"{API}/teams/{tid}", headers=first.headers)).status_code == 404
    # A rejected user can be invited again.
    reinvited = await client.post(
        f"{API}/teams/{tid}/invitations", json={"user_id": first.id}, headers=owner.headers
    )
    assert reinvited.status_code == 201

    two = (
        await client.post(
            f"{API}/teams/{tid}/invitations", json={"user_id": second.id}, headers=owner.headers
        )
    ).json()
    cancelled = await client.delete(
        f"{API}/teams/{tid}/invitations/{two['id']}", headers=owner.headers
    )
    assert cancelled.status_code == 204
    assert (await client.get(f"{API}/invitations", headers=second.headers)).json() == []
    gone = await client.post(f"{API}/invitations/{two['id']}/accept", headers=second.headers)
    assert gone.status_code == 404
    assert len(await logs_for(first.id, "team.invitation_rejected")) == 1


async def test_team_roles_leave_and_last_manager(client):
    owner = await register(client)
    member = await register(client)
    team = await create_team(client, owner)
    tid = team["id"]
    await join_team(client, owner, tid, member)

    stuck = await client.delete(f"{API}/teams/{tid}/members/{owner.id}", headers=owner.headers)
    assert stuck.status_code == 409 and error_code(stuck) == "last_manager"
    demote = await client.patch(
        f"{API}/teams/{tid}/members/{owner.id}", json={"role": "member"}, headers=owner.headers
    )
    assert demote.status_code == 409 and error_code(demote) == "last_manager"

    promoted = await client.patch(
        f"{API}/teams/{tid}/members/{member.id}", json={"role": "manager"}, headers=owner.headers
    )
    assert promoted.status_code == 200 and promoted.json()["role"] == "manager"
    left = await client.delete(f"{API}/teams/{tid}/members/{owner.id}", headers=owner.headers)
    assert left.status_code == 204
    assert (await client.get(f"{API}/teams", headers=owner.headers)).json() == []
    assert (await client.get(f"{API}/teams/{tid}", headers=member.headers)).json()[
        "member_count"
    ] == 1
    assert len(await logs_for(owner.id, "team.member_removed")) == 1


async def test_deleting_team_revokes_project_access(client):
    owner = await register(client)
    member = await register(client)
    project = await create_project(client, owner)
    team = await create_team(client, owner)
    await join_team(client, owner, team["id"], member)
    await client.post(
        f"{API}/projects/{project['id']}/teams", json={"team_id": team["id"]}, headers=owner.headers
    )
    task = await create_task(client, owner, project["id"], assignee_id=member.id)
    assert (
        await client.get(f"{API}/projects/{project['id']}", headers=member.headers)
    ).status_code == 200

    assert (
        await client.delete(f"{API}/teams/{team['id']}", headers=owner.headers)
    ).status_code == 204
    assert (
        await client.get(f"{API}/projects/{project['id']}", headers=member.headers)
    ).status_code == 404
    assert (await client.get(f"{API}/tasks/{task['id']}", headers=owner.headers)).json()[
        "assignee"
    ] is None
    assert "team_removed" in [n["type"] for n in await notifications(client, member)]
    # The owner keeps the project through the direct membership.
    assert (
        await client.get(f"{API}/projects/{project['id']}", headers=owner.headers)
    ).status_code == 200

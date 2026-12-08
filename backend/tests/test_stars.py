"""Favourite projects: personal, idempotent, only for projects the caller can open."""

import uuid

from tests.utils import (
    API,
    add_member,
    create_project,
    create_team,
    error_code,
    execute,
    join_team,
    register,
)


async def star(client, account, project_id, method: str = "POST"):
    return await client.request(
        method, f"{API}/projects/{project_id}/star", headers=account.headers
    )


async def test_star_and_unstar_return_the_project(client):
    owner = await register(client)
    project = await create_project(client, owner)
    assert project["is_starred"] is False

    starred = await star(client, owner, project["id"])
    assert starred.status_code == 200
    assert starred.json()["id"] == project["id"] and starred.json()["is_starred"] is True
    assert set(starred.json()) == set(project)
    fetched = await client.get(f"{API}/projects/{project['id']}", headers=owner.headers)
    assert fetched.json()["is_starred"] is True

    removed = await star(client, owner, project["id"], "DELETE")
    assert removed.status_code == 200 and removed.json()["is_starred"] is False


async def test_star_is_idempotent(client):
    owner = await register(client)
    project = await create_project(client, owner)
    for _ in range(2):
        assert (await star(client, owner, project["id"])).json()["is_starred"] is True
    assert await execute("SELECT count(*) FROM project_stars") == [(1,)]
    for _ in range(2):
        response = await star(client, owner, project["id"], "DELETE")
        assert response.status_code == 200 and response.json()["is_starred"] is False
    assert await execute("SELECT count(*) FROM project_stars") == [(0,)]


async def test_stars_are_personal_and_sort_first(client):
    owner, member = await register(client), await register(client)
    first = await create_project(client, owner, name="First")
    second = await create_project(client, owner, name="Second")
    third = await create_project(client, owner, name="Third")
    for project in (first, second, third):
        await add_member(client, owner, project["id"], member.id)

    assert (await star(client, member, first["id"])).status_code == 200  # a plain member may
    listed = (await client.get(f"{API}/projects", headers=member.headers)).json()
    assert [(p["name"], p["is_starred"]) for p in listed] == [
        ("First", True),
        ("Third", False),
        ("Second", False),
    ]
    # The owner's list is untouched by the member's favourite.
    own = (await client.get(f"{API}/projects", headers=owner.headers)).json()
    assert [(p["name"], p["is_starred"]) for p in own] == [
        ("Third", False),
        ("Second", False),
        ("First", False),
    ]
    # Removing somebody else's star is impossible: DELETE only touches the caller's own.
    await star(client, owner, first["id"], "DELETE")
    assert await execute("SELECT user_id::text FROM project_stars") == [(member.id,)]


async def test_team_member_can_star_a_team_project(client):
    owner, teammate = await register(client), await register(client)
    team = await create_team(client, owner)
    await join_team(client, owner, team["id"], teammate)
    project = await create_project(client, owner)
    assigned = await client.post(
        f"{API}/projects/{project['id']}/teams",
        json={"team_id": team["id"]},
        headers=owner.headers,
    )
    assert assigned.status_code in (200, 201), assigned.text
    assert (await star(client, teammate, project["id"])).json()["is_starred"] is True


async def test_inaccessible_and_unknown_projects_are_404(client):
    owner, outsider = await register(client), await register(client)
    project = await create_project(client, owner)
    for method in ("POST", "DELETE"):
        hidden = await star(client, outsider, project["id"], method)
        assert hidden.status_code == 404 and error_code(hidden) == "not_found"
        missing = await star(client, owner, uuid.uuid4(), method)
        assert missing.status_code == 404
        malformed = await star(client, owner, "not-a-uuid", method)
        assert malformed.status_code == 422
        anonymous = await client.request(method, f"{API}/projects/{project['id']}/star")
        assert anonymous.status_code == 401
    assert await execute("SELECT count(*) FROM project_stars") == [(0,)]


async def test_star_disappears_with_lost_access(client):
    owner, member = await register(client), await register(client)
    project = await create_project(client, owner)
    await add_member(client, owner, project["id"], member.id)
    await star(client, member, project["id"])
    removed = await client.delete(
        f"{API}/projects/{project['id']}/members/{member.id}", headers=owner.headers
    )
    assert removed.status_code == 204
    # The former member can neither see nor re-star the project.
    assert (await star(client, member, project["id"])).status_code == 404
    assert (await client.get(f"{API}/projects", headers=member.headers)).json() == []

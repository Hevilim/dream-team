"""Global search."""

import pytest

from tests.utils import API, add_member, create_project, create_task, register


@pytest.fixture
async def setup(client):
    owner = await register(client, "search_owner", full_name="Айгерим Поиск")
    member = await register(client, "search_member", full_name="Daniyar Seitkali")
    project = await create_project(
        client, owner, name="Marketing Research", description="Курсовая работа по маркетингу"
    )
    other = await create_project(client, owner, name="Database design")
    pid = project["id"]
    await add_member(client, owner, pid, member.id)
    await create_task(
        client,
        owner,
        pid,
        "Prepare survey",
        description="marketing questions",
        priority="high",
        assignee_id=member.id,
    )
    await create_task(client, owner, pid, "Написать отчёт", status="done", assignee_id=owner.id)
    await create_task(
        client, owner, other["id"], "Draw ER diagram", status="in_progress", priority="low"
    )
    return owner, member, project, other


async def search(client, account, **params) -> dict:
    response = await client.get(f"{API}/search", params=params, headers=account.headers)
    assert response.status_code == 200, response.text
    return response.json()


async def test_search_matches_substrings_case_insensitively(client, setup):
    owner, member, project, _ = setup
    result = await search(client, owner, q="MARKET")
    assert [p["name"] for p in result["projects"]] == ["Marketing Research"]
    assert [t["title"] for t in result["tasks"]] == ["Prepare survey"]  # via description
    assert result["users"] == []
    assert (
        result["projects"][0]["progress"]["total"] == 2
        and result["projects"][0]["my_role"] == "manager"
    )

    cyrillic = await search(client, owner, q="ОТЧЁТ")
    assert [t["title"] for t in cyrillic["tasks"]] == ["Написать отчёт"]
    by_description = await search(client, owner, q="курсовая")
    assert [p["id"] for p in by_description["projects"]] == [project["id"]]

    users = await search(client, owner, q="daniyar")
    assert [u["id"] for u in users["users"]] == [member.id]
    assert (await search(client, member, q="айгерим"))["users"][0]["id"] == owner.id
    assert (await search(client, member, q="search_"))["users"].__len__() == 2


async def test_search_short_query_and_wildcards(client, setup):
    owner, *_ = setup
    empty = {"projects": [], "tasks": [], "users": []}
    assert await search(client, owner, q="m") == empty
    assert await search(client, owner) == empty
    assert await search(client, owner, q="%%") == empty
    assert await search(client, owner, q="__") == empty
    assert await search(client, owner, q="zzzz-no-match") == empty


async def test_search_types_parameter(client, setup):
    owner, *_ = setup
    only_projects = await search(client, owner, q="mark", types="projects")
    assert only_projects["projects"] and only_projects["tasks"] == []
    only_tasks = await search(client, owner, q="mark", types="tasks")
    assert only_tasks["tasks"] and only_tasks["projects"] == []
    both = await search(client, owner, q="search", types="users,projects")
    assert both["users"] and both["tasks"] == []


async def test_search_task_filters_without_query(client, setup):
    owner, member, project, other = setup

    async def titles(account, **params):
        return sorted(t["title"] for t in (await search(client, account, **params))["tasks"])

    assert await titles(owner, status="done") == ["Написать отчёт"]
    assert await titles(owner, priority="low") == ["Draw ER diagram"]
    assert await titles(owner, project_id=project["id"]) == ["Prepare survey", "Написать отчёт"]
    assert await titles(owner, mine_only="true") == ["Написать отчёт"]
    assert await titles(member, mine_only="true") == ["Prepare survey"]
    assert await titles(owner, q="survey", status="done") == []
    assert await titles(owner, q="survey", priority="high") == ["Prepare survey"]
    # The member is not in the other project, so its tasks never appear.
    assert await titles(member, status="in_progress") == []
    assert await titles(member, project_id=other["id"]) == []
    filtered = await search(client, owner, status="done")
    assert filtered["projects"] == [] and filtered["users"] == []
    bad = await client.get(f"{API}/search", params={"status": "nope"}, headers=owner.headers)
    assert bad.status_code == 422

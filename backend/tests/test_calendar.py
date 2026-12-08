"""Personal calendar (contract v2, A): my task deadlines, project deadlines and meetings."""

import uuid
from datetime import UTC, datetime, time, timedelta

from tests.utils import (
    API,
    add_member,
    create_project,
    create_task,
    execute,
    make_admin,
    register,
    utc_today,
)


def day(offset: int) -> str:
    return (utc_today() + timedelta(days=offset)).isoformat()


async def calendar(client, account, start: str, end: str) -> dict:
    response = await client.get(f"{API}/calendar?from={start}&to={end}", headers=account.headers)
    assert response.status_code == 200, response.text
    return response.json()


async def schedule_meeting(project_id, creator, title, offset, *, chosen=True, at=time(10, 0)):
    """Insert a meeting whose (optionally chosen) slot starts ``offset`` days from today."""
    meeting_id, slot_id = uuid.uuid4(), uuid.uuid4()
    starts_at = datetime.combine(utc_today() + timedelta(days=offset), at, tzinfo=UTC)
    await execute(
        "INSERT INTO meetings (id, project_id, title, duration_minutes, created_by_id) "
        "VALUES (:id, :project_id, :title, 45, :creator)",
        id=meeting_id,
        project_id=project_id,
        title=title,
        creator=creator.id,
    )
    await execute(
        "INSERT INTO meeting_slots (id, meeting_id, starts_at) VALUES (:id, :meeting_id, :at)",
        id=slot_id,
        meeting_id=meeting_id,
        at=starts_at,
    )
    if chosen:
        await execute(
            "UPDATE meetings SET chosen_slot_id = :slot WHERE id = :id", slot=slot_id, id=meeting_id
        )
    return str(meeting_id), starts_at


async def test_calendar_contents(client):
    owner = await register(client, "cal_owner")
    me = await register(client, "cal_me")
    project = await create_project(
        client, owner, name="Thesis", start_date=day(-5), deadline=day(5), color="#0ea5e9"
    )
    later = await create_project(client, owner, name="Later", start_date=day(-5), deadline=day(60))
    archived = await create_project(
        client, owner, name="Archived", start_date=day(-5), deadline=day(4)
    )
    foreign = await create_project(
        client, owner, name="Foreign", start_date=day(-5), deadline=day(3)
    )
    for item in (project, later, archived):
        await add_member(client, owner, item["id"], me.id)
    pid = project["id"]

    second = await create_task(client, owner, pid, "second", deadline=day(4), assignee_id=me.id)
    first = await create_task(
        client, owner, pid, "first", deadline=day(0), assignee_id=me.id, status="done"
    )
    await create_task(client, owner, pid, "edge", deadline=day(7), assignee_id=me.id)
    await create_task(client, owner, pid, "outside", deadline=day(8), assignee_id=me.id)
    await create_task(client, owner, pid, "undated", assignee_id=me.id)
    await create_task(client, owner, pid, "someone else's", deadline=day(1), assignee_id=owner.id)
    await create_task(client, owner, foreign["id"], "foreign", deadline=day(1))

    meeting_id, starts_at = await schedule_meeting(pid, owner, "Sync", 2)
    await schedule_meeting(pid, owner, "Last minute", 7, at=time(23, 59))
    await schedule_meeting(pid, owner, "Undecided", 2, chosen=False)
    await schedule_meeting(pid, owner, "Too late", 8, at=time(0, 0))
    await schedule_meeting(foreign["id"], owner, "Not mine", 2)
    await schedule_meeting(archived["id"], owner, "Archived", 2)
    archive = await client.patch(
        f"{API}/projects/{archived['id']}", json={"status": "archived"}, headers=owner.headers
    )
    assert archive.status_code == 200

    body = await calendar(client, me, day(0), day(7))
    assert set(body) == {"tasks", "projects", "meetings"}
    assert [task["title"] for task in body["tasks"]] == ["first", "second", "edge"]
    assert body["tasks"][0] == {**first, "updated_at": body["tasks"][0]["updated_at"]}
    assert body["tasks"][1] == second
    assert body["projects"] == [
        {
            "id": pid,
            "name": "Thesis",
            "color": "#0ea5e9",
            "start_date": day(-5),
            "deadline": day(5),
        }
    ]
    assert [meeting["title"] for meeting in body["meetings"]] == ["Sync", "Last minute"]
    assert body["meetings"][0] == {
        "id": meeting_id,
        "project_id": pid,
        "project_name": "Thesis",
        "title": "Sync",
        "starts_at": starts_at.isoformat().replace("+00:00", "Z"),
        "duration_minutes": 45,
    }

    wide = await calendar(client, me, day(0), day(60))
    assert [item["name"] for item in wide["projects"]] == ["Thesis", "Later"]
    assert len(wide["tasks"]) == 4 and len(wide["meetings"]) == 3

    # Someone without any project sees an empty calendar, never other people's data.
    stranger = await register(client)
    assert await calendar(client, stranger, day(-30), day(30)) == {
        "tasks": [],
        "projects": [],
        "meetings": [],
    }
    # An administrator's calendar is personal too: no projects they are not a member of.
    admin = await make_admin(client)
    assert await calendar(client, admin, day(-30), day(30)) == {
        "tasks": [],
        "projects": [],
        "meetings": [],
    }


async def test_calendar_validation(client):
    me = await register(client)

    async def fields(query: str) -> dict:
        response = await client.get(f"{API}/calendar{query}", headers=me.headers)
        assert response.status_code == 422, response.text
        return response.json()["error"]["fields"]

    assert await fields("") == {"from": "required", "to": "required"}
    assert await fields(f"?from={day(0)}") == {"to": "required"}
    assert "from" in await fields(f"?from=soon&to={day(0)}")
    assert await fields(f"?from={day(1)}&to={day(0)}") == {"to": "invalid_value"}
    assert await fields(f"?from={day(0)}&to={day(367)}") == {"to": "invalid_value"}
    assert (await calendar(client, me, day(0), day(366)))["tasks"] == []
    assert (await calendar(client, me, day(0), day(0)))["tasks"] == []
    assert (await client.get(f"{API}/calendar?from={day(0)}&to={day(1)}")).status_code == 401

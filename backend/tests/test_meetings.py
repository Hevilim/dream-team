"""Meeting time finder: slots, answers, choosing a slot, access control and live events."""

from contextlib import contextmanager
from datetime import UTC, datetime, timedelta, timezone

import pytest
from sqlalchemy import event

from app.core.database import engine
from tests.test_notes import drain, http, settle, ws_connect, ws_project, ws_register  # noqa: F401
from tests.utils import (
    API,
    add_member,
    create_project,
    create_team,
    error_code,
    execute,
    join_team,
    logs_for,
    make_admin,
    notifications,
    register,
    unique,
)

BASE = (datetime.now(UTC) + timedelta(days=3)).replace(hour=10, minute=0, second=0, microsecond=0)


def slot(hours: int = 0) -> str:
    return (BASE + timedelta(hours=hours)).isoformat()


def api_time(hours: int = 0) -> str:
    """The slot as the API prints it."""
    return (BASE + timedelta(hours=hours)).isoformat().replace("+00:00", "Z")


@pytest.fixture
async def setup(client):
    owner = await register(client, unique("meet_owner"))
    member = await register(client, unique("meet_member"))
    other = await register(client, unique("meet_other"))
    outsider = await register(client, unique("meet_outsider"))
    project = await create_project(client, owner, name="Robotics")
    await add_member(client, owner, project["id"], member.id)
    await add_member(client, owner, project["id"], other.id)
    return owner, member, other, outsider, project


async def make_meeting(client, account, project_id, title="Sync", hours=(0, 24, 48)) -> dict:
    response = await client.post(
        f"{API}/projects/{project_id}/meetings",
        json={"title": title, "duration_minutes": 45, "slots": [slot(h) for h in hours]},
        headers=account.headers,
    )
    assert response.status_code == 201, response.text
    return response.json()


async def respond(client, account, meeting, *answers: str):
    return await client.post(
        f"{API}/meetings/{meeting['id']}/respond",
        json={
            "answers": [
                {"slot_id": item["id"], "answer": answer}
                for item, answer in zip(meeting["slots"], answers, strict=False)
                if answer
            ]
        },
        headers=account.headers,
    )


async def scheduled(client, account) -> list[dict]:
    """The account's ``meeting_scheduled`` notifications, newest first."""
    return [
        item for item in await notifications(client, account) if item["type"] == "meeting_scheduled"
    ]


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


# --- creating ------------------------------------------------------------------------------------


async def test_create_meeting_shape(client, setup):
    _, member, _, _, project = setup
    response = await client.post(
        f"{API}/projects/{project['id']}/meetings",
        json={
            "title": "  Sprint review ",
            "duration_minutes": 60,
            # Unordered, one naive value (taken as UTC) and one in another time zone.
            "slots": [
                slot(48),
                (BASE + timedelta(hours=24)).replace(tzinfo=None).isoformat(),
                BASE.astimezone(timezone_plus5()).isoformat(),
            ],
        },
        headers=member.headers,
    )
    assert response.status_code == 201, response.text
    meeting = response.json()
    assert set(meeting) == {
        "id",
        "project_id",
        "title",
        "duration_minutes",
        "slots",
        "chosen_slot_id",
        "created_by",
        "created_at",
    }
    assert meeting["title"] == "Sprint review"
    assert meeting["duration_minutes"] == 60
    assert meeting["project_id"] == project["id"]
    assert meeting["chosen_slot_id"] is None
    assert meeting["created_by"]["id"] == member.id
    assert [item["starts_at"] for item in meeting["slots"]] == [
        api_time(0),
        api_time(24),
        api_time(48),
    ]
    for item in meeting["slots"]:
        assert set(item) == {"id", "starts_at", "yes", "maybe", "me"}
        assert item["yes"] == item["maybe"] == []
        assert item["me"] is None

    (created,) = await logs_for(member.id, "meeting.created")
    assert "Sprint review" in created.description


def timezone_plus5() -> timezone:
    return timezone(timedelta(hours=5))


async def test_create_meeting_validation(client, setup):
    owner, _, _, _, project = setup
    url = f"{API}/projects/{project['id']}/meetings"
    good = {"title": "Sync", "duration_minutes": 30, "slots": [slot(0), slot(1)]}
    same_instant = BASE.astimezone(timezone_plus5()).isoformat()
    for change, field, code in [
        ({"title": " "}, "title", "too_short"),
        ({"title": "x" * 201}, "title", "too_long"),
        ({"duration_minutes": 4}, "duration_minutes", "invalid_value"),
        ({"duration_minutes": 601}, "duration_minutes", "invalid_value"),
        ({"slots": [slot(0)]}, "slots", "too_short"),
        ({"slots": [slot(h) for h in range(13)]}, "slots", "too_long"),
        ({"slots": [slot(0), slot(0)]}, "slots", "invalid_value"),
        ({"slots": [slot(0), same_instant]}, "slots", "invalid_value"),
        ({"slots": [slot(0), "tomorrow"]}, "slots.1", "invalid_format"),
    ]:
        response = await client.post(url, json={**good, **change}, headers=owner.headers)
        assert response.status_code == 422, change
        assert response.json()["error"]["fields"] == {field: code}, change

    limits = await client.post(
        url,
        json={"title": "x" * 200, "duration_minutes": 600, "slots": [slot(h) for h in range(12)]},
        headers=owner.headers,
    )
    assert limits.status_code == 201
    assert len(limits.json()["slots"]) == 12
    assert (
        await client.post(url, json={**good, "duration_minutes": 5}, headers=owner.headers)
    ).status_code == 201


# --- answering -----------------------------------------------------------------------------------


async def test_respond_upserts_my_answers(client, setup):
    owner, member, other, _, project = setup
    meeting = await make_meeting(client, owner, project["id"])
    first, second, third = (item["id"] for item in meeting["slots"])

    answered = await respond(client, member, meeting, "yes", "maybe", "no")
    assert answered.status_code == 200, answered.text
    slots = answered.json()["slots"]
    assert [item["me"] for item in slots] == ["yes", "maybe", "no"]
    assert [user["id"] for user in slots[0]["yes"]] == [member.id]
    assert [user["id"] for user in slots[1]["maybe"]] == [member.id]
    assert slots[2]["yes"] == slots[2]["maybe"] == []  # "no" is only visible as `me`

    await respond(client, other, meeting, "yes", "", "maybe")
    # Changing one answer keeps the others.
    changed = await client.post(
        f"{API}/meetings/{meeting['id']}/respond",
        json={"answers": [{"slot_id": third, "answer": "yes"}]},
        headers=member.headers,
    )
    assert [item["me"] for item in changed.json()["slots"]] == ["yes", "maybe", "yes"]

    seen = await client.get(f"{API}/projects/{project['id']}/meetings", headers=owner.headers)
    (listed,) = seen.json()
    by_id = {item["id"]: item for item in listed["slots"]}
    assert {user["id"] for user in by_id[first]["yes"]} == {member.id, other.id}
    assert [user["id"] for user in by_id[second]["maybe"]] == [member.id]
    assert [user["id"] for user in by_id[third]["yes"]] == [member.id]
    assert [user["id"] for user in by_id[third]["maybe"]] == [other.id]
    assert all(item["me"] is None for item in listed["slots"])  # the owner has not answered
    assert set(by_id[first]["yes"][0]) == {"id", "username", "full_name", "avatar_url"}

    rows = await execute(
        "SELECT count(*) FROM meeting_responses r JOIN meeting_slots s ON s.id = r.slot_id "
        "WHERE s.meeting_id = :id",
        id=meeting["id"],
    )
    assert rows[0][0] == 5


async def test_respond_validation(client, setup):
    owner, member, _, _, project = setup
    meeting = await make_meeting(client, owner, project["id"])
    another = await make_meeting(client, owner, project["id"], "Another")
    url = f"{API}/meetings/{meeting['id']}/respond"

    foreign = await client.post(
        url,
        json={
            "answers": [
                {"slot_id": meeting["slots"][0]["id"], "answer": "yes"},
                {"slot_id": another["slots"][0]["id"], "answer": "yes"},
            ]
        },
        headers=member.headers,
    )
    assert foreign.status_code == 422
    assert foreign.json()["error"]["fields"] == {"answers": "invalid_value"}
    assert (await execute("SELECT count(*) FROM meeting_responses"))[0][0] == 0  # nothing saved

    for body, field in [
        ({"answers": []}, "answers"),
        ({}, "answers"),
        (
            {"answers": [{"slot_id": meeting["slots"][0]["id"], "answer": "perhaps"}]},
            "answers.0.answer",
        ),
        ({"answers": [{"slot_id": "nope", "answer": "yes"}]}, "answers.0.slot_id"),
    ]:
        response = await client.post(url, json=body, headers=member.headers)
        assert response.status_code == 422, body
        assert list(response.json()["error"]["fields"]) == [field]


# --- choosing ------------------------------------------------------------------------------------


async def test_choose_slot_notifies_members_and_feeds(client, setup):
    owner, member, other, outsider, project = setup
    meeting = await make_meeting(client, member, project["id"], "Demo rehearsal")
    target = meeting["slots"][1]
    url = f"{API}/meetings/{meeting['id']}/choose"

    # Neither the creator nor a manager.
    denied = await client.post(url, json={"slot_id": target["id"]}, headers=other.headers)
    assert denied.status_code == 403
    assert error_code(denied) == "forbidden"
    (denial,) = await logs_for(other.id, "access.denied")
    assert denial.entity_id == meeting["id"]

    chosen = await client.post(url, json={"slot_id": target["id"]}, headers=member.headers)
    assert chosen.status_code == 200, chosen.text
    assert chosen.json()["chosen_slot_id"] == target["id"]

    for recipient in (owner, other):
        (notification,) = await scheduled(client, recipient)
        assert notification["type"] == "meeting_scheduled"
        data = notification["data"]
        assert data["meeting_id"] == meeting["id"]
        assert data["title"] == "Demo rehearsal"
        assert data["starts_at"] == target["starts_at"] == api_time(24)
        assert data["project_id"] == project["id"]
        assert data["project_name"] == "Robotics"
        assert data["actor"]["id"] == member.id
    assert await scheduled(client, member) == []  # the actor is not notified
    assert await scheduled(client, outsider) == []

    feed = (
        await client.get(f"{API}/projects/{project['id']}/activity", headers=owner.headers)
    ).json()
    assert [entry["type"] for entry in feed[:2]] == ["meeting_scheduled", "meeting_created"]
    assert feed[0]["data"] == {
        "meeting_id": meeting["id"],
        "title": "Demo rehearsal",
        "starts_at": api_time(24),
    }
    assert feed[1]["data"] == {"meeting_id": meeting["id"], "title": "Demo rehearsal"}
    assert len(await logs_for(member.id, "meeting.scheduled")) == 1

    # Choosing the same slot again changes nothing; a manager may move the meeting.
    again = await client.post(url, json={"slot_id": target["id"]}, headers=member.headers)
    assert again.status_code == 200
    assert len(await scheduled(client, other)) == 1
    moved = await client.post(
        url, json={"slot_id": meeting["slots"][2]["id"]}, headers=owner.headers
    )
    assert moved.status_code == 200
    assert moved.json()["chosen_slot_id"] == meeting["slots"][2]["id"]
    assert len(await scheduled(client, other)) == 2
    assert len(await scheduled(client, member)) == 1


async def test_choose_rejects_slot_of_another_meeting(client, setup):
    owner, _, _, _, project = setup
    meeting = await make_meeting(client, owner, project["id"])
    another = await make_meeting(client, owner, project["id"], "Another")
    response = await client.post(
        f"{API}/meetings/{meeting['id']}/choose",
        json={"slot_id": another["slots"][0]["id"]},
        headers=owner.headers,
    )
    assert response.status_code == 422
    assert response.json()["error"]["fields"] == {"slot_id": "invalid_value"}
    listed = await client.get(f"{API}/projects/{project['id']}/meetings", headers=owner.headers)
    assert all(item["chosen_slot_id"] is None for item in listed.json())


# --- deleting ------------------------------------------------------------------------------------


async def test_delete_is_for_creator_or_manager(client, setup):
    owner, member, other, _, project = setup
    by_member = await make_meeting(client, member, project["id"], "Member's")
    by_other = await make_meeting(client, other, project["id"], "Other's")
    await respond(client, owner, by_member, "yes", "maybe")
    await client.post(
        f"{API}/meetings/{by_member['id']}/choose",
        json={"slot_id": by_member["slots"][0]["id"]},
        headers=member.headers,
    )

    denied = await client.delete(f"{API}/meetings/{by_other['id']}", headers=member.headers)
    assert denied.status_code == 403
    assert len(await logs_for(member.id, "access.denied")) == 1

    assert (
        await client.delete(f"{API}/meetings/{by_member['id']}", headers=member.headers)
    ).status_code == 204  # the creator, with a chosen slot and answers
    assert (
        await client.delete(f"{API}/meetings/{by_other['id']}", headers=owner.headers)
    ).status_code == 204  # the manager
    assert (
        await client.delete(f"{API}/meetings/{by_other['id']}", headers=owner.headers)
    ).status_code == 404

    listed = await client.get(f"{API}/projects/{project['id']}/meetings", headers=owner.headers)
    assert listed.json() == []
    for table in ("meetings", "meeting_slots", "meeting_responses"):
        assert (await execute(f"SELECT count(*) FROM {table}"))[0][0] == 0
    assert len(await logs_for(owner.id, "meeting.deleted")) == 1


# --- access control ------------------------------------------------------------------------------


async def test_outsider_gets_404_everywhere(client, setup):
    owner, _, _, outsider, project = setup
    meeting = await make_meeting(client, owner, project["id"])
    pid, mid, sid = project["id"], meeting["id"], meeting["slots"][0]["id"]
    body = {"title": "Hi", "duration_minutes": 30, "slots": [slot(0), slot(1)]}
    for method, path, payload in [
        ("get", f"/projects/{pid}/meetings", None),
        ("post", f"/projects/{pid}/meetings", body),
        ("post", f"/meetings/{mid}/respond", {"answers": [{"slot_id": sid, "answer": "yes"}]}),
        ("post", f"/meetings/{mid}/choose", {"slot_id": sid}),
        ("delete", f"/meetings/{mid}", None),
    ]:
        kwargs = {"json": payload} if payload is not None else {}
        response = await getattr(client, method)(f"{API}{path}", headers=outsider.headers, **kwargs)
        assert response.status_code == 404, (method, path)
        assert error_code(response) == "not_found"
        assert (await getattr(client, method)(f"{API}{path}", **kwargs)).status_code == 401

    (untouched,) = (
        await client.get(f"{API}/projects/{pid}/meetings", headers=owner.headers)
    ).json()
    assert untouched["chosen_slot_id"] is None
    assert untouched["slots"][0]["yes"] == []


async def test_meeting_of_another_project_is_invisible(client, setup):
    owner, member, _, _, _ = setup
    stranger = await register(client)
    foreign_project = await create_project(client, stranger, name="Foreign")
    foreign = await make_meeting(client, stranger, foreign_project["id"])
    sid = foreign["slots"][0]["id"]
    for account in (owner, member):  # a manager elsewhere is still nobody here
        for method, path, payload in [
            ("post", "respond", {"answers": [{"slot_id": sid, "answer": "yes"}]}),
            ("post", "choose", {"slot_id": sid}),
        ]:
            response = await getattr(client, method)(
                f"{API}/meetings/{foreign['id']}/{path}", json=payload, headers=account.headers
            )
            assert response.status_code == 404
        assert (
            await client.delete(f"{API}/meetings/{foreign['id']}", headers=account.headers)
        ).status_code == 404


async def test_team_member_and_admin_access(client, setup):
    owner, _, _, outsider, project = setup
    team = await create_team(client, owner)
    await join_team(client, owner, team["id"], outsider)
    assigned = await client.post(
        f"{API}/projects/{project['id']}/teams", json={"team_id": team["id"]}, headers=owner.headers
    )
    assert assigned.status_code == 201, assigned.text
    meeting = await make_meeting(client, outsider, project["id"], "From the team")
    assert meeting["created_by"]["id"] == outsider.id

    admin = await make_admin(client)
    chosen = await client.post(
        f"{API}/meetings/{meeting['id']}/choose",
        json={"slot_id": meeting["slots"][0]["id"]},
        headers=admin.headers,
    )
    assert chosen.status_code == 200  # admins act as managers everywhere
    (notification,) = await scheduled(client, outsider)  # team members are notified too
    assert notification["type"] == "meeting_scheduled"


# --- listing -------------------------------------------------------------------------------------


async def test_list_is_newest_first_with_a_fixed_number_of_queries(client, setup):
    owner, member, other, _, project = setup
    url = f"{API}/projects/{project['id']}/meetings"

    first = await make_meeting(client, owner, project["id"], "First")
    await respond(client, member, first, "yes", "maybe", "no")
    with count_queries() as one_meeting:
        assert (await client.get(url, headers=member.headers)).status_code == 200

    for index in range(4):
        meeting = await make_meeting(client, member, project["id"], f"Meeting {index}")
        for account in (owner, member, other):
            await respond(client, account, meeting, "yes", "maybe", "yes")
    with count_queries() as five_meetings:
        listed = await client.get(url, headers=member.headers)

    assert [item["title"] for item in listed.json()] == [
        "Meeting 3",
        "Meeting 2",
        "Meeting 1",
        "Meeting 0",
        "First",
    ]
    assert len(five_meetings) == len(one_meeting)
    assert [item["me"] for item in listed.json()[0]["slots"]] == ["yes", "maybe", "yes"]
    assert [item["me"] for item in listed.json()[-1]["slots"]] == ["yes", "maybe", "no"]


# --- live events ---------------------------------------------------------------------------------


def test_meeting_events_reach_members_only(http):  # noqa: F811
    owner, member, outsider = ws_register(http), ws_register(http), ws_register(http)
    project_id = ws_project(http, owner, member)
    with ws_connect(http, member) as member_socket, ws_connect(http, outsider) as outsider_socket:
        settle(member_socket, outsider_socket)
        created = http.post(
            f"{API}/projects/{project_id}/meetings",
            json={"title": "Live", "duration_minutes": 30, "slots": [slot(0), slot(1)]},
            headers=owner["headers"],
        )
        assert created.status_code == 201
        meeting = created.json()
        expected = {"project_id": project_id, "meeting_id": meeting["id"]}
        assert drain(member_socket) == [{"type": "meeting.updated", "data": expected}]

        slot_id = meeting["slots"][0]["id"]
        answered = http.post(
            f"{API}/meetings/{meeting['id']}/respond",
            json={"answers": [{"slot_id": slot_id, "answer": "yes"}]},
            headers=member["headers"],
        )
        assert answered.status_code == 200
        assert drain(member_socket) == [{"type": "meeting.updated", "data": expected}]

        chosen = http.post(
            f"{API}/meetings/{meeting['id']}/choose",
            json={"slot_id": slot_id},
            headers=owner["headers"],
        )
        assert chosen.status_code == 200
        events = drain(member_socket)
        assert [item["type"] for item in events] == ["meeting.updated", "notification.new"]
        assert events[1]["data"]["notification"]["type"] == "meeting_scheduled"

        deleted = http.delete(f"{API}/meetings/{meeting['id']}", headers=owner["headers"])
        assert deleted.status_code == 204
        assert drain(member_socket) == [{"type": "meeting.deleted", "data": expected}]
        assert drain(outsider_socket) == []

"""Polls in the project chat (contract v2, D2)."""

import pytest
from starlette.testclient import TestClient

from app.main import app
from tests import test_websocket as ws
from tests.utils import (
    API,
    add_member,
    create_project,
    error_code,
    execute,
    logs_for,
    notifications,
    register,
)


@pytest.fixture
async def setup(client):
    owner = await register(client, "poll_owner")
    member = await register(client, "poll_member")
    other = await register(client, "poll_other")
    project = await create_project(client, owner)
    for account in (member, other):
        await add_member(client, owner, project["id"], account.id)
    await execute("DELETE FROM notifications")
    return owner, member, other, project


async def create_poll(client, account, pid, options=("Mon", "Tue", "Wed"), **extra) -> dict:
    response = await client.post(
        f"{API}/projects/{pid}/polls",
        json={"question": "When do we meet?", "options": list(options), **extra},
        headers=account.headers,
    )
    assert response.status_code == 201, response.text
    return response.json()


async def vote(client, account, poll, *indexes):
    return await client.post(
        f"{API}/polls/{poll['id']}/vote",
        json={"option_ids": [poll["options"][index]["id"] for index in indexes]},
        headers=account.headers,
    )


def tally(poll: dict) -> list[int]:
    return [option["votes"] for option in poll["options"]]


def fields(response) -> dict:
    assert response.status_code == 422, response.text
    return response.json()["error"]["fields"]


async def test_create_poll_posts_a_chat_message(client, setup):
    owner, member, other, project = setup
    pid = project["id"]
    message = await create_poll(client, member, pid)

    assert message["kind"] == "user" and message["body"] == ""
    assert message["sender"]["id"] == member.id
    poll = message["poll"]
    assert set(poll) == {
        "id",
        "project_id",
        "question",
        "options",
        "multiple",
        "closed",
        "created_by",
        "created_at",
        "total_voters",
    }
    assert poll["project_id"] == pid and poll["question"] == "When do we meet?"
    assert poll["multiple"] is False and poll["closed"] is False and poll["total_voters"] == 0
    assert poll["created_by"]["id"] == member.id
    assert [option["text"] for option in poll["options"]] == ["Mon", "Tue", "Wed"]
    assert all(
        option
        == {"id": option["id"], "text": option["text"], "votes": 0, "voters": [], "me": False}
        for option in poll["options"]
    )

    listed = await client.get(f"{API}/projects/{pid}/messages", headers=owner.headers)
    assert listed.json()[-1] == message

    # the other members are notified, the creator is not
    for account in (owner, other):
        (notification,) = await notifications(client, account)
        assert notification["type"] == "poll_created"
        assert notification["data"] == {
            "poll_id": poll["id"],
            "question": "When do we meet?",
            "project_id": pid,
            "project_name": project["name"],
            "actor": message["sender"],
        }
    assert await notifications(client, member) == []

    feed = await execute(
        "SELECT actor_id, data FROM project_events "
        "WHERE project_id = :pid AND type = 'poll_created'",
        pid=pid,
    )
    assert [(str(actor), data) for actor, data in feed] == [
        (member.id, {"poll_id": poll["id"], "question": "When do we meet?"})
    ]


async def test_create_poll_validation(client, setup):
    owner, *_, project = setup
    url = f"{API}/projects/{project['id']}/polls"

    async def post(**body):
        return await client.post(url, json=body, headers=owner.headers)

    ok = ["a", "b"]
    assert fields(await post(question="", options=ok)) == {"question": "too_short"}
    assert fields(await post(question="q" * 301, options=ok)) == {"question": "too_long"}
    assert fields(await post(options=ok)) == {"question": "required"}
    assert fields(await post(question="Q?", options=["only"])) == {"options": "too_short"}
    assert fields(await post(question="Q?", options=list("abcdefghi"))) == {"options": "too_long"}
    assert fields(await post(question="Q?", options=["Yes", " yes "])) == {
        "options": "invalid_value"
    }
    assert fields(await post(question="Q?", options=["a", "  "])) == {"options.1": "too_short"}
    assert fields(await post(question="Q?", options=["a", "b" * 201])) == {"options.1": "too_long"}
    assert await execute("SELECT 1 FROM polls") == []

    full = await post(question="q" * 300, options=[str(n) * 200 for n in range(8)], multiple=True)
    assert full.status_code == 201 and full.json()["poll"]["multiple"] is True


async def test_single_choice_voting(client, setup):
    owner, member, other, project = setup
    poll = (await create_poll(client, owner, project["id"]))["poll"]

    first = await vote(client, member, poll, 0)
    assert first.status_code == 200, first.text
    assert tally(first.json()) == [1, 0, 0] and first.json()["total_voters"] == 1
    assert first.json()["options"][0]["me"] is True
    assert [v["id"] for v in first.json()["options"][0]["voters"]] == [member.id]

    # voting again replaces the previous answer
    moved = await vote(client, member, poll, 2)
    assert tally(moved.json()) == [0, 0, 1] and moved.json()["total_voters"] == 1
    assert tally((await vote(client, other, poll, 2)).json()) == [0, 0, 2]

    # `me` is the caller's: in the chat the owner sees the votes but has none
    listed = await client.get(f"{API}/projects/{project['id']}/messages", headers=owner.headers)
    seen = listed.json()[-1]["poll"]
    assert tally(seen) == [0, 0, 2] and not any(option["me"] for option in seen["options"])

    assert fields(await vote(client, member, poll, 0, 1)) == {"option_ids": "invalid_value"}
    assert tally((await vote(client, member, poll)).json()) == [0, 0, 1]  # retracted
    assert tally((await vote(client, member, poll)).json()) == [0, 0, 1]  # nothing to retract

    # options of another poll, or ids that do not exist
    another = (await create_poll(client, owner, project["id"]))["poll"]
    foreign = await client.post(
        f"{API}/polls/{poll['id']}/vote",
        json={"option_ids": [another["options"][0]["id"]]},
        headers=member.headers,
    )
    assert fields(foreign) == {"option_ids": "invalid_value"}
    assert fields(
        await client.post(
            f"{API}/polls/{poll['id']}/vote", json={"option_ids": ["nope"]}, headers=member.headers
        )
    ) == {"option_ids.0": "invalid_format"}
    assert fields(
        await client.post(f"{API}/polls/{poll['id']}/vote", json={}, headers=member.headers)
    ) == {"option_ids": "required"}
    assert await execute("SELECT count(*) FROM poll_votes") == [(1,)]


async def test_multiple_choice_voting(client, setup):
    owner, member, other, project = setup
    poll = (await create_poll(client, owner, project["id"], multiple=True))["poll"]

    both = await vote(client, member, poll, 0, 1, 1)
    assert tally(both.json()) == [1, 1, 0] and both.json()["total_voters"] == 1
    assert tally((await vote(client, other, poll, 1)).json()) == [1, 2, 0]
    changed = await vote(client, member, poll, 1, 2)
    assert tally(changed.json()) == [0, 2, 1] and changed.json()["total_voters"] == 2
    assert [option["me"] for option in changed.json()["options"]] == [False, True, True]


async def test_close_poll(client, setup):
    owner, member, other, project = setup
    poll = (await create_poll(client, member, project["id"]))["poll"]
    await vote(client, other, poll, 1)
    url = f"{API}/polls/{poll['id']}/close"

    denied = await client.post(url, headers=other.headers)
    assert denied.status_code == 403 and error_code(denied) == "forbidden"
    assert len(await logs_for(other.id, "access.denied")) == 1

    closed = await client.post(url, headers=member.headers)  # the creator
    assert closed.status_code == 200, closed.text
    assert closed.json()["closed"] is True and tally(closed.json()) == [0, 1, 0]
    assert (await client.post(url, headers=owner.headers)).json()["closed"] is True  # idempotent

    for indexes in ((0,), ()):
        refused = await vote(client, other, poll, *indexes)
        assert refused.status_code == 409 and error_code(refused) == "poll_closed"
    assert await execute("SELECT count(*) FROM poll_votes") == [(1,)]

    # a manager can close a poll they did not create
    second = (await create_poll(client, member, project["id"]))["poll"]
    by_manager = await client.post(f"{API}/polls/{second['id']}/close", headers=owner.headers)
    assert by_manager.status_code == 200 and by_manager.json()["closed"] is True


async def test_poll_access_control(client, setup):
    owner, member, other, project = setup
    pid = project["id"]
    poll = (await create_poll(client, owner, pid))["poll"]
    outsider = await register(client)
    await vote(client, member, poll, 0)
    left = await client.delete(f"{API}/projects/{pid}/members/{member.id}", headers=owner.headers)
    assert left.status_code == 204

    for account in (outsider, member):  # a stranger, and someone who left the project
        refused = await vote(client, account, poll, 1)
        assert refused.status_code == 404 and error_code(refused) == "not_found"
        closing = await client.post(f"{API}/polls/{poll['id']}/close", headers=account.headers)
        assert closing.status_code == 404
        creating = await client.post(
            f"{API}/projects/{pid}/polls",
            json={"question": "Q?", "options": ["a", "b"]},
            headers=account.headers,
        )
        assert creating.status_code == 404
    assert (await client.post(f"{API}/polls/{poll['id']}/vote", json={})).status_code == 401
    missing = await client.post(
        f"{API}/polls/00000000-0000-4000-8000-000000000000/vote",
        json={"option_ids": []},
        headers=owner.headers,
    )
    assert missing.status_code == 404
    current = await vote(client, other, poll, 1)
    assert tally(current.json()) == [1, 1, 0] and not current.json()["closed"]


async def test_poll_message_cannot_be_edited_and_dies_with_its_message(client, setup):
    owner, member, other, project = setup
    message = await create_poll(client, member, project["id"])
    poll = message["poll"]
    await vote(client, other, poll, 0)

    edited = await client.patch(
        f"{API}/messages/{message['id']}", json={"body": "text"}, headers=member.headers
    )
    assert fields(edited) == {"body": "invalid_value"}

    # reactions and pins work like on any message, and keep the poll embedded
    pinned = await client.post(f"{API}/messages/{message['id']}/pin", headers=owner.headers)
    assert pinned.status_code == 200 and tally(pinned.json()["poll"]) == [1, 0, 0]

    refused = await client.delete(f"{API}/messages/{message['id']}", headers=other.headers)
    assert refused.status_code == 403
    deleted = await client.delete(f"{API}/messages/{message['id']}", headers=owner.headers)
    assert deleted.status_code == 204
    assert (await vote(client, other, poll, 1)).status_code == 404
    for table in ("polls", "poll_options", "poll_votes"):
        assert await execute(f"SELECT 1 FROM {table}") == []


@pytest.fixture
def http():
    with TestClient(app) as test_client:
        yield test_client


def test_poll_events(http):
    owner, member, outsider = ws.register(http), ws.register(http), ws.register(http)
    project_id = ws.make_project(http, owner, member)
    with ws.connect(http, owner) as owner_socket, ws.connect(http, outsider) as outsider_socket:
        ws.settle(owner_socket, outsider_socket)
        created = http.post(
            f"{API}/projects/{project_id}/polls",
            json={"question": "Pizza?", "options": ["Yes", "No"]},
            headers=member["headers"],
        )
        assert created.status_code == 201
        events = ws.drain(owner_socket)
        (new,) = ws.of_type(events, "message.new")
        assert new["data"] == {"project_id": project_id, "message": created.json()}
        (notification,) = ws.of_type(events, "notification.new")
        assert notification["data"]["notification"]["type"] == "poll_created"

        poll = created.json()["poll"]
        voted = http.post(
            f"{API}/polls/{poll['id']}/vote",
            json={"option_ids": [poll["options"][0]["id"]]},
            headers=owner["headers"],
        )
        assert voted.json()["options"][0]["me"] is True
        (updated,) = ws.drain(owner_socket)
        assert updated["type"] == "poll.updated"
        assert updated["data"]["project_id"] == project_id
        broadcast = updated["data"]["poll"]
        # the broadcast is not personal: `me` is false, `voters` tells who voted
        assert broadcast["options"][0]["me"] is False
        assert broadcast["options"][0]["voters"][0]["id"] == owner["id"]
        assert {**broadcast, "options": None} == {**voted.json(), "options": None}

        http.post(  # the same choice again changes nothing
            f"{API}/polls/{poll['id']}/vote",
            json={"option_ids": [poll["options"][0]["id"]]},
            headers=owner["headers"],
        )
        assert ws.drain(owner_socket) == []

        http.post(f"{API}/polls/{poll['id']}/close", headers=member["headers"])
        (updated,) = ws.drain(owner_socket)
        assert updated["type"] == "poll.updated" and updated["data"]["poll"]["closed"] is True
        http.post(f"{API}/polls/{poll['id']}/close", headers=member["headers"])
        assert ws.drain(owner_socket) == []

        assert ws.drain(outsider_socket) == []

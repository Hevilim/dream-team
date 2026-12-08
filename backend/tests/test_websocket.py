"""WebSocket: authentication, live events, audience isolation and presence.

These tests are synchronous and drive the app through Starlette's ``TestClient`` (one portal,
so HTTP requests and sockets share an event loop, exactly like a real server process).
"""

import pytest
from starlette.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from app.main import app
from tests.utils import API, PASSWORD, project_payload, unique


@pytest.fixture
def http():
    with TestClient(app) as test_client:
        yield test_client


def register(http: TestClient, prefix: str = "ws") -> dict:
    username = unique(prefix)
    response = http.post(
        f"{API}/auth/register",
        json={"email": f"{username}@example.com", "username": username, "password": PASSWORD},
    )
    assert response.status_code == 201, response.text
    body = response.json()
    return {
        "id": body["user"]["id"],
        "token": body["access_token"],
        "refresh": body["refresh_token"],
        "headers": {"Authorization": f"Bearer {body['access_token']}"},
    }


def make_project(http: TestClient, owner: dict, *members: dict) -> str:
    response = http.post(f"{API}/projects", json=project_payload(), headers=owner["headers"])
    assert response.status_code == 201
    project_id = response.json()["id"]
    for member in members:
        added = http.post(
            f"{API}/projects/{project_id}/members",
            json={"user_id": member["id"]},
            headers=owner["headers"],
        )
        assert added.status_code == 201
    return project_id


def connect(http: TestClient, account: dict):
    return http.websocket_connect(f"{API}/ws?token={account['token']}")


def drain(socket) -> list[dict]:
    """Everything the server has queued for this socket so far (delimited by a ping/pong)."""
    socket.send_json({"type": "ping"})
    events = []
    while True:
        event = socket.receive_json()
        if event == {"type": "pong"}:
            return events
        events.append(event)


def settle(*sockets) -> None:
    """Discard connection-time events (presence) on all sockets.

    A socket answers a ping only after its own presence announcement went out, so the first
    pass guarantees every announcement is queued and the second pass clears them everywhere.
    """
    for _ in range(2):
        for socket in sockets:
            drain(socket)


def of_type(events: list[dict], event_type: str) -> list[dict]:
    return [event for event in events if event["type"] == event_type]


@pytest.mark.parametrize("token", ["", "garbage", "a.b.c"])
def test_invalid_token_is_closed_with_4401(http, token):
    with (
        pytest.raises(WebSocketDisconnect) as closed,
        http.websocket_connect(f"{API}/ws?token={token}") as socket,
    ):
        socket.receive_json()
    assert closed.value.code == 4401


def test_revoked_session_cannot_connect(http):
    account = register(http)
    assert (
        http.post(f"{API}/auth/logout", json={"refresh_token": account["refresh"]}).status_code
        == 204
    )
    with pytest.raises(WebSocketDisconnect) as closed, connect(http, account) as socket:
        socket.receive_json()
    assert closed.value.code == 4401


def test_ping_pong(http):
    account = register(http)
    with connect(http, account) as socket:
        socket.send_json({"type": "ping"})
        assert socket.receive_json() == {"type": "pong"}
        socket.send_text("this is not json")  # ignored, connection stays up
        socket.send_json({"type": "unknown"})
        assert drain(socket) == []


def test_message_is_pushed_to_members_but_not_to_outsiders(http):
    owner, member, outsider = register(http), register(http), register(http)
    project_id = make_project(http, owner, member)
    with connect(http, member) as member_socket, connect(http, outsider) as outsider_socket:
        settle(member_socket, outsider_socket)
        sent = http.post(
            f"{API}/projects/{project_id}/messages",
            json={"body": "Сәлем, команда!"},
            headers=owner["headers"],
        )
        assert sent.status_code == 201

        (event,) = drain(member_socket)
        assert event["type"] == "message.new"
        assert event["data"]["project_id"] == project_id
        assert event["data"]["message"] == sent.json()
        assert drain(outsider_socket) == []

        deleted = http.delete(f"{API}/messages/{sent.json()['id']}", headers=owner["headers"])
        assert deleted.status_code == 204
        (event,) = drain(member_socket)
        assert event == {
            "type": "message.deleted",
            "data": {"project_id": project_id, "message_id": sent.json()["id"]},
        }
        assert drain(outsider_socket) == []


def test_task_events_and_notification_push(http):
    owner, member, outsider = register(http), register(http), register(http)
    project_id = make_project(http, owner, member)
    with (
        connect(http, owner) as owner_socket,
        connect(http, member) as member_socket,
        connect(http, outsider) as outsider_socket,
    ):
        settle(owner_socket, member_socket, outsider_socket)
        created = http.post(
            f"{API}/projects/{project_id}/tasks",
            json={"title": "Live task", "assignee_id": member["id"]},
            headers=owner["headers"],
        )
        task = created.json()

        member_events = drain(member_socket)
        (task_created,) = of_type(member_events, "task.created")
        assert task_created["data"] == {"project_id": project_id, "task": task}
        (notification,) = of_type(member_events, "notification.new")
        assert notification["data"]["notification"]["type"] == "task_assigned"
        assert notification["data"]["notification"]["data"]["task_id"] == task["id"]
        owner_events = drain(owner_socket)
        assert [e["type"] for e in owner_events] == [
            "task.created"
        ]  # the actor gets no notification
        assert drain(outsider_socket) == []

        moved = http.post(
            f"{API}/tasks/{task['id']}/move",
            json={"status": "done", "position": 0},
            headers=member["headers"],
        )
        assert moved.status_code == 200
        owner_events = drain(owner_socket)
        (task_updated,) = of_type(owner_events, "task.updated")
        assert task_updated["data"]["task"]["status"] == "done"
        (notification,) = of_type(owner_events, "notification.new")
        assert notification["data"]["notification"]["type"] == "task_status_changed"
        # v2 also posts a "task done" system message into the project chat and unlocks the
        # assignee's first achievement
        member_events = drain(member_socket)
        assert sorted(e["type"] for e in member_events) == [
            "message.new",
            "notification.new",
            "task.updated",
        ]
        (unlocked,) = of_type(member_events, "notification.new")
        assert unlocked["data"]["notification"]["type"] == "achievement_unlocked"
        assert unlocked["data"]["notification"]["data"] == {"key": "first_task_done"}

        http.delete(f"{API}/tasks/{task['id']}", headers=owner["headers"])
        assert drain(member_socket) == [
            {"type": "task.deleted", "data": {"project_id": project_id, "task_id": task["id"]}}
        ]
        assert drain(outsider_socket) == []


def test_reordering_pushes_shifted_neighbours(http):
    owner = register(http)
    project_id = make_project(http, owner)
    ids = [
        http.post(
            f"{API}/projects/{project_id}/tasks", json={"title": title}, headers=owner["headers"]
        ).json()["id"]
        for title in "ABC"
    ]
    with connect(http, owner) as socket:
        drain(socket)
        http.post(
            f"{API}/tasks/{ids[2]}/move",
            json={"status": "not_done", "position": 0},
            headers=owner["headers"],
        )
        updates = {e["data"]["task"]["title"]: e["data"]["task"]["position"] for e in drain(socket)}
        assert updates == {"C": 0, "A": 1, "B": 2}


def test_file_and_project_events(http):
    owner, member = register(http), register(http)
    project_id = make_project(http, owner, member)
    with connect(http, member) as socket:
        drain(socket)
        uploaded = http.post(
            f"{API}/projects/{project_id}/files",
            files={"file": ("live.txt", b"data", "text/plain")},
            headers=owner["headers"],
        )
        (event,) = drain(socket)
        assert event == {
            "type": "file.created",
            "data": {"project_id": project_id, "file": uploaded.json()},
        }
        http.delete(f"{API}/files/{uploaded.json()['id']}", headers=owner["headers"])
        (event,) = drain(socket)
        assert event == {
            "type": "file.deleted",
            "data": {"project_id": project_id, "file_id": uploaded.json()["id"]},
        }
        http.patch(
            f"{API}/projects/{project_id}", json={"name": "Renamed live"}, headers=owner["headers"]
        )
        assert drain(socket) == [{"type": "project.updated", "data": {"project_id": project_id}}]
        http.delete(f"{API}/projects/{project_id}", headers=owner["headers"])
        assert drain(socket) == [{"type": "project.deleted", "data": {"project_id": project_id}}]


def test_presence_lists_online_members(http):
    owner, member = register(http), register(http)
    project_id = make_project(http, owner, member)
    with connect(http, owner) as owner_socket:
        (presence,) = of_type(drain(owner_socket), "presence")
        assert presence["data"] == {"project_id": project_id, "online_user_ids": [owner["id"]]}

        with connect(http, member) as member_socket:
            (seen_by_member,) = of_type(drain(member_socket), "presence")
            assert sorted(seen_by_member["data"]["online_user_ids"]) == sorted(
                [owner["id"], member["id"]]
            )
            (seen_by_owner,) = of_type(drain(owner_socket), "presence")
            assert seen_by_owner["data"] == seen_by_member["data"]

            # The member goes offline. (Closed explicitly and awaited inside the block: leaving
            # the block makes TestClient cancel the server task before it can broadcast.)
            member_socket.close()
            gone = owner_socket.receive_json()
            assert gone == {
                "type": "presence",
                "data": {"project_id": project_id, "online_user_ids": [owner["id"]]},
            }


def test_logout_closes_open_sockets_of_that_session(http):
    account = register(http)
    with connect(http, account) as socket:
        drain(socket)
        assert (
            http.post(f"{API}/auth/logout", json={"refresh_token": account["refresh"]}).status_code
            == 204
        )
        with pytest.raises(WebSocketDisconnect) as closed:
            socket.receive_json()
        assert closed.value.code == 4401


def test_removed_member_stops_receiving_events(http):
    owner, member = register(http), register(http)
    project_id = make_project(http, owner, member)
    with connect(http, member) as socket:
        drain(socket)
        removed = http.delete(
            f"{API}/projects/{project_id}/members/{member['id']}", headers=owner["headers"]
        )
        assert removed.status_code == 204
        assert [e["type"] for e in drain(socket)] == ["project.updated"]  # told to refetch (→ 404)
        http.post(
            f"{API}/projects/{project_id}/messages",
            json={"body": "secret now"},
            headers=owner["headers"],
        )
        assert drain(socket) == []

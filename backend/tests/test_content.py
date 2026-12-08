"""Files, chat messages, notifications and the deadline job."""

from datetime import timedelta

import pytest

from app.core.config import settings
from app.core.database import SessionLocal
from app.services import jobs
from tests.utils import (
    API,
    add_member,
    create_project,
    create_task,
    error_code,
    execute,
    logs_for,
    notifications,
    register,
    utc_today,
)


@pytest.fixture
async def setup(client):
    owner = await register(client, "content_owner")
    member = await register(client, "content_member")
    project = await create_project(client, owner)
    await add_member(client, owner, project["id"], member.id)
    await execute("DELETE FROM notifications")  # drop the "project_added" noise
    return owner, member, project


async def upload(client, account, pid, name="notes.txt", content=b"hello", mime="text/plain"):
    return await client.post(
        f"{API}/projects/{pid}/files",
        files={"file": (name, content, mime)},
        headers=account.headers,
    )


# --- Files -----------------------------------------------------------------------------------


async def test_file_upload_list_download(client, setup, upload_dir):
    owner, member, project = setup
    pid = project["id"]
    response = await upload(
        client, member, pid, "Отчёт v1.pdf", b"%PDF-1.4 fake", "application/pdf"
    )
    assert response.status_code == 201, response.text
    file = response.json()
    assert set(file) == {
        "id",
        "project_id",
        "filename",
        "size",
        "content_type",
        "uploader",
        "created_at",
        "task_id",  # v2
    }
    assert (file["filename"], file["size"], file["content_type"]) == (
        "Отчёт v1.pdf",
        13,
        "application/pdf",
    )
    assert file["uploader"]["id"] == member.id
    await upload(client, owner, pid, "second.txt")

    listed = (await client.get(f"{API}/projects/{pid}/files", headers=owner.headers)).json()
    assert [f["filename"] for f in listed] == ["second.txt", "Отчёт v1.pdf"]  # newest first

    download = await client.get(f"{API}/files/{file['id']}/download", headers=owner.headers)
    assert download.status_code == 200 and download.content == b"%PDF-1.4 fake"
    assert download.headers["content-disposition"].startswith("attachment")
    assert "filename*=" in download.headers["content-disposition"]
    assert download.headers["x-content-type-options"] == "nosniff"

    # Stored under a random name: the original name never touches the disk.
    rows = await execute("SELECT storage_name, filename FROM files")
    on_disk = {path.name for path in (upload_dir / "files").iterdir()}
    assert {row.storage_name for row in rows} <= on_disk
    assert not any("pdf" in name or "second" in name for name in on_disk)
    assert len(await logs_for(member.id, "file.uploaded")) == 1


async def test_file_extension_allow_list(client, setup):
    owner, _, project = setup
    for name in ("virus.exe", "script.sh", "noextension", "page.php", "trick.pdf.exe"):
        response = await upload(client, owner, project["id"], name)
        assert response.status_code == 415, name
        assert error_code(response) == "file_type_not_allowed"
    assert (await upload(client, owner, project["id"], "UPPER.PDF")).status_code == 201
    assert await execute("SELECT count(*) FROM files") == [(1,)]


async def test_active_content_is_never_served_as_html(client, setup):
    owner, _, project = setup
    for name in ("page.html", "image.svg", "code.js"):
        file = (
            await upload(
                client, owner, project["id"], name, b"<script>alert(1)</script>", "text/html"
            )
        ).json()
        assert file["content_type"] == "application/octet-stream"
        download = await client.get(f"{API}/files/{file['id']}/download", headers=owner.headers)
        assert download.headers["content-type"] == "application/octet-stream"
        assert download.headers["content-disposition"].startswith("attachment")


async def test_file_name_is_sanitised(client, setup):
    owner, _, project = setup
    response = await upload(client, owner, project["id"], "../../etc/passwd.txt")
    assert response.status_code == 201 and response.json()["filename"] == "passwd.txt"


async def test_file_size_limit(client, setup, monkeypatch, upload_dir):
    owner, _, project = setup
    monkeypatch.setattr(settings, "max_file_bytes", 1000)
    too_big = await upload(client, owner, project["id"], "big.txt", b"x" * 100_000)
    assert too_big.status_code == 413 and error_code(too_big) == "file_too_large"
    slightly = await upload(client, owner, project["id"], "big.txt", b"x" * 1001)
    assert slightly.status_code == 413
    assert (await upload(client, owner, project["id"], "ok.txt", b"x" * 1000)).status_code == 201
    empty = await upload(client, owner, project["id"], "empty.txt", b"")
    assert empty.status_code == 422
    not_multipart = await client.post(
        f"{API}/projects/{project['id']}/files", json={"file": "x"}, headers=owner.headers
    )
    assert not_multipart.status_code == 422
    assert len(list((upload_dir / "files").iterdir())) == 1


async def test_file_delete_permissions(client, setup, upload_dir):
    owner, member, project = setup
    third = await register(client)
    await add_member(client, owner, project["id"], third.id)
    by_member = (await upload(client, member, project["id"], "mine.txt")).json()
    by_owner = (await upload(client, owner, project["id"], "boss.txt")).json()

    # Another plain member may not delete it; the uploader and the manager may.
    assert (
        await client.delete(f"{API}/files/{by_member['id']}", headers=third.headers)
    ).status_code == 403
    assert (
        await client.delete(f"{API}/files/{by_owner['id']}", headers=member.headers)
    ).status_code == 403
    assert (
        await client.delete(f"{API}/files/{by_member['id']}", headers=member.headers)
    ).status_code == 204
    assert (
        await client.delete(f"{API}/files/{by_owner['id']}", headers=owner.headers)
    ).status_code == 204
    assert (
        await client.get(f"{API}/files/{by_member['id']}/download", headers=owner.headers)
    ).status_code == 404
    assert list((upload_dir / "files").iterdir()) == []
    assert len(await logs_for(member.id, "file.deleted")) == 1


# --- Messages --------------------------------------------------------------------------------


async def test_messages_are_encrypted_ordered_and_paginated(client, setup):
    owner, member, project = setup
    pid = project["id"]
    sent = []
    for index in range(7):
        author = owner if index % 2 == 0 else member
        response = await client.post(
            f"{API}/projects/{pid}/messages",
            json={"body": f"message number {index}"},
            headers=author.headers,
        )
        assert response.status_code == 201
        sent.append(response.json())
    assert set(sent[0]) >= {"id", "project_id", "sender", "body", "created_at"}
    assert set(sent[0]) - {"id", "project_id", "sender", "body", "created_at"} == {
        "reply_to",
        "reactions",
        "attachments",
        "mentions",
        "edited_at",
        "is_pinned",
        "kind",
        "poll",
    }  # v2 additions
    assert sent[1]["sender"]["id"] == member.id

    stored = await execute("SELECT body FROM messages WHERE kind = 'user'")
    assert len(stored) == 7 and not any("message number" in row.body for row in stored)

    page = (
        await client.get(f"{API}/projects/{pid}/messages?limit=3", headers=member.headers)
    ).json()
    assert [m["body"] for m in page] == [
        f"message number {i}" for i in (4, 5, 6)
    ]  # oldest → newest
    older = (
        await client.get(
            f"{API}/projects/{pid}/messages?limit=3&before={page[0]['id']}", headers=member.headers
        )
    ).json()
    assert [m["body"] for m in older] == [f"message number {i}" for i in (1, 2, 3)]
    oldest = (
        await client.get(
            f"{API}/projects/{pid}/messages?limit=3&before={older[0]['id']}", headers=member.headers
        )
    ).json()
    # v2: the chat starts with system messages ("project created", "member joined")
    assert [m["kind"] for m in oldest] == ["system", "system", "user"]
    assert oldest[-1]["body"] == "message number 0"
    everything = (await client.get(f"{API}/projects/{pid}/messages", headers=member.headers)).json()
    assert [m["id"] for m in everything if m["kind"] == "user"] == [m["id"] for m in sent]


async def test_message_validation_and_delete_rules(client, setup):
    owner, member, project = setup
    third = await register(client)
    await add_member(client, owner, project["id"], third.id)
    url = f"{API}/projects/{project['id']}/messages"
    assert (await client.post(url, json={"body": "   "}, headers=owner.headers)).status_code == 422
    too_long = await client.post(url, json={"body": "x" * 4001}, headers=owner.headers)
    assert too_long.json()["error"]["fields"] == {"body": "too_long"}
    assert (
        await client.post(url, json={"body": "x" * 4000}, headers=owner.headers)
    ).status_code == 201

    by_member = (
        await client.post(url, json={"body": "from member"}, headers=member.headers)
    ).json()
    by_third = (await client.post(url, json={"body": "from third"}, headers=third.headers)).json()
    assert (
        await client.delete(f"{API}/messages/{by_member['id']}", headers=third.headers)
    ).status_code == 403
    assert (
        await client.delete(f"{API}/messages/{by_member['id']}", headers=member.headers)
    ).status_code == 204
    assert (
        await client.delete(f"{API}/messages/{by_third['id']}", headers=owner.headers)
    ).status_code == 204
    remaining = [
        m for m in (await client.get(url, headers=owner.headers)).json() if m["kind"] == "user"
    ]
    assert len(remaining) == 1


# --- Notifications ---------------------------------------------------------------------------


async def test_task_notifications(client, setup):
    owner, member, project = setup
    pid = project["id"]
    task = await create_task(client, owner, pid, "Notify me", assignee_id=member.id)
    (assigned,) = await notifications(client, member)
    assert assigned["type"] == "task_assigned" and assigned["read_at"] is None
    assert assigned["data"] == {
        "task_id": task["id"],
        "task_title": "Notify me",
        "project_id": pid,
        "project_name": project["name"],
        "actor": {
            "id": owner.id,
            "username": owner.user["username"],
            "full_name": None,
            "avatar_url": None,
        },
    }
    assert await notifications(client, owner) == []  # the actor is never notified

    await client.patch(
        f"{API}/tasks/{task['id']}",
        json={"priority": "high", "deadline": "2031-01-01"},
        headers=owner.headers,
    )
    updated = (await notifications(client, member))[0]
    assert updated["type"] == "task_updated"
    assert sorted(updated["data"]["changes"]) == ["deadline", "priority"]

    # The assignee moves it: managers hear about it, the assignee does not.
    await client.patch(f"{API}/tasks/{task['id']}", json={"status": "done"}, headers=member.headers)
    (status_changed,) = await notifications(client, owner)
    assert status_changed["type"] == "task_status_changed"
    assert status_changed["data"]["status"] == "done"
    assert status_changed["data"]["actor"]["id"] == member.id
    # ...except for the achievement that their first completed task unlocks (v2).
    assert [n["type"] for n in await notifications(client, member)] == [
        "achievement_unlocked",
        "task_updated",
        "task_assigned",
    ]

    # The manager changes status: the assignee gets task_updated, the manager nothing new.
    await client.patch(
        f"{API}/tasks/{task['id']}", json={"status": "in_progress"}, headers=owner.headers
    )
    latest = (await notifications(client, member))[0]
    assert latest["type"] == "task_updated" and latest["data"]["changes"] == ["status"]
    assert len(await notifications(client, owner)) == 1

    # Reassignment: the new assignee is told, the previous one too.
    third = await register(client)
    await add_member(client, owner, pid, third.id)
    await client.patch(
        f"{API}/tasks/{task['id']}", json={"assignee_id": third.id}, headers=owner.headers
    )
    assert next(n["type"] for n in await notifications(client, third)) == "task_assigned"
    assert (await notifications(client, member))[0]["data"]["changes"] == ["assignee_id"]


async def test_self_assignment_does_not_notify(client, setup):
    owner, _, project = setup
    await create_task(client, owner, project["id"], assignee_id=owner.id)
    assert await notifications(client, owner) == []


async def test_notification_read_state(client, setup):
    owner, member, project = setup
    for index in range(3):
        await create_task(client, owner, project["id"], f"t{index}", assignee_id=member.id)

    async def unread() -> int:
        return (
            await client.get(f"{API}/notifications/unread-count", headers=member.headers)
        ).json()["count"]

    assert await unread() == 3
    items = await notifications(client, member)
    assert [n["data"]["task_title"] for n in items] == ["t2", "t1", "t0"]  # newest first
    limited = await client.get(f"{API}/notifications?limit=2", headers=member.headers)
    assert len(limited.json()) == 2

    assert (
        await client.post(f"{API}/notifications/{items[0]['id']}/read", headers=member.headers)
    ).status_code == 204
    assert await unread() == 2
    only_unread = (
        await client.get(f"{API}/notifications?unread_only=true", headers=member.headers)
    ).json()
    assert len(only_unread) == 2 and all(n["read_at"] is None for n in only_unread)

    # Someone else's notification is invisible.
    stolen = await client.post(f"{API}/notifications/{items[1]['id']}/read", headers=owner.headers)
    assert stolen.status_code == 404
    assert await unread() == 2

    assert (
        await client.post(f"{API}/notifications/read-all", headers=member.headers)
    ).status_code == 204
    assert await unread() == 0
    assert all(n["read_at"] for n in await notifications(client, member))


async def test_deadline_job_notifies_once(client, setup):
    owner, member, project = setup
    pid = project["id"]
    today = utc_today()
    soon = await create_task(
        client, owner, pid, "Due today", assignee_id=member.id, deadline=today.isoformat()
    )
    overdue = await create_task(
        client,
        owner,
        pid,
        "Late",
        assignee_id=member.id,
        deadline=(today - timedelta(days=2)).isoformat(),
    )
    await create_task(client, owner, pid, "Unassigned today", deadline=today.isoformat())
    await create_task(
        client,
        owner,
        pid,
        "Far away",
        assignee_id=member.id,
        deadline=(today + timedelta(days=5)).isoformat(),
    )
    await create_task(
        client,
        owner,
        pid,
        "Done late",
        assignee_id=member.id,
        status="done",
        deadline=(today - timedelta(days=1)).isoformat(),
    )
    await execute("DELETE FROM notifications")

    async with SessionLocal() as session:
        assert await jobs.scan_deadlines(session) == 3

    member_new = await notifications(client, member)
    by_type = {n["type"]: n for n in member_new}
    assert sorted(n["type"] for n in member_new) == ["deadline_soon", "task_overdue"]
    assert by_type["deadline_soon"]["data"]["task_id"] == soon["id"]
    assert by_type["deadline_soon"]["data"]["deadline"] == today.isoformat()
    assert 0 <= by_type["deadline_soon"]["data"]["hours_left"] <= 24
    assert by_type["task_overdue"]["data"]["task_id"] == overdue["id"]
    # Managers: overdue task + the unassigned task that is due soon.
    owner_types = sorted(
        (n["type"], n["data"]["task_title"]) for n in await notifications(client, owner)
    )
    assert owner_types == [("deadline_soon", "Unassigned today"), ("task_overdue", "Late")]

    async with SessionLocal() as session:
        assert await jobs.scan_deadlines(session) == 0  # each fires only once
    assert len(await notifications(client, member)) == 2

    # A new deadline re-arms the reminder.
    await client.patch(
        f"{API}/tasks/{overdue['id']}", json={"deadline": today.isoformat()}, headers=owner.headers
    )
    async with SessionLocal() as session:
        assert await jobs.scan_deadlines(session) == 1


async def test_deadline_job_skips_archived_projects(client, setup):
    owner, member, project = setup
    await create_task(
        client,
        owner,
        project["id"],
        assignee_id=member.id,
        deadline=(utc_today() - timedelta(days=1)).isoformat(),
    )
    await client.patch(
        f"{API}/projects/{project['id']}", json={"status": "archived"}, headers=owner.headers
    )
    async with SessionLocal() as session:
        assert await jobs.scan_deadlines(session) == 0


async def test_cleanup_job_removes_expired_sessions(client):
    account = await register(client)
    await execute("UPDATE sessions SET expires_at = now() - interval '1 day'")
    assert (await client.get(f"{API}/users/me", headers=account.headers)).status_code == 401
    async with SessionLocal() as session:
        await jobs.cleanup_expired(session)
    assert await execute("SELECT 1 FROM sessions") == []
    assert await execute("SELECT 1 FROM refresh_tokens") == []

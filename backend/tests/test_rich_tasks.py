"""Rich tasks (contract v2, A): labels, subtasks, comments, history, attachments, filters."""

import contextlib
import uuid
from datetime import timedelta

import pytest
from sqlalchemy import event
from starlette.testclient import TestClient

from app.core.database import engine
from app.main import app
from tests import test_websocket as ws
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


def day(offset: int) -> str:
    return (utc_today() + timedelta(days=offset)).isoformat()


@contextlib.contextmanager
def count_queries():
    """Number of SQL statements the application sends while the block runs."""
    counter = {"n": 0}

    def before_cursor_execute(*_):
        counter["n"] += 1

    event.listen(engine.sync_engine, "before_cursor_execute", before_cursor_execute)
    try:
        yield counter
    finally:
        event.remove(engine.sync_engine, "before_cursor_execute", before_cursor_execute)


async def queries_of(client, account, path: str) -> int:
    with count_queries() as counter:
        response = await client.get(f"{API}{path}", headers=account.headers)
    assert response.status_code == 200, response.text
    return counter["n"]


@pytest.fixture
async def setup(client):
    owner = await register(client, "rich_owner")
    member = await register(client, "rich_member")
    project = await create_project(client, owner)
    await add_member(client, owner, project["id"], member.id)
    await execute("DELETE FROM notifications")  # drop the "project_added" noise
    return owner, member, project


async def make_label(client, account, pid, name="Research", color="#22C55E"):
    return await client.post(
        f"{API}/projects/{pid}/labels",
        json={"name": name, "color": color},
        headers=account.headers,
    )


async def comment(client, account, task_id, body="Looks good", **extra):
    return await client.post(
        f"{API}/tasks/{task_id}/comments", json={"body": body, **extra}, headers=account.headers
    )


async def events_of(client, account, task_id) -> list[dict]:
    response = await client.get(f"{API}/tasks/{task_id}/events", headers=account.headers)
    assert response.status_code == 200, response.text
    return response.json()


async def get_task(client, account, task_id) -> dict:
    response = await client.get(f"{API}/tasks/{task_id}", headers=account.headers)
    assert response.status_code == 200, response.text
    return response.json()


# --- Labels ----------------------------------------------------------------------------------


async def test_label_crud_and_validation(client, setup):
    owner, member, project = setup
    pid = project["id"]
    created = await make_label(client, owner, pid)
    assert created.status_code == 201
    label = created.json()
    assert label == {"id": label["id"], "project_id": pid, "name": "Research", "color": "#22c55e"}
    await make_label(client, owner, pid, "Design", "#ef4444")

    listed = await client.get(f"{API}/projects/{pid}/labels", headers=member.headers)
    assert [item["name"] for item in listed.json()] == ["Design", "Research"]

    duplicate = await make_label(client, owner, pid, "research")
    assert duplicate.status_code == 409 and error_code(duplicate) == "conflict"
    for payload, field in (
        ({"name": "", "color": "#000000"}, "name"),
        ({"name": "x" * 41, "color": "#000000"}, "name"),
        ({"name": "Ok", "color": "red"}, "color"),
        ({"name": "Ok"}, "color"),
    ):
        bad = await client.post(f"{API}/projects/{pid}/labels", json=payload, headers=owner.headers)
        assert bad.status_code == 422 and field in bad.json()["error"]["fields"]

    renamed = await client.patch(
        f"{API}/labels/{label['id']}", json={"name": "Reading"}, headers=owner.headers
    )
    assert renamed.status_code == 200
    assert renamed.json() == {**label, "name": "Reading"}
    clash = await client.patch(
        f"{API}/labels/{label['id']}", json={"name": "DESIGN"}, headers=owner.headers
    )
    assert clash.status_code == 409

    deleted = await client.delete(f"{API}/labels/{label['id']}", headers=owner.headers)
    assert deleted.status_code == 204
    listed = await client.get(f"{API}/projects/{pid}/labels", headers=owner.headers)
    assert [item["name"] for item in listed.json()] == ["Design"]
    assert len(await logs_for(owner.id, "label.created")) == 2
    assert len(await logs_for(owner.id, "label.deleted")) == 1


async def test_label_access_control(client, setup):
    owner, member, project = setup
    outsider = await register(client)
    pid = project["id"]
    label = (await make_label(client, owner, pid)).json()

    assert (await make_label(client, member, pid, "Mine")).status_code == 403
    patched = await client.patch(
        f"{API}/labels/{label['id']}", json={"name": "X"}, headers=member.headers
    )
    assert patched.status_code == 403
    assert (
        await client.delete(f"{API}/labels/{label['id']}", headers=member.headers)
    ).status_code == 403
    assert (await logs_for(member.id, "access.denied"))[-1].result == "failure"

    assert (
        await client.get(f"{API}/projects/{pid}/labels", headers=outsider.headers)
    ).status_code == 404
    assert (await make_label(client, outsider, pid)).status_code == 404
    patched = await client.patch(
        f"{API}/labels/{label['id']}", json={"name": "X"}, headers=outsider.headers
    )
    assert patched.status_code == 404
    assert (
        await client.delete(f"{API}/labels/{label['id']}", headers=outsider.headers)
    ).status_code == 404
    assert (
        await client.delete(f"{API}/labels/{uuid.uuid4()}", headers=owner.headers)
    ).status_code == 404


async def test_task_labels_dates_estimate_and_history(client, setup):
    owner, member, project = setup
    pid = project["id"]
    research = (await make_label(client, owner, pid, "Research")).json()
    design = (await make_label(client, owner, pid, "Design", "#ef4444")).json()
    other_project = await create_project(client, owner, name="Other")
    foreign = (await make_label(client, owner, other_project["id"], "Foreign")).json()

    task = await create_task(
        client,
        owner,
        pid,
        "Survey",
        assignee_id=member.id,
        label_ids=[research["id"]],
        start_date=day(1),
        deadline=day(5),
        estimate_hours=2.3,
        subtasks=["Draft questions", "Collect answers"],
    )
    assert task["labels"] == [research]
    assert (task["subtasks_total"], task["subtasks_done"]) == (2, 0)
    assert (task["start_date"], task["estimate_hours"]) == (day(1), 2.3)
    assert (task["comments_count"], task["attachments_count"]) == (0, 0)

    detail = await get_task(client, member, task["id"])
    assert [(s["title"], s["position"], s["is_done"]) for s in detail["subtasks"]] == [
        ("Draft questions", 0, False),
        ("Collect answers", 1, False),
    ]
    assert detail["attachments"] == []
    assert {key: detail[key] for key in task} == task

    patch = lambda body, who=owner: client.patch(  # noqa: E731
        f"{API}/tasks/{task['id']}", json=body, headers=who.headers
    )
    updated = await patch({"label_ids": [design["id"]], "estimate_hours": 4, "start_date": day(2)})
    assert updated.status_code == 200
    assert updated.json()["labels"] == [design]
    assert (updated.json()["estimate_hours"], updated.json()["start_date"]) == (4.0, day(2))
    both = await patch({"label_ids": [design["id"], research["id"]]})
    assert [label["name"] for label in both.json()["labels"]] == ["Design", "Research"]

    history = await events_of(client, member, task["id"])
    assert [(e["type"], e["data"]) for e in history if e["type"].startswith("label_")] == [
        ("label_added", {"label": "Research"}),
        ("label_added", {"label": "Design"}),
        ("label_removed", {"label": "Research"}),
    ]
    assert history[-1]["type"] == "created" and history[-1]["actor"]["id"] == owner.id
    assert {"estimate_changed", "start_date_changed"} <= {e["type"] for e in history}

    same = await patch({"label_ids": [research["id"], design["id"]], "estimate_hours": 4})
    assert same.status_code == 200
    assert len(await events_of(client, owner, task["id"])) == len(history)  # nothing changed

    invalid = await patch({"label_ids": [foreign["id"]]})
    assert invalid.status_code == 422
    assert invalid.json()["error"]["fields"] == {"label_ids": "invalid_value"}
    backwards = await patch({"start_date": day(9)})
    assert backwards.json()["error"]["fields"] == {"deadline": "deadline_before_start"}
    forbidden = await patch({"label_ids": []}, member)  # the assignee may only send status
    assert forbidden.status_code == 403
    assert (await patch({"status": "in_progress"}, member)).status_code == 200

    cleared = await patch({"label_ids": [], "start_date": None, "estimate_hours": None})
    body = cleared.json()
    assert (body["labels"], body["start_date"], body["estimate_hours"]) == ([], None, None)
    # Relabelling alone does not notify the assignee.
    assert all(
        n["data"].get("changes") != ["label_ids"] for n in await notifications(client, member)
    )

    await patch({"label_ids": [design["id"]]})
    assert (
        await client.delete(f"{API}/labels/{design['id']}", headers=owner.headers)
    ).status_code == 204
    assert (await get_task(client, owner, task["id"]))["labels"] == []


async def test_bulk_create_with_labels_and_subtasks_is_atomic(client, setup):
    owner, _, project = setup
    pid = project["id"]
    label = (await make_label(client, owner, pid)).json()
    created = await client.post(
        f"{API}/projects/{pid}/tasks/bulk",
        json={
            "tasks": [
                {"title": "One", "label_ids": [label["id"]], "subtasks": ["a", "b", "c"]},
                {"title": "Two", "estimate_hours": 1.5, "start_date": day(0), "deadline": day(0)},
            ]
        },
        headers=owner.headers,
    )
    assert created.status_code == 201
    one, two = created.json()
    assert one["labels"] == [label] and one["subtasks_total"] == 3
    assert two["labels"] == [] and two["subtasks_total"] == 0 and two["estimate_hours"] == 1.5

    failed = await client.post(
        f"{API}/projects/{pid}/tasks/bulk",
        json={
            "tasks": [
                {"title": "Fine", "subtasks": ["x"]},
                {"title": "Broken", "label_ids": [str(uuid.uuid4())]},
            ]
        },
        headers=owner.headers,
    )
    assert failed.status_code == 422
    assert failed.json()["error"]["fields"] == {"label_ids": "invalid_value"}
    backwards = await client.post(
        f"{API}/projects/{pid}/tasks",
        json={"title": "Backwards", "start_date": day(3), "deadline": day(1)},
        headers=owner.headers,
    )
    assert backwards.json()["error"]["fields"] == {"deadline": "deadline_before_start"}
    assert (await execute("SELECT count(*) AS n FROM tasks"))[0].n == 2
    assert (await execute("SELECT count(*) AS n FROM subtasks"))[0].n == 3


# --- Subtasks --------------------------------------------------------------------------------


async def test_subtask_lifecycle_reorder_and_history(client, setup):
    owner, member, project = setup
    task = await create_task(client, owner, project["id"], assignee_id=member.id)
    tid = task["id"]

    items = []
    for title, who in (("A", owner), ("B", member), ("C", member)):
        response = await client.post(
            f"{API}/tasks/{tid}/subtasks", json={"title": f" {title} "}, headers=who.headers
        )
        assert response.status_code == 201
        items.append(response.json())
    a, b, c = items
    assert a == {"id": a["id"], "task_id": tid, "title": "A", "is_done": False, "position": 0}
    assert [item["position"] for item in items] == [0, 1, 2]

    async def titles():
        return [s["title"] for s in (await get_task(client, owner, tid))["subtasks"]]

    patch = lambda item, body, who=member: client.patch(  # noqa: E731
        f"{API}/subtasks/{item['id']}", json=body, headers=who.headers
    )
    moved = await patch(c, {"position": 0})
    assert moved.status_code == 200 and moved.json()["position"] == 0
    assert await titles() == ["C", "A", "B"]
    assert (await patch(c, {"position": 99})).json()["position"] == 2
    assert await titles() == ["A", "B", "C"]

    done = await patch(b, {"is_done": True, "title": "B2"})
    assert done.json() == {**b, "is_done": True, "title": "B2"}
    assert (await patch(b, {"is_done": True})).status_code == 200  # no second history entry
    assert (await patch(a, {"is_done": True}, owner)).status_code == 200
    assert (await patch(a, {"is_done": False}, owner)).status_code == 200
    current = await get_task(client, owner, tid)
    assert (current["subtasks_total"], current["subtasks_done"]) == (3, 1)

    for body, field in (({"title": ""}, "title"), ({"position": -1}, "position")):
        bad = await patch(a, body)
        assert bad.status_code == 422 and field in bad.json()["error"]["fields"]
    assert (await patch(a, {"is_done": None})).json()["error"]["fields"] == {"is_done": "required"}

    removed = await client.delete(f"{API}/subtasks/{a['id']}", headers=member.headers)
    assert removed.status_code == 204
    current = await get_task(client, owner, tid)
    assert [(s["title"], s["position"]) for s in current["subtasks"]] == [("B2", 0), ("C", 1)]

    history = [
        (e["type"], e["data"], e["actor"]["id"])
        for e in reversed(await events_of(client, owner, tid))
        if e["type"].startswith("subtask_")
    ]
    assert history == [
        ("subtask_added", {"title": "A"}, owner.id),
        ("subtask_added", {"title": "B"}, member.id),
        ("subtask_added", {"title": "C"}, member.id),
        ("subtask_done", {"title": "B2"}, member.id),
        ("subtask_done", {"title": "A"}, owner.id),
        ("subtask_undone", {"title": "A"}, owner.id),
        ("subtask_removed", {"title": "A"}, member.id),
    ]


async def test_subtask_access_control(client, setup):
    owner, member, project = setup
    bystander = await register(client)  # a member who is not the assignee
    outsider = await register(client)
    await add_member(client, owner, project["id"], bystander.id)
    task = await create_task(client, owner, project["id"], assignee_id=member.id, subtasks=["A"])
    (subtask,) = (await get_task(client, owner, task["id"]))["subtasks"]

    async def attempts(account):
        return [
            (
                await client.post(
                    f"{API}/tasks/{task['id']}/subtasks",
                    json={"title": "x"},
                    headers=account.headers,
                )
            ).status_code,
            (
                await client.patch(
                    f"{API}/subtasks/{subtask['id']}",
                    json={"is_done": True},
                    headers=account.headers,
                )
            ).status_code,
            (
                await client.delete(f"{API}/subtasks/{subtask['id']}", headers=account.headers)
            ).status_code,
        ]

    assert await attempts(bystander) == [403, 403, 403]
    assert await attempts(outsider) == [404, 404, 404]
    assert len(await logs_for(bystander.id, "access.denied")) == 3
    assert (await get_task(client, bystander, task["id"]))["subtasks"] == [subtask]  # may read
    assert (
        await client.patch(
            f"{API}/subtasks/{uuid.uuid4()}", json={"is_done": True}, headers=owner.headers
        )
    ).status_code == 404
    assert await attempts(member) == [201, 200, 204]


# --- Comments --------------------------------------------------------------------------------


async def test_comments_are_encrypted_ordered_and_editable(client, setup):
    owner, member, project = setup
    task = await create_task(client, owner, project["id"])
    tid = task["id"]

    first = await comment(client, owner, tid, "  first secret comment ", mention_ids=[member.id])
    assert first.status_code == 201
    body = first.json()
    assert set(body) == {"id", "task_id", "author", "body", "mentions", "created_at", "edited_at"}
    assert (body["body"], body["task_id"], body["edited_at"]) == ("first secret comment", tid, None)
    assert body["author"]["id"] == owner.id
    assert [user["id"] for user in body["mentions"]] == [member.id]
    second = (await comment(client, member, tid, "second secret comment")).json()

    stored = await execute("SELECT body FROM task_comments")
    assert len(stored) == 2 and not any("secret" in row.body for row in stored)

    listed = await client.get(f"{API}/tasks/{tid}/comments", headers=member.headers)
    assert listed.json() == [body, second]
    assert (await get_task(client, member, tid))["comments_count"] == 2

    edited = await client.patch(
        f"{API}/comments/{body['id']}", json={"body": "reworded"}, headers=owner.headers
    )
    assert edited.status_code == 200
    assert edited.json()["body"] == "reworded" and edited.json()["edited_at"] is not None
    assert [user["id"] for user in edited.json()["mentions"]] == [member.id]

    for payload in ({"body": ""}, {"body": "x" * 4001}, {}):
        bad = await client.post(f"{API}/tasks/{tid}/comments", json=payload, headers=owner.headers)
        assert bad.status_code == 422 and "body" in bad.json()["error"]["fields"]

    assert (
        await client.delete(f"{API}/comments/{second['id']}", headers=member.headers)
    ).status_code == 204
    listed = await client.get(f"{API}/tasks/{tid}/comments", headers=member.headers)
    assert [item["id"] for item in listed.json()] == [body["id"]]
    assert (await get_task(client, member, tid))["comments_count"] == 1

    history = await events_of(client, owner, tid)
    assert [e["type"] for e in history].count("comment_added") == 2
    assert len(await logs_for(owner.id, "task.comment_added")) == 1
    feed = await execute(
        "SELECT data FROM project_events WHERE type = 'comment_added' AND actor_id = :id",
        id=owner.id,
    )
    assert [row.data for row in feed] == [{"task_id": tid, "task_title": task["title"]}]


async def test_comment_notifications(client, setup):
    owner, member, project = setup
    pid = project["id"]
    assignee = await register(client, "rich_assignee")
    mentioned = await register(client, "rich_mentioned")
    for account in (assignee, mentioned):
        await add_member(client, owner, pid, account.id)
    task = await create_task(client, owner, pid, "Report", assignee_id=assignee.id)
    assert (await comment(client, member, task["id"], "earlier")).status_code == 201
    await execute("DELETE FROM notifications")

    text = "word " * 60
    sent = await comment(
        client, mentioned, task["id"], text, mention_ids=[assignee.id, mentioned.id]
    )
    assert sent.status_code == 201

    async def received(account):
        return [(n["type"], n["data"]) for n in await notifications(client, account)]

    ((kind, data),) = await received(assignee)  # mentioned: no second "task_comment"
    assert kind == "mention"
    assert data == {
        "where": "task_comment",
        "task_id": task["id"],
        "task_title": "Report",
        "project_id": pid,
        "project_name": project["name"],
        "actor": data["actor"],
        "excerpt": data["excerpt"],
    }
    assert data["actor"]["id"] == mentioned.id
    assert len(data["excerpt"]) == 140 and data["excerpt"].endswith("…")

    for follower in (owner, member):  # creator and earlier commenter
        ((kind, data),) = await received(follower)
        assert kind == "task_comment" and "where" not in data
        assert set(data) == {
            "task_id",
            "task_title",
            "project_id",
            "project_name",
            "actor",
            "excerpt",
        }
    assert await received(mentioned) == []  # the actor, although self-mentioned

    # An earlier commenter who left the project no longer hears about the task.
    left = await client.delete(f"{API}/projects/{pid}/members/{member.id}", headers=owner.headers)
    assert left.status_code == 204
    await execute("DELETE FROM notifications")
    assert (await comment(client, owner, task["id"], "after")).status_code == 201
    assert await received(member) == []
    assert [kind for kind, _ in await received(assignee)] == ["task_comment"]


async def test_comment_access_control(client, setup):
    owner, member, project = setup
    outsider = await register(client)
    second = await register(client)
    await add_member(client, owner, project["id"], second.id)
    task = await create_task(client, owner, project["id"])
    tid = task["id"]
    mine = (await comment(client, member, tid, "member's words")).json()

    stranger = await comment(client, owner, tid, "hi", mention_ids=[outsider.id])
    assert stranger.status_code == 422
    assert stranger.json()["error"]["fields"] == {"mention_ids": "invalid_value"}
    assert (await execute("SELECT count(*) AS n FROM task_comments"))[0].n == 1

    # Only the author edits, even a manager cannot.
    for account in (second, owner):
        edited = await client.patch(
            f"{API}/comments/{mine['id']}", json={"body": "hijacked"}, headers=account.headers
        )
        assert edited.status_code == 403
    assert (
        await client.delete(f"{API}/comments/{mine['id']}", headers=second.headers)
    ).status_code == 403
    assert len(await logs_for(second.id, "access.denied")) == 2

    assert (await comment(client, outsider, tid)).status_code == 404
    for path in (f"/tasks/{tid}/comments", f"/tasks/{tid}/events", f"/tasks/{tid}"):
        assert (await client.get(f"{API}{path}", headers=outsider.headers)).status_code == 404
    edited = await client.patch(
        f"{API}/comments/{mine['id']}", json={"body": "x"}, headers=outsider.headers
    )
    assert edited.status_code == 404
    assert (
        await client.delete(f"{API}/comments/{mine['id']}", headers=outsider.headers)
    ).status_code == 404
    assert (
        await client.delete(f"{API}/comments/{uuid.uuid4()}", headers=owner.headers)
    ).status_code == 404

    listed = await client.get(f"{API}/tasks/{tid}/comments", headers=second.headers)
    assert [item["body"] for item in listed.json()] == ["member's words"]
    assert (
        await client.delete(f"{API}/comments/{mine['id']}", headers=owner.headers)
    ).status_code == 204  # a manager may delete


# --- Attachments -----------------------------------------------------------------------------


async def test_attachments(client, setup, upload_dir):
    owner, member, project = setup
    outsider = await register(client)
    pid = project["id"]
    task = await create_task(client, owner, pid)
    tid = task["id"]

    async def attach(account, name="spec.txt", content=b"hello"):
        return await client.post(
            f"{API}/tasks/{tid}/attachments",
            files={"file": (name, content, "text/plain")},
            headers=account.headers,
        )

    uploaded = await attach(member)
    assert uploaded.status_code == 201
    file = uploaded.json()
    assert (file["task_id"], file["project_id"], file["filename"]) == (tid, pid, "spec.txt")
    assert file["uploader"]["id"] == member.id and file["size"] == 5

    assert (await attach(member, "virus.exe")).status_code == 415
    assert (await attach(outsider)).status_code == 404
    assert len(list((upload_dir / "files").iterdir())) == 1

    detail = await get_task(client, owner, tid)
    assert detail["attachments"] == [file] and detail["attachments_count"] == 1
    listed = await client.get(f"{API}/projects/{pid}/files", headers=owner.headers)
    assert listed.json() == [file]
    downloaded = await client.get(f"{API}/files/{file['id']}/download", headers=owner.headers)
    assert downloaded.content == b"hello"

    plain = await client.post(
        f"{API}/projects/{pid}/files",
        files={"file": ("plain.txt", b"x", "text/plain")},
        headers=owner.headers,
    )
    assert plain.json()["task_id"] is None

    for file_id in (file["id"], plain.json()["id"]):
        deleted = await client.delete(f"{API}/files/{file_id}", headers=owner.headers)
        assert deleted.status_code == 204
    detail = await get_task(client, owner, tid)
    assert detail["attachments"] == [] and detail["attachments_count"] == 0
    history = [
        (e["type"], e["data"], e["actor"]["id"])
        for e in await events_of(client, owner, tid)
        if e["type"].startswith("attachment_")
    ]
    assert history == [
        ("attachment_removed", {"filename": "spec.txt"}, owner.id),
        ("attachment_added", {"filename": "spec.txt"}, member.id),
    ]


# --- Lists: filters and query counts ---------------------------------------------------------


async def test_task_list_filters(client, setup):
    owner, member, project = setup
    pid = project["id"]
    label = (await make_label(client, owner, pid)).json()
    await create_task(client, owner, pid, "late", deadline=day(-2), label_ids=[label["id"]])
    await create_task(client, owner, pid, "late but done", deadline=day(-1), status="done")
    await create_task(client, owner, pid, "today", deadline=day(0), assignee_id=member.id)
    await create_task(client, owner, pid, "soon", deadline=day(3), assignee_id=member.id)
    await create_task(client, owner, pid, "undated", label_ids=[label["id"]])

    async def titles(query, account=owner, path=f"/projects/{pid}/tasks"):
        response = await client.get(f"{API}{path}?{query}", headers=account.headers)
        assert response.status_code == 200, response.text
        return sorted(task["title"] for task in response.json())

    assert await titles(f"label_id={label['id']}") == ["late", "undated"]
    assert await titles(f"label_id={uuid.uuid4()}") == []
    assert await titles("overdue=true") == ["late"]
    assert len(await titles("overdue=false")) == 5
    assert await titles(f"due_from={day(-1)}") == ["late but done", "soon", "today"]
    assert await titles(f"due_to={day(-1)}") == ["late", "late but done"]
    assert await titles(f"due_from={day(0)}&due_to={day(0)}") == ["today"]
    assert await titles(f"due_from={day(-5)}&label_id={label['id']}") == ["late"]

    assert await titles(f"due_from={day(1)}", member, "/tasks/mine") == ["soon"]
    assert await titles(f"due_to={day(0)}", member, "/tasks/mine") == ["today"]
    assert await titles("", member, "/tasks/mine") == ["soon", "today"]

    bad = await client.get(f"{API}/projects/{pid}/tasks?due_from=tomorrow", headers=owner.headers)
    assert bad.status_code == 422 and "due_from" in bad.json()["error"]["fields"]


async def test_lists_use_a_fixed_number_of_queries(client, setup):
    owner, member, project = setup
    pid = project["id"]
    label = (await make_label(client, owner, pid)).json()

    async def populate(task_id):
        for account in (owner, member):
            assert (
                await comment(client, account, task_id, "hi", mention_ids=[owner.id, member.id])
            ).status_code == 201

    first = await create_task(
        client,
        owner,
        pid,
        "T0",
        label_ids=[label["id"]],
        subtasks=["a"],
        deadline=day(-1),
        assignee_id=owner.id,
    )
    await populate(first["id"])
    paths = (
        f"/tasks/{first['id']}/comments",
        f"/tasks/{first['id']}/events",
        f"/projects/{pid}/tasks?label_id={label['id']}&due_to={day(30)}",
        f"/projects/{pid}/tasks?overdue=true",
        f"/tasks/mine?due_from={day(-30)}",
        f"/calendar?from={day(-30)}&to={day(30)}",
        f"/projects/{pid}/labels",
    )
    before = [await queries_of(client, owner, path) for path in paths]

    for index in range(1, 6):
        task = await create_task(
            client,
            owner,
            pid,
            f"T{index}",
            label_ids=[label["id"]],
            subtasks=["a", "b"],
            deadline=day(-index),
            assignee_id=owner.id,
        )
        await populate(task["id"])
        await make_label(client, owner, pid, f"L{index}")
    await populate(first["id"])
    await populate(first["id"])

    after = [await queries_of(client, owner, path) for path in paths]
    assert after == before
    comments_listed = await client.get(f"{API}{paths[0]}", headers=owner.headers)
    assert len(comments_listed.json()) == 6


# --- WebSocket -------------------------------------------------------------------------------


@pytest.fixture
def http():
    with TestClient(app) as test_client:
        yield test_client


def test_live_events_for_comments_subtasks_and_labels(http):
    owner, member, outsider = ws.register(http), ws.register(http), ws.register(http)
    project_id = ws.make_project(http, owner, member)
    task = http.post(
        f"{API}/projects/{project_id}/tasks", json={"title": "Live"}, headers=owner["headers"]
    ).json()
    label = http.post(
        f"{API}/projects/{project_id}/labels",
        json={"name": "Live", "color": "#000000"},
        headers=owner["headers"],
    ).json()
    with ws.connect(http, member) as member_socket, ws.connect(http, outsider) as outsider_socket:
        ws.settle(member_socket, outsider_socket)

        subtask = http.post(
            f"{API}/tasks/{task['id']}/subtasks", json={"title": "Step"}, headers=owner["headers"]
        ).json()
        (updated,) = ws.drain(member_socket)
        assert updated["type"] == "task.updated"
        assert updated["data"]["project_id"] == project_id
        assert updated["data"]["task"] == {**task, "subtasks_total": 1}

        ticked = http.patch(
            f"{API}/subtasks/{subtask['id']}", json={"is_done": True}, headers=owner["headers"]
        )
        assert ticked.status_code == 200
        (updated,) = ws.drain(member_socket)
        assert updated["type"] == "task.updated"
        assert (
            updated["data"]["task"]["subtasks_total"],
            updated["data"]["task"]["subtasks_done"],
        ) == (
            1,
            1,
        )

        sent = http.post(
            f"{API}/tasks/{task['id']}/comments",
            json={"body": "Сәлем", "mention_ids": [member["id"]]},
            headers=owner["headers"],
        )
        assert sent.status_code == 201
        events = ws.drain(member_socket)
        (created,) = ws.of_type(events, "comment.created")
        assert created["data"] == {
            "project_id": project_id,
            "task_id": task["id"],
            "comment": sent.json(),
        }
        (updated,) = ws.of_type(events, "task.updated")
        assert updated["data"]["task"]["comments_count"] == 1
        (notification,) = ws.of_type(events, "notification.new")
        assert notification["data"]["notification"]["type"] == "mention"

        edited = http.patch(
            f"{API}/comments/{sent.json()['id']}", json={"body": "Сәлем!"}, headers=owner["headers"]
        )
        (event_,) = ws.drain(member_socket)
        assert event_ == {
            "type": "comment.updated",
            "data": {"project_id": project_id, "task_id": task["id"], "comment": edited.json()},
        }

        http.delete(f"{API}/comments/{sent.json()['id']}", headers=owner["headers"])
        events = ws.drain(member_socket)
        assert ws.of_type(events, "comment.deleted") == [
            {
                "type": "comment.deleted",
                "data": {
                    "project_id": project_id,
                    "task_id": task["id"],
                    "comment_id": sent.json()["id"],
                },
            }
        ]
        (updated,) = ws.of_type(events, "task.updated")
        assert updated["data"]["task"]["comments_count"] == 0

        labelled = http.patch(
            f"{API}/tasks/{task['id']}", json={"label_ids": [label["id"]]}, headers=owner["headers"]
        )
        (updated,) = ws.drain(member_socket)
        assert updated["type"] == "task.updated" and updated["data"]["task"] == labelled.json()
        assert labelled.json()["labels"] == [label]

        attached = http.post(
            f"{API}/tasks/{task['id']}/attachments",
            files={"file": ("a.txt", b"abc", "text/plain")},
            headers=member["headers"],
        )
        events = ws.drain(member_socket)
        assert ws.of_type(events, "file.created")[0]["data"]["file"] == attached.json()
        assert ws.of_type(events, "task.updated")[0]["data"]["task"]["attachments_count"] == 1
        http.delete(f"{API}/files/{attached.json()['id']}", headers=member["headers"])
        events = ws.drain(member_socket)
        assert [e["type"] for e in events] == ["file.deleted", "task.updated"]
        assert events[1]["data"]["task"]["attachments_count"] == 0

        assert (
            http.delete(f"{API}/labels/{label['id']}", headers=owner["headers"]).status_code == 204
        )
        events = ws.drain(member_socket)
        assert [e["type"] for e in events] == ["project.updated", "task.updated"]
        assert events[1]["data"]["task"]["labels"] == []

        assert ws.drain(outsider_socket) == []

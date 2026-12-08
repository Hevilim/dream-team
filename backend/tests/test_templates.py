"""Built-in templates: the catalogue, its content in three languages and template projects."""

import re
from dataclasses import asdict
from datetime import date, timedelta

import pytest

from app.core.text import has_dashes
from app.templates_data import TEMPLATES
from tests.utils import (
    API,
    create_project,
    execute,
    logs_for,
    notifications,
    project_payload,
    register,
    unique,
    utc_today,
)

KEYS = [
    "coursework",
    "research_paper",
    "group_presentation",
    "hackathon",
    "lab_report",
    "software_project",
    "event_organisation",
]
LANGUAGES = ("en", "ru", "kk")
KAZAKH_LETTERS = set("әғқңөұүһіӘҒҚҢӨҰҮҺІ")
CYRILLIC = re.compile(r"[А-Яа-яЁё]")


def strings(value) -> list[str]:
    """Every string inside nested dicts / lists / tuples."""
    if isinstance(value, str):
        return [value]
    if isinstance(value, dict):
        return [text for item in value.values() for text in strings(item)]
    if isinstance(value, list | tuple):
        return [text for item in value for text in strings(item)]
    return []


async def account_in(client, language: str):
    return await register(client, unique(f"tpl_{language}"), language=language)


# --- the data itself -----------------------------------------------------------------------------


def test_catalogue_has_the_seven_templates_in_order():
    assert list(TEMPLATES) == KEYS


@pytest.mark.parametrize("key", KEYS)
def test_template_structure(key):
    template = TEMPLATES[key]
    assert template.key == key
    assert re.fullmatch(r"[a-z][a-z0-9-]*", template.icon)
    assert template.duration_days >= 1
    assert set(template.texts) == set(LANGUAGES)

    assert 3 <= len(template.labels) <= 5
    label_keys = [label.key for label in template.labels]
    assert len(set(label_keys)) == len(label_keys)
    assert all(re.fullmatch(r"#[0-9a-f]{6}", label.color) for label in template.labels)

    assert 8 <= len(template.tasks) <= 14
    task_keys = [task.key for task in template.tasks]
    assert len(set(task_keys)) == len(task_keys)
    positions = [task.at for task in template.tasks]
    assert positions == sorted(positions)
    assert positions[0] > 0 and positions[-1] == 1
    used_labels = set()
    for task in template.tasks:
        assert task.priority in ("low", "medium", "high")
        assert 0 < task.estimate_hours <= 100
        assert set(task.labels) <= set(label_keys)
        used_labels |= set(task.labels)
    assert used_labels == set(label_keys)  # no label is created for nothing


@pytest.mark.parametrize("key", KEYS)
@pytest.mark.parametrize("language", LANGUAGES)
def test_template_texts(key, language):
    template = TEMPLATES[key]
    texts = template.texts[language]
    english = template.texts["en"]

    assert texts.name and len(texts.name) <= 60
    assert 40 <= len(texts.description) <= 300
    assert set(texts.labels) == {label.key for label in template.labels}
    assert all(1 <= len(name) <= 40 for name in texts.labels.values())
    assert len(set(texts.labels.values())) == len(texts.labels)  # unique per project
    assert list(texts.tasks) == [task.key for task in template.tasks]

    with_subtasks = 0
    for task_key, task in texts.tasks.items():
        assert 5 <= len(task.title) <= 200, task.title
        assert task.title == task.title.strip() and not task.title.endswith(".")
        assert 30 <= len(task.description) <= 400, task.description
        assert 1 <= len(re.findall(r"[.!?](?:\s|$)", task.description)) <= 2, task.description
        # The same checklist in every language.
        assert len(task.subtasks) == len(english.tasks[task_key].subtasks), task_key
        assert len(task.subtasks) == 0 or 2 <= len(task.subtasks) <= 4
        assert all(1 <= len(item) <= 200 for item in task.subtasks)
        with_subtasks += bool(task.subtasks)
    assert with_subtasks >= 2

    assert 1 <= len(texts.note_title) <= 200
    assert texts.note.startswith("# ")
    assert texts.note.count("\n## ") >= 4  # goal, roles, links, definition of done
    assert texts.note.count("- [ ] ") >= 4
    assert len(texts.note) <= 50_000


@pytest.mark.parametrize("key", KEYS)
@pytest.mark.parametrize("language", LANGUAGES)
def test_no_em_or_en_dashes_anywhere(key, language):
    for text in strings(asdict(TEMPLATES[key].texts[language])):
        assert not has_dashes(text), text


@pytest.mark.parametrize("key", KEYS)
def test_each_language_is_written_in_its_own_script(key):
    template = TEMPLATES[key]
    english = strings(asdict(template.texts["en"]))
    russian = strings(asdict(template.texts["ru"]))
    kazakh = strings(asdict(template.texts["kk"]))

    assert not any(CYRILLIC.search(text) for text in english)
    assert not any(KAZAKH_LETTERS & set(text) for text in english + russian)
    for text in russian + kazakh:
        assert CYRILLIC.search(text), text
    # Real Kazakh, not Russian: the specific letters appear in practically every sentence.
    texts = template.texts["kk"]
    assert KAZAKH_LETTERS & set(texts.description)
    assert KAZAKH_LETTERS & set(texts.note)
    for task in texts.tasks.values():
        assert KAZAKH_LETTERS & set(task.description), task.description
    # A few short titles are correct Kazakh without any of them ("Есеп жазу").
    titles = [task.title for task in texts.tasks.values()]
    assert sum(bool(KAZAKH_LETTERS & set(title)) for title in titles) >= len(titles) - 2
    with_letters = sum(bool(KAZAKH_LETTERS & set(text)) for text in kazakh)
    assert with_letters / len(kazakh) > 0.75
    assert len(set(russian) & set(kazakh)) <= 6  # only shared loanwords such as "Дизайн"


# --- GET /templates ------------------------------------------------------------------------------


async def test_list_templates_is_localized(client):
    assert (await client.get(f"{API}/templates")).status_code == 401

    names = {}
    for language in LANGUAGES:
        account = await account_in(client, language)
        response = await client.get(f"{API}/templates", headers=account.headers)
        assert response.status_code == 200
        listed = response.json()
        assert [item["key"] for item in listed] == KEYS
        for item in listed:
            assert set(item) == {
                "id",
                "key",
                "name",
                "description",
                "icon",
                "tasks_count",
                "duration_days",
            }
            template = TEMPLATES[item["key"]]
            assert item["id"] == item["key"]
            assert item["name"] == template.texts[language].name
            assert item["description"] == template.texts[language].description
            assert item["icon"] == template.icon
            assert item["tasks_count"] == len(template.tasks)
            assert item["duration_days"] == template.duration_days
        names[language] = [item["name"] for item in listed]

    assert names["en"][0] == "Coursework"
    assert names["ru"][0] == "Курсовая работа"
    assert names["kk"][0] == "Курстық жұмыс"
    assert all(KAZAKH_LETTERS & set(name) or name == "Хакатон" for name in names["kk"])

    # The language follows the profile.
    await client.patch(f"{API}/users/me", json={"language": "kk"}, headers=account.headers)
    switched = await client.get(f"{API}/templates", headers=account.headers)
    assert [item["name"] for item in switched.json()] == names["kk"]


# --- POST /projects with template_key ------------------------------------------------------------


@pytest.mark.parametrize("language", LANGUAGES)
async def test_create_project_from_every_template(client, language):
    account = await account_in(client, language)
    start = utc_today() - timedelta(days=3)
    deadline = start + timedelta(days=45)

    for key in KEYS:
        template = TEMPLATES[key]
        texts = template.texts[language]
        project = await create_project(
            client,
            account,
            name=f"From {key}",
            start_date=start.isoformat(),
            deadline=deadline.isoformat(),
            template_key=key,
        )
        pid = project["id"]
        assert project["progress"]["total"] == len(template.tasks)
        assert project["progress"]["not_done"] == len(template.tasks)
        assert project["progress"]["done"] == 0
        assert project["member_count"] == 1

        ((stored_key,),) = await execute("SELECT template_key FROM projects WHERE id = :id", id=pid)
        assert stored_key == key

        tasks = await execute(
            "SELECT id, title, description, status, priority, deadline, assignee_id, "
            "created_by_id, position, estimate_hours FROM tasks WHERE project_id = :pid "
            "ORDER BY position",
            pid=pid,
        )
        assert [task.title for task in tasks] == [texts.tasks[t.key].title for t in template.tasks]
        assert [task.position for task in tasks] == list(range(len(template.tasks)))
        deadlines = [task.deadline for task in tasks]
        assert deadlines == sorted(deadlines)
        assert deadlines[-1] == deadline
        for task, definition in zip(tasks, template.tasks, strict=True):
            assert task.description == texts.tasks[definition.key].description
            assert task.status == "not_done"
            assert task.priority == definition.priority
            assert task.assignee_id is None
            assert str(task.created_by_id) == account.id
            assert start <= task.deadline <= deadline
            assert task.deadline == start + timedelta(days=round(45 * definition.at))
            assert float(task.estimate_hours) == definition.estimate_hours

        labels = await execute("SELECT name, color FROM labels WHERE project_id = :pid", pid=pid)
        assert {(label.name, label.color) for label in labels} == {
            (texts.labels[label.key], label.color) for label in template.labels
        }
        links = await execute(
            "SELECT t.position, l.name FROM task_labels tl JOIN tasks t ON t.id = tl.task_id "
            "JOIN labels l ON l.id = tl.label_id WHERE t.project_id = :pid",
            pid=pid,
        )
        assert {(position, name) for position, name in links} == {
            (position, texts.labels[label])
            for position, definition in enumerate(template.tasks)
            for label in definition.labels
        }
        subtasks = await execute(
            "SELECT t.position, s.position, s.title, s.is_done FROM subtasks s "
            "JOIN tasks t ON t.id = s.task_id WHERE t.project_id = :pid ORDER BY 1, 2",
            pid=pid,
        )
        assert [(task, index, title) for task, index, title, _ in subtasks] == [
            (position, index, title)
            for position, definition in enumerate(template.tasks)
            for index, title in enumerate(texts.tasks[definition.key].subtasks)
        ]
        assert not any(done for *_, done in subtasks)

        notes = await client.get(f"{API}/projects/{pid}/notes", headers=account.headers)
        (note,) = notes.json()
        assert note["title"] == texts.note_title
        assert note["author"]["id"] == note["updated_by"]["id"] == account.id
        assert note["excerpt"] and "#" not in note["excerpt"]
        full = await client.get(f"{API}/notes/{note['id']}", headers=account.headers)
        assert full.json()["content"] == texts.note

        # The v1 board shows the tasks like any others.
        board = await client.get(f"{API}/projects/{pid}/tasks", headers=account.headers)
        assert board.status_code == 200
        assert len(board.json()) == len(template.tasks)
        if language == "kk":
            kazakh = [task for task in board.json() if KAZAKH_LETTERS & set(task["title"])]
            assert len(kazakh) >= len(template.tasks) - 2
            assert all(KAZAKH_LETTERS & set(task["description"]) for task in board.json())

        # Quiet: one feed entry, one audit record, and nothing per task.
        feed = await client.get(f"{API}/projects/{pid}/activity", headers=account.headers)
        (entry,) = feed.json()
        assert entry["type"] == "project_created"
        assert entry["data"] == {"project_name": f"From {key}", "template_key": key}
        history = await execute(
            "SELECT e.type FROM task_events e JOIN tasks t ON t.id = e.task_id "
            "WHERE t.project_id = :pid",
            pid=pid,
        )
        assert [row.type for row in history] == ["created"] * len(template.tasks)

    created = await logs_for(account.id, "project.created")
    assert len(created) == len(KEYS)
    assert "from template 'coursework' (11 tasks)" in created[0].description
    assert await logs_for(account.id, "task.created") == []
    assert await logs_for(account.id, "note.created") == []
    assert await notifications(client, account) == []


@pytest.mark.parametrize("days", [0, 1, 3, 400])
async def test_deadlines_never_leave_the_project_dates(client, days):
    account = await register(client)
    start = date(2027, 2, 1)
    project = await create_project(
        client,
        account,
        start_date=start.isoformat(),
        deadline=(start + timedelta(days=days)).isoformat(),
        template_key="software_project",
    )
    rows = await execute(
        "SELECT deadline FROM tasks WHERE project_id = :pid ORDER BY position", pid=project["id"]
    )
    deadlines = [row.deadline for row in rows]
    assert len(deadlines) == 13
    assert deadlines == sorted(deadlines)
    assert start <= deadlines[0] and deadlines[-1] == start + timedelta(days=days)


async def test_unknown_template_key_creates_nothing(client):
    account = await register(client)
    for key in ("nope", "Coursework", "x" * 41):
        response = await client.post(
            f"{API}/projects", json=project_payload(template_key=key), headers=account.headers
        )
        assert response.status_code == 422, key
        assert response.json()["error"]["code"] == "validation_error"
        assert list(response.json()["error"]["fields"]) == ["template_key"]
    assert (await client.get(f"{API}/projects", headers=account.headers)).json() == []
    assert (await execute("SELECT count(*) FROM projects"))[0][0] == 0


async def test_project_without_template_stays_empty(client):
    account = await register(client)
    for extra in ({}, {"template_key": None}, {"template_key": ""}):
        project = await create_project(client, account, **extra)
        assert project["progress"]["total"] == 0
    for table in ("tasks", "labels", "notes"):
        assert (await execute(f"SELECT count(*) FROM {table}"))[0][0] == 0
    rows = await execute("SELECT template_key FROM projects")
    assert [row.template_key for row in rows] == [None, None, None]
    feed = await client.get(f"{API}/projects/{project['id']}/activity", headers=account.headers)
    assert feed.json()[0]["data"] == {"project_name": "Course project"}

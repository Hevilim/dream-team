"""Interface rule: no em dash and no en dash in anything a user can see.

Guards the texts the backend ships (seed, demo sandbox, e-mail, OpenAPI), the AI layer (prompt
rule plus server-side sanitizer on every way out) and the seed's repair of rows written before
the rule existed.
"""

import dataclasses
from dataclasses import asdict

from sqlalchemy import func, select

from app import seed
from app.ai import prompts
from app.ai.outputs import ReportOutput, RiskOutput, TaskDraftOutput
from app.ai.sanitize import DASHES, NO_DASH_RULE, sanitize_output, strip_dashes
from app.demo import content as demo_content
from app.main import app
from app.models import Notification, Project, ProjectFile, Team
from app.services import mailer, storage
from app.services.outbox import commit
from tests import utils
from tests.test_ai import ai, parse_sse  # noqa: F401 - `ai` is a fixture
from tests.utils import API

EM, EN = "\u2014", "\u2013"


def dashes_in(value, path="") -> list[str]:
    """Every place inside a nested structure (keys included) where a dash character occurs."""
    if isinstance(value, str):
        return [f"{path}: {value[:80]!r}"] if any(dash in value for dash in DASHES) else []
    if isinstance(value, dict):
        return [
            hit
            for key, item in value.items()
            for hit in dashes_in(key, f"{path}.<key>") + dashes_in(item, f"{path}.{key}")
        ]
    if isinstance(value, (list, tuple, set, frozenset)):
        return [hit for i, item in enumerate(value) for hit in dashes_in(item, f"{path}[{i}]")]
    if dataclasses.is_dataclass(value) and not isinstance(value, type):
        return dashes_in(asdict(value), path)
    return []


# --- shipped texts -------------------------------------------------------------------------------


def test_seed_content_has_no_dashes():
    found = (
        dashes_in(seed.SHOWCASE_ACCOUNTS, "SHOWCASE_ACCOUNTS")
        + dashes_in(seed.TEAMS, "TEAMS")
        + dashes_in(seed.PROJECTS, "PROJECTS")
        + dashes_in(list(seed.LEGACY_TEXTS.values()), "LEGACY_TEXTS")
    )
    assert found == []


def test_demo_content_has_no_dashes():
    assert set(demo_content.TEXTS) == {"en", "ru", "kk"}
    found = dashes_in(demo_content.TEXTS, "TEXTS") + dashes_in(
        demo_content.SAMPLE_TEAMMATES, "SAMPLE_TEAMMATES"
    )
    assert found == []


def test_email_texts_have_no_dashes():
    assert dashes_in(mailer._RESET_SUBJECT, "subject") + dashes_in(mailer._RESET_BODY, "body") == []


def test_openapi_has_no_dashes():
    """Titles, summaries and descriptions are shown on the public Swagger page."""
    assert dashes_in(app.openapi(), "openapi") == []


async def test_error_messages_have_no_dashes(client):
    responses = [
        await client.get(f"{API}/projects"),  # 401
        await client.get(f"{API}/no-such-route"),  # 404
        await client.post(f"{API}/auth/login", json={"identifier": "x", "password": "y"}),
        await client.post(f"{API}/auth/register", json={"email": "bad", "username": "a"}),  # 422
    ]
    for response in responses:
        assert response.status_code >= 400
        assert not any(dash in response.text for dash in DASHES), response.text


# --- AI ------------------------------------------------------------------------------------------


def test_strip_dashes():
    assert strip_dashes(f"plan {EM} review, pages 10{EN}12") == "plan - review, pages 10-12"
    assert strip_dashes("already-clean text") == "already-clean text"
    assert not any(dash in NO_DASH_RULE for dash in DASHES)


def test_every_system_prompt_forbids_dashes():
    builders = (
        prompts.assistant_system,
        prompts.planner_system,
        prompts.report_system,
        prompts.chat_summary_system,
        prompts.task_draft_system,
    )
    for build in builders:
        for language in ("en", "ru", "kk"):
            prompt = build(language)
            assert NO_DASH_RULE in prompt, build.__name__
            assert not any(dash in prompt for dash in DASHES), build.__name__


def test_sanitize_output_cleans_nested_strings():
    dirty = ReportOutput(
        summary=f"On track {EM} mostly.",
        risks=[
            RiskOutput(
                title=f"Days 3{EN}5",
                reason=f"Late {EM} again",
                severity="high",
                recommendation="Reassign",
            )
        ],
        highlights=[f"Done {EM} early"],
        next_steps=["Ship"],
    )
    clean = sanitize_output(dirty)
    assert isinstance(clean, ReportOutput)
    assert dashes_in(clean.model_dump()) == []
    assert clean.summary == "On track - mostly."
    assert clean.risks[0].title == "Days 3-5"
    assert clean.risks[0].severity == "high"


async def test_structured_ai_output_is_sanitized(client, ai):  # noqa: F811
    owner = await utils.register(client)
    project = await utils.create_project(client, owner)
    ai.outputs[TaskDraftOutput] = TaskDraftOutput(
        description=f"Write tests {EM} all of them.", priority="low", checklist=[f"Steps 1{EN}3"]
    )
    response = await client.post(
        f"{API}/ai/task-draft",
        json={"project_id": project["id"], "title": "Write tests"},
        headers=owner.headers,
    )
    assert response.status_code == 200, response.text
    assert response.json()["description"] == "Write tests - all of them."
    assert response.json()["checklist"] == ["Steps 1-3"]


async def test_stored_ai_report_is_sanitized(client, ai):  # noqa: F811
    owner = await utils.register(client)
    project = await utils.create_project(client, owner)
    ai.outputs[ReportOutput] = ReportOutput(
        summary=f"Behind {EM} two tasks late.",
        risks=[],
        highlights=[f"Board {EN} tidy"],
        next_steps=[f"Reassign {EM} today"],
    )
    url = f"{API}/projects/{project['id']}/ai/report"
    created = await client.post(url, headers=owner.headers)
    assert created.status_code in (200, 201), created.text
    stored = await client.get(url, headers=owner.headers)
    for body in (created.text, stored.text):
        assert not any(dash in body for dash in DASHES)
    assert stored.json()["summary"] == "Behind - two tasks late."


async def test_streamed_ai_deltas_are_sanitized(client, ai):  # noqa: F811
    owner = await utils.register(client)
    project = await utils.create_project(client, owner)
    ai.chunks = [f"Two tasks {EM}", f" days 3{EN}5 ", "are overdue."]
    response = await client.post(
        f"{API}/projects/{project['id']}/ai/chat",
        json={"messages": [{"role": "user", "content": "What is overdue?"}]},
        headers=owner.headers,
    )
    assert response.status_code == 200
    assert not any(dash in response.text for dash in DASHES)
    deltas = [data["text"] for event, data in parse_sse(response.text) if event == "delta"]
    assert deltas == ["Two tasks -", " days 3-5 ", "are overdue."]


# --- seed repair ---------------------------------------------------------------------------------


async def test_seed_repairs_rows_written_with_dashes(db):
    """A database seeded before the rule is fixed in place by running the seed again."""
    to_legacy = {new: old for old, new in seed.LEGACY_TEXTS.items()}

    def legacy(text: str) -> str:
        for new, old in to_legacy.items():
            text = text.replace(new, old)
        return text

    current = seed.PROJECTS[0]
    old_spec = dataclasses.replace(
        current,
        name=legacy(current.name),
        files=tuple((who, name, legacy(text)) for who, name, text in current.files),
    )
    assert EM in old_spec.name and any(EM in text for _, _, text in old_spec.files)

    storage.ensure_directories()
    users = await seed.seed_showcase_accounts(db, "Passw0rd123")
    teams = await seed.seed_teams(db, users)
    teams["DreamTeam"].description = legacy(teams["DreamTeam"].description)
    await seed.seed_project(db, old_spec, users, teams)
    await commit(db)
    assert any(EM in text for text in await db.scalars(select(Team.description)))

    # Second run of the seed, as on production.
    users = await seed.seed_showcase_accounts(db, "Passw0rd123")
    teams = await seed.seed_teams(db, users)
    assert await seed.repair_legacy_dashes(db, users) == 3
    for spec in seed.PROJECTS:
        await seed.seed_project(db, spec, users, teams)
    await commit(db)
    db.expire_all()

    assert await db.scalar(select(func.count()).select_from(Project)) == len(seed.PROJECTS)
    names = set(await db.scalars(select(Project.name)))
    assert names == {spec.name for spec in seed.PROJECTS}
    project = await db.scalar(select(Project).where(Project.name == current.name))
    descriptions = list(await db.scalars(select(Team.description)))
    assert dashes_in(descriptions) == []

    notifications = list(
        await db.scalars(
            select(Notification).where(Notification.data["project_id"].astext == str(project.id))
        )
    )
    assert notifications
    assert {n.data["project_name"] for n in notifications} == {current.name}

    files = list(await db.scalars(select(ProjectFile).where(ProjectFile.project_id == project.id)))
    assert len(files) == len(current.files)
    expected = {name: text for _, name, text in current.files}
    for file in files:
        stored = storage.file_path(file.storage_name).read_bytes()
        assert stored.decode("utf-8") == expected[file.filename]
        assert file.size == len(stored)

    # Idempotent: nothing left to repair.
    users = await seed.seed_showcase_accounts(db, "Passw0rd123")
    assert await seed.repair_legacy_dashes(db, users) == 0

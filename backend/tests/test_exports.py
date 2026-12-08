"""CSV and PDF exports and the personal iCalendar feed (v2, D7)."""

import csv
import hashlib
import io
import re
import uuid
import zlib
from datetime import UTC, date, datetime, timedelta

from app.core.config import settings
from app.core.database import SessionLocal
from app.core.text import has_dashes
from app.models import Meeting, MeetingSlot
from app.services import exports, ical, pdf_report, report_texts
from tests.utils import (
    API,
    add_member,
    create_project,
    create_task,
    demo,
    error_code,
    execute,
    logs_for,
    register,
    utc_today,
)

KAZAKH_LETTERS = "әғқңөұүһіӘҒҚҢӨҰҮҺІ"


# --- helpers ---


def pdf_text(pdf: bytes) -> str:
    """Extract the text of a PDF written by fpdf2 (enough of a parser for these tests).

    fpdf2 writes text as 2-byte glyph ids of an embedded font subset, so the ids are mapped
    back to characters through each font's ``/ToUnicode`` table.
    """
    objects = {
        int(number): body
        for number, body in re.findall(rb"(\d+) 0 obj(.*?)endobj", pdf, flags=re.DOTALL)
    }

    def stream_of(body: bytes) -> bytes:
        start = re.search(rb"stream\r?\n", body)
        length = re.search(rb"/Length (\d+)", body)
        if start is None or length is None:
            return b""
        data = body[start.end() : start.end() + int(length.group(1))]
        try:
            return zlib.decompress(data)
        except zlib.error:
            return data

    # font resource name (F1, F2) -> {glyph id: text}
    fonts: dict[bytes, dict[int, str]] = {}
    for name, number in re.findall(rb"/(F\d+) (\d+) 0 R", pdf):
        to_unicode = re.search(rb"/ToUnicode (\d+) 0 R", objects.get(int(number), b""))
        if to_unicode is None:
            continue
        table = {}
        for glyph, code in re.findall(
            rb"<([0-9A-Fa-f]{4})> <([0-9A-Fa-f]+)>", stream_of(objects[int(to_unicode.group(1))])
        ):
            table[int(glyph, 16)] = bytes.fromhex(code.decode()).decode("utf-16-be")
        fonts[name] = table

    escapes = {b"n": b"\n", b"r": b"\r", b"t": b"\t", b"b": b"\b", b"f": b"\f"}
    chunks: list[str] = []
    for body in objects.values():
        content = stream_of(body)
        if b" Tf" not in content:
            continue
        current: dict[int, str] = {}
        position = 0
        while position < len(content):
            font = re.compile(rb"/(F\d+) [\d.]+ Tf").match(content, position)
            if font:
                current = fonts.get(font.group(1), {})
                position = font.end()
            elif content[position : position + 1] == b"(":
                position += 1
                raw = bytearray()
                while content[position : position + 1] != b")":
                    char = content[position : position + 1]
                    if char == b"\\":
                        position += 1
                        char = content[position : position + 1]
                        char = escapes.get(char, char)
                    raw += char
                    position += 1
                position += 1
                chunks.append(
                    "".join(
                        current.get(int.from_bytes(raw[index : index + 2], "big"), "")
                        for index in range(0, len(raw) - 1, 2)
                    )
                )
            else:
                if content[position : position + 2] in (b"ET", b"T*"):
                    chunks.append("\n")
                position += 1
    return "".join(chunks)


def unfold(feed: str) -> list[str]:
    """Logical content lines of an iCalendar document."""
    return feed.replace("\r\n ", "").split("\r\n")


def events_of(feed: str) -> list[dict[str, str]]:
    events, current = [], None
    for line in unfold(feed):
        if line == "BEGIN:VEVENT":
            current = {}
        elif line == "END:VEVENT":
            events.append(current)
            current = None
        elif current is not None:
            name, _, value = line.partition(":")
            current[name] = value
    return events


async def export(client, account, project_id: str, name: str):
    return await client.get(
        f"{API}/projects/{project_id}/export/{name}", headers=account.headers if account else None
    )


async def calendar_url(client, account) -> str:
    response = await client.post(f"{API}/users/me/calendar-token", headers=account.headers)
    assert response.status_code == 200, response.text
    assert set(response.json()) == {"url"}
    return response.json()["url"]


async def fetch_feed(client, url: str):
    return await client.get(url.removeprefix(settings.public_origin))


async def add_meeting(project_id: str, creator_id: str, title: str, starts_at, chosen=True) -> str:
    async with SessionLocal() as session:
        meeting = Meeting(
            project_id=uuid.UUID(project_id),
            title=title,
            duration_minutes=45,
            created_by_id=uuid.UUID(creator_id),
        )
        session.add(meeting)
        await session.flush()
        slot = MeetingSlot(meeting_id=meeting.id, starts_at=starts_at)
        session.add(slot)
        await session.flush()
        if chosen:
            meeting.chosen_slot_id = slot.id
        await session.commit()
        return str(meeting.id)


async def team_project(client, language: str = "en", **project):
    manager = await register(client, language=language, full_name="Мәдина Әбілқайыр")
    member = await register(client, language=language, full_name="Ұлан Өтеген")
    created = await create_project(client, manager, **project)
    await add_member(client, manager, created["id"], member.id)
    return manager, member, created


# --- CSV ---


async def test_tasks_csv(client):
    manager, member, project = await team_project(client, name="Дипломдық жоба")
    pid = project["id"]
    first = await create_task(
        client,
        manager,
        pid,
        "Әдебиетке шолу",
        description='Қысқаша, шолу; "дәйексөз"\nекінші жол',
        assignee_id=member.id,
        priority="high",
    )
    await execute(
        "UPDATE tasks SET estimate_hours = 2.5, start_date = :start, deadline = :due "
        "WHERE id = :id",
        id=first["id"],
        start=utc_today(),
        due=utc_today() + timedelta(days=3),
    )
    for index, done in enumerate((True, False)):
        await execute(
            "INSERT INTO subtasks (id, task_id, title, is_done, position) "
            "VALUES (gen_random_uuid(), :task, :title, :done, :position)",
            task=first["id"],
            title=f"step {index}",
            done=done,
            position=index,
        )
    for name in ("urgent", "research"):
        label_id = uuid.uuid4()
        await execute(
            "INSERT INTO labels (id, project_id, name, color) VALUES (:id, :pid, :name, '#ff0000')",
            id=label_id,
            pid=pid,
            name=name,
        )
        await execute(
            "INSERT INTO task_labels (task_id, label_id) VALUES (:task, :label)",
            task=first["id"],
            label=label_id,
        )
    done = await create_task(client, manager, pid, "Done task", status="done")

    response = await export(client, member, pid, "tasks.csv")  # any member
    assert response.status_code == 200, response.text
    assert response.headers["content-type"] == "text/csv; charset=utf-8"
    disposition = response.headers["content-disposition"]
    assert disposition.startswith('attachment; filename="tasks-')
    assert ".csv" in disposition and "filename*=UTF-8''tasks-" in disposition
    disposition.encode("latin-1")  # a valid header: the Cyrillic name is percent-encoded
    assert response.content.startswith(b"\xef\xbb\xbf")  # BOM: Excel reads it as UTF-8

    rows = list(csv.reader(io.StringIO(response.content.decode("utf-8-sig"))))
    assert rows[0] == list(exports.CSV_COLUMNS)
    assert rows[0] == [
        "title",
        "description",
        "status",
        "priority",
        "assignee",
        "labels",
        "start_date",
        "deadline",
        "estimate_hours",
        "subtasks_done",
        "subtasks_total",
        "created_at",
        "completed_at",
    ]
    assert len(rows) == 3
    record = dict(zip(rows[0], rows[1], strict=True))
    assert record["title"] == "Әдебиетке шолу"
    assert record["description"] == 'Қысқаша, шолу; "дәйексөз"\nекінші жол'
    assert (record["status"], record["priority"]) == ("not_done", "high")
    assert record["assignee"] == "Ұлан Өтеген"
    assert record["labels"] == "research, urgent"
    assert record["start_date"] == utc_today().isoformat()
    assert record["deadline"] == (utc_today() + timedelta(days=3)).isoformat()
    assert record["estimate_hours"] == "2.5"
    assert (record["subtasks_done"], record["subtasks_total"]) == ("1", "2")
    assert record["created_at"].startswith(first["created_at"][:19])
    assert record["completed_at"] == ""
    finished = dict(zip(rows[0], rows[2], strict=True))
    assert finished["title"] == "Done task" and finished["assignee"] == ""
    assert finished["completed_at"] != ""
    assert done["id"] not in response.text and "@" not in response.text  # no ids, no e-mails


async def test_tasks_csv_neutralises_formulas(client):
    manager, _, project = await team_project(client)
    dangerous = [
        '=HYPERLINK("http://evil","x")',
        "+1+1",
        "-2+3",
        "@SUM(A1:A2)",
        "\t=1+1",
        "\r=1+1",
    ]
    for index, text in enumerate(dangerous):
        task = await create_task(client, manager, project["id"], f"placeholder {index}")
        # Straight into the database: the API trims leading whitespace, an import might not.
        await execute(
            "UPDATE tasks SET title = :title, description = :description, position = :position "
            "WHERE id = :id",
            title=text,
            description=text,
            position=index,
            id=task["id"],
        )
    await execute("UPDATE users SET full_name = '=cmd|calc' WHERE id = :id", id=manager.id)
    await create_task(client, manager, project["id"], "safe - title", assignee_id=manager.id)

    response = await export(client, manager, project["id"], "tasks.csv")
    rows = list(csv.reader(io.StringIO(response.content.decode("utf-8-sig"))))[1:]
    assert [row[0] for row in rows[:6]] == [f"'{text}" for text in dangerous]
    assert [row[1] for row in rows[:6]] == [f"'{text}" for text in dangerous]
    assert rows[6][0] == "safe - title"  # only a leading character matters
    assert rows[6][4] == "'=cmd|calc"
    for row in rows:
        for cell in row:
            assert not cell.startswith(("=", "+", "-", "@", "\t", "\r")), cell


def test_csv_cell():
    assert exports.csv_cell(None) == ""
    assert exports.csv_cell("plain") == "plain"
    assert exports.csv_cell("=1") == "'=1"
    assert exports.csv_cell("a=1") == "a=1"


async def test_exports_access_control(client):
    manager, member, project = await team_project(client)
    outsider = await register(client)
    for name in ("tasks.csv", "report.pdf"):
        assert (await export(client, None, project["id"], name)).status_code == 401
        hidden = await export(client, outsider, project["id"], name)
        assert hidden.status_code == 404 and error_code(hidden) == "not_found"
        assert (await export(client, member, project["id"], name)).status_code == 200
        assert (await export(client, manager, str(uuid.uuid4()), name)).status_code == 404


# --- PDF ---


async def test_report_pdf_member_and_manager(client):
    manager, member, project = await team_project(client, name="Thesis: mobile app")
    pid = project["id"]
    await create_task(client, manager, pid, "Write the introduction", assignee_id=member.id)
    await create_task(client, manager, pid, "Collect survey data", status="in_progress")
    await create_task(
        client, manager, pid, "Agree on the topic", status="done", assignee_id=member.id
    )

    as_manager = await export(client, manager, pid, "report.pdf")
    assert as_manager.status_code == 200, as_manager.text
    assert as_manager.headers["content-type"] == "application/pdf"
    assert as_manager.headers["content-disposition"].startswith('attachment; filename="report-')
    assert as_manager.content.startswith(b"%PDF-")
    assert as_manager.content.rstrip().endswith(b"%%EOF")
    assert as_manager.content.count(b"/FontFile2") == 2  # regular + bold, embedded
    assert b"DejaVuSans" in as_manager.content

    texts = report_texts.TEXTS["en"]
    manager_text = pdf_text(as_manager.content)
    for expected in (
        "Thesis: mobile app",
        texts["report_title"],
        texts["progress_section"],
        texts["team_section"],
        texts["tasks_section"],
        "Write the introduction",
        "Collect survey data",
        "Agree on the topic",
        "Ұлан Өтеген",
        report_texts.format_date(utc_today(), "en"),
        f"{texts['not_done']} (1)",
        f"{texts['in_progress']} (1)",
        f"{texts['done']} (1)",
        texts["contribution_section"],
        texts["verdict_very_uneven"],
    ):
        assert expected in manager_text, expected

    as_member = await export(client, member, pid, "report.pdf")
    assert as_member.status_code == 200
    member_text = pdf_text(as_member.content)
    assert "Write the introduction" in member_text
    assert texts["team_section"] in member_text
    # The contribution section is for managers only.
    assert texts["contribution_section"] not in member_text
    assert "Gini" not in member_text
    assert not has_dashes(manager_text)
    assert "@" not in manager_text


async def test_report_pdf_is_localized_and_draws_kazakh(client):
    for language in ("ru", "kk"):
        manager, member, project = await team_project(
            client, language=language, name=f"Жоба {KAZAKH_LETTERS}"
        )
        title = f"Тапсырма: {KAZAKH_LETTERS} \U0001f680"  # the emoji is not in the font
        await create_task(client, manager, project["id"], title, assignee_id=member.id)
        response = await export(client, manager, project["id"], "report.pdf")
        assert response.status_code == 200, response.text
        text = pdf_text(response.content)
        texts = report_texts.TEXTS[language]
        for key in ("report_title", "progress_section", "team_section", "contribution_section"):
            assert texts[key] in text, key
        assert f"Тапсырма: {KAZAKH_LETTERS}" in text
        assert f"Жоба {KAZAKH_LETTERS}" in text
        assert "Мәдина Әбілқайыр" in text
        assert report_texts.format_date(utc_today(), language) in text
        assert report_texts.TEXTS["en"]["progress_section"] not in text


async def test_report_pdf_handles_an_empty_project_and_many_tasks(client, monkeypatch):
    manager, _, project = await team_project(client)
    empty = await export(client, manager, project["id"], "report.pdf")
    assert report_texts.TEXTS["en"]["no_tasks"] in pdf_text(empty.content)

    monkeypatch.setattr(exports, "PDF_TASK_LIMIT", 2)
    for index in range(3):
        await create_task(client, manager, project["id"], f"Task number {index} " + "long " * 30)
    capped = pdf_text((await export(client, manager, project["id"], "report.pdf")).content)
    assert report_texts.TEXTS["en"]["more_tasks"].format(count=1) in capped


def test_report_texts_are_complete_and_dash_free():
    assert set(report_texts.TEXTS) == {"en", "ru", "kk"}
    keys = set(report_texts.TEXTS["en"])
    supported = pdf_report._supported_codepoints()
    for language, texts in report_texts.TEXTS.items():
        assert set(texts) == keys, language
        for key, text in texts.items():
            assert text.strip(), (language, key)
            assert not has_dashes(text), (language, key)
            assert all(ord(char) in supported for char in text), (language, key)
            # The same placeholders in every language.
            assert re.findall(r"{\w+}", text) == re.findall(
                r"{\w+}", report_texts.TEXTS["en"][key]
            ), (language, key)
    assert not has_dashes(report_texts.EMPTY)
    for language in report_texts.LANGUAGES:
        assert not has_dashes(report_texts.format_date(date(2026, 12, 9), language))
    assert report_texts.format_date(date(2026, 12, 9), "en") == "09 Dec 2026"
    assert report_texts.format_date(date(2026, 12, 9), "kk") == "09.12.2026"
    assert report_texts.format_date(None, "ru") == "-"
    for texts in ical.TEXTS.values():
        assert set(texts) == set(ical.TEXTS["en"])
        assert not any(has_dashes(text) for text in texts.values())
    assert all(ord(char) in supported for char in KAZAKH_LETTERS)


def test_font_files_are_bundled_with_their_licence():
    assert pdf_report.FONT_REGULAR.is_file() and pdf_report.FONT_BOLD.is_file()
    licence = (pdf_report.FONT_DIR / "LICENSE_DEJAVU.txt").read_text(encoding="utf-8")
    assert "Bitstream Vera" in licence


# --- calendar feed: token ---


async def test_calendar_token_rotation_and_revocation(client):
    user = await register(client)
    first = await calendar_url(client, user)
    prefix = f"{settings.public_origin}{API}/public/calendar/"
    assert first.startswith(prefix) and first.endswith(".ics")
    token = first.removeprefix(prefix).removesuffix(".ics")
    assert len(token) >= 43  # 32 random bytes, URL-safe base64
    stored = (await execute("SELECT calendar_token_hash FROM users WHERE id = :id", id=user.id))[
        0
    ].calendar_token_hash
    assert stored == hashlib.sha256(token.encode()).hexdigest()  # only the hash is kept

    ok = await fetch_feed(client, first)
    assert ok.status_code == 200
    assert ok.headers["content-type"] == "text/calendar; charset=utf-8"
    assert ok.headers["cache-control"] == "no-store"
    assert ok.headers["x-robots-tag"] == "noindex"

    second = await calendar_url(client, user)
    assert second != first
    dead = await fetch_feed(client, first)
    assert dead.status_code == 404 and error_code(dead) == "not_found"
    assert (await fetch_feed(client, second)).status_code == 200

    revoked = await client.delete(f"{API}/users/me/calendar-token", headers=user.headers)
    assert revoked.status_code == 204
    assert (await fetch_feed(client, second)).status_code == 404
    again = await client.delete(f"{API}/users/me/calendar-token", headers=user.headers)
    assert again.status_code == 204

    assert len(await logs_for(user.id, "user.calendar_token_created")) == 2
    assert len(await logs_for(user.id, "user.calendar_token_revoked")) == 1


async def test_calendar_feed_rejects_bad_tokens_and_inactive_users(client):
    user = await register(client)
    url = await calendar_url(client, user)
    assert (await client.post(f"{API}/users/me/calendar-token")).status_code == 401
    assert (await client.delete(f"{API}/users/me/calendar-token")).status_code == 401

    for bad in ("x" * 43, "y" * 5000, "None", "null"):
        missing = await client.get(f"{API}/public/calendar/{bad}.ics")
        assert missing.status_code == 404, bad
    stored = (await execute("SELECT calendar_token_hash FROM users WHERE id = :id", id=user.id))[
        0
    ].calendar_token_hash
    assert (await client.get(f"{API}/public/calendar/{stored}.ics")).status_code == 404

    await execute("UPDATE users SET is_active = false WHERE id = :id", id=user.id)
    assert (await fetch_feed(client, url)).status_code == 404
    await execute("UPDATE users SET is_active = true WHERE id = :id", id=user.id)
    assert (await fetch_feed(client, url)).status_code == 200


async def test_calendar_feed_is_rate_limited_per_ip(client, monkeypatch):
    user = await register(client)
    url = await calendar_url(client, user)
    monkeypatch.setattr(settings, "public_rate_limit_per_minute", 2)
    assert (await fetch_feed(client, url)).status_code == 200
    assert (await fetch_feed(client, url)).status_code == 200
    limited = await fetch_feed(client, url)
    assert limited.status_code == 429 and error_code(limited) == "rate_limited"


async def test_demo_users_may_use_the_calendar_feed(client):
    guest = await demo(client)
    url = await calendar_url(client, guest)
    response = await fetch_feed(client, url)
    assert response.status_code == 200
    assert any(event["UID"].startswith("project-") for event in events_of(response.text))


# --- calendar feed: content ---


async def test_calendar_feed_content(client):
    manager, member, project = await team_project(client, name="Thesis; part 1, final")
    pid = project["id"]
    due = utc_today() + timedelta(days=5)
    mine = await create_task(
        client, manager, pid, "Write, review; submit \\ done", assignee_id=member.id
    )
    await execute("UPDATE tasks SET deadline = :due WHERE id = :id", due=due, id=mine["id"])
    finished = await create_task(client, manager, pid, "Finished", assignee_id=member.id)
    await execute(
        "UPDATE tasks SET deadline = :due, status = 'done' WHERE id = :id",
        due=due,
        id=finished["id"],
    )
    undated = await create_task(client, manager, pid, "Undated", assignee_id=member.id)
    others = await create_task(client, manager, pid, "Someone else's", assignee_id=manager.id)
    await execute("UPDATE tasks SET deadline = :due WHERE id = :id", due=due, id=others["id"])
    starts_at = datetime(2027, 1, 15, 9, 30, tzinfo=UTC)
    meeting_id = await add_meeting(pid, manager.id, "Weekly sync", starts_at)
    open_poll = await add_meeting(pid, manager.id, "Still voting", starts_at, chosen=False)

    response = await fetch_feed(client, await calendar_url(client, member))
    assert response.status_code == 200
    raw = response.content
    feed = raw.decode("utf-8")

    # RFC 5545 framing: CRLF only, lines of at most 75 octets.
    assert b"\n" not in raw.replace(b"\r\n", b"")
    assert feed.endswith("END:VCALENDAR\r\n")
    for line in raw.split(b"\r\n"):
        assert len(line) <= 75, line
    lines = unfold(feed)
    assert lines[:3] == ["BEGIN:VCALENDAR", "VERSION:2.0", f"PRODID:{ical.PRODID}"]
    assert lines.count("BEGIN:VEVENT") == lines.count("END:VEVENT") == 3

    events = {event["UID"]: event for event in events_of(feed)}
    assert set(events) == {
        f"task-{mine['id']}@dreamteam",
        f"project-{pid}@dreamteam",
        f"meeting-{meeting_id}@dreamteam",
    }
    task = events[f"task-{mine['id']}@dreamteam"]
    assert task["DTSTART;VALUE=DATE"] == f"{due:%Y%m%d}"
    assert task["DTEND;VALUE=DATE"] == f"{due + timedelta(days=1):%Y%m%d}"
    assert task["SUMMARY"] == "Task: Write\\, review\\; submit \\\\ done"
    assert task["DESCRIPTION"] == "Project: Thesis\\; part 1\\, final"
    assert re.fullmatch(r"\d{8}T\d{6}Z", task["DTSTAMP"])

    deadline = events[f"project-{pid}@dreamteam"]
    assert deadline["DTSTART;VALUE=DATE"] == project["deadline"].replace("-", "")
    assert deadline["SUMMARY"] == "Project deadline: Thesis\\; part 1\\, final"

    meeting = events[f"meeting-{meeting_id}@dreamteam"]
    assert meeting["DTSTART"] == "20270115T093000Z"
    assert meeting["DTEND"] == "20270115T101500Z"  # 45 minutes
    assert meeting["SUMMARY"] == "Meeting: Weekly sync"

    for absent in (finished["id"], undated["id"], others["id"], open_poll, "Still voting"):
        assert absent not in feed
    assert "@example.com" not in feed and not has_dashes(feed)

    # Stable UIDs: the same events keep their identity between requests.
    again = await fetch_feed(client, await calendar_url(client, member))
    assert set(events) == {event["UID"] for event in events_of(again.text)}


async def test_calendar_feed_is_localized_and_folds_long_cyrillic_lines(client):
    manager, member, project = await team_project(client, language="kk", name="Дипломдық жоба")
    title = "Өте ұзақ тапсырма атауы, үтірлермен; және нүктелі үтірмен " * 3
    task = await create_task(client, manager, project["id"], title.strip(), assignee_id=member.id)
    await execute("UPDATE tasks SET deadline = :due WHERE id = :id", due=utc_today(), id=task["id"])
    response = await fetch_feed(client, await calendar_url(client, member))
    raw = response.content
    for line in raw.split(b"\r\n"):
        assert len(line) <= 75
        line.decode("utf-8")  # a multi-byte character is never split
    events = {event["UID"]: event for event in events_of(raw.decode("utf-8"))}
    summary = events[f"task-{task['id']}@dreamteam"]["SUMMARY"]
    assert summary == "Тапсырма: " + title.strip().replace(",", "\\,").replace(";", "\\;")
    assert events[f"project-{project['id']}@dreamteam"]["SUMMARY"] == (
        "Жобаның мерзімі: Дипломдық жоба"
    )


async def test_calendar_feed_follows_current_project_access(client):
    manager, member, project = await team_project(client)
    pid = project["id"]
    other_owner = await register(client)
    foreign = await create_project(client, other_owner, name="Foreign project")
    foreign_task = await create_task(client, other_owner, foreign["id"], "Foreign task")
    task = await create_task(client, manager, pid, "My task", assignee_id=member.id)
    await execute("UPDATE tasks SET deadline = :due", due=utc_today() + timedelta(days=2))
    await add_meeting(pid, manager.id, "Team meeting", datetime(2027, 2, 1, 10, tzinfo=UTC))
    await add_meeting(
        foreign["id"], other_owner.id, "Foreign meeting", datetime(2027, 2, 1, 10, tzinfo=UTC)
    )
    url = await calendar_url(client, member)

    before = (await fetch_feed(client, url)).text
    assert len(events_of(before)) == 3
    assert "My task" in before and "Team meeting" in before
    assert "Foreign" not in before and foreign_task["id"] not in before

    # Access is taken away behind the API's back, so the assignment is left in place: the feed
    # must still not show anything of that project.
    await execute(
        "DELETE FROM project_members WHERE project_id = :pid AND user_id = :uid",
        pid=pid,
        uid=member.id,
    )
    still_assigned = await execute("SELECT assignee_id FROM tasks WHERE id = :id", id=task["id"])
    assert str(still_assigned[0].assignee_id) == member.id
    after = await fetch_feed(client, url)
    assert after.status_code == 200
    assert events_of(after.text) == []
    assert "My task" not in after.text and "Team meeting" not in after.text

    # The regular path (the manager removes a member) gives the same result.
    await add_member(client, manager, pid, member.id)
    assert len(events_of((await fetch_feed(client, url)).text)) == 3
    removed = await client.delete(
        f"{API}/projects/{pid}/members/{member.id}", headers=manager.headers
    )
    assert removed.status_code == 204
    assert events_of((await fetch_feed(client, url)).text) == []


async def test_calendar_feed_skips_archived_projects(client):
    manager, member, project = await team_project(client)
    task = await create_task(client, manager, project["id"], "Task", assignee_id=member.id)
    await execute("UPDATE tasks SET deadline = :due WHERE id = :id", due=utc_today(), id=task["id"])
    url = await calendar_url(client, member)
    assert len(events_of((await fetch_feed(client, url)).text)) == 2
    await client.patch(
        f"{API}/projects/{project['id']}", json={"status": "archived"}, headers=manager.headers
    )
    assert events_of((await fetch_feed(client, url)).text) == []


def test_ical_escaping_and_folding():
    assert ical.escape_text("a,b;c\\d\ne\r\nf\x00\x07") == "a\\,b\\;c\\\\d\\ne\\nf"
    assert ical.fold("SUMMARY:short") == "SUMMARY:short"
    line = "SUMMARY:" + "ж" * 100  # two octets per character
    folded = ical.fold(line)
    parts = folded.split("\r\n")
    assert len(parts) > 1
    assert all(len(part.encode("utf-8")) <= 75 for part in parts)
    assert all(part.startswith(" ") for part in parts[1:])
    assert "".join([parts[0], *(part[1:] for part in parts[1:])]) == line
    exact = "X" * 75
    assert ical.fold(exact) == exact
    assert ical.fold(exact + "Y") == exact + "\r\n Y"

    document = ical.render(
        [
            ical.Event(
                uid="u@dreamteam", summary="S", description="", url="", start=date(2026, 1, 31)
            )
        ],
        "DreamTeam",
        now=datetime(2026, 1, 1, tzinfo=UTC),
    )
    assert document == (
        "BEGIN:VCALENDAR\r\nVERSION:2.0\r\n"
        f"PRODID:{ical.PRODID}\r\n"
        "CALSCALE:GREGORIAN\r\nMETHOD:PUBLISH\r\nX-WR-CALNAME:DreamTeam\r\n"
        "BEGIN:VEVENT\r\nUID:u@dreamteam\r\nDTSTAMP:20260101T000000Z\r\n"
        "DTSTART;VALUE=DATE:20260131\r\nDTEND;VALUE=DATE:20260201\r\nTRANSP:TRANSPARENT\r\n"
        "SUMMARY:S\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n"
    )

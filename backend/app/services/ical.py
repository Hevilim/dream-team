"""Personal iCalendar feed (RFC 5545), written by hand: no dependency for three event types.

The feed URL carries a 256-bit secret; only its SHA-256 hash is stored on the user. The feed
lists the user's open assigned tasks that have a deadline and the deadlines of their active
projects as all-day events, and the chosen meetings of those projects as timed events in UTC.
Everything is filtered by the user's *current* project access on every request.
"""

import uuid
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import API_PREFIX, settings
from app.core.security import generate_token, hash_token
from app.models import Meeting, MeetingSlot, Project, Task, User
from app.models.base import utcnow
from app.models.enums import ProjectStatus, TaskStatus
from app.services import access

PRODID = "-//DreamTeam//Calendar feed 2.0//EN"
UID_DOMAIN = "dreamteam"
MAX_LINE_OCTETS = 75
MAX_TOKEN_LENGTH = 128
MAX_EVENTS_PER_KIND = 1000

# The few words the server itself writes into the feed.
TEXTS = {
    "en": {
        "calendar": "DreamTeam",
        "task": "Task: {title}",
        "project_deadline": "Project deadline: {name}",
        "meeting": "Meeting: {title}",
        "project": "Project: {name}",
    },
    "ru": {
        "calendar": "DreamTeam",
        "task": "Задача: {title}",
        "project_deadline": "Дедлайн проекта: {name}",
        "meeting": "Встреча: {title}",
        "project": "Проект: {name}",
    },
    "kk": {
        "calendar": "DreamTeam",
        "task": "Тапсырма: {title}",
        "project_deadline": "Жобаның мерзімі: {name}",
        "meeting": "Кездесу: {title}",
        "project": "Жоба: {name}",
    },
}


@dataclass(frozen=True, slots=True)
class Event:
    uid: str
    summary: str
    description: str
    url: str
    # All-day events carry a date, timed events an aware datetime plus a duration.
    start: date | datetime
    duration: timedelta | None = None


def feed_url(token: str) -> str:
    return f"{settings.public_origin}{API_PREFIX}/public/calendar/{token}.ics"


def rotate_token(user: User) -> str:
    """Give the user a new feed secret; the previous URL stops working immediately."""
    token = generate_token()
    user.calendar_token_hash = hash_token(token)
    return token


async def user_for_token(db: AsyncSession, token: str) -> User | None:
    """The active owner of a feed token; unknown and rotated tokens give ``None``."""
    if not token or len(token) > MAX_TOKEN_LENGTH:
        return None
    return await db.scalar(
        select(User).where(User.calendar_token_hash == hash_token(token), User.is_active)
    )


def escape_text(value: str) -> str:
    """Escape a TEXT value (RFC 5545 §3.3.11) and drop control characters."""
    value = value.replace("\r\n", "\n").replace("\r", "\n")
    value = "".join(ch for ch in value if ch == "\n" or ch >= " ")
    return value.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\n", "\\n")


def fold(line: str) -> str:
    """Fold a content line to at most 75 octets per physical line (RFC 5545 §3.1).

    Continuation lines start with one space, which counts towards their 75 octets; a multi-byte
    UTF-8 character is never split.
    """
    if len(line.encode("utf-8")) <= MAX_LINE_OCTETS:
        return line
    parts: list[str] = []
    current = ""
    used = 0
    for char in line:
        size = len(char.encode("utf-8"))
        if used + size > MAX_LINE_OCTETS:
            parts.append(current)
            current, used = " ", 1
        current += char
        used += size
    parts.append(current)
    return "\r\n".join(parts)


def _utc_stamp(moment: datetime) -> str:
    return moment.astimezone(UTC).strftime("%Y%m%dT%H%M%SZ")


def _event_lines(event: Event, stamp: str) -> list[str]:
    lines = ["BEGIN:VEVENT", f"UID:{event.uid}", f"DTSTAMP:{stamp}"]
    if isinstance(event.start, datetime):
        lines.append(f"DTSTART:{_utc_stamp(event.start)}")
        lines.append(f"DTEND:{_utc_stamp(event.start + (event.duration or timedelta(hours=1)))}")
    else:
        lines.append(f"DTSTART;VALUE=DATE:{event.start:%Y%m%d}")
        lines.append(f"DTEND;VALUE=DATE:{event.start + timedelta(days=1):%Y%m%d}")
        lines.append("TRANSP:TRANSPARENT")
    lines.append(f"SUMMARY:{escape_text(event.summary)}")
    if event.description:
        lines.append(f"DESCRIPTION:{escape_text(event.description)}")
    if event.url:
        lines.append(f"URL:{event.url}")
    lines.append("END:VEVENT")
    return lines


def render(events: list[Event], calendar_name: str, now: datetime | None = None) -> str:
    """The complete VCALENDAR document with CRLF line endings."""
    stamp = _utc_stamp(now or utcnow())
    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        f"PRODID:{PRODID}",
        "CALSCALE:GREGORIAN",
        "METHOD:PUBLISH",
        f"X-WR-CALNAME:{escape_text(calendar_name)}",
    ]
    for event in events:
        lines += _event_lines(event, stamp)
    lines.append("END:VCALENDAR")
    return "".join(f"{fold(line)}\r\n" for line in lines)


def _project_url(project_id: uuid.UUID) -> str:
    return f"{settings.frontend_url.rstrip('/')}/projects/{project_id}"


async def collect_events(db: AsyncSession, user: User) -> list[Event]:
    """Three queries, whatever the number of projects: tasks, project deadlines, meetings."""
    texts = TEXTS.get(user.language, TEXTS["en"])
    my_projects = access.member_project_ids(user.id)
    is_active = Project.status == ProjectStatus.ACTIVE.value
    events: list[Event] = []

    task_rows = await db.execute(
        select(Task.id, Task.title, Task.deadline, Project.id, Project.name)
        .join(Project, Project.id == Task.project_id)
        .where(
            Task.assignee_id == user.id,
            Task.status != TaskStatus.DONE.value,
            Task.deadline.is_not(None),
            # Access is re-checked here on purpose: the feed must never show a task of a project
            # the user can no longer open, even if the assignment were somehow left behind.
            Task.project_id.in_(access.accessible_project_ids(user)),
            is_active,
        )
        .order_by(Task.deadline, Task.id)
        .limit(MAX_EVENTS_PER_KIND)
    )
    for task_id, title, deadline, project_id, project_name in task_rows:
        events.append(
            Event(
                uid=f"task-{task_id}@{UID_DOMAIN}",
                summary=texts["task"].format(title=title),
                description=texts["project"].format(name=project_name),
                url=_project_url(project_id),
                start=deadline,
            )
        )

    project_rows = await db.execute(
        select(Project.id, Project.name, Project.deadline)
        .where(Project.id.in_(my_projects), is_active)
        .order_by(Project.deadline, Project.id)
        .limit(MAX_EVENTS_PER_KIND)
    )
    for project_id, name, deadline in project_rows:
        events.append(
            Event(
                uid=f"project-{project_id}@{UID_DOMAIN}",
                summary=texts["project_deadline"].format(name=name),
                description="",
                url=_project_url(project_id),
                start=deadline,
            )
        )

    meeting_rows = await db.execute(
        select(
            Meeting.id,
            Meeting.title,
            Meeting.duration_minutes,
            MeetingSlot.starts_at,
            Project.id,
            Project.name,
        )
        .join(MeetingSlot, MeetingSlot.id == Meeting.chosen_slot_id)
        .join(Project, Project.id == Meeting.project_id)
        .where(Meeting.project_id.in_(my_projects), is_active)
        .order_by(MeetingSlot.starts_at, Meeting.id)
        .limit(MAX_EVENTS_PER_KIND)
    )
    for meeting_id, title, minutes, starts_at, project_id, project_name in meeting_rows:
        events.append(
            Event(
                uid=f"meeting-{meeting_id}@{UID_DOMAIN}",
                summary=texts["meeting"].format(title=title),
                description=texts["project"].format(name=project_name),
                url=_project_url(project_id),
                start=starts_at,
                duration=timedelta(minutes=max(minutes, 1)),
            )
        )
    return events


async def build_feed(db: AsyncSession, user: User) -> str:
    texts = TEXTS.get(user.language, TEXTS["en"])
    return render(await collect_events(db, user), texts["calendar"])

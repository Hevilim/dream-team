"""Project notes (wiki pages): operations with their feed entries, audit records and live events."""

import re
import uuid
from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import conflict, forbidden, invalid_field, not_found
from app.models import Note, ProjectEvent
from app.models.base import utcnow
from app.realtime import events
from app.schemas.collab import NoteIn, NoteSummaryOut, NoteUpdateIn, as_utc
from app.services import activity, feed
from app.services.access import ProjectAccess

EXCERPT_LENGTH = 160
# Repeated saves of one note by one user within this window share a single feed entry.
FEED_COLLAPSE_WINDOW = timedelta(minutes=10)

_MARKDOWN = (
    (re.compile(r"```[^\n]*"), " "),  # code fences (the code itself stays)
    (re.compile(r"!\[([^\]]*)\]\([^)]*\)"), r"\1"),  # images -> alt text
    (re.compile(r"\[([^\]]*)\]\([^)]*\)"), r"\1"),  # links -> their text
    (re.compile(r"<[^>\n]+>"), " "),  # inline HTML
    (re.compile(r"^\s{0,3}(?:#{1,6}|>+)\s*", re.M), ""),  # headings, quotes
    (re.compile(r"^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?", re.M), ""),  # lists, checkboxes
    (re.compile(r"^\s*(?:[-*_]\s*){3,}$", re.M), " "),  # horizontal rules
    (re.compile(r"^\s*\|?[\s:|-]+\|[\s:|-]*$", re.M), " "),  # table separator rows
    (re.compile(r"[*_~`|]+"), " "),  # emphasis, inline code, table pipes
)


def excerpt(content: str, length: int = EXCERPT_LENGTH) -> str:
    """The beginning of a note as plain text (Markdown markers removed) for the list view."""
    text = content[: length * 20]  # the excerpt never needs more, however long the note is
    for pattern, replacement in _MARKDOWN:
        text = pattern.sub(replacement, text)
    text = " ".join(text.split())
    return text if len(text) <= length else f"{text[: length - 1].rstrip()}…"


def to_summary(note: Note) -> NoteSummaryOut:
    return NoteSummaryOut(
        id=note.id,
        project_id=note.project_id,
        title=note.title,
        author=note.author,
        updated_by=note.updated_by,
        is_pinned=note.is_pinned,
        created_at=note.created_at,
        updated_at=note.updated_at,
        excerpt=excerpt(note.content),
    )


async def list_notes(db: AsyncSession, project_id: uuid.UUID) -> list[Note]:
    """Pinned notes first, then the most recently edited (one query)."""
    found = await db.scalars(
        select(Note)
        .where(Note.project_id == project_id)
        .order_by(Note.is_pinned.desc(), Note.updated_at.desc(), Note.id)
    )
    return list(found)


async def _reload(db: AsyncSession, note_id: uuid.UUID, *, lock: bool = False) -> Note:
    statement = select(Note).where(Note.id == note_id).execution_options(populate_existing=True)
    if lock:
        statement = statement.with_for_update(of=Note)
    note = await db.scalar(statement)
    if note is None:  # deleted by someone else a moment ago
        raise not_found("Note not found")
    return note


async def create_note(
    db: AsyncSession,
    project_access: ProjectAccess,
    payload: NoteIn,
    *,
    announce: bool = True,
) -> Note:
    """Create a note. ``announce=False`` skips the feed entry, audit record and live event."""
    project, actor = project_access.project, project_access.user
    now = utcnow()
    note = Note(
        id=uuid.uuid4(),
        project_id=project.id,
        title=payload.title,
        content=payload.content,
        author_id=actor.id,
        updated_by_id=actor.id,
        is_pinned=False,
        created_at=now,
        updated_at=now,
    )
    db.add(note)
    await db.flush()
    note = await _reload(db, note.id)
    if announce:
        feed.add(db, project.id, actor, "note_created", {"note_id": note.id, "title": note.title})
        activity.log(
            db,
            "note.created",
            f"Note '{note.title}' created in project '{project.name}'",
            user=actor,
            entity_type="note",
            entity_id=note.id,
        )
        await events.emit_to_project(db, project.id, "note.updated", {"note_id": note.id})
    return note


async def _feed_update(db: AsyncSession, project_access: ProjectAccess, note: Note) -> None:
    """Feed entry for an edit, collapsed with the same user's recent entries for this note."""
    actor = project_access.user
    now = utcnow()
    recent = await db.scalar(
        select(ProjectEvent)
        .where(
            ProjectEvent.project_id == note.project_id,
            ProjectEvent.actor_id == actor.id,
            ProjectEvent.type.in_(("note_created", "note_updated")),
            ProjectEvent.data["note_id"].astext == str(note.id),
            ProjectEvent.created_at >= now - FEED_COLLAPSE_WINDOW,
        )
        .order_by(ProjectEvent.created_at.desc())
        .limit(1)
    )
    if recent is None:
        feed.add(
            db, note.project_id, actor, "note_updated", {"note_id": note.id, "title": note.title}
        )
    elif recent.data.get("title") != note.title:
        recent.data = {**recent.data, "title": note.title}


async def update_note(
    db: AsyncSession, project_access: ProjectAccess, note: Note, payload: NoteUpdateIn
) -> Note:
    """Partial update. Only a change of title or content counts as an edit of the note."""
    fields = payload.model_dump(exclude_unset=True)
    base = fields.pop("base_updated_at", None)
    for name, value in fields.items():
        if value is None:
            raise invalid_field(name, "required")

    # The row lock makes "compare, then save" atomic for two people saving at the same moment.
    note = await _reload(db, note.id, lock=True)
    if base is not None and as_utc(base) != note.updated_at:
        raise conflict(
            "edit_conflict", "Someone else has saved this note in the meantime. Reload it first."
        )

    changes = [name for name, value in fields.items() if getattr(note, name) != value]
    if not changes:
        return note
    for name in changes:
        setattr(note, name, fields[name])
    if "title" in changes or "content" in changes:
        note.updated_at = utcnow()
        note.updated_by_id = project_access.user.id
        await _feed_update(db, project_access, note)
    await db.flush()
    note = await _reload(db, note.id)
    await events.emit_to_project(db, note.project_id, "note.updated", {"note_id": note.id})
    return note


async def delete_note(db: AsyncSession, project_access: ProjectAccess, note: Note) -> None:
    """Only the author or a project manager may delete a note."""
    project, actor = project_access.project, project_access.user
    if not project_access.is_manager and note.author_id != actor.id:
        await activity.deny(
            actor, f"Tried to delete note '{note.title}' written by someone else", "note", note.id
        )
        raise forbidden("Only the author or a project manager can delete this note")
    await db.delete(note)
    activity.log(
        db,
        "note.deleted",
        f"Note '{note.title}' deleted from project '{project.name}'",
        user=actor,
        entity_type="note",
        entity_id=note.id,
    )
    await events.emit_to_project(db, project.id, "note.deleted", {"note_id": note.id})

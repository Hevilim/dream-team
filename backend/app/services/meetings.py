"""Meeting time finder: candidate slots, members' answers and the slot finally chosen."""

import uuid
from datetime import UTC, datetime

from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import forbidden, invalid_field, not_found
from app.models import Meeting, MeetingResponse, MeetingSlot, User
from app.models.base import utcnow
from app.models.enums import MeetingAnswer
from app.realtime import events
from app.schemas.collab import MeetingIn, MeetingOut, MeetingSlotOut
from app.schemas.users import UserPublic
from app.services import access, activity, feed
from app.services.access import ProjectAccess
from app.services.notifications import notify


def iso_utc(value: datetime) -> str:
    """A timestamp as the API prints it (``2026-01-31T10:00:00Z``), for feed/notification data."""
    return value.astimezone(UTC).isoformat().replace("+00:00", "Z")


def to_meeting_out(meeting: Meeting, viewer: User | None) -> MeetingOut:
    """Serialise a meeting for ``viewer`` (``me`` is their answer per slot)."""
    slots = []
    for slot in sorted(meeting.slots, key=lambda item: (item.starts_at, str(item.id))):
        responses = sorted(slot.responses, key=lambda item: item.user.username)
        mine = next((r.answer for r in responses if viewer and r.user_id == viewer.id), None)
        slots.append(
            MeetingSlotOut(
                id=slot.id,
                starts_at=slot.starts_at,
                yes=[
                    UserPublic.model_validate(r.user)
                    for r in responses
                    if r.answer == MeetingAnswer.YES
                ],
                maybe=[
                    UserPublic.model_validate(r.user)
                    for r in responses
                    if r.answer == MeetingAnswer.MAYBE
                ],
                me=mine,
            )
        )
    return MeetingOut(
        id=meeting.id,
        project_id=meeting.project_id,
        title=meeting.title,
        duration_minutes=meeting.duration_minutes,
        slots=slots,
        chosen_slot_id=meeting.chosen_slot_id,
        created_by=UserPublic.model_validate(meeting.created_by),
        created_at=meeting.created_at,
    )


async def list_meetings(db: AsyncSession, project_id: uuid.UUID) -> list[Meeting]:
    """Newest first; slots and answers come with two more queries, whatever the list length."""
    found = await db.scalars(
        select(Meeting)
        .where(Meeting.project_id == project_id)
        .order_by(Meeting.created_at.desc(), Meeting.id.desc())
    )
    return list(found)


async def reload_meeting(db: AsyncSession, meeting_id: uuid.UUID) -> Meeting:
    """Fetch a meeting with fresh slots and answers."""
    meeting = await db.scalar(
        select(Meeting).where(Meeting.id == meeting_id).execution_options(populate_existing=True)
    )
    if meeting is None:  # deleted by someone else a moment ago
        raise not_found("Meeting not found")
    return meeting


async def _emit_updated(db: AsyncSession, meeting: Meeting) -> None:
    await events.emit_to_project(
        db, meeting.project_id, "meeting.updated", {"meeting_id": meeting.id}
    )


async def create_meeting(
    db: AsyncSession, project_access: ProjectAccess, payload: MeetingIn
) -> Meeting:
    project, actor = project_access.project, project_access.user
    meeting = Meeting(
        id=uuid.uuid4(),
        project_id=project.id,
        title=payload.title,
        duration_minutes=payload.duration_minutes,
        created_by_id=actor.id,
        created_at=utcnow(),
    )
    db.add(meeting)
    await db.flush()
    db.add_all(
        MeetingSlot(id=uuid.uuid4(), meeting_id=meeting.id, starts_at=starts_at)
        for starts_at in payload.slots
    )
    await db.flush()
    meeting = await reload_meeting(db, meeting.id)
    feed.add(
        db, project.id, actor, "meeting_created", {"meeting_id": meeting.id, "title": meeting.title}
    )
    activity.log(
        db,
        "meeting.created",
        f"Meeting poll '{meeting.title}' created in project '{project.name}'",
        user=actor,
        entity_type="meeting",
        entity_id=meeting.id,
    )
    await _emit_updated(db, meeting)
    return meeting


def _slot(meeting: Meeting, slot_id: uuid.UUID, field: str) -> MeetingSlot:
    """A slot of this meeting, or 422 (also for a slot that belongs to another meeting)."""
    for slot in meeting.slots:
        if slot.id == slot_id:
            return slot
    raise invalid_field(field, "invalid_value", "The time slot does not belong to this meeting")


async def respond(
    db: AsyncSession,
    project_access: ProjectAccess,
    meeting: Meeting,
    answers: dict[uuid.UUID, str],
) -> Meeting:
    """Save the caller's answers (``slot_id -> answer``); slots not mentioned keep their answer."""
    actor = project_access.user
    for slot_id in answers:
        _slot(meeting, slot_id, "answers")
    statement = insert(MeetingResponse).values(
        [
            {"slot_id": slot_id, "user_id": actor.id, "answer": str(answer)}
            for slot_id, answer in answers.items()
        ]
    )
    await db.execute(
        statement.on_conflict_do_update(
            index_elements=[MeetingResponse.slot_id, MeetingResponse.user_id],
            set_={"answer": statement.excluded.answer},
        )
    )
    meeting = await reload_meeting(db, meeting.id)
    await _emit_updated(db, meeting)
    return meeting


async def _ensure_organiser(project_access: ProjectAccess, meeting: Meeting, action: str) -> None:
    actor = project_access.user
    if not project_access.is_manager and meeting.created_by_id != actor.id:
        await activity.deny(
            actor, f"Tried to {action} meeting poll '{meeting.title}'", "meeting", meeting.id
        )
        raise forbidden("Only the meeting's creator or a project manager can do this")


async def choose_slot(
    db: AsyncSession, project_access: ProjectAccess, meeting: Meeting, slot_id: uuid.UUID
) -> Meeting:
    """Fix the meeting time: everyone in the project is notified (once per chosen slot)."""
    project, actor = project_access.project, project_access.user
    await _ensure_organiser(project_access, meeting, "schedule")
    slot = _slot(meeting, slot_id, "slot_id")
    if meeting.chosen_slot_id == slot.id:
        return meeting
    meeting.chosen_slot_id = slot.id
    await db.flush()

    starts_at = iso_utc(slot.starts_at)
    brief = {"meeting_id": meeting.id, "title": meeting.title, "starts_at": starts_at}
    notify(
        db,
        await access.project_member_ids(db, project.id),
        "meeting_scheduled",
        {**brief, "project_id": project.id, "project_name": project.name},
        actor=actor,
    )
    feed.add(db, project.id, actor, "meeting_scheduled", brief)
    activity.log(
        db,
        "meeting.scheduled",
        f"Meeting '{meeting.title}' scheduled for {starts_at} in project '{project.name}'",
        user=actor,
        entity_type="meeting",
        entity_id=meeting.id,
    )
    await _emit_updated(db, meeting)
    return meeting


async def delete_meeting(db: AsyncSession, project_access: ProjectAccess, meeting: Meeting) -> None:
    project, actor = project_access.project, project_access.user
    await _ensure_organiser(project_access, meeting, "delete")
    # A plain DELETE: slots and answers go with it through the foreign keys.
    await db.execute(delete(Meeting).where(Meeting.id == meeting.id))
    activity.log(
        db,
        "meeting.deleted",
        f"Meeting poll '{meeting.title}' deleted from project '{project.name}'",
        user=actor,
        entity_type="meeting",
        entity_id=meeting.id,
    )
    await events.emit_to_project(db, project.id, "meeting.deleted", {"meeting_id": meeting.id})

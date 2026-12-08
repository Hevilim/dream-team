"""Meeting time finder (v2, D3)."""

from fastapi import APIRouter, Response, status

from app.api.deps import DB, MeetingView, ProjectView
from app.api.responses import PROTECTED
from app.schemas.collab import MeetingChooseIn, MeetingIn, MeetingOut, MeetingRespondIn
from app.services import meetings
from app.services.outbox import commit

router = APIRouter(tags=["Meetings"])


@router.get(
    "/projects/{project_id}/meetings",
    response_model=list[MeetingOut],
    summary="List the project's meeting polls, newest first",
    responses=PROTECTED,
)
async def list_meetings(project_access: ProjectView, db: DB) -> list[MeetingOut]:
    found = await meetings.list_meetings(db, project_access.project.id)
    return [meetings.to_meeting_out(meeting, project_access.user) for meeting in found]


@router.post(
    "/projects/{project_id}/meetings",
    response_model=MeetingOut,
    status_code=status.HTTP_201_CREATED,
    summary="Propose a meeting with 2 to 12 candidate time slots",
    description="Slots are ISO datetimes; a value without a time zone is taken as UTC.",
    responses=PROTECTED,
)
async def create_meeting(payload: MeetingIn, project_access: ProjectView, db: DB) -> MeetingOut:
    meeting = await meetings.create_meeting(db, project_access, payload)
    result = meetings.to_meeting_out(meeting, project_access.user)
    await commit(db)
    return result


@router.post(
    "/meetings/{meeting_id}/respond",
    response_model=MeetingOut,
    summary="Say which time slots suit me",
    description="Saves the caller's answers; slots that are not mentioned keep their answer.",
    responses=PROTECTED,
)
async def respond(payload: MeetingRespondIn, found: MeetingView, db: DB) -> MeetingOut:
    meeting, project_access = found
    answers = {item.slot_id: item.answer for item in payload.answers}
    meeting = await meetings.respond(db, project_access, meeting, answers)
    result = meetings.to_meeting_out(meeting, project_access.user)
    await commit(db)
    return result


@router.post(
    "/meetings/{meeting_id}/choose",
    response_model=MeetingOut,
    summary="Fix the meeting time (creator or manager)",
    description="Every other project member gets a `meeting_scheduled` notification.",
    responses=PROTECTED,
)
async def choose_slot(payload: MeetingChooseIn, found: MeetingView, db: DB) -> MeetingOut:
    meeting, project_access = found
    meeting = await meetings.choose_slot(db, project_access, meeting, payload.slot_id)
    result = meetings.to_meeting_out(meeting, project_access.user)
    await commit(db)
    return result


@router.delete(
    "/meetings/{meeting_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a meeting poll (creator or manager)",
    responses=PROTECTED,
)
async def delete_meeting(found: MeetingView, db: DB) -> Response:
    meeting, project_access = found
    await meetings.delete_meeting(db, project_access, meeting)
    await commit(db)
    return Response(status_code=status.HTTP_204_NO_CONTENT)

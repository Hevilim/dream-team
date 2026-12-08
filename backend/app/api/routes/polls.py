"""Polls in the project chat (v2, D2)."""

from fastapi import APIRouter, status

from app.api.deps import DB, PollView, ProjectView
from app.api.responses import CONFLICT, PROTECTED
from app.core.errors import forbidden
from app.schemas.chat import PollIn, PollVoteIn
from app.schemas.content import MessageOut, PollOut
from app.services import activity, messages, polls
from app.services.outbox import commit

router = APIRouter(tags=["Polls"])


@router.post(
    "/projects/{project_id}/polls",
    response_model=MessageOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create a poll in the project chat",
    description="Creates the poll and the chat message that carries it (`poll` is embedded in "
    "the returned message). 2 to 8 different options; `multiple` allows several answers.",
    responses=PROTECTED,
)
async def create_poll(payload: PollIn, project_access: ProjectView, db: DB) -> MessageOut:
    message = await polls.create_poll(
        db, project_access, payload.question, payload.options, multiple=payload.multiple
    )
    result = await messages.to_message_out(db, message, project_access.user)
    await commit(db)
    return result


@router.post(
    "/polls/{poll_id}/vote",
    response_model=PollOut,
    summary="Vote in a poll",
    description="`option_ids` replaces the caller's previous choice; an empty list retracts the "
    "vote. A single-choice poll accepts at most one id. A closed poll answers 409 `poll_closed`.",
    responses={**PROTECTED, **CONFLICT},
)
async def vote(payload: PollVoteIn, found: PollView, db: DB) -> PollOut:
    poll, project_access = found
    await polls.vote(db, poll, project_access.user, payload.option_ids)
    result = await polls.to_poll_out(db, poll, project_access.user)
    await commit(db)
    return result


@router.post(
    "/polls/{poll_id}/close",
    response_model=PollOut,
    summary="Close a poll (its creator or a project manager)",
    responses=PROTECTED,
)
async def close_poll(found: PollView, db: DB) -> PollOut:
    poll, project_access = found
    user = project_access.user
    if poll.created_by_id != user.id and not project_access.is_manager:
        await activity.deny(user, "Tried to close a poll created by someone else", "poll", poll.id)
        raise forbidden("Only the poll's creator or a project manager can close it")
    await polls.close_poll(db, poll)
    result = await polls.to_poll_out(db, poll, user)
    await commit(db)
    return result

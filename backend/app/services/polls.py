"""Polls in the project chat (contract v2, D2): serialisation with votes."""

import uuid
from collections import defaultdict

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Poll, PollVote, User
from app.schemas.content import PollOptionOut, PollOut
from app.schemas.users import UserPublic


async def to_poll_outs(
    db: AsyncSession, polls: list[Poll], viewer: User | None
) -> dict[uuid.UUID, PollOut]:
    """Serialise polls with their votes in one query; the result is keyed by poll id.

    ``viewer`` drives the ``me`` flags; pass ``None`` for broadcasts (``me`` is then ``false``
    and clients derive it from ``voters``).
    """
    if not polls:
        return {}
    voters: dict[uuid.UUID, list[User]] = defaultdict(list)
    votes = await db.scalars(
        select(PollVote)
        .where(PollVote.poll_id.in_([poll.id for poll in polls]))
        .order_by(PollVote.created_at)
    )
    for vote in votes:
        voters[vote.option_id].append(vote.user)

    result = {}
    for poll in polls:
        everyone = {user.id for option in poll.options for user in voters[option.id]}
        result[poll.id] = PollOut(
            id=poll.id,
            project_id=poll.project_id,
            question=poll.question,
            options=[
                PollOptionOut(
                    id=option.id,
                    text=option.text,
                    votes=len(voters[option.id]),
                    voters=[UserPublic.model_validate(user) for user in voters[option.id]],
                    me=viewer is not None
                    and any(user.id == viewer.id for user in voters[option.id]),
                )
                for option in poll.options
            ],
            multiple=poll.multiple,
            closed=poll.closed,
            created_by=UserPublic.model_validate(poll.created_by),
            created_at=poll.created_at,
            total_voters=len(everyone),
        )
    return result


async def to_poll_out(db: AsyncSession, poll: Poll, viewer: User | None) -> PollOut:
    return (await to_poll_outs(db, [poll], viewer))[poll.id]

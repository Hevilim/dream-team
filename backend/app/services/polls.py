"""Polls in the project chat (contract v2, D2): creation, voting, closing and serialisation."""

import uuid
from collections import defaultdict
from collections.abc import Sequence

from sqlalchemy import delete, insert, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import conflict, invalid_field, not_found
from app.models import Message, Poll, PollOption, PollVote, User
from app.models.base import utcnow
from app.models.enums import MessageKind
from app.realtime import events
from app.schemas.content import PollOptionOut, PollOut
from app.schemas.users import UserPublic
from app.services import access, achievements, feed
from app.services.access import ProjectAccess
from app.services.notifications import notify


async def create_poll(
    db: AsyncSession,
    project_access: ProjectAccess,
    question: str,
    options: Sequence[str],
    *,
    multiple: bool = False,
) -> Message:
    """Create a poll together with the chat message that carries it; returns that message.

    Queues ``message.new`` (with the poll embedded), the ``poll_created`` notification for the
    other members and the feed entry.
    """
    from app.services import messages  # local import: ``messages`` serialises polls

    project, user = project_access.project, project_access.user
    now = utcnow()
    message = Message(
        id=uuid.uuid4(),
        project_id=project.id,
        sender_id=user.id,
        body="",
        kind=MessageKind.USER.value,
        created_at=now,
    )
    db.add(message)
    await db.flush()
    await db.refresh(message)
    poll = Poll(
        id=uuid.uuid4(),
        project_id=project.id,
        message_id=message.id,
        question=question,
        multiple=multiple,
        created_by_id=user.id,
        created_at=now,
    )
    db.add(poll)
    await db.flush()
    await db.execute(
        insert(PollOption),
        [
            {"id": uuid.uuid4(), "poll_id": poll.id, "text": text, "position": position}
            for position, text in enumerate(options)
        ],
    )
    await db.refresh(poll)
    await db.refresh(poll, ["options"])

    feed.add(db, project.id, user, "poll_created", {"poll_id": poll.id, "question": question})
    notify(
        db,
        await access.project_member_ids(db, project.id),
        "poll_created",
        {
            "poll_id": poll.id,
            "question": question,
            "project_id": project.id,
            "project_name": project.name,
        },
        actor=user,
    )
    await messages.emit_message(db, message)
    await achievements.on_message_sent(db, user.id)
    return message


async def emit_poll(db: AsyncSession, poll: Poll) -> None:
    """Queue ``poll.updated`` for the project audience."""
    await events.emit_to_project(
        db, poll.project_id, "poll.updated", {"poll": await to_poll_out(db, poll, None)}
    )


async def vote(db: AsyncSession, poll: Poll, user: User, option_ids: Sequence[uuid.UUID]) -> None:
    """Make ``option_ids`` the caller's complete choice in the poll (empty = retract)."""
    # Lock the poll: concurrent votes of one user, and a vote racing with "close", are serialised.
    locked = await db.scalar(
        select(Poll)
        .where(Poll.id == poll.id)
        .with_for_update(of=Poll)
        .execution_options(populate_existing=True)
    )
    if locked is None:
        raise not_found("Poll not found")
    if poll.closed:
        raise conflict("poll_closed", "This poll is closed")
    chosen = set(option_ids)
    if not chosen.issubset({option.id for option in poll.options}):
        raise invalid_field("option_ids", message="These options do not belong to this poll")
    if len(chosen) > 1 and not poll.multiple:
        raise invalid_field("option_ids", message="This poll accepts only one answer")

    mine = (PollVote.poll_id == poll.id, PollVote.user_id == user.id)
    current = set(await db.scalars(select(PollVote.option_id).where(*mine)))
    if chosen == current:
        return
    if current - chosen:
        await db.execute(delete(PollVote).where(*mine, PollVote.option_id.in_(current - chosen)))
    if chosen - current:
        now = utcnow()
        await db.execute(
            insert(PollVote),
            [
                {"option_id": option_id, "user_id": user.id, "poll_id": poll.id, "created_at": now}
                for option_id in chosen - current
            ],
        )
    await emit_poll(db, poll)


async def close_poll(db: AsyncSession, poll: Poll) -> None:
    """Stop accepting votes; closing a closed poll changes nothing."""
    if poll.closed:
        return
    poll.closed_at = utcnow()
    await db.flush()
    await emit_poll(db, poll)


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

"""Showcase content for the v2 features, shared by the seed and the demo sandbox.

Both describe *what* a sample project should contain (labels, checklists, comments, reactions,
a poll, a meeting poll, notes) as a :class:`ShowcaseSpec` with keys of their own; this module
turns it into rows and writes a believable history (activity feed, task history) dated in the
past, so charts, heatmaps and feeds are not empty on the first visit.
"""

import json
import uuid
from dataclasses import dataclass, field
from datetime import UTC, datetime, time, timedelta
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    ChatRead,
    CommentMention,
    Label,
    Meeting,
    MeetingResponse,
    MeetingSlot,
    Message,
    MessageReaction,
    Note,
    Poll,
    PollOption,
    PollVote,
    Project,
    ProjectEvent,
    ProjectFile,
    Subtask,
    Task,
    TaskComment,
    TaskEvent,
    TaskLabel,
    User,
)
from app.models.enums import MessageKind, TaskStatus
from app.services import feed
from app.services.bot import ensure_bot_user

_ESTIMATE_BY_PRIORITY = {"low": Decimal("2"), "medium": Decimal("4"), "high": Decimal("8")}


@dataclass(frozen=True, slots=True)
class CommentSpec:
    task: str
    author: str
    hours_ago: float
    body: str
    mentions: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class PollSpec:
    sender: str
    hours_ago: float
    question: str
    options: tuple[str, ...]
    votes: tuple[tuple[int, tuple[str, ...]], ...] = ()  # (option index, voters)


@dataclass(frozen=True, slots=True)
class MeetingSpec:
    creator: str
    title: str
    duration_minutes: int
    slots: tuple[tuple[int, int], ...]  # (days from today, hour UTC)
    answers: tuple[tuple[str, tuple[str, ...]], ...] = ()  # (person, answer per slot)
    chosen_slot: int | None = None
    created_hours_ago: float = 30


@dataclass(frozen=True, slots=True)
class NoteSpec:
    author: str
    days_ago: int
    title: str
    content: str
    pinned: bool = False


@dataclass(frozen=True, slots=True)
class ShowcaseSpec:
    """v2 content of one sample project; people, tasks and messages are referred to by key."""

    labels: tuple[tuple[str, str, str], ...] = ()  # (key, name, colour)
    task_labels: tuple[tuple[str, tuple[str, ...]], ...] = ()  # (task, label keys)
    subtasks: tuple[tuple[str, tuple[tuple[str, bool], ...]], ...] = ()  # (task, (title, done))
    comments: tuple[CommentSpec, ...] = ()
    reactions: tuple[tuple[str, str, tuple[str, ...]], ...] = ()  # (message, emoji, users)
    replies: tuple[tuple[str, str], ...] = ()  # (message, message it answers)
    pinned_message: tuple[str, str] | None = None  # (message, pinned by)
    polls: tuple[PollSpec, ...] = ()
    meetings: tuple[MeetingSpec, ...] = ()
    notes: tuple[NoteSpec, ...] = field(default=())


async def has_showcase(db: AsyncSession, project: Project) -> bool:
    """True once the v2 content was added to a project (labels are its marker)."""
    return (
        await db.scalar(select(Label.id).where(Label.project_id == project.id).limit(1))
    ) is not None


async def add_history(
    db: AsyncSession,
    project: Project,
    *,
    owner: User,
    members: list[User],
    now: datetime,
) -> None:
    """Estimates, start dates and a dated history for the project's existing content.

    Safe to call on any project: every part is skipped when it is already there (for example
    when the v2 migration back-filled the feed of an upgraded database).
    """
    tasks = list(await db.scalars(select(Task).where(Task.project_id == project.id)))
    for task in tasks:
        if task.estimate_hours is None:
            task.estimate_hours = _ESTIMATE_BY_PRIORITY.get(task.priority, Decimal("4"))
        if task.start_date is None and task.deadline is not None:
            task.start_date = max(task.deadline - timedelta(days=5), project.start_date)

    has_feed = await db.scalar(
        select(ProjectEvent.id).where(ProjectEvent.project_id == project.id).limit(1)
    )
    if has_feed is None:
        feed.add(
            db,
            project.id,
            owner,
            "project_created",
            {"project_name": project.name},
            created_at=project.created_at,
        )
        for index, member in enumerate(user for user in members if user.id != owner.id):
            feed.add(
                db,
                project.id,
                owner,
                "member_joined",
                {"user": feed.public_user(member)},
                created_at=project.created_at + timedelta(minutes=5 + index),
            )
        users = {user.id: user for user in [owner, *members]}
        for task in tasks:
            brief = {"task_id": task.id, "task_title": task.title}
            feed.add(db, project.id, owner, "task_created", brief, created_at=task.created_at)
            if task.status == TaskStatus.DONE and task.completed_at:
                feed.add(
                    db,
                    project.id,
                    users.get(task.assignee_id),
                    "task_done",
                    brief,
                    created_at=task.completed_at,
                )
        files = await db.scalars(select(ProjectFile).where(ProjectFile.project_id == project.id))
        for file in files:
            feed.add(
                db,
                project.id,
                users.get(file.uploader_id),
                "file_uploaded",
                {"file_id": file.id, "filename": file.filename},
                created_at=file.created_at,
            )

    with_history = set(
        await db.scalars(
            select(TaskEvent.task_id).where(TaskEvent.task_id.in_([task.id for task in tasks]))
        )
    )
    for task in tasks:
        if task.id in with_history:
            continue
        db.add(
            TaskEvent(
                id=uuid.uuid4(),
                task_id=task.id,
                actor_id=task.created_by_id,
                type="created",
                data={},
                created_at=task.created_at,
            )
        )
        if task.status != TaskStatus.NOT_DONE:
            started = task.completed_at or now
            db.add(
                TaskEvent(
                    id=uuid.uuid4(),
                    task_id=task.id,
                    actor_id=task.assignee_id,
                    type="status_changed",
                    data={"from": "not_done", "to": "in_progress"},
                    created_at=max(started - timedelta(days=3), task.created_at),
                )
            )
        if task.status == TaskStatus.DONE and task.completed_at:
            db.add(
                TaskEvent(
                    id=uuid.uuid4(),
                    task_id=task.id,
                    actor_id=task.assignee_id,
                    type="status_changed",
                    data={"from": "in_progress", "to": "done"},
                    created_at=task.completed_at,
                )
            )

    # Everyone has read the chat up to a few hours ago, so a couple of messages are "new".
    has_reads = await db.scalar(
        select(ChatRead.user_id).where(ChatRead.project_id == project.id).limit(1)
    )
    if has_reads is None:
        for user in {user.id: user for user in [owner, *members]}.values():
            db.add(
                ChatRead(
                    project_id=project.id, user_id=user.id, last_read_at=now - timedelta(hours=4)
                )
            )
    await db.flush()


async def apply_showcase(
    db: AsyncSession,
    project: Project,
    spec: ShowcaseSpec,
    *,
    people: dict[str, User],
    tasks: dict[str, Task],
    messages: dict[str, Message],
    now: datetime,
) -> None:
    """Create the v2 sample content of one project (the caller checks :func:`has_showcase`)."""
    today = now.date()
    labels: dict[str, Label] = {}
    for key, name, color in spec.labels:
        labels[key] = Label(
            id=uuid.uuid4(),
            project_id=project.id,
            name=name,
            color=color,
            created_at=project.created_at,
        )
        db.add(labels[key])
    await db.flush()
    for task_key, label_keys in spec.task_labels:
        for label_key in label_keys:
            db.add(TaskLabel(task_id=tasks[task_key].id, label_id=labels[label_key].id))

    for task_key, items in spec.subtasks:
        task = tasks[task_key]
        for position, (title, done) in enumerate(items):
            db.add(
                Subtask(
                    id=uuid.uuid4(),
                    task_id=task.id,
                    title=title,
                    is_done=done,
                    position=position,
                    created_at=task.created_at,
                )
            )

    for comment_spec in spec.comments:
        task = tasks[comment_spec.task]
        author = people[comment_spec.author]
        created = now - timedelta(hours=comment_spec.hours_ago)
        comment = TaskComment(
            id=uuid.uuid4(),
            task_id=task.id,
            author_id=author.id,
            body=comment_spec.body,
            created_at=created,
        )
        db.add(comment)
        await db.flush()
        for mentioned in comment_spec.mentions:
            db.add(CommentMention(comment_id=comment.id, user_id=people[mentioned].id))
        db.add(
            TaskEvent(
                id=uuid.uuid4(),
                task_id=task.id,
                actor_id=author.id,
                type="comment_added",
                data={},
                created_at=created,
            )
        )
        feed.add(
            db,
            project.id,
            author,
            "comment_added",
            {"task_id": task.id, "task_title": task.title},
            created_at=created,
        )

    for message_key, emoji, users in spec.reactions:
        message = messages[message_key]
        for offset, user_key in enumerate(users):
            db.add(
                MessageReaction(
                    message_id=message.id,
                    user_id=people[user_key].id,
                    emoji=emoji,
                    created_at=message.created_at + timedelta(minutes=10 + offset),
                )
            )
    for message_key, target_key in spec.replies:
        messages[message_key].reply_to_id = messages[target_key].id
    if spec.pinned_message:
        message_key, pinned_by = spec.pinned_message
        messages[message_key].pinned_at = messages[message_key].created_at + timedelta(hours=1)
        messages[message_key].pinned_by_id = people[pinned_by].id

    for poll_spec in spec.polls:
        sender = people[poll_spec.sender]
        created = now - timedelta(hours=poll_spec.hours_ago)
        message = Message(
            id=uuid.uuid4(),
            project_id=project.id,
            sender_id=sender.id,
            body="",
            kind=MessageKind.USER.value,
            created_at=created,
        )
        db.add(message)
        await db.flush()
        poll = Poll(
            id=uuid.uuid4(),
            project_id=project.id,
            message_id=message.id,
            question=poll_spec.question,
            created_by_id=sender.id,
            created_at=created,
        )
        db.add(poll)
        await db.flush()
        options = []
        for position, text in enumerate(poll_spec.options):
            option = PollOption(id=uuid.uuid4(), poll_id=poll.id, text=text, position=position)
            db.add(option)
            options.append(option)
        await db.flush()
        for option_index, voters in poll_spec.votes:
            for offset, voter in enumerate(voters):
                db.add(
                    PollVote(
                        option_id=options[option_index].id,
                        user_id=people[voter].id,
                        poll_id=poll.id,
                        created_at=created + timedelta(minutes=20 + offset * 7),
                    )
                )
        feed.add(
            db,
            project.id,
            sender,
            "poll_created",
            {"poll_id": poll.id, "question": poll.question},
            created_at=created,
        )

    for meeting_spec in spec.meetings:
        creator = people[meeting_spec.creator]
        created = now - timedelta(hours=meeting_spec.created_hours_ago)
        meeting = Meeting(
            id=uuid.uuid4(),
            project_id=project.id,
            title=meeting_spec.title,
            duration_minutes=meeting_spec.duration_minutes,
            created_by_id=creator.id,
            created_at=created,
        )
        db.add(meeting)
        await db.flush()
        slots = []
        for days, hour in meeting_spec.slots:
            slot = MeetingSlot(
                id=uuid.uuid4(),
                meeting_id=meeting.id,
                starts_at=datetime.combine(today + timedelta(days=days), time(hour), tzinfo=UTC),
            )
            db.add(slot)
            slots.append(slot)
        await db.flush()
        for person, answers in meeting_spec.answers:
            for slot, answer in zip(slots, answers, strict=True):
                db.add(MeetingResponse(slot_id=slot.id, user_id=people[person].id, answer=answer))
        brief = {"meeting_id": meeting.id, "title": meeting.title}
        feed.add(db, project.id, creator, "meeting_created", brief, created_at=created)
        if meeting_spec.chosen_slot is not None:
            chosen = slots[meeting_spec.chosen_slot]
            meeting.chosen_slot_id = chosen.id
            feed.add(
                db,
                project.id,
                creator,
                "meeting_scheduled",
                {**brief, "starts_at": chosen.starts_at.isoformat().replace("+00:00", "Z")},
                created_at=created + timedelta(hours=6),
            )

    for note_spec in spec.notes:
        author = people[note_spec.author]
        created = max(now - timedelta(days=note_spec.days_ago), project.created_at)
        note = Note(
            id=uuid.uuid4(),
            project_id=project.id,
            title=note_spec.title,
            content=note_spec.content,
            author_id=author.id,
            updated_by_id=author.id,
            is_pinned=note_spec.pinned,
            created_at=created,
            updated_at=created,
        )
        db.add(note)
        feed.add(
            db,
            project.id,
            author,
            "note_created",
            {"note_id": note.id, "title": note.title},
            created_at=created,
        )
    await db.flush()


async def welcome_message(db: AsyncSession, project: Project, owner: User) -> None:
    """The "project created" line every chat starts with."""
    bot = await ensure_bot_user(db)
    db.add(
        Message(
            id=uuid.uuid4(),
            project_id=project.id,
            sender_id=bot.id,
            body=json.dumps(
                {"event": "project_created", "user": feed.public_user(owner)}, ensure_ascii=False
            ),
            kind=MessageKind.SYSTEM.value,
            created_at=project.created_at,
        )
    )

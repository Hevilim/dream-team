"""Contribution analytics: who did how much of the project's work.

Everything is computed by SQL aggregates grouped by user, so the cost is a fixed number of
queries (seven) whatever the number of tasks, comments, messages or members.

Rules (also described in the API contract):

* A task counts for its **current assignee**. Unassigned tasks count for nobody.
* ``share_percent`` is the member's part of the weighted completed work. The weight of a done
  task is its ``estimate_hours`` when that is set and greater than zero, otherwise its priority
  (low 1, medium 2, high 3). Shares add up to about 100; when nothing is done, all are 0.
* ``on_time_rate``: among the member's done tasks that have a deadline, the percentage completed
  on or before the deadline day (UTC); 0 when there are none.
* ``fairness.gini`` is the Gini coefficient of the members' ``share_percent`` values.
"""

import uuid
from datetime import UTC, date, datetime, time, timedelta

from sqlalchemy import Date, case, cast, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Message, Project, ProjectFile, Task, TaskComment
from app.models.enums import MessageKind, Priority, TaskStatus
from app.schemas.contribution import (
    ContributionMember,
    ContributionOut,
    Fairness,
    TimelineUser,
    TimelineWeek,
)
from app.services import projects

TIMELINE_WEEKS = 8
PRIORITY_WEIGHT = {Priority.LOW.value: 1, Priority.MEDIUM.value: 2, Priority.HIGH.value: 3}
GINI_UNEVEN = 0.2
GINI_VERY_UNEVEN = 0.4


def task_weight():
    """SQL expression: how much a task weighs in the share of completed work."""
    return case(
        (Task.estimate_hours > 0, Task.estimate_hours),
        (Task.priority == Priority.LOW.value, PRIORITY_WEIGHT[Priority.LOW.value]),
        (Task.priority == Priority.HIGH.value, PRIORITY_WEIGHT[Priority.HIGH.value]),
        else_=PRIORITY_WEIGHT[Priority.MEDIUM.value],
    )


def gini(values: list[float]) -> float:
    """Gini coefficient (0 = everyone equal, towards 1 = one person did everything)."""
    total = sum(values)
    count = len(values)
    if count < 2 or total <= 0:
        return 0.0
    differences = sum(abs(a - b) for a in values for b in values)
    return round(differences / (2 * count * total), 2)


def verdict_for(value: float) -> str:
    if value < GINI_UNEVEN:
        return "balanced"
    if value < GINI_VERY_UNEVEN:
        return "uneven"
    return "very_uneven"


def week_start(day: date) -> date:
    """Monday of the ISO week that contains ``day``."""
    return day - timedelta(days=day.weekday())


def _latest(*moments: datetime | None) -> datetime | None:
    known = [moment for moment in moments if moment is not None]
    return max(known) if known else None


async def build_contribution(db: AsyncSession, project: Project) -> ContributionOut:
    members = await projects.effective_members(db, project.id)  # 2 queries

    is_done = Task.status == TaskStatus.DONE.value
    has_deadline = Task.deadline.is_not(None)
    completed_day = func.date(func.timezone("UTC", Task.completed_at))
    task_rows = await db.execute(
        select(
            Task.assignee_id,
            func.count(Task.id),
            func.count(Task.id).filter(is_done),
            func.count(Task.id).filter(projects.is_overdue()),
            func.count(Task.id).filter(is_done, has_deadline),
            func.count(Task.id).filter(is_done, has_deadline, completed_day <= Task.deadline),
            func.coalesce(func.sum(Task.estimate_hours).filter(is_done), 0),
            func.coalesce(func.sum(task_weight()).filter(is_done), 0),
            func.max(Task.completed_at).filter(is_done),
        )
        .where(Task.project_id == project.id, Task.assignee_id.is_not(None))
        .group_by(Task.assignee_id)
    )
    tasks = {row[0]: row[1:] for row in task_rows}

    comment_rows = await db.execute(
        select(TaskComment.author_id, func.count(), func.max(TaskComment.created_at))
        .join(Task, Task.id == TaskComment.task_id)
        .where(Task.project_id == project.id)
        .group_by(TaskComment.author_id)
    )
    comments = {user_id: (count, latest) for user_id, count, latest in comment_rows}

    message_rows = await db.execute(
        select(Message.sender_id, func.count(), func.max(Message.created_at))
        .where(Message.project_id == project.id, Message.kind == MessageKind.USER.value)
        .group_by(Message.sender_id)
    )
    messages = {user_id: (count, latest) for user_id, count, latest in message_rows}

    file_rows = await db.execute(
        select(ProjectFile.uploader_id, func.count(), func.max(ProjectFile.created_at))
        .where(ProjectFile.project_id == project.id)
        .group_by(ProjectFile.uploader_id)
    )
    files = {user_id: (count, latest) for user_id, count, latest in file_rows}

    first_week = week_start(projects.today()) - timedelta(weeks=TIMELINE_WEEKS - 1)
    week = cast(func.date_trunc("week", func.timezone("UTC", Task.completed_at)), Date)
    week_rows = await db.execute(
        select(week, Task.assignee_id, func.count(Task.id))
        .where(
            Task.project_id == project.id,
            Task.assignee_id.is_not(None),
            is_done,
            Task.completed_at >= datetime.combine(first_week, time.min, tzinfo=UTC),
        )
        .group_by(week, Task.assignee_id)
    )
    done_by_week: dict[tuple[date, uuid.UUID], int] = {
        (week_day, user_id): count for week_day, user_id, count in week_rows
    }

    member_ids = [member.user.id for member in members]
    weights = {
        user_id: float(tasks[user_id][6]) if user_id in tasks else 0.0 for user_id in member_ids
    }
    total_weight = sum(weights.values())

    rows: list[ContributionMember] = []
    for member in members:
        user_id = member.user.id
        total, done, overdue, with_deadline, on_time, hours, _, last_done = tasks.get(
            user_id, (0, 0, 0, 0, 0, 0, 0, None)
        )
        comment_count, last_comment = comments.get(user_id, (0, None))
        message_count, last_message = messages.get(user_id, (0, None))
        file_count, last_file = files.get(user_id, (0, None))
        rows.append(
            ContributionMember(
                user=member.user,
                tasks_done=done,
                tasks_total=total,
                tasks_overdue=overdue,
                on_time_rate=round(on_time / with_deadline * 100) if with_deadline else 0,
                estimate_hours_done=round(float(hours), 1),
                comments=comment_count,
                messages=message_count,
                files=file_count,
                share_percent=(
                    round(weights[user_id] / total_weight * 100, 1) if total_weight else 0.0
                ),
                last_active_at=_latest(last_done, last_comment, last_message, last_file),
            )
        )

    coefficient = gini([row.share_percent for row in rows])
    return ContributionOut(
        members=rows,
        timeline=[
            TimelineWeek(
                week_start=monday,
                by_user=[
                    TimelineUser(user_id=user_id, done=done_by_week.get((monday, user_id), 0))
                    for user_id in member_ids
                ],
            )
            for monday in (first_week + timedelta(weeks=index) for index in range(TIMELINE_WEEKS))
        ],
        fairness=Fairness(gini=coefficient, verdict=verdict_for(coefficient)),
    )

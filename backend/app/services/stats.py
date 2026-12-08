"""Personal productivity numbers (contract v2, E3): the source of the stats page and achievements.

"Done" always means: tasks that are *currently* ``done`` and assigned to the user, placed on the
UTC day of ``completed_at``. Everything is computed with SQL aggregates; the only rows that reach
Python are one (day, count) pair per day the user completed something.
"""

import uuid
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, time, timedelta

from sqlalchemy import and_, exists, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import AiUsage, Message, Task
from app.models.base import utcnow
from app.models.enums import MessageKind, TaskStatus
from app.schemas.platform import UserStatsOut
from app.schemas.projects import DayCount

HEATMAP_DAYS = 12 * 7
EARLY_DAYS = 2
PLANNER_FEATURE = "plan"

_completed_day = func.date(func.timezone("UTC", Task.completed_at))


def _done_by(user_id: uuid.UUID):
    return and_(
        Task.assignee_id == user_id,
        Task.status == TaskStatus.DONE.value,
        Task.completed_at.is_not(None),
    )


@dataclass(slots=True)
class TaskNumbers:
    done_total: int = 0
    done_this_week: int = 0
    with_deadline: int = 0
    on_time: int = 0
    early: int = 0
    by_day: dict[date, int] = field(default_factory=dict)

    @property
    def longest_streak(self) -> int:
        """Longest run of consecutive days with a completed task, ever."""
        best = run = 0
        previous: date | None = None
        for day in sorted(self.by_day):
            run = run + 1 if previous is not None and day - previous == timedelta(days=1) else 1
            best = max(best, run)
            previous = day
        return best

    def current_streak(self, today: date) -> int:
        """Consecutive days up to today; a day that is not over yet does not break the run."""
        day = today if today in self.by_day else today - timedelta(days=1)
        streak = 0
        while day in self.by_day:
            streak += 1
            day -= timedelta(days=1)
        return streak

    @property
    def on_time_rate(self) -> int:
        return round(100 * self.on_time / self.with_deadline) if self.with_deadline else 0


def week_start(now: datetime) -> datetime:
    """Monday 00:00 UTC of the current week."""
    monday = now.astimezone(UTC).date() - timedelta(days=now.astimezone(UTC).weekday())
    return datetime.combine(monday, time.min, tzinfo=UTC)


async def task_numbers(db: AsyncSession, user_id: uuid.UUID) -> TaskNumbers:
    """Everything about the user's completed tasks, in two queries."""
    has_deadline = Task.deadline.is_not(None)
    done_total, done_this_week, with_deadline, on_time, early = (
        await db.execute(
            select(
                func.count(),
                func.count().filter(Task.completed_at >= week_start(utcnow())),
                func.count().filter(has_deadline),
                func.count().filter(has_deadline, _completed_day <= Task.deadline),
                func.count().filter(has_deadline, _completed_day <= Task.deadline - EARLY_DAYS),
            ).where(_done_by(user_id))
        )
    ).one()
    by_day = dict(
        (
            await db.execute(
                select(_completed_day, func.count())
                .where(_done_by(user_id))
                .group_by(_completed_day)
            )
        ).all()
    )
    return TaskNumbers(done_total, done_this_week, with_deadline, on_time, early, by_day)


async def message_count(db: AsyncSession, user_id: uuid.UUID) -> int:
    """Chat messages the user wrote (system and AI messages belong to the bot account)."""
    count = await db.scalar(
        select(func.count())
        .select_from(Message)
        .where(Message.sender_id == user_id, Message.kind == MessageKind.USER.value)
    )
    return count or 0


async def used_planner(db: AsyncSession, user_id: uuid.UUID) -> bool:
    return bool(
        await db.scalar(
            select(exists().where(AiUsage.user_id == user_id, AiUsage.feature == PLANNER_FEATURE))
        )
    )


async def user_stats(db: AsyncSession, user_id: uuid.UUID) -> UserStatsOut:
    numbers = await task_numbers(db, user_id)
    today = utcnow().date()
    first = today - timedelta(days=HEATMAP_DAYS - 1)
    return UserStatsOut(
        done_total=numbers.done_total,
        done_this_week=numbers.done_this_week,
        streak_days=numbers.current_streak(today),
        on_time_rate=numbers.on_time_rate,
        by_day=[
            DayCount(date=day, count=numbers.by_day.get(day, 0))
            for day in (first + timedelta(days=offset) for offset in range(HEATMAP_DAYS))
        ],
    )

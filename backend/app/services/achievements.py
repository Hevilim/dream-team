"""Achievements (contract v2, E3).

The hooks below are called from the places where progress towards an achievement can change.
They run inside the caller's transaction and must never raise: each one works inside a savepoint,
so even a failing statement leaves the caller's transaction usable.

A hook first reads which of the achievements it can affect are still locked (one primary-key
query) and returns when there is nothing left to earn, which keeps the common case cheap.
"""

import logging
import uuid
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import UserAchievement
from app.models.base import utcnow
from app.schemas.platform import AchievementOut
from app.services import stats
from app.services.notifications import notify

logger = logging.getLogger("dreamteam.achievements")

TEAM_PLAYER_MESSAGES = 50

# key -> goal, in the order the API lists them.
GOALS: dict[str, int] = {
    "first_task_done": 1,
    "ten_tasks_done": 10,
    "fifty_tasks_done": 50,
    "streak_3": 3,
    "streak_7": 7,
    "early_bird": 5,
    "team_player": TEAM_PLAYER_MESSAGES,
    "planner": 1,
    "on_time_10": 10,
}
TASK_KEYS = (
    "first_task_done",
    "ten_tasks_done",
    "fifty_tasks_done",
    "streak_3",
    "streak_7",
    "early_bird",
    "on_time_10",
)


@dataclass(frozen=True, slots=True)
class Progress:
    """How far the user is: ``earned`` decides the unlock, ``shown`` is what a locked one shows."""

    earned: int
    shown: int


async def _progress(
    db: AsyncSession, user_id: uuid.UUID, keys: Iterable[str]
) -> dict[str, Progress]:
    """Current value of each requested achievement (at most four queries for all of them)."""
    keys = set(keys)
    result: dict[str, Progress] = {}
    if keys & set(TASK_KEYS):
        numbers = await stats.task_numbers(db, user_id)
        done = Progress(numbers.done_total, numbers.done_total)
        # Earned by the longest run ever; a locked one shows the run that is still alive.
        streak = Progress(numbers.longest_streak, numbers.current_streak(utcnow().date()))
        result.update(
            first_task_done=done,
            ten_tasks_done=done,
            fifty_tasks_done=done,
            streak_3=streak,
            streak_7=streak,
            early_bird=Progress(numbers.early, numbers.early),
            on_time_10=Progress(numbers.on_time, numbers.on_time),
        )
    if "team_player" in keys:
        messages = await stats.message_count(db, user_id)
        result["team_player"] = Progress(messages, messages)
    if "planner" in keys:
        used = int(await stats.used_planner(db, user_id))
        result["planner"] = Progress(used, used)
    return {key: value for key, value in result.items() if key in keys}


async def _unlocked(
    db: AsyncSession, user_id: uuid.UUID, keys: Iterable[str] | None = None
) -> dict[str, datetime]:
    query = select(UserAchievement.key, UserAchievement.unlocked_at).where(
        UserAchievement.user_id == user_id
    )
    if keys is not None:
        query = query.where(UserAchievement.key.in_(list(keys)))
    return dict((await db.execute(query)).all())


async def _insert(db: AsyncSession, user_id: uuid.UUID, keys: list[str]) -> list[str]:
    """Store unlocks; returns the keys that were really new (a concurrent request may win)."""
    if not keys:
        return []
    now = utcnow()
    inserted = await db.scalars(
        insert(UserAchievement)
        .values([{"user_id": user_id, "key": key, "unlocked_at": now} for key in keys])
        .on_conflict_do_nothing()
        .returning(UserAchievement.key)
    )
    return list(inserted)


async def _award(
    db: AsyncSession, user_id: uuid.UUID, keys: tuple[str, ...], *, granted: bool = False
) -> None:
    """Unlock (and announce) whichever of ``keys`` the user has earned by now."""
    try:
        async with db.begin_nested():
            unlocked = await _unlocked(db, user_id, keys)
            locked = [key for key in keys if key not in unlocked]
            if not locked:
                return
            if granted:  # the caller vouches for it, nothing to measure
                earned = locked
            else:
                progress = await _progress(db, user_id, locked)
                earned = [key for key in locked if progress[key].earned >= GOALS[key]]
            new = await _insert(db, user_id, earned)
        for key in new:
            notify(db, [user_id], "achievement_unlocked", {"key": key})
    except Exception:
        logger.exception("Could not update achievements of user %s", user_id)


async def on_task_done(db: AsyncSession, user_id: uuid.UUID | None) -> None:
    """A task assigned to ``user_id`` was just completed."""
    if user_id is not None:
        await _award(db, user_id, TASK_KEYS)


async def on_message_sent(db: AsyncSession, user_id: uuid.UUID) -> None:
    """``user_id`` sent a chat message."""
    await _award(db, user_id, ("team_player",))


async def on_planner_used(db: AsyncSession, user_id: uuid.UUID) -> None:
    """``user_id`` generated a plan with the AI planner."""
    await _award(db, user_id, ("planner",), granted=True)


async def list_achievements(db: AsyncSession, user_id: uuid.UUID) -> list[AchievementOut]:
    """Every achievement with the user's progress (caller commits).

    Anything already earned but not recorded yet is unlocked on the way, silently: this is how
    accounts that existed before achievements were introduced receive theirs.
    """
    unlocked = await _unlocked(db, user_id)
    locked = [key for key in GOALS if key not in unlocked]
    progress = await _progress(db, user_id, locked)
    earned = [key for key in locked if progress[key].earned >= GOALS[key]]
    if await _insert(db, user_id, earned):
        unlocked = await _unlocked(db, user_id)
    return [
        AchievementOut(
            key=key,
            unlocked_at=unlocked.get(key),
            progress=goal if key in unlocked else min(progress[key].shown, goal),
            goal=goal,
        )
        for key, goal in GOALS.items()
    ]

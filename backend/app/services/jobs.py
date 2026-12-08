"""Background jobs that run inside the application process (started from the lifespan).

* deadline scanner — ``deadline_soon`` / ``task_overdue`` notifications, once per task
* demo purge — removes sandbox accounts and their data after 48 hours
* cleanup — expired sessions, used-up tokens and stale rate-limit counters

Each job opens its own database session and is isolated: a failure is logged and the job simply
runs again at the next tick.
"""

import asyncio
import logging
import math
from collections import defaultdict
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime, time, timedelta

from sqlalchemy import delete, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import SessionLocal
from app.core.rate_limit import limiter
from app.models import (
    Notification,
    PasswordResetToken,
    Project,
    ProjectMember,
    Session,
    Task,
)
from app.models.base import utcnow
from app.models.enums import MemberRole, ProjectStatus, TaskStatus
from app.services import demo
from app.services.notifications import notify, task_data
from app.services.outbox import commit

logger = logging.getLogger("dreamteam.jobs")

_BATCH = 200
SOON_WINDOW = timedelta(hours=24)


def deadline_moment(task: Task) -> datetime:
    """A task is due at the end of its deadline day (UTC)."""
    return datetime.combine(task.deadline, time.max, tzinfo=UTC)


async def _managers_by_project(db: AsyncSession, project_ids: set) -> dict:
    managers = defaultdict(set)
    if project_ids:
        rows = await db.execute(
            select(ProjectMember.project_id, ProjectMember.user_id).where(
                ProjectMember.project_id.in_(project_ids),
                ProjectMember.role == MemberRole.MANAGER.value,
            )
        )
        for project_id, user_id in rows:
            managers[project_id].add(user_id)
    return managers


async def scan_deadlines(db: AsyncSession, now: datetime | None = None) -> int:
    """Send deadline reminders. Returns the number of tasks that triggered a notification.

    ``deadline_soon``: open task whose deadline is at most 24 h away — to the assignee (or the
    project managers if nobody is assigned). ``task_overdue``: open task whose deadline day has
    passed — to the assignee and the project managers. The ``*_notified_at`` columns guarantee
    each fires once per task and deadline.
    """
    now = now or utcnow()
    today = now.date()
    open_in_active_project = (
        Task.status != TaskStatus.DONE.value,
        Task.deadline.is_not(None),
        Task.project.has(Project.status == ProjectStatus.ACTIVE.value),
    )
    # End of day D is within 24 h exactly when D is today (or D is tomorrow at midnight sharp).
    soon_limit = (now + SOON_WINDOW - timedelta(microseconds=1)).date()
    soon = list(
        await db.scalars(
            select(Task)
            .where(
                *open_in_active_project,
                Task.deadline >= today,
                Task.deadline <= soon_limit,
                Task.deadline_soon_notified_at.is_(None),
            )
            .limit(_BATCH)
        )
    )
    overdue = list(
        await db.scalars(
            select(Task)
            .where(
                *open_in_active_project, Task.deadline < today, Task.overdue_notified_at.is_(None)
            )
            .limit(_BATCH)
        )
    )
    if not soon and not overdue:
        return 0
    managers = await _managers_by_project(db, {task.project_id for task in soon + overdue})

    for task in soon:
        hours_left = max(math.ceil((deadline_moment(task) - now).total_seconds() / 3600), 0)
        recipients = [task.assignee_id] if task.assignee_id else managers[task.project_id]
        notify(
            db,
            recipients,
            "deadline_soon",
            {
                **task_data(task, task.project),
                "deadline": task.deadline.isoformat(),
                "hours_left": hours_left,
            },
        )
        task.deadline_soon_notified_at = now
    for task in overdue:
        notify(
            db,
            {task.assignee_id, *managers[task.project_id]},
            "task_overdue",
            {**task_data(task, task.project), "deadline": task.deadline.isoformat()},
        )
        task.overdue_notified_at = now
    await commit(db)
    return len(soon) + len(overdue)


async def cleanup_expired(db: AsyncSession) -> None:
    """Delete sessions and tokens that can no longer be used, and old read notifications."""
    now = utcnow()
    await db.execute(
        delete(Session).where(
            or_(Session.expires_at < now, Session.revoked_at < now - timedelta(days=7))
        )
    )
    await db.execute(
        delete(PasswordResetToken).where(PasswordResetToken.expires_at < now - timedelta(days=1))
    )
    await db.execute(delete(Notification).where(Notification.read_at < now - timedelta(days=90)))
    await db.commit()
    limiter.sweep()


async def _run_forever(
    name: str, interval_seconds: float, job: Callable[[AsyncSession], Awaitable[object]]
) -> None:
    while True:
        try:
            async with SessionLocal() as db:
                await job(db)
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("Background job '%s' failed", name)
        await asyncio.sleep(interval_seconds)


def start_background_jobs() -> list[asyncio.Task]:
    return [
        asyncio.create_task(
            _run_forever("deadlines", settings.deadline_job_interval_seconds, scan_deadlines),
            name="job-deadlines",
        ),
        asyncio.create_task(
            _run_forever("demo-purge", 30 * 60, demo.purge_expired_sandboxes), name="job-demo-purge"
        ),
        asyncio.create_task(_run_forever("cleanup", 60 * 60, cleanup_expired), name="job-cleanup"),
    ]


async def stop_background_jobs(jobs: list[asyncio.Task]) -> None:
    for job in jobs:
        job.cancel()
    await asyncio.gather(*jobs, return_exceptions=True)

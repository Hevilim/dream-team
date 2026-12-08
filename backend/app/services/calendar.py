"""Personal calendar: my task deadlines, my projects' deadlines and scheduled meetings."""

from datetime import UTC, date, datetime, time, timedelta

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Meeting, MeetingSlot, Project, Task, User
from app.models.enums import ProjectStatus
from app.schemas.task_extras import CalendarMeeting, CalendarOut, CalendarProject
from app.schemas.tasks import TaskOut
from app.services import access

MAX_SPAN_DAYS = 366


async def get_calendar(db: AsyncSession, user: User, start: date, end: date) -> CalendarOut:
    """Everything dated between ``start`` and ``end`` (both inclusive, days counted in UTC).

    Three queries plus the labels of the tasks, whatever the size of the range.
    """
    tasks = await db.scalars(
        select(Task)
        .where(
            Task.assignee_id == user.id,
            Task.deadline.between(start, end),
            Task.project_id.in_(access.accessible_project_ids(user)),
        )
        .order_by(Task.deadline, Task.created_at)
    )
    # Projects and meetings follow membership, so an administrator's own calendar is not
    # flooded with every project of the installation.
    mine = access.member_project_ids(user.id)
    projects = await db.execute(
        select(Project.id, Project.name, Project.color, Project.start_date, Project.deadline)
        .where(
            Project.id.in_(mine),
            Project.status == ProjectStatus.ACTIVE.value,
            Project.deadline.between(start, end),
        )
        .order_by(Project.deadline, Project.name)
    )
    range_start = datetime.combine(start, time.min, tzinfo=UTC)
    range_end = datetime.combine(end + timedelta(days=1), time.min, tzinfo=UTC)
    meetings = await db.execute(
        select(
            Meeting.id,
            Meeting.project_id,
            Project.name.label("project_name"),
            Meeting.title,
            MeetingSlot.starts_at,
            Meeting.duration_minutes,
        )
        .join(MeetingSlot, MeetingSlot.id == Meeting.chosen_slot_id)
        .join(Project, Project.id == Meeting.project_id)
        .where(
            Meeting.project_id.in_(mine),
            Project.status == ProjectStatus.ACTIVE.value,
            MeetingSlot.starts_at >= range_start,
            MeetingSlot.starts_at < range_end,
        )
        .order_by(MeetingSlot.starts_at)
    )
    return CalendarOut(
        tasks=[TaskOut.model_validate(task) for task in tasks],
        projects=[CalendarProject.model_validate(row) for row in projects],
        meetings=[CalendarMeeting.model_validate(row) for row in meetings],
    )

"""Personal calendar: my tasks, project deadlines and meetings (v2, A)."""

from datetime import date

from fastapi import APIRouter, Query

from app.api.deps import DB, CurrentUser
from app.api.responses import AUTHENTICATED
from app.core.errors import invalid_field
from app.schemas.task_extras import CalendarOut
from app.services import calendar

router = APIRouter(tags=["Calendar"])


@router.get(
    "/calendar",
    response_model=CalendarOut,
    summary="My calendar for a date range",
    description="Tasks assigned to me with a deadline in the range, deadlines of my active "
    "projects and scheduled meetings of those projects. Both dates are inclusive and the range "
    "may span at most 366 days.",
    responses=AUTHENTICATED,
)
async def get_calendar(
    user: CurrentUser,
    db: DB,
    start: date = Query(alias="from"),
    end: date = Query(alias="to"),
) -> CalendarOut:
    if end < start:
        raise invalid_field("to", "invalid_value", "The end of the range is before its start")
    if (end - start).days > calendar.MAX_SPAN_DAYS:
        raise invalid_field("to", "invalid_value", "The range may span at most 366 days")
    return await calendar.get_calendar(db, user, start, end)

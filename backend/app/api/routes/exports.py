"""CSV / PDF exports and the personal calendar feed token (v2, D7)."""

import asyncio

from fastapi import APIRouter, Response, status

from app.api.deps import DB, CurrentUser, ProjectView
from app.api.responses import PROTECTED, UNAUTHORIZED
from app.schemas.contribution import CalendarTokenOut
from app.services import activity, exports, ical, pdf_report
from app.services.outbox import commit

router = APIRouter(tags=["Exports"])


@router.get(
    "/projects/{project_id}/export/tasks.csv",
    summary="Export the project's tasks as CSV",
    description="UTF-8 with a byte order mark (opens correctly in Excel), tasks in board order. "
    "Columns: " + ", ".join(exports.CSV_COLUMNS) + ". Text cells that start with `=`, `+`, `-`, "
    "`@`, a tab or a carriage return get a leading apostrophe, so a spreadsheet never runs them "
    "as formulas.",
    response_class=Response,
    responses={**PROTECTED, 200: {"content": {"text/csv": {}}}},
)
async def export_tasks_csv(project_access: ProjectView, db: DB) -> Response:
    project = project_access.project
    content = await exports.tasks_csv(db, project)
    filename = exports.export_filename("tasks", project, "csv")
    return Response(
        content,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": exports.content_disposition(filename)},
    )


@router.get(
    "/projects/{project_id}/export/report.pdf",
    summary="Export the project report as PDF",
    description="Cover, progress summary, team table and the task list grouped by status, in "
    "the caller's interface language (en, ru, kk). The contribution section is included only "
    "when the caller is a project manager.",
    response_class=Response,
    responses={**PROTECTED, 200: {"content": {"application/pdf": {}}}},
)
async def export_report_pdf(project_access: ProjectView, db: DB) -> Response:
    project = project_access.project
    data = await exports.load_report_data(db, project_access)
    filename = exports.export_filename("report", project, "pdf")
    # Drawing is CPU-bound: keep it off the event loop.
    content = await asyncio.to_thread(pdf_report.render, data)
    return Response(
        content,
        media_type="application/pdf",
        headers={"Content-Disposition": exports.content_disposition(filename)},
    )


@router.post(
    "/users/me/calendar-token",
    response_model=CalendarTokenOut,
    summary="Create or rotate my calendar feed URL",
    description="Returns the secret iCalendar URL to subscribe to in a calendar app. The URL is "
    "shown only now (the server keeps a hash). Calling this again issues a new URL and the "
    "previous one stops working.",
    responses=UNAUTHORIZED,
)
async def rotate_calendar_token(user: CurrentUser, db: DB) -> CalendarTokenOut:
    token = ical.rotate_token(user)
    activity.log(
        db,
        "user.calendar_token_created",
        "Calendar feed URL created or rotated",
        user=user,
        entity_type="user",
        entity_id=user.id,
    )
    await commit(db)
    return CalendarTokenOut(url=ical.feed_url(token))


@router.delete(
    "/users/me/calendar-token",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Revoke my calendar feed URL",
    responses=UNAUTHORIZED,
)
async def revoke_calendar_token(user: CurrentUser, db: DB) -> Response:
    if user.calendar_token_hash is not None:
        user.calendar_token_hash = None
        activity.log(
            db,
            "user.calendar_token_revoked",
            "Calendar feed URL revoked",
            user=user,
            entity_type="user",
            entity_id=user.id,
        )
    await commit(db)
    return Response(status_code=status.HTTP_204_NO_CONTENT)

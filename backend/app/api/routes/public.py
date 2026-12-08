"""Unauthenticated, rate-limited endpoints: share page and iCal feed (v2)."""

from fastapi import APIRouter, Depends, Response
from fastapi.responses import JSONResponse

from app.api.deps import DB
from app.api.responses import NOT_FOUND, RATE_LIMITED
from app.core.errors import AppError
from app.core.rate_limit import rate_limit
from app.schemas.contribution import PublicShareOut
from app.services import ical, share
from app.services.outbox import commit

# One budget per client IP for both public endpoints.
public_rate_limit = rate_limit("public", "public_rate_limit_per_minute", window_seconds=60)

router = APIRouter(prefix="/public", tags=["Public"], dependencies=[Depends(public_rate_limit)])

# Secret URLs must not be cached by intermediaries or indexed by search engines.
PRIVATE_HEADERS = {"Cache-Control": "no-store", "X-Robots-Tag": "noindex"}
_PUBLIC_RESPONSES = {**NOT_FOUND, **RATE_LIMITED}


def _not_found() -> AppError:
    """One answer for unknown, revoked, rotated and expired tokens."""
    return AppError(404, "not_found", "Not found", headers=PRIVATE_HEADERS)


@router.get(
    "/share/{token}",
    response_model=PublicShareOut,
    summary="Public read-only page of a shared project",
    description="No account needed: the token from the share link is the capability. Contains "
    "the project's name, description, dates and colour, progress, members, the task list "
    "(title, status, priority, deadline, assignee) and tasks completed per day. No task "
    "descriptions, chat, files, notes, comments or e-mail addresses. `contribution` is present "
    "only when the link was created with `include_contribution`. An unknown, revoked or expired "
    "token answers 404.",
    responses=_PUBLIC_RESPONSES,
)
async def get_shared_project(token: str, db: DB) -> JSONResponse:
    link = await share.resolve(db, token)
    view = await share.build_public_view(db, link) if link is not None else None
    if link is None or view is None:
        raise _not_found()
    await share.count_view(db, link)
    await commit(db)
    # ``contribution`` is left out entirely (not null) when the link does not include it.
    hidden = None if view.contribution is not None else {"contribution"}
    return JSONResponse(view.model_dump(mode="json", exclude=hidden), headers=PRIVATE_HEADERS)


@router.get(
    "/calendar/{token}.ics",
    summary="Personal iCalendar feed",
    description="Subscribe to this URL in a calendar app (get it from "
    "`POST /users/me/calendar-token`). All-day events for my open assigned tasks with a "
    "deadline and for the deadlines of my active projects, timed events (UTC) for the chosen "
    "meetings of my projects. An unknown or rotated token, or a deactivated account, answers "
    "404.",
    response_class=Response,
    responses={**_PUBLIC_RESPONSES, 200: {"content": {"text/calendar": {}}}},
)
async def get_calendar_feed(token: str, db: DB) -> Response:
    user = await ical.user_for_token(db, token)
    if user is None:
        raise _not_found()
    return Response(
        await ical.build_feed(db, user),
        media_type="text/calendar; charset=utf-8",
        headers={**PRIVATE_HEADERS, "Content-Disposition": 'inline; filename="dreamteam.ics"'},
    )

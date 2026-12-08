"""DreamTeam API — application factory.

Run with ``uvicorn app.main:app``. Everything is served under ``/api/v1``.
"""

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import (
    activity,
    admin,
    ai,
    ai_assistant,
    ai_extras,
    ai_global,
    announcements,
    auth,
    calendar,
    contribution,
    exports,
    files,
    gamification,
    health,
    meetings,
    messages,
    notes,
    notifications,
    polls,
    projects,
    public,
    push,
    search,
    stars,
    task_extras,
    tasks,
    teams,
    templates,
    two_factor,
    users,
    ws,
)
from app.core.config import API_PREFIX, APP_VERSION, settings
from app.core.database import engine
from app.core.errors import register_exception_handlers
from app.core.middleware import (
    RequestContextMiddleware,
    SecurityHeadersMiddleware,
    UnhandledErrorMiddleware,
)
from app.services import jobs, storage
from app.services import push as push_service

DESCRIPTION = """
Backend of **DreamTeam**, a collaborative project-management platform for student teams.

* **Auth**: send `Authorization: Bearer <access_token>`. Get tokens from `POST /auth/login`
  (or `POST /auth/demo` for a sandbox) and renew them with `POST /auth/refresh`.
* **Errors**: every error is `{"error": {"code", "message", "fields"?}}`; `code` is stable and
  machine-readable.
* **Access**: a resource you may not see answers `404`; `403` means you can see it but may not
  perform the action.
* **Live updates**: WebSocket at `/api/v1/ws?token=<access_token>`.
"""

TAGS = [
    {"name": "Health", "description": "Service status."},
    {
        "name": "Auth",
        "description": "Registration, login, token rotation, sessions, password reset.",
    },
    {"name": "Users", "description": "Own profile and the user directory."},
    {"name": "Teams", "description": "Teams and their members."},
    {"name": "Invitations", "description": "Team invitations addressed to the current user."},
    {"name": "Projects", "description": "Projects, membership, team assignment and dashboards."},
    {"name": "Tasks", "description": "Tasks and the Kanban board."},
    {"name": "Files", "description": "Files shared inside a project."},
    {"name": "Messages", "description": "Project chat: replies, reactions, pins, search."},
    {"name": "Polls", "description": "Polls posted in the project chat."},
    {"name": "Notes", "description": "Project notes (wiki)."},
    {"name": "Meetings", "description": "Meeting time finder."},
    {"name": "Calendar", "description": "My tasks, project deadlines and meetings by date."},
    {"name": "Templates", "description": "Built-in project templates."},
    {"name": "Activity", "description": "Human-facing activity feed of projects."},
    {"name": "Contribution", "description": "Contribution analytics and supervisor share links."},
    {"name": "Exports", "description": "CSV / PDF exports and the iCalendar feed."},
    {"name": "Push", "description": "Web push subscriptions and notification preferences."},
    {"name": "Announcements", "description": "System-wide announcements."},
    {"name": "Public", "description": "Unauthenticated endpoints (share page, iCal feed)."},
    {"name": "Notifications", "description": "In-app notifications."},
    {"name": "Search", "description": "Global search with permission filtering."},
    {"name": "Portfolio", "description": "Cross-project overview for managers."},
    {"name": "AI", "description": "Claude-powered planner, assistant, reports and summaries."},
    {
        "name": "Admin",
        "description": "User administration, statistics and the audit log (admin only).",
    },
]


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    storage.ensure_directories()
    background = jobs.start_background_jobs() if settings.jobs_enabled else []
    try:
        yield
    finally:
        await jobs.stop_background_jobs(background)
        await push_service.drain()  # let web pushes that are already on their way finish
        await engine.dispose()


def create_app() -> FastAPI:
    logging.basicConfig(
        level=settings.log_level, format="%(asctime)s %(levelname)s %(name)s: %(message)s"
    )
    app = FastAPI(
        title="DreamTeam API",
        version=APP_VERSION,
        description=DESCRIPTION,
        openapi_tags=TAGS,
        docs_url=f"{API_PREFIX}/docs",
        redoc_url=f"{API_PREFIX}/redoc",
        openapi_url=f"{API_PREFIX}/openapi.json",
        swagger_ui_parameters={"persistAuthorization": True, "displayRequestDuration": True},
        lifespan=lifespan,
    )

    # Middleware is applied bottom-up: security headers wrap CORS, which wraps the error guard.
    app.add_middleware(UnhandledErrorMiddleware)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "Accept", "Accept-Language"],
        expose_headers=["Content-Disposition", "Retry-After"],
        max_age=600,
    )
    app.add_middleware(SecurityHeadersMiddleware)
    app.add_middleware(RequestContextMiddleware)
    register_exception_handlers(app)

    api = APIRouter(prefix=API_PREFIX)
    for module in (
        health,
        auth,
        two_factor,
        users,
        gamification,
        teams,
        projects,
        stars,
        templates,
        tasks,
        task_extras,
        calendar,
        files,
        messages,
        polls,
        notes,
        meetings,
        activity,
        contribution,
        exports,
        notifications,
        push,
        announcements,
        search,
        ai,
        ai_assistant,
        ai_extras,
        ai_global,
        admin,
        public,
        ws,
    ):
        api.include_router(module.router)
    api.include_router(teams.invitations_router)
    app.include_router(api)
    return app


app = create_app()

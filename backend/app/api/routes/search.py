"""Global search and the manager portfolio."""

import uuid

from fastapi import APIRouter, Query
from sqlalchemy import select

from app.api.deps import DB, CurrentUser, PortfolioUser
from app.api.responses import AUTHENTICATED, FORBIDDEN
from app.models import Project, Task, User
from app.schemas.common import PriorityLiteral, TaskStatusLiteral
from app.schemas.content import SearchOut
from app.schemas.projects import PortfolioOut
from app.schemas.tasks import TaskOut
from app.schemas.users import UserPublic
from app.services import access, projects, tasks
from app.services.text_search import contains, normalize_query

router = APIRouter(tags=["Search"])

MAX_PROJECTS, MAX_TASKS, MAX_USERS = 10, 30, 10
SEARCH_TYPES = ("projects", "tasks", "users")


@router.get(
    "/search",
    response_model=SearchOut,
    summary="Search projects, tasks and users",
    description="Case-insensitive substring match (at least 2 characters) on names, titles, "
    "descriptions and usernames. Only projects and tasks the caller can access are returned. "
    "`status`, `priority`, `project_id` and `mine_only` filter tasks and also work with an "
    "empty `q`.",
    responses=AUTHENTICATED,
)
async def search(
    user: CurrentUser,
    db: DB,
    q: str = Query("", max_length=100),
    types: str = Query("projects,tasks,users", description="Comma-separated result types"),
    status_filter: TaskStatusLiteral | None = Query(None, alias="status"),
    priority: PriorityLiteral | None = None,
    project_id: uuid.UUID | None = None,
    mine_only: bool = False,
) -> SearchOut:
    query = normalize_query(q)
    wanted = {name.strip() for name in types.split(",")} & set(SEARCH_TYPES) or set(SEARCH_TYPES)
    has_task_filters = bool(status_filter or priority or project_id or mine_only)
    result = SearchOut(projects=[], tasks=[], users=[])

    if "projects" in wanted and query:
        found = await projects.list_projects(
            db,
            user,
            query_filter=contains(query, Project.name, Project.description),
            limit=MAX_PROJECTS,
        )
        result.projects = await projects.to_project_outs(db, user, found)

    if "tasks" in wanted and (query or has_task_filters):
        # The access subquery is part of the statement itself, so no task of a foreign project
        # can ever match (AC-15, AC-40).
        statement = select(Task).where(Task.project_id.in_(access.accessible_project_ids(user)))
        if query:
            statement = statement.where(contains(query, Task.title, Task.description))
        if status_filter:
            statement = statement.where(Task.status == status_filter)
        if priority:
            statement = statement.where(Task.priority == priority)
        if project_id:
            statement = statement.where(Task.project_id == project_id)
        if mine_only:
            statement = statement.where(Task.assignee_id == user.id)
        statement = statement.order_by(
            tasks.STATUS_ORDER, Task.deadline.asc().nulls_last(), Task.created_at.desc()
        ).limit(MAX_TASKS)
        result.tasks = [TaskOut.model_validate(task) for task in await db.scalars(statement)]

    if "users" in wanted and query:
        statement = (
            select(User)
            .where(
                User.is_active,
                User.is_demo.is_(False),
                User.is_sample.is_(user.is_demo),
                User.is_bot.is_(False),
                contains(query, User.username, User.full_name),
            )
            .order_by(User.username)
            .limit(MAX_USERS)
        )
        result.users = [UserPublic.model_validate(found) for found in await db.scalars(statement)]

    return result


@router.get(
    "/portfolio",
    response_model=PortfolioOut,
    tags=["Portfolio"],
    summary="Cross-project overview (global manager or admin)",
    description="A manager sees the active projects they manage, an admin all active projects. "
    "`health` compares actual progress with the elapsed share of the timeline.",
    responses={**AUTHENTICATED, **FORBIDDEN},
)
async def portfolio(user: PortfolioUser, db: DB) -> PortfolioOut:
    return await projects.build_portfolio(db, user)

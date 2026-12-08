"""Tasks and the Kanban board."""

import uuid

from fastapi import APIRouter, Query, Response, status
from sqlalchemy import select

from app.api.deps import DB, CurrentUser, ProjectManage, ProjectView, TaskView, ensure_manager
from app.api.responses import AUTHENTICATED, PROTECTED
from app.models import Task
from app.schemas.common import PriorityLiteral, TaskStatusLiteral
from app.schemas.tasks import TaskBulkIn, TaskCreateIn, TaskMoveIn, TaskOut, TaskUpdateIn
from app.services import access, tasks
from app.services.outbox import commit
from app.services.text_search import contains, normalize_query

router = APIRouter(tags=["Tasks"])


@router.get(
    "/projects/{project_id}/tasks",
    response_model=list[TaskOut],
    summary="List a project's tasks (board order)",
    description="Ordered by status (not_done, in_progress, done), then position.",
    responses=PROTECTED,
)
async def list_project_tasks(
    project_access: ProjectView,
    db: DB,
    status_filter: TaskStatusLiteral | None = Query(None, alias="status"),
    priority: PriorityLiteral | None = None,
    assignee_id: uuid.UUID | None = None,
    q: str = Query("", max_length=100),
) -> list[Task]:
    statement = select(Task).where(Task.project_id == project_access.project.id)
    if status_filter:
        statement = statement.where(Task.status == status_filter)
    if priority:
        statement = statement.where(Task.priority == priority)
    if assignee_id:
        statement = statement.where(Task.assignee_id == assignee_id)
    if query := normalize_query(q):
        statement = statement.where(contains(query, Task.title, Task.description))
    return list(
        await db.scalars(statement.order_by(tasks.STATUS_ORDER, Task.position, Task.created_at))
    )


@router.post(
    "/projects/{project_id}/tasks",
    response_model=TaskOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create a task (manager)",
    responses=PROTECTED,
)
async def create_task(payload: TaskCreateIn, project_access: ProjectManage, db: DB) -> Task:
    (task,) = await tasks.create_tasks(db, project_access, [payload])
    await commit(db)
    return task


@router.post(
    "/projects/{project_id}/tasks/bulk",
    response_model=list[TaskOut],
    status_code=status.HTTP_201_CREATED,
    summary="Create up to 50 tasks in one transaction (manager)",
    description="Used to save a reviewed AI plan. If any task is invalid, none is created.",
    responses=PROTECTED,
)
async def create_tasks_bulk(
    payload: TaskBulkIn, project_access: ProjectManage, db: DB
) -> list[Task]:
    created = await tasks.create_tasks(db, project_access, payload.tasks)
    await commit(db)
    return created


@router.get(
    "/tasks/mine",
    response_model=list[TaskOut],
    summary="Tasks assigned to me, across projects",
    responses=AUTHENTICATED,
)
async def list_my_tasks(
    user: CurrentUser,
    db: DB,
    status_filter: TaskStatusLiteral | None = Query(None, alias="status"),
    priority: PriorityLiteral | None = None,
    project_id: uuid.UUID | None = None,
) -> list[Task]:
    statement = select(Task).where(
        Task.assignee_id == user.id, Task.project_id.in_(access.accessible_project_ids(user))
    )
    if status_filter:
        statement = statement.where(Task.status == status_filter)
    if priority:
        statement = statement.where(Task.priority == priority)
    if project_id:
        statement = statement.where(Task.project_id == project_id)
    statement = statement.order_by(
        tasks.STATUS_ORDER, Task.deadline.asc().nulls_last(), Task.created_at
    )
    return list(await db.scalars(statement))


@router.get("/tasks/{task_id}", response_model=TaskOut, summary="Get a task", responses=PROTECTED)
async def get_task(found: TaskView) -> Task:
    return found[0]


@router.patch(
    "/tasks/{task_id}",
    response_model=TaskOut,
    summary="Edit a task",
    description="Project managers may change everything. The assignee may only change `status`.",
    responses=PROTECTED,
)
async def update_task(payload: TaskUpdateIn, found: TaskView, db: DB) -> Task:
    task, project_access = found
    task = await tasks.update_task(db, project_access, task, payload)
    await commit(db)
    return task


@router.post(
    "/tasks/{task_id}/move",
    response_model=TaskOut,
    summary="Move a task on the board",
    description="Sets the status and the 0-based index inside the target column. Allowed for "
    "the assignee and project managers.",
    responses=PROTECTED,
)
async def move_task(payload: TaskMoveIn, found: TaskView, db: DB) -> Task:
    task, project_access = found
    task = await tasks.move_task(db, project_access, task, payload.status, payload.position)
    await commit(db)
    return task


@router.delete(
    "/tasks/{task_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a task (manager)",
    responses=PROTECTED,
)
async def delete_task(found: TaskView, db: DB) -> Response:
    task, project_access = found
    await ensure_manager(project_access, "delete a task")
    await tasks.delete_task(db, project_access, task)
    await commit(db)
    return Response(status_code=status.HTTP_204_NO_CONTENT)

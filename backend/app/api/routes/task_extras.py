"""Labels, subtasks, comments, history and attachments of tasks (v2, A)."""

from fastapi import APIRouter, Query, Request, Response, status
from sqlalchemy import select

from app.api.deps import (
    DB,
    CommentView,
    LabelView,
    ProjectManage,
    ProjectView,
    SubtaskView,
    TaskView,
    ensure_manager,
)
from app.api.responses import CONFLICT, PROTECTED
from app.core.config import settings
from app.core.uploads import MULTIPART_FILE_BODY, read_upload
from app.models import Label, ProjectFile, Subtask, TaskComment, TaskEvent
from app.schemas.content import FileOut
from app.schemas.task_extras import (
    CommentEditIn,
    CommentIn,
    CommentOut,
    LabelIn,
    LabelUpdateIn,
    SubtaskCreateIn,
    SubtaskOut,
    SubtaskUpdateIn,
    TaskEventOut,
)
from app.schemas.tasks import LabelOut
from app.services import comments, labels, storage, subtasks, task_attachments, tasks
from app.services.outbox import commit

router = APIRouter(tags=["Tasks"])

MAX_EVENTS = 500


# --- Labels ----------------------------------------------------------------------------------


@router.get(
    "/projects/{project_id}/labels",
    response_model=list[LabelOut],
    summary="List a project's labels (by name)",
    responses=PROTECTED,
)
async def list_labels(project_access: ProjectView, db: DB) -> list[Label]:
    found = await db.scalars(
        select(Label).where(Label.project_id == project_access.project.id).order_by(Label.name)
    )
    return list(found)


@router.post(
    "/projects/{project_id}/labels",
    response_model=LabelOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create a label (manager)",
    description="`name` is 1 to 40 characters and unique in the project (case-insensitive), "
    "`color` is `#rrggbb`.",
    responses={**PROTECTED, **CONFLICT},
)
async def create_label(payload: LabelIn, project_access: ProjectManage, db: DB) -> Label:
    label = await labels.create_label(db, project_access, payload.name, payload.color)
    await commit(db)
    return label


@router.patch(
    "/labels/{label_id}",
    response_model=LabelOut,
    summary="Rename or recolour a label (manager)",
    responses={**PROTECTED, **CONFLICT},
)
async def update_label(payload: LabelUpdateIn, found: LabelView, db: DB) -> Label:
    label, project_access = found
    await ensure_manager(project_access, "edit a label")
    label = await labels.update_label(db, project_access, label, payload)
    await commit(db)
    return label


@router.delete(
    "/labels/{label_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a label (manager)",
    description="The label disappears from every task that carried it.",
    responses=PROTECTED,
)
async def delete_label(found: LabelView, db: DB) -> Response:
    label, project_access = found
    await ensure_manager(project_access, "delete a label")
    await labels.delete_label(db, project_access, label)
    await commit(db)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- Subtasks --------------------------------------------------------------------------------


@router.post(
    "/tasks/{task_id}/subtasks",
    response_model=SubtaskOut,
    status_code=status.HTTP_201_CREATED,
    summary="Add a checklist item to a task (manager or assignee)",
    responses=PROTECTED,
)
async def create_subtask(payload: SubtaskCreateIn, found: TaskView, db: DB) -> Subtask:
    task, project_access = found
    (subtask,) = await tasks.add_subtasks(db, project_access, task, [payload.title])
    await commit(db)
    return subtask


@router.patch(
    "/subtasks/{subtask_id}",
    response_model=SubtaskOut,
    summary="Rename, tick off or move a checklist item (manager or assignee)",
    description="`position` is the 0-based index inside the task's checklist; the other items "
    "are renumbered.",
    responses=PROTECTED,
)
async def update_subtask(payload: SubtaskUpdateIn, found: SubtaskView, db: DB) -> Subtask:
    subtask, task, project_access = found
    subtask = await subtasks.update_subtask(db, project_access, task, subtask, payload)
    await commit(db)
    return subtask


@router.delete(
    "/subtasks/{subtask_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a checklist item (manager or assignee)",
    responses=PROTECTED,
)
async def delete_subtask(found: SubtaskView, db: DB) -> Response:
    subtask, task, project_access = found
    await subtasks.delete_subtask(db, project_access, task, subtask)
    await commit(db)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- Comments --------------------------------------------------------------------------------


@router.get(
    "/tasks/{task_id}/comments",
    response_model=list[CommentOut],
    summary="List a task's comments, oldest first",
    responses=PROTECTED,
)
async def list_comments(found: TaskView, db: DB) -> list[TaskComment]:
    return await comments.list_comments(db, found[0].id)


@router.post(
    "/tasks/{task_id}/comments",
    response_model=CommentOut,
    status_code=status.HTTP_201_CREATED,
    summary="Comment on a task",
    description="Plain text, 1 to 4000 characters. `mention_ids` must be project members; they "
    "get a `mention` notification, the other followers of the task a `task_comment` one.",
    responses=PROTECTED,
)
async def create_comment(payload: CommentIn, found: TaskView, db: DB) -> TaskComment:
    task, project_access = found
    comment = await comments.create_comment(
        db, project_access, task, payload.body, payload.mention_ids
    )
    await commit(db)
    return comment


@router.patch(
    "/comments/{comment_id}",
    response_model=CommentOut,
    summary="Edit a comment (author)",
    responses=PROTECTED,
)
async def edit_comment(payload: CommentEditIn, found: CommentView, db: DB) -> TaskComment:
    comment, task, project_access = found
    comment = await comments.edit_comment(db, project_access, task, comment, payload.body)
    await commit(db)
    return comment


@router.delete(
    "/comments/{comment_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a comment (author or project manager)",
    responses=PROTECTED,
)
async def delete_comment(found: CommentView, db: DB) -> Response:
    comment, task, project_access = found
    await comments.delete_comment(db, project_access, task, comment)
    await commit(db)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- History ---------------------------------------------------------------------------------


@router.get(
    "/tasks/{task_id}/events",
    response_model=list[TaskEventOut],
    summary="History of a task, newest first",
    responses=PROTECTED,
)
async def list_events(
    found: TaskView, db: DB, limit: int = Query(200, ge=1, le=MAX_EVENTS)
) -> list[TaskEvent]:
    rows = await db.scalars(
        select(TaskEvent)
        .where(TaskEvent.task_id == found[0].id)
        .order_by(TaskEvent.created_at.desc(), TaskEvent.id.desc())
        .limit(limit)
    )
    return list(rows)


# --- Attachments -----------------------------------------------------------------------------


@router.post(
    "/tasks/{task_id}/attachments",
    response_model=FileOut,
    status_code=status.HTTP_201_CREATED,
    summary="Attach a file to a task",
    description="Same limits as project files (25 MB, extension allow-list). The file also "
    "shows up in the project's file list and is removed with `DELETE /files/{id}`.",
    responses={
        **PROTECTED,
        413: {"description": "`file_too_large`"},
        415: {"description": "`file_type_not_allowed`"},
    },
    openapi_extra=MULTIPART_FILE_BODY,
)
async def upload_attachment(request: Request, found: TaskView, db: DB) -> ProjectFile:
    task, project_access = found
    upload = await read_upload(request, max_bytes=settings.max_file_bytes)
    file = await task_attachments.add_attachment(db, project_access, task, upload)
    try:
        await commit(db)
    except Exception:
        storage.file_path(file.storage_name).unlink(missing_ok=True)
        raise
    return file

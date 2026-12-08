"""Checklist items of a task: edit, tick off, reorder and delete.

Creation lives in :func:`app.services.tasks.add_subtasks` (shared with the AI assistant).
"""

import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import invalid_field
from app.models import Subtask, Task
from app.schemas.task_extras import SubtaskUpdateIn
from app.services import tasks
from app.services.access import ProjectAccess

CHECKLIST_ORDER = (Subtask.position, Subtask.created_at, Subtask.id)


async def list_subtasks(
    db: AsyncSession, task_id: uuid.UUID, *, lock: bool = False
) -> list[Subtask]:
    statement = select(Subtask).where(Subtask.task_id == task_id).order_by(*CHECKLIST_ORDER)
    if lock:
        statement = statement.with_for_update()
    return list(await db.scalars(statement))


def _renumber(items: list[Subtask]) -> bool:
    moved = False
    for position, item in enumerate(items):
        if item.position != position:
            item.position = position
            moved = True
    return moved


async def update_subtask(
    db: AsyncSession,
    project_access: ProjectAccess,
    task: Task,
    subtask: Subtask,
    payload: SubtaskUpdateIn,
) -> Subtask:
    """Rename, tick / untick or move a checklist item (``position`` = index inside the task)."""
    await tasks.ensure_can_edit_checklist(project_access, task)
    fields = payload.model_dump(exclude_unset=True)
    for name, value in fields.items():
        if value is None:
            raise invalid_field(name, "required")

    changed = False
    if "title" in fields and fields["title"] != subtask.title:
        subtask.title = fields["title"]
        changed = True
    if "is_done" in fields and fields["is_done"] != subtask.is_done:
        subtask.is_done = fields["is_done"]
        tasks.record_event(
            db,
            task.id,
            project_access.user,
            "subtask_done" if subtask.is_done else "subtask_undone",
            {"title": subtask.title},
        )
        changed = True
    if "position" in fields:
        others = [item for item in await list_subtasks(db, task.id, lock=True) if item != subtask]
        others.insert(min(fields["position"], len(others)), subtask)
        changed = _renumber(others) or changed
    if changed:
        await tasks.emit_task_updated(db, task)
    return subtask


async def delete_subtask(
    db: AsyncSession, project_access: ProjectAccess, task: Task, subtask: Subtask
) -> None:
    await tasks.ensure_can_edit_checklist(project_access, task)
    await db.delete(subtask)
    await db.flush()
    _renumber(await list_subtasks(db, task.id, lock=True))
    tasks.record_event(
        db, task.id, project_access.user, "subtask_removed", {"title": subtask.title}
    )
    await tasks.emit_task_updated(db, task)

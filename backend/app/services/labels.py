"""Project labels: coloured tags that managers define and put on tasks."""

import uuid

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import conflict, invalid_field
from app.models import Label, TaskLabel
from app.realtime import events
from app.schemas.task_extras import LabelUpdateIn
from app.schemas.tasks import TaskOut
from app.services import access, activity, tasks
from app.services.access import ProjectAccess

# Above this many labelled tasks only ``project.updated`` is sent and boards refetch.
MAX_PUSHED_TASKS = 100


def _name_taken() -> Exception:
    return conflict(message="This project already has a label with this name")


async def _ensure_name_free(
    db: AsyncSession, project_id: uuid.UUID, name: str, *, except_id: uuid.UUID | None = None
) -> None:
    """Label names are unique per project, ignoring case (409 ``conflict``)."""
    statement = select(Label.id).where(
        Label.project_id == project_id, func.lower(Label.name) == name.lower()
    )
    if except_id is not None:
        statement = statement.where(Label.id != except_id)
    if await db.scalar(statement.limit(1)) is not None:
        raise _name_taken()


async def _flush(db: AsyncSession) -> None:
    try:
        await db.flush()
    except IntegrityError as exc:  # two requests raced past the check above
        raise _name_taken() from exc


async def _labelled_task_ids(db: AsyncSession, label_id: uuid.UUID) -> list[uuid.UUID]:
    found = await db.scalars(
        select(TaskLabel.task_id).where(TaskLabel.label_id == label_id).limit(MAX_PUSHED_TASKS + 1)
    )
    return list(found)


async def _announce(db: AsyncSession, project_id: uuid.UUID, task_ids: list[uuid.UUID]) -> None:
    """Tell open clients that the label set changed, and refresh the cards that show the label."""
    audience = await access.project_member_ids(db, project_id)
    await events.emit_to_project(db, project_id, "project.updated", {}, audience=audience)
    if len(task_ids) > MAX_PUSHED_TASKS:
        return
    for task in await tasks.reload_tasks(db, task_ids):
        await events.emit_to_project(
            db,
            project_id,
            "task.updated",
            {"task": TaskOut.model_validate(task)},
            audience=audience,
        )


async def create_label(
    db: AsyncSession, project_access: ProjectAccess, name: str, color: str
) -> Label:
    project = project_access.project
    await _ensure_name_free(db, project.id, name)
    label = Label(id=uuid.uuid4(), project_id=project.id, name=name, color=color.lower())
    db.add(label)
    await _flush(db)
    activity.log(
        db,
        "label.created",
        f"Label '{label.name}' created in project '{project.name}'",
        user=project_access.user,
        entity_type="label",
        entity_id=label.id,
    )
    await _announce(db, project.id, [])
    return label


async def update_label(
    db: AsyncSession, project_access: ProjectAccess, label: Label, payload: LabelUpdateIn
) -> Label:
    fields = payload.model_dump(exclude_unset=True)
    for name, value in fields.items():
        if value is None:
            raise invalid_field(name, "required")
    if "color" in fields:
        fields["color"] = fields["color"].lower()
    changes = {name: value for name, value in fields.items() if getattr(label, name) != value}
    if not changes:
        return label
    old_name = label.name
    if "name" in changes:
        await _ensure_name_free(db, label.project_id, changes["name"], except_id=label.id)
    for name, value in changes.items():
        setattr(label, name, value)
    await _flush(db)
    activity.log(
        db,
        "label.updated",
        f"Label '{old_name}' updated: {', '.join(changes)}",
        user=project_access.user,
        entity_type="label",
        entity_id=label.id,
    )
    await _announce(db, label.project_id, await _labelled_task_ids(db, label.id))
    return label


async def delete_label(db: AsyncSession, project_access: ProjectAccess, label: Label) -> None:
    task_ids = await _labelled_task_ids(db, label.id)
    await db.delete(label)
    await db.flush()
    activity.log(
        db,
        "label.deleted",
        f"Label '{label.name}' deleted from project '{project_access.project.name}'",
        user=project_access.user,
        entity_type="label",
        entity_id=label.id,
    )
    await _announce(db, label.project_id, task_ids)

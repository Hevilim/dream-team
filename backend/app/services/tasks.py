"""Task operations with their side effects: notifications, audit records and live events."""

import uuid
from datetime import date
from decimal import Decimal

from sqlalchemy import case, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import forbidden, invalid_field
from app.models import Label, Subtask, Task, TaskEvent, User
from app.models.base import utcnow
from app.models.enums import TaskStatus
from app.realtime import events
from app.schemas.tasks import TaskCreateIn, TaskOut, TaskUpdateIn
from app.services import access, achievements, activity, feed, messages
from app.services.access import ProjectAccess
from app.services.notifications import notify, task_data

STATUS_ORDER = case(
    (Task.status == TaskStatus.NOT_DONE.value, 0),
    (Task.status == TaskStatus.IN_PROGRESS.value, 1),
    else_=2,
)


def record_event(
    db: AsyncSession,
    task_id: uuid.UUID,
    actor: User | None,
    event_type: str,
    data: dict | None = None,
) -> None:
    """Append an entry to a task's history (``GET /tasks/{id}/events``)."""
    db.add(
        TaskEvent(
            id=uuid.uuid4(),
            task_id=task_id,
            actor_id=actor.id if actor else None,
            type=event_type,
            data=events.to_json(data or {}),
            created_at=utcnow(),
        )
    )


def _history_value(value):
    """JSON form of a field value stored in a history entry."""
    if isinstance(value, Decimal):
        return float(value)
    return value.isoformat() if hasattr(value, "isoformat") else value


def _hours(value: float | None) -> Decimal | None:
    """An estimate as stored: one decimal place."""
    return None if value is None else Decimal(str(round(value, 1)))


def _ensure_dates_in_order(start_date: date | None, deadline: date | None) -> None:
    if start_date is not None and deadline is not None and deadline < start_date:
        raise invalid_field(
            "deadline", "deadline_before_start", "Deadline cannot be before the start date"
        )


async def _project_labels(
    db: AsyncSession, project_id: uuid.UUID, label_ids: set[uuid.UUID]
) -> dict[uuid.UUID, Label]:
    """The requested labels of a project (422 ``invalid_value`` if one is not in the project)."""
    if not label_ids:
        return {}
    found = await db.scalars(
        select(Label).where(Label.project_id == project_id, Label.id.in_(label_ids))
    )
    labels = {label.id: label for label in found}
    if len(labels) != len(label_ids):
        raise invalid_field("label_ids", "invalid_value", "A label does not belong to the project")
    return labels


async def reload_tasks(db: AsyncSession, task_ids: list[uuid.UUID]) -> list[Task]:
    """Fetch tasks with fresh relationships (assignee, author, project), keeping the given order."""
    if not task_ids:
        return []
    rows = await db.scalars(
        select(Task).where(Task.id.in_(task_ids)).execution_options(populate_existing=True)
    )
    by_id = {task.id: task for task in rows}
    return [by_id[task_id] for task_id in task_ids]


async def _column_end(db: AsyncSession, project_id: uuid.UUID, status: str) -> int:
    """The position just after the last card of a board column."""
    last = await db.scalar(
        select(func.max(Task.position)).where(Task.project_id == project_id, Task.status == status)
    )
    return 0 if last is None else last + 1


async def _ensure_assignable(
    db: AsyncSession, project_id: uuid.UUID, assignee_ids: set[uuid.UUID]
) -> None:
    """Assignees must be project members (422 ``invalid_value`` otherwise)."""
    if assignee_ids and not assignee_ids <= await access.project_member_ids(db, project_id):
        raise invalid_field("assignee_id", "invalid_value", "The assignee is not a project member")


async def create_tasks(
    db: AsyncSession, project_access: ProjectAccess, payloads: list[TaskCreateIn]
) -> list[Task]:
    """Create one or many tasks atomically: either all of them exist afterwards or none."""
    project, actor = project_access.project, project_access.user
    await _ensure_assignable(db, project.id, {p.assignee_id for p in payloads if p.assignee_id})
    labels = await _project_labels(
        db, project.id, {label_id for p in payloads for label_id in p.label_ids}
    )
    for payload in payloads:
        _ensure_dates_in_order(payload.start_date, payload.deadline)

    next_position: dict[str, int] = {}
    now = utcnow()
    tasks = []
    for payload in payloads:
        if payload.status not in next_position:
            next_position[payload.status] = await _column_end(db, project.id, payload.status)
        task = Task(
            id=uuid.uuid4(),
            project_id=project.id,
            title=payload.title,
            description=payload.description,
            status=payload.status,
            priority=payload.priority,
            deadline=payload.deadline,
            start_date=payload.start_date,
            estimate_hours=_hours(payload.estimate_hours),
            labels=[labels[label_id] for label_id in dict.fromkeys(payload.label_ids)],
            assignee_id=payload.assignee_id,
            created_by_id=actor.id,
            position=next_position[payload.status],
            completed_at=now if payload.status == TaskStatus.DONE else None,
        )
        next_position[payload.status] += 1
        db.add(task)
        tasks.append(task)
    await db.flush()
    for task, payload in zip(tasks, payloads, strict=True):
        db.add_all(
            Subtask(id=uuid.uuid4(), task_id=task.id, title=title, position=position)
            for position, title in enumerate(payload.subtasks)
        )
    await db.flush()
    tasks = await reload_tasks(db, [task.id for task in tasks])

    audience = await access.project_member_ids(db, project.id)
    for task in tasks:
        notify(db, [task.assignee_id], "task_assigned", task_data(task, project), actor=actor)
        record_event(db, task.id, actor, "created")
        feed.add(
            db, project.id, actor, "task_created", {"task_id": task.id, "task_title": task.title}
        )
        activity.log(
            db,
            "task.created",
            f"Task '{task.title}' created in project '{project.name}'",
            user=actor,
            entity_type="task",
            entity_id=task.id,
        )
        await events.emit_to_project(
            db,
            project.id,
            "task.created",
            {"task": TaskOut.model_validate(task)},
            audience=audience,
        )
    return tasks


def _set_status(task: Task, status: str) -> None:
    task.status = status
    task.completed_at = utcnow() if status == TaskStatus.DONE else None


async def _after_change(
    db: AsyncSession,
    project_access: ProjectAccess,
    task: Task,
    *,
    changes: list[str],
    previous_assignee_id: uuid.UUID | None,
    old_status: str,
    before: dict | None = None,
) -> Task:
    """Reload the task, then send the notifications, audit records and live event for an edit.

    ``before`` holds the previous values of the changed fields (for the task history).
    """
    project, actor = project_access.project, project_access.user
    await db.flush()
    (task,) = await reload_tasks(db, [task.id])
    data = task_data(task, project)
    status_changed = "status" in changes
    reassigned = "assignee_id" in changes
    await _record_history(
        db,
        project_access,
        task,
        changes,
        {"status": old_status, "assignee_id": previous_assignee_id, **(before or {})},
    )

    if reassigned:
        notify(db, [task.assignee_id], "task_assigned", data, actor=actor)
        notify(
            db,
            [previous_assignee_id],
            "task_updated",
            {**data, "changes": ["assignee_id"]},
            actor=actor,
        )
    # Relabelling a task is not worth a notification.
    other_changes = [field for field in changes if field not in ("assignee_id", "label_ids")]
    if other_changes and not reassigned:
        notify(
            db, [task.assignee_id], "task_updated", {**data, "changes": other_changes}, actor=actor
        )
    if status_changed:
        managers = await access.project_manager_ids(db, project.id)
        notify(db, managers, "task_status_changed", {**data, "status": task.status}, actor=actor)
        activity.log(
            db,
            "task.status_changed",
            f"Task '{task.title}' moved from {old_status} to {task.status}",
            user=actor,
            entity_type="task",
            entity_id=task.id,
        )
    edited = [field for field in changes if field != "status"]
    if edited:
        activity.log(
            db,
            "task.updated",
            f"Task '{task.title}' updated: {', '.join(edited)}",
            user=actor,
            entity_type="task",
            entity_id=task.id,
        )
    await events.emit_to_project(
        db, project.id, "task.updated", {"task": TaskOut.model_validate(task)}
    )
    return task


_HISTORY_EVENTS = {
    "priority": "priority_changed",
    "deadline": "deadline_changed",
    "start_date": "start_date_changed",
    "estimate_hours": "estimate_changed",
}


async def _record_history(
    db: AsyncSession, project_access: ProjectAccess, task: Task, changes: list[str], before: dict
) -> None:
    """Task history, project feed and chat line for an edit of ``changes``."""
    project, actor = project_access.project, project_access.user
    brief = {"task_id": task.id, "task_title": task.title}
    for name in changes:
        if name == "status":
            record_event(
                db, task.id, actor, "status_changed", {"from": before["status"], "to": task.status}
            )
            if task.status == TaskStatus.DONE:
                feed.add(db, project.id, actor, "task_done", brief)
                await messages.post_system_message(
                    db, project.id, "task_done", user=feed.public_user(actor), **brief
                )
                await achievements.on_task_done(db, task.assignee_id)
        elif name == "assignee_id":
            previous = await db.get(User, before["assignee_id"]) if before["assignee_id"] else None
            record_event(
                db,
                task.id,
                actor,
                "assigned",
                {"from": feed.public_user(previous), "to": feed.public_user(task.assignee)},
            )
            feed.add(
                db,
                project.id,
                actor,
                "task_assigned",
                {**brief, "assignee": feed.public_user(task.assignee)},
            )
        elif name in ("title", "description"):
            record_event(db, task.id, actor, f"{name}_changed")
        elif name in _HISTORY_EVENTS:
            record_event(
                db,
                task.id,
                actor,
                _HISTORY_EVENTS[name],
                {
                    "from": _history_value(before.get(name)),
                    "to": _history_value(getattr(task, name)),
                },
            )


async def _ensure_can_change_status(project_access: ProjectAccess, task: Task) -> None:
    if not project_access.is_manager and task.assignee_id != project_access.user.id:
        await activity.deny(
            project_access.user,
            f"Tried to change task '{task.title}' assigned to someone else",
            "task",
            task.id,
        )
        raise forbidden("Only the assignee or a project manager can change this task")


async def update_task(
    db: AsyncSession, project_access: ProjectAccess, task: Task, payload: TaskUpdateIn
) -> Task:
    """Partial update. A non-manager assignee may change nothing but the status."""
    fields = payload.model_dump(exclude_unset=True)
    await _ensure_can_change_status(project_access, task)
    if not project_access.is_manager and set(fields) - {"status"}:
        await activity.deny(
            project_access.user,
            f"Assignee tried to edit details of task '{task.title}'",
            "task",
            task.id,
        )
        raise forbidden("Only a project manager can edit task details")
    labels_sent = "label_ids" in fields
    label_ids = set(fields.pop("label_ids", None) or [])  # ``null`` clears the labels
    if "estimate_hours" in fields:
        fields["estimate_hours"] = _hours(fields["estimate_hours"])
    for required in ("title", "description", "priority", "status"):
        if required in fields and fields[required] is None:
            raise invalid_field(required, "required")

    previous_assignee_id, old_status = task.assignee_id, task.status
    changes = [name for name, value in fields.items() if getattr(task, name) != value]
    current_labels = {label.id: label for label in task.labels}
    relabelled = labels_sent and label_ids != set(current_labels)
    if not changes and not relabelled:
        return task
    before = {name: getattr(task, name) for name in changes}
    if "assignee_id" in changes and fields["assignee_id"] is not None:
        await _ensure_assignable(db, task.project_id, {fields["assignee_id"]})
    if "start_date" in changes or "deadline" in changes:
        _ensure_dates_in_order(
            fields.get("start_date", task.start_date), fields.get("deadline", task.deadline)
        )
    if relabelled:
        labels = await _project_labels(db, task.project_id, label_ids)
        actor = project_access.user
        for label_id, label in current_labels.items():
            if label_id not in labels:
                record_event(db, task.id, actor, "label_removed", {"label": label.name})
        for label_id, label in labels.items():
            if label_id not in current_labels:
                record_event(db, task.id, actor, "label_added", {"label": label.name})
        task.labels = list(labels.values())

    for name in changes:
        if name == "status":
            task.position = await _column_end(db, task.project_id, fields["status"])
            _set_status(task, fields["status"])
        else:
            setattr(task, name, fields[name])
    if "deadline" in changes:
        # A new deadline deserves fresh reminders.
        task.deadline_soon_notified_at = None
        task.overdue_notified_at = None
    if relabelled:
        changes.append("label_ids")

    return await _after_change(
        db,
        project_access,
        task,
        changes=changes,
        previous_assignee_id=previous_assignee_id,
        old_status=old_status,
        before=before,
    )


async def move_task(
    db: AsyncSession, project_access: ProjectAccess, task: Task, status: str, index: int
) -> Task:
    """Drop a card at ``index`` of a board column and renumber that column."""
    await _ensure_can_change_status(project_access, task)
    old_status = task.status

    column = list(
        await db.scalars(
            select(Task)
            .where(Task.project_id == task.project_id, Task.status == status, Task.id != task.id)
            .order_by(Task.position, Task.created_at)
            .with_for_update(of=Task)
        )
    )
    column.insert(min(index, len(column)), task)
    shifted = []
    for position, card in enumerate(column):
        if card.position != position:
            card.position = position
            if card is not task:
                shifted.append(card)

    changes = []
    if status != old_status:
        _set_status(task, status)
        changes.append("status")
    task = await _after_change(
        db,
        project_access,
        task,
        changes=changes,
        previous_assignee_id=task.assignee_id,
        old_status=old_status,
    )
    # Neighbours whose index changed are pushed too, so every open board stays in order.
    audience = await access.project_member_ids(db, task.project_id)
    for card in shifted:
        await events.emit_to_project(
            db,
            task.project_id,
            "task.updated",
            {"task": TaskOut.model_validate(card)},
            audience=audience,
        )
    return task


async def ensure_can_edit_checklist(project_access: ProjectAccess, task: Task) -> None:
    """Subtasks may be changed by project managers and by the task's assignee."""
    if not project_access.is_manager and task.assignee_id != project_access.user.id:
        await activity.deny(
            project_access.user,
            f"Tried to change the checklist of task '{task.title}' assigned to someone else",
            "task",
            task.id,
        )
        raise forbidden("Only the assignee or a project manager can change the checklist")


async def emit_task_updated(db: AsyncSession, task: Task) -> Task:
    """Re-read a task (counters, labels) and push ``task.updated`` to the project."""
    await db.flush()
    (task,) = await reload_tasks(db, [task.id])
    await events.emit_to_project(
        db, task.project_id, "task.updated", {"task": TaskOut.model_validate(task)}
    )
    return task


async def add_subtasks(
    db: AsyncSession, project_access: ProjectAccess, task: Task, titles: list[str]
) -> list[Subtask]:
    """Append checklist items to a task (history entries + one ``task.updated`` event)."""
    await ensure_can_edit_checklist(project_access, task)
    last = await db.scalar(select(func.max(Subtask.position)).where(Subtask.task_id == task.id))
    position = 0 if last is None else last + 1
    created = []
    for title in titles:
        subtask = Subtask(id=uuid.uuid4(), task_id=task.id, title=title, position=position)
        position += 1
        db.add(subtask)
        created.append(subtask)
        record_event(db, task.id, project_access.user, "subtask_added", {"title": title})
    await emit_task_updated(db, task)
    return created


async def delete_task(db: AsyncSession, project_access: ProjectAccess, task: Task) -> None:
    project, actor = project_access.project, project_access.user
    await db.delete(task)
    feed.add(db, project.id, actor, "task_deleted", {"task_title": task.title})
    activity.log(
        db,
        "task.deleted",
        f"Task '{task.title}' deleted from project '{project.name}'",
        user=actor,
        entity_type="task",
        entity_id=task.id,
    )
    await events.emit_to_project(db, project.id, "task.deleted", {"task_id": task.id})

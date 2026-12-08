"""Task comments with mentions: notifications, history, feed and live events."""

import uuid
from collections.abc import Sequence

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import forbidden, invalid_field
from app.models import Task, TaskComment, User
from app.models.base import utcnow
from app.realtime import events
from app.schemas.task_extras import CommentOut
from app.services import access, activity, feed, tasks
from app.services.access import ProjectAccess
from app.services.messages import excerpt
from app.services.notifications import notify, task_data


async def list_comments(db: AsyncSession, task_id: uuid.UUID) -> list[TaskComment]:
    """Oldest first; authors come joined and mentions in one extra query."""
    found = await db.scalars(
        select(TaskComment)
        .where(TaskComment.task_id == task_id)
        .order_by(TaskComment.created_at, TaskComment.id)
    )
    return list(found)


async def _emit(db: AsyncSession, task: Task, event_type: str, data: dict) -> None:
    await events.emit_to_project(db, task.project_id, event_type, {"task_id": task.id, **data})


async def create_comment(
    db: AsyncSession,
    project_access: ProjectAccess,
    task: Task,
    body: str,
    mention_ids: Sequence[uuid.UUID] = (),
) -> TaskComment:
    """Store a comment written by the caller and tell everyone who follows the task."""
    project, actor = project_access.project, project_access.user
    members = await access.project_member_ids(db, project.id)
    mentioned_ids = set(mention_ids)
    if not mentioned_ids <= members:
        raise invalid_field("mention_ids", "invalid_value", "You can only mention project members")
    mentioned = (
        list(await db.scalars(select(User).where(User.id.in_(mentioned_ids))))
        if mentioned_ids
        else []
    )
    earlier_authors = set(
        await db.scalars(
            select(TaskComment.author_id).where(TaskComment.task_id == task.id).distinct()
        )
    )

    comment = TaskComment(
        id=uuid.uuid4(),
        task_id=task.id,
        author_id=actor.id,
        body=body,
        created_at=utcnow(),
        mentions=mentioned,
    )
    db.add(comment)
    await db.flush()
    await db.refresh(comment, ["author"])

    data = {**task_data(task, project), "excerpt": excerpt(body)}
    notify(db, mentioned_ids, "mention", {"where": "task_comment", **data}, actor=actor)
    # People who lost access to the project must not receive an excerpt of its content.
    followers = ({task.assignee_id, task.created_by_id} | earlier_authors) & members
    notify(db, followers - mentioned_ids, "task_comment", data, actor=actor)

    tasks.record_event(db, task.id, actor, "comment_added", {"comment_id": comment.id})
    feed.add(db, project.id, actor, "comment_added", {"task_id": task.id, "task_title": task.title})
    activity.log(
        db,
        "task.comment_added",
        f"Comment added to task '{task.title}'",
        user=actor,
        entity_type="task",
        entity_id=task.id,
    )
    await _emit(db, task, "comment.created", {"comment": CommentOut.model_validate(comment)})
    await tasks.emit_task_updated(db, task)
    return comment


async def edit_comment(
    db: AsyncSession, project_access: ProjectAccess, task: Task, comment: TaskComment, body: str
) -> TaskComment:
    """Only the author may reword a comment."""
    actor = project_access.user
    if comment.author_id != actor.id:
        await activity.deny(
            actor, f"Tried to edit someone else's comment on task '{task.title}'", "task", task.id
        )
        raise forbidden("Only the author can edit this comment")
    if body != comment.body:
        comment.body = body
        comment.edited_at = utcnow()
        await db.flush()
        await _emit(db, task, "comment.updated", {"comment": CommentOut.model_validate(comment)})
    return comment


async def delete_comment(
    db: AsyncSession, project_access: ProjectAccess, task: Task, comment: TaskComment
) -> None:
    """The author and project managers may delete a comment."""
    actor = project_access.user
    if comment.author_id != actor.id and not project_access.is_manager:
        await activity.deny(
            actor, f"Tried to delete someone else's comment on task '{task.title}'", "task", task.id
        )
        raise forbidden("Only the author or a project manager can delete this comment")
    await db.delete(comment)
    await _emit(db, task, "comment.deleted", {"comment_id": comment.id})
    await tasks.emit_task_updated(db, task)

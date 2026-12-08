"""In-app notifications (FR-24). The backend stores type + data; the UI renders the text."""

import uuid
from collections.abc import Iterable

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Notification, Project, Task, User
from app.models.base import utcnow
from app.realtime import events
from app.schemas.content import NotificationOut
from app.schemas.users import UserPublic


def public_user(user: User) -> dict:
    return UserPublic.model_validate(user).model_dump(mode="json")


def task_data(task: Task, project: Project) -> dict:
    return {
        "task_id": str(task.id),
        "task_title": task.title,
        "project_id": str(project.id),
        "project_name": project.name,
    }


def notify(
    db: AsyncSession,
    recipient_ids: Iterable[uuid.UUID | None],
    notification_type: str,
    data: dict,
    *,
    actor: User | None = None,
) -> None:
    """Create a notification per recipient and queue the ``notification.new`` push.

    The actor of an action is never notified about it; ``None`` recipients are skipped.
    """
    if actor is not None:
        data = {**data, "actor": public_user(actor)}
    recipients = {uid for uid in recipient_ids if uid is not None}
    if actor is not None:
        recipients.discard(actor.id)
    for user_id in recipients:
        notification = Notification(
            id=uuid.uuid4(),
            user_id=user_id,
            type=notification_type,
            data=data,
            created_at=utcnow(),
        )
        db.add(notification)
        events.emit_to_users(
            db,
            [user_id],
            "notification.new",
            {"notification": NotificationOut.model_validate(notification)},
        )

"""In-app notifications (FR-24). The backend stores type + data; the UI renders the text.

:func:`notify` only queues: the rows are created when the transaction commits
(:func:`flush_pending`, called by the outbox), where each recipient's notification preferences
are applied in one query. Every delivered notification is also handed to the web-push sender.
"""

import uuid
from collections.abc import Iterable

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Notification, Project, Task, User
from app.models.base import utcnow
from app.realtime import events
from app.schemas.content import NotificationOut
from app.schemas.users import UserPublic
from app.services.outbox import Outbox, PendingNotification, get_outbox
from app.services.push import PushItem

# v1 types followed by the ones added in v2 (the keys of the notification preferences).
NOTIFICATION_TYPES = (
    "task_assigned",
    "task_updated",
    "task_status_changed",
    "deadline_soon",
    "task_overdue",
    "team_invitation",
    "invitation_accepted",
    "invitation_rejected",
    "project_added",
    "team_removed",
    "task_comment",
    "mention",
    "meeting_scheduled",
    "achievement_unlocked",
    "poll_created",
)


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
    """Queue a notification per recipient (created and pushed when the transaction commits).

    The actor of an action is never notified about it; ``None`` recipients are skipped.
    """
    if actor is not None:
        data = {**data, "actor": public_user(actor)}
    recipients = {uid for uid in recipient_ids if uid is not None}
    if actor is not None:
        recipients.discard(actor.id)
    if recipients:
        get_outbox(db).notifications.append(
            PendingNotification(frozenset(recipients), notification_type, events.to_json(data))
        )


def channel_enabled(prefs: dict | None, notification_type: str, channel: str) -> bool:
    """A channel (``in_app`` / ``push``) is on unless the user switched it off for this type."""
    entry = (prefs or {}).get(notification_type)
    return not isinstance(entry, dict) or entry.get(channel, True) is not False


async def flush_pending(db: AsyncSession, outbox: Outbox) -> None:
    """Turn the queued notifications into rows, live events and web pushes."""
    pending, outbox.notifications = outbox.notifications, []
    if not pending:
        return
    recipient_ids = set().union(*(item.user_ids for item in pending))
    prefs = dict(
        (
            await db.execute(
                select(User.id, User.notification_prefs).where(User.id.in_(recipient_ids))
            )
        ).all()
    )
    for item in pending:
        for user_id in item.user_ids:
            if user_id not in prefs:  # the account is gone
                continue
            if channel_enabled(prefs[user_id], item.type, "in_app"):
                notification = Notification(
                    id=uuid.uuid4(),
                    user_id=user_id,
                    type=item.type,
                    data=item.data,
                    created_at=utcnow(),
                )
                db.add(notification)
                events.emit_to_users(
                    db,
                    [user_id],
                    "notification.new",
                    {"notification": NotificationOut.model_validate(notification)},
                )
            if channel_enabled(prefs[user_id], item.type, "push"):
                outbox.pushes.append(PushItem(user_id, item.type, item.data))

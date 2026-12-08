"""In-app notifications of the current user."""

import uuid

from fastapi import APIRouter, Query, Response, status
from sqlalchemy import func, select, update

from app.api.deps import DB, CurrentUser
from app.api.responses import AUTHENTICATED, NOT_FOUND
from app.core.errors import not_found
from app.models import Notification
from app.models.base import utcnow
from app.schemas.content import NotificationOut, UnreadCount

router = APIRouter(prefix="/notifications", tags=["Notifications"])


@router.get(
    "",
    response_model=list[NotificationOut],
    summary="List my notifications, newest first",
    responses=AUTHENTICATED,
)
async def list_notifications(
    user: CurrentUser,
    db: DB,
    unread_only: bool = False,
    limit: int = Query(30, ge=1, le=100),
) -> list[Notification]:
    statement = select(Notification).where(Notification.user_id == user.id)
    if unread_only:
        statement = statement.where(Notification.read_at.is_(None))
    found = await db.scalars(statement.order_by(Notification.created_at.desc()).limit(limit))
    return list(found)


@router.get(
    "/unread-count",
    response_model=UnreadCount,
    summary="Number of unread notifications",
    responses=AUTHENTICATED,
)
async def unread_count(user: CurrentUser, db: DB) -> UnreadCount:
    count = await db.scalar(
        select(func.count())
        .select_from(Notification)
        .where(Notification.user_id == user.id, Notification.read_at.is_(None))
    )
    return UnreadCount(count=count or 0)


@router.post(
    "/read-all",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Mark all my notifications as read",
    responses=AUTHENTICATED,
)
async def mark_all_read(user: CurrentUser, db: DB) -> Response:
    await db.execute(
        update(Notification)
        .where(Notification.user_id == user.id, Notification.read_at.is_(None))
        .values(read_at=utcnow())
    )
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/{notification_id}/read",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Mark one notification as read",
    responses={**AUTHENTICATED, **NOT_FOUND},
)
async def mark_read(notification_id: uuid.UUID, user: CurrentUser, db: DB) -> Response:
    notification = await db.get(Notification, notification_id)
    if notification is None or notification.user_id != user.id:
        raise not_found("Notification not found")
    if notification.read_at is None:
        notification.read_at = utcnow()
        await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)

"""System announcements (v2, E4). Administrators manage them in ``admin.py``."""

from datetime import datetime

from fastapi import APIRouter
from sqlalchemy import or_, select

from app.api.deps import DB, CurrentUser
from app.api.responses import UNAUTHORIZED
from app.models import Announcement
from app.models.base import utcnow
from app.schemas.platform import AnnouncementOut

router = APIRouter(prefix="/announcements", tags=["Announcements"])

MAX_ACTIVE = 20


def is_active(announcement: Announcement, now: datetime) -> bool:
    """Inside its window; a missing bound leaves that side open."""
    return (announcement.starts_at is None or announcement.starts_at <= now) and (
        announcement.ends_at is None or announcement.ends_at > now
    )


@router.get(
    "/active",
    response_model=list[AnnouncementOut],
    summary="Announcements to show right now",
    description="Newest first. An announcement is active from `starts_at` until `ends_at`; "
    "a missing bound leaves that side open.",
    responses=UNAUTHORIZED,
)
async def list_active(_: CurrentUser, db: DB) -> list[Announcement]:
    now = utcnow()
    found = await db.scalars(
        select(Announcement)
        .where(
            or_(Announcement.starts_at.is_(None), Announcement.starts_at <= now),
            or_(Announcement.ends_at.is_(None), Announcement.ends_at > now),
        )
        .order_by(Announcement.created_at.desc(), Announcement.id)
        .limit(MAX_ACTIVE)
    )
    return list(found)

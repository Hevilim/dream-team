"""Platform schemas (v2, E): web push, notification preferences, achievements, announcements."""

import uuid
from datetime import UTC, datetime
from typing import Annotated, Literal

from pydantic import AfterValidator, Field, StringConstraints

from app.models.enums import AnnouncementLevel
from app.schemas.common import ApiModel, RequestModel
from app.schemas.projects import DayCount

# --- Web push -----------------------------------------------------------------------------------

Endpoint = Annotated[str, StringConstraints(min_length=1, max_length=2000)]
# Browser keys are base64url (some browsers add padding or use the standard alphabet).
PushKey = Annotated[
    str, StringConstraints(min_length=1, max_length=255, pattern=r"^[A-Za-z0-9_\-+/]+=*$")
]


class PushPublicKey(ApiModel):
    key: str = Field(description="VAPID application server key (base64url)")


class PushKeys(RequestModel):
    p256dh: PushKey
    auth: PushKey


class PushSubscriptionIn(RequestModel):
    endpoint: Endpoint
    keys: PushKeys


class PushUnsubscribeIn(RequestModel):
    endpoint: Endpoint


class PushSubscriptionOut(ApiModel):
    id: uuid.UUID
    endpoint: str
    created_at: datetime


# --- Notification preferences -------------------------------------------------------------------


class NotificationChannels(ApiModel):
    in_app: bool = True
    push: bool = True


class NotificationChannelsIn(RequestModel):
    """Channels left out keep their current setting."""

    in_app: bool | None = None
    push: bool | None = None


# --- Achievements and statistics ----------------------------------------------------------------


class AchievementOut(ApiModel):
    key: str
    unlocked_at: datetime | None
    progress: int
    goal: int


class UserStatsOut(ApiModel):
    done_total: int
    done_this_week: int = Field(description="Since Monday 00:00 UTC")
    streak_days: int
    on_time_rate: int = Field(description="0..100, among completed tasks that have a deadline")
    by_day: list[DayCount] = Field(description="Last 84 days, oldest first")


# --- Announcements ------------------------------------------------------------------------------


def _as_utc(value: datetime | None) -> datetime | None:
    """A timestamp without an offset is taken as UTC."""
    if value is not None and value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value


Moment = Annotated[datetime | None, AfterValidator(_as_utc)]


class AnnouncementIn(RequestModel):
    title: Annotated[str, StringConstraints(min_length=1, max_length=200)]
    body: Annotated[str, StringConstraints(max_length=2000)] = ""
    level: Literal[AnnouncementLevel.INFO, AnnouncementLevel.WARNING] = AnnouncementLevel.INFO
    starts_at: Moment = None
    ends_at: Moment = None


class AnnouncementOut(ApiModel):
    id: uuid.UUID
    title: str
    body: str
    level: Literal["info", "warning"]
    starts_at: datetime | None
    ends_at: datetime | None
    created_at: datetime

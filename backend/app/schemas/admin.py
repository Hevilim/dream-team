"""Administration schemas."""

import uuid
from datetime import datetime
from typing import Literal

from pydantic import Field

from app.models.enums import Role
from app.schemas.common import (
    ApiModel,
    Email,
    OptionalText,
    Password,
    RequestModel,
    RoleLiteral,
    Username,
)
from app.schemas.projects import DayCount
from app.schemas.users import UserPublic


class AdminUserCreateIn(RequestModel):
    email: Email
    username: Username
    password: Password
    full_name: OptionalText = Field(default=None, max_length=120)
    role: RoleLiteral = Role.MEMBER


class AdminUserUpdateIn(RequestModel):
    email: Email | None = None
    username: Username | None = None
    full_name: OptionalText = Field(default=None, max_length=120)
    role: RoleLiteral | None = None
    is_active: bool | None = None


class TemporaryPassword(ApiModel):
    temporary_password: str


class PasswordResetRequestOut(ApiModel):
    id: uuid.UUID
    user: UserPublic
    email: str
    created_at: datetime
    expires_at: datetime
    reset_url: str


class ActivityLogOut(ApiModel):
    id: uuid.UUID
    timestamp: datetime
    user_id: uuid.UUID | None
    username: str | None
    action: str
    description: str
    entity_type: str | None
    entity_id: str | None
    result: Literal["success", "failure"]
    ip: str | None


class RoleCounts(ApiModel):
    member: int = 0
    manager: int = 0
    admin: int = 0


class UserStats(ApiModel):
    total: int
    active: int
    new_7d: int
    by_role: RoleCounts


class ProjectStats(ApiModel):
    total: int
    active: int
    archived: int


class CountStat(ApiModel):
    total: int


class TaskStats(ApiModel):
    total: int
    done: int
    in_progress: int
    not_done: int


class FileStats(ApiModel):
    total: int
    bytes: int


class ActivityStats(ApiModel):
    events_24h: int
    failed_logins_24h: int
    by_day: list[DayCount]


class AiStats(ApiModel):
    requests_today: int
    cost_today_usd: float
    cost_total_usd: float


class AdminStats(ApiModel):
    users: UserStats
    projects: ProjectStats
    teams: CountStat
    tasks: TaskStats
    messages: CountStat
    files: FileStats
    activity: ActivityStats
    signups_by_day: list[DayCount]
    ai: AiStats

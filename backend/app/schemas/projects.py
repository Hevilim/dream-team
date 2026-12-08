"""Project, membership and dashboard schemas."""

import uuid
from datetime import date, datetime
from typing import Annotated, Literal

from pydantic import Field, StringConstraints, ValidationInfo, field_validator
from pydantic_core import PydanticCustomError

from app.models.enums import MemberRole
from app.schemas.common import ApiModel, MemberRoleLiteral, RequestModel
from app.schemas.tasks import TaskOut
from app.schemas.teams import TeamRef
from app.schemas.users import UserPublic

ProjectName = Annotated[str, StringConstraints(min_length=2, max_length=120)]
Color = Annotated[str, StringConstraints(pattern=r"^#[0-9a-fA-F]{6}$")]
ProjectStatusLiteral = Literal["active", "archived"]
HealthLiteral = Literal["on_track", "at_risk", "off_track"]


class ProjectIn(RequestModel):
    name: ProjectName
    description: str = Field(default="", max_length=5000)
    start_date: date
    deadline: date
    color: Color | None = None
    template_key: str | None = Field(default=None, max_length=40)

    @field_validator("deadline")
    @classmethod
    def _deadline_after_start(cls, deadline: date, info: ValidationInfo) -> date:
        start = info.data.get("start_date")
        if start is not None and deadline < start:
            raise PydanticCustomError(
                "deadline_before_start", "Deadline cannot be before the start date"
            )
        return deadline


class ProjectUpdateIn(RequestModel):
    name: ProjectName | None = None
    description: str | None = Field(default=None, max_length=5000)
    start_date: date | None = None
    deadline: date | None = None
    color: Color | None = None
    status: ProjectStatusLiteral | None = None


class Progress(ApiModel):
    """Task counters. ``progress_percent = round(done / total * 100)``, and 0 without tasks."""

    total: int = 0
    done: int = 0
    in_progress: int = 0
    not_done: int = 0
    overdue: int = 0
    progress_percent: int = 0

    @classmethod
    def of(cls, total: int, done: int, in_progress: int, not_done: int, overdue: int) -> "Progress":
        percent = round(done / total * 100) if total else 0
        return cls(
            total=total,
            done=done,
            in_progress=in_progress,
            not_done=not_done,
            overdue=overdue,
            progress_percent=percent,
        )


class ProjectOut(ApiModel):
    id: uuid.UUID
    name: str
    description: str
    start_date: date
    deadline: date
    color: str
    status: ProjectStatusLiteral
    owner: UserPublic
    my_role: MemberRoleLiteral
    member_count: int
    progress: Progress
    created_at: datetime
    updated_at: datetime
    # v2 (both are relative to the caller)
    unread_messages: int = 0
    is_starred: bool = False
    template_key: str | None = None  # built-in template the project was created from


class ProjectMemberOut(ApiModel):
    user: UserPublic
    role: MemberRoleLiteral
    source: Literal["direct", "team"]
    team: TeamRef | None
    joined_at: datetime


class AddMemberIn(RequestModel):
    user_id: uuid.UUID
    role: MemberRoleLiteral = MemberRole.MEMBER


class AssignTeamIn(RequestModel):
    team_id: uuid.UUID


class MemberProgress(ApiModel):
    user: UserPublic
    role: MemberRoleLiteral
    progress: Progress


class PriorityCounts(ApiModel):
    low: int = 0
    medium: int = 0
    high: int = 0


class DayCount(ApiModel):
    date: date
    count: int


class DashboardOut(ApiModel):
    progress: Progress
    members: list[MemberProgress]
    unassigned: Progress
    by_priority: PriorityCounts = Field(description="Open tasks only")
    completed_by_day: list[DayCount] = Field(description="Last 14 days, zero-filled")
    upcoming: list[TaskOut] = Field(description="Open tasks with a deadline, soonest first, max 8")
    days_left: int = Field(description="Days until the project deadline; negative when past")
    expected_percent: int = Field(description="Share of the project timeline elapsed, 0..100")


class PortfolioProject(ProjectOut):
    overdue_tasks: int
    days_left: int
    expected_percent: int
    health: HealthLiteral


class PortfolioTotals(ApiModel):
    projects: int
    tasks: int
    done: int
    overdue: int
    members: int


class WorkloadItem(ApiModel):
    user: UserPublic
    open_tasks: int
    overdue: int


class PortfolioOut(ApiModel):
    projects: list[PortfolioProject]
    totals: PortfolioTotals
    overdue: list[TaskOut]
    workload: list[WorkloadItem]

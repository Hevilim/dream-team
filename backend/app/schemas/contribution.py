"""Contribution analytics, share links, the public share page and the calendar feed token."""

import uuid
from datetime import date, datetime
from typing import Literal

from pydantic import Field

from app.schemas.common import ApiModel, PriorityLiteral, RequestModel, TaskStatusLiteral
from app.schemas.projects import DayCount, Progress
from app.schemas.users import UserPublic

FairnessVerdict = Literal["balanced", "uneven", "very_uneven"]


class ContributionMember(ApiModel):
    user: UserPublic
    tasks_done: int = 0
    tasks_total: int = Field(default=0, description="Tasks assigned to the member")
    tasks_overdue: int = 0
    on_time_rate: int = Field(
        default=0,
        description="0..100: share of the member's done tasks with a deadline that were "
        "completed on or before it; 0 when there are none",
    )
    estimate_hours_done: float = 0
    comments: int = 0
    messages: int = 0
    files: int = 0
    share_percent: float = Field(default=0, description="Weighted share of the completed work")
    last_active_at: datetime | None = None


class TimelineUser(ApiModel):
    user_id: uuid.UUID
    done: int


class TimelineWeek(ApiModel):
    week_start: date = Field(description="Monday of the ISO week (UTC)")
    by_user: list[TimelineUser]


class Fairness(ApiModel):
    gini: float = Field(description="0..1, Gini coefficient of the members' `share_percent`")
    verdict: FairnessVerdict


class ContributionOut(ApiModel):
    members: list[ContributionMember]
    timeline: list[TimelineWeek] = Field(description="Last 8 weeks, oldest first, zero-filled")
    fairness: Fairness


class MemberNote(ApiModel):
    user_id: uuid.UUID
    note: str


class ContributionReportOut(ApiModel):
    generated_at: datetime
    summary: str
    per_member: list[MemberNote]
    suggestions: list[str]


class ShareLinkIn(RequestModel):
    include_contribution: bool
    expires_in_days: int | None = Field(default=None, ge=1, le=365)


class ShareLinkOut(ApiModel):
    token: str
    url: str
    include_contribution: bool
    expires_at: datetime | None
    created_at: datetime
    views: int


class PublicProject(ApiModel):
    name: str
    description: str
    start_date: date
    deadline: date
    color: str


class PublicMember(ApiModel):
    user: UserPublic
    progress: Progress


class PublicTask(ApiModel):
    title: str
    status: TaskStatusLiteral
    priority: PriorityLiteral
    deadline: date | None
    assignee: UserPublic | None


class PublicShareOut(ApiModel):
    """Everything a supervisor sees. Built field by field: nothing else can leak into it."""

    project: PublicProject
    progress: Progress
    members: list[PublicMember]
    tasks: list[PublicTask] = Field(description="Board order, at most 500")
    completed_by_day: list[DayCount] = Field(description="Last 14 days, zero-filled")
    contribution: ContributionOut | None = Field(
        default=None, description="Present only when the link was created with it"
    )
    generated_at: datetime


class CalendarTokenOut(ApiModel):
    url: str

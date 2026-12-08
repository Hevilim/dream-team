"""AI request and response schemas (contract §3, "AI")."""

import uuid
from datetime import date, datetime
from typing import Annotated, Literal

from pydantic import Field, StringConstraints

from app.schemas.common import ApiModel, PriorityLiteral, RequestModel
from app.schemas.projects import HealthLiteral


class AiUsageOut(ApiModel):
    used_today: int
    daily_limit: int
    enabled: bool


class PlanIn(RequestModel):
    brief: Annotated[str, StringConstraints(min_length=20, max_length=6000)]


class AiPlanTask(ApiModel):
    title: str
    description: str
    priority: PriorityLiteral
    deadline: date
    assignee_id: uuid.UUID | None
    estimate_hours: float


class AiPlan(ApiModel):
    summary: str
    tasks: list[AiPlanTask]


class ChatMessageIn(RequestModel):
    role: Literal["user", "assistant"]
    content: Annotated[str, StringConstraints(min_length=1, max_length=4000)]


class ChatIn(RequestModel):
    messages: list[ChatMessageIn] = Field(min_length=1, max_length=40)


class AiRisk(ApiModel):
    title: str
    reason: str
    severity: PriorityLiteral
    recommendation: str


class AiReportOut(ApiModel):
    id: uuid.UUID
    generated_at: datetime
    health: HealthLiteral
    summary: str
    risks: list[AiRisk]
    highlights: list[str]
    next_steps: list[str]


class SummarizeChatIn(RequestModel):
    limit: int = Field(default=80, ge=1, le=200, description="Summarise the last N messages")


class ChatSummary(ApiModel):
    summary: str
    action_items: list[str]
    decisions: list[str]


class TaskDraftIn(RequestModel):
    project_id: uuid.UUID
    title: Annotated[str, StringConstraints(min_length=1, max_length=200)]


class TaskDraft(ApiModel):
    description: str
    priority: PriorityLiteral
    checklist: list[str]

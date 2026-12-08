"""JSON shapes Claude must return (enforced by structured outputs, validated by Pydantic)."""

from datetime import date
from typing import Literal

from pydantic import BaseModel, Field

PriorityName = Literal["low", "medium", "high"]


class PlannedTask(BaseModel):
    title: str = Field(description="Short imperative title, at most 100 characters")
    description: str = Field(description="1-3 sentences: what to do and what 'done' means")
    priority: PriorityName
    deadline: date = Field(description="Due date, inside the project's start and deadline dates")
    assignee_id: str | None = Field(
        description="The id of one listed member, copied exactly, or null if nobody fits"
    )
    estimate_hours: float = Field(description="Realistic effort in hours")


class PlanOutput(BaseModel):
    summary: str = Field(description="2-4 sentences explaining the plan and how work is split")
    tasks: list[PlannedTask] = Field(description="Between 5 and 20 tasks in a sensible order")


class RiskOutput(BaseModel):
    title: str
    reason: str = Field(description="What in the project data points to this risk")
    severity: PriorityName
    recommendation: str = Field(description="One concrete action that reduces the risk")


class ReportOutput(BaseModel):
    summary: str = Field(description="3-5 sentences on where the project stands")
    risks: list[RiskOutput] = Field(description="0-5 risks, most severe first")
    highlights: list[str] = Field(description="1-4 things that went well")
    next_steps: list[str] = Field(description="3-5 concrete actions for the coming days")


class ChatSummaryOutput(BaseModel):
    summary: str = Field(description="A short paragraph summarising the discussion")
    action_items: list[str] = Field(description="Who should do what, as stated in the chat")
    decisions: list[str] = Field(description="Decisions the team has agreed on")


class TaskDraftOutput(BaseModel):
    description: str = Field(description="2-4 sentences describing the task and its outcome")
    priority: PriorityName
    checklist: list[str] = Field(description="3-6 short, concrete steps")

"""Task schemas."""

import uuid
from datetime import date, datetime
from typing import Annotated

from pydantic import Field, StringConstraints, field_serializer

from app.models.enums import Priority, TaskStatus
from app.schemas.common import ApiModel, PriorityLiteral, RequestModel, TaskStatusLiteral
from app.schemas.users import UserPublic

TaskTitle = Annotated[str, StringConstraints(min_length=1, max_length=200)]
SubtaskTitle = Annotated[str, StringConstraints(min_length=1, max_length=200)]
EstimateHours = Annotated[float, Field(ge=0, le=9999)]
MAX_BULK_TASKS = 50
MAX_TASK_LABELS = 10
MAX_NEW_SUBTASKS = 30


class LabelOut(ApiModel):
    id: uuid.UUID
    project_id: uuid.UUID
    name: str
    color: str


class TaskCreateIn(RequestModel):
    title: TaskTitle
    description: str = Field(default="", max_length=10000)
    priority: PriorityLiteral = Priority.MEDIUM
    deadline: date | None = None
    assignee_id: uuid.UUID | None = None
    status: TaskStatusLiteral = TaskStatus.NOT_DONE
    label_ids: list[uuid.UUID] = Field(default_factory=list, max_length=MAX_TASK_LABELS)
    start_date: date | None = None
    estimate_hours: EstimateHours | None = None
    subtasks: list[SubtaskTitle] = Field(default_factory=list, max_length=MAX_NEW_SUBTASKS)


class TaskBulkIn(RequestModel):
    tasks: list[TaskCreateIn] = Field(min_length=1, max_length=MAX_BULK_TASKS)


class TaskUpdateIn(RequestModel):
    """Partial update. ``deadline: null`` clears the deadline, ``assignee_id: null`` unassigns."""

    title: TaskTitle | None = None
    description: str | None = Field(default=None, max_length=10000)
    priority: PriorityLiteral | None = None
    deadline: date | None = None
    assignee_id: uuid.UUID | None = None
    status: TaskStatusLiteral | None = None
    label_ids: list[uuid.UUID] | None = Field(default=None, max_length=MAX_TASK_LABELS)
    start_date: date | None = None
    estimate_hours: EstimateHours | None = None


class TaskMoveIn(RequestModel):
    status: TaskStatusLiteral
    position: int = Field(ge=0, description="0-based index in the target column")


class TaskOut(ApiModel):
    id: uuid.UUID
    project_id: uuid.UUID
    project_name: str
    title: str
    description: str
    status: TaskStatusLiteral
    priority: PriorityLiteral
    deadline: date | None
    assignee: UserPublic | None
    created_by: UserPublic
    position: int
    created_at: datetime
    updated_at: datetime
    completed_at: datetime | None
    # v2
    labels: list[LabelOut] = Field(default_factory=list)
    subtasks_total: int = 0
    subtasks_done: int = 0
    comments_count: int = 0
    attachments_count: int = 0
    start_date: date | None = None
    estimate_hours: float | None = None

    @field_serializer("estimate_hours")
    def _plain_number(self, value: float | None) -> float | None:
        return None if value is None else float(value)

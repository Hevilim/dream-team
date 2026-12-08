"""Schemas of labels, subtasks, task comments, task history and the personal calendar (v2, A)."""

import uuid
from datetime import date, datetime
from typing import Annotated, Any

from pydantic import Field, StringConstraints

from app.schemas.common import ApiModel, RequestModel
from app.schemas.content import MAX_MENTIONS, FileOut
from app.schemas.projects import Color
from app.schemas.tasks import SubtaskTitle, TaskOut
from app.schemas.users import UserPublic

LabelName = Annotated[str, StringConstraints(min_length=1, max_length=40)]
CommentBody = Annotated[str, StringConstraints(min_length=1, max_length=4000)]


class LabelIn(RequestModel):
    name: LabelName
    color: Color


class LabelUpdateIn(RequestModel):
    name: LabelName | None = None
    color: Color | None = None


class SubtaskOut(ApiModel):
    id: uuid.UUID
    task_id: uuid.UUID
    title: str
    is_done: bool
    position: int


class SubtaskCreateIn(RequestModel):
    title: SubtaskTitle


class SubtaskUpdateIn(RequestModel):
    title: SubtaskTitle | None = None
    is_done: bool | None = None
    position: int | None = Field(default=None, ge=0, description="0-based index in the checklist")


class TaskDetailOut(TaskOut):
    subtasks: list[SubtaskOut]
    attachments: list[FileOut]


class CommentIn(RequestModel):
    body: CommentBody
    mention_ids: list[uuid.UUID] = Field(default_factory=list, max_length=MAX_MENTIONS)


class CommentEditIn(RequestModel):
    body: CommentBody


class CommentOut(ApiModel):
    id: uuid.UUID
    task_id: uuid.UUID
    author: UserPublic
    body: str
    mentions: list[UserPublic]
    created_at: datetime
    edited_at: datetime | None


class TaskEventOut(ApiModel):
    id: uuid.UUID
    task_id: uuid.UUID
    actor: UserPublic | None
    type: str
    data: dict[str, Any]
    created_at: datetime


class CalendarProject(ApiModel):
    id: uuid.UUID
    name: str
    color: str
    start_date: date
    deadline: date


class CalendarMeeting(ApiModel):
    id: uuid.UUID
    project_id: uuid.UUID
    project_name: str
    title: str
    starts_at: datetime
    duration_minutes: int


class CalendarOut(ApiModel):
    tasks: list[TaskOut]
    projects: list[CalendarProject]
    meetings: list[CalendarMeeting]

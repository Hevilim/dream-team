"""File, message, notification and search schemas."""

import uuid
from datetime import datetime
from typing import Annotated, Any

from pydantic import StringConstraints

from app.schemas.common import ApiModel, RequestModel
from app.schemas.projects import ProjectOut
from app.schemas.tasks import TaskOut
from app.schemas.users import UserPublic


class FileOut(ApiModel):
    id: uuid.UUID
    project_id: uuid.UUID
    filename: str
    size: int
    content_type: str
    uploader: UserPublic
    created_at: datetime


class MessageIn(RequestModel):
    body: Annotated[str, StringConstraints(min_length=1, max_length=4000)]


class MessageOut(ApiModel):
    id: uuid.UUID
    project_id: uuid.UUID
    sender: UserPublic
    body: str
    created_at: datetime


class NotificationOut(ApiModel):
    id: uuid.UUID
    type: str
    data: dict[str, Any]
    read_at: datetime | None
    created_at: datetime


class UnreadCount(ApiModel):
    count: int


class SearchOut(ApiModel):
    projects: list[ProjectOut]
    tasks: list[TaskOut]
    users: list[UserPublic]

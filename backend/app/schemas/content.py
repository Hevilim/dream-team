"""File, message, notification and search schemas."""

import uuid
from datetime import datetime
from typing import Annotated, Any, Literal

from pydantic import Field, StringConstraints, model_validator
from pydantic_core import PydanticCustomError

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
    task_id: uuid.UUID | None = None  # v2: set for task attachments


MessageBody = Annotated[str, StringConstraints(max_length=4000)]
MAX_MENTIONS = 20
MAX_MESSAGE_ATTACHMENTS = 10
MessageKindLiteral = Literal["user", "ai", "system"]


class MessageIn(RequestModel):
    """``body`` may be empty only when the message carries attachments."""

    body: MessageBody = ""
    reply_to_id: uuid.UUID | None = None
    mention_ids: list[uuid.UUID] = Field(default_factory=list, max_length=MAX_MENTIONS)
    attachment_ids: list[uuid.UUID] = Field(
        default_factory=list, max_length=MAX_MESSAGE_ATTACHMENTS
    )

    @model_validator(mode="after")
    def _body_or_attachments(self) -> "MessageIn":
        if not self.body and not self.attachment_ids:
            raise PydanticCustomError("too_short", "A message needs text or an attachment")
        return self


class MessageEditIn(RequestModel):
    body: Annotated[str, StringConstraints(min_length=1, max_length=4000)]


class ReplyPreview(ApiModel):
    id: uuid.UUID
    sender: UserPublic
    excerpt: str


class ReactionOut(ApiModel):
    emoji: str
    count: int
    me: bool
    users: list[UserPublic]


class PollOptionOut(ApiModel):
    id: uuid.UUID
    text: str
    votes: int
    voters: list[UserPublic]
    me: bool


class PollOut(ApiModel):
    id: uuid.UUID
    project_id: uuid.UUID
    question: str
    options: list[PollOptionOut]
    multiple: bool
    closed: bool
    created_by: UserPublic
    created_at: datetime
    total_voters: int


class MessageOut(ApiModel):
    id: uuid.UUID
    project_id: uuid.UUID
    sender: UserPublic
    body: str
    created_at: datetime
    # v2
    reply_to: ReplyPreview | None = None
    reactions: list[ReactionOut] = Field(default_factory=list)
    attachments: list[FileOut] = Field(default_factory=list)
    mentions: list[UserPublic] = Field(default_factory=list)
    edited_at: datetime | None = None
    is_pinned: bool = False
    kind: MessageKindLiteral = "user"
    poll: PollOut | None = None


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

"""Schemas of the collaboration extras: notes, meetings, templates and the activity feed (v2, D)."""

import uuid
from datetime import UTC, datetime
from typing import Annotated, Literal

from pydantic import Field, StringConstraints, field_validator
from pydantic_core import PydanticCustomError

from app.models.enums import MeetingAnswer
from app.schemas.common import ApiModel, RequestModel
from app.schemas.users import UserPublic

Title = Annotated[str, StringConstraints(min_length=1, max_length=200)]
# Markdown is stored exactly as typed: trimming would fight with an editor that autosaves.
NoteContent = Annotated[str, StringConstraints(strip_whitespace=False, max_length=50_000)]
MeetingAnswerLiteral = Literal[MeetingAnswer.YES, MeetingAnswer.MAYBE, MeetingAnswer.NO]

MIN_SLOTS = 2
MAX_SLOTS = 12


def as_utc(value: datetime) -> datetime:
    """Timezone-aware UTC; a naive value is taken as UTC."""
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


# --- notes ---------------------------------------------------------------------------------------


class NoteIn(RequestModel):
    title: Title
    content: NoteContent = ""


class NoteUpdateIn(RequestModel):
    title: Title | None = None
    content: NoteContent | None = None
    is_pinned: bool | None = None
    base_updated_at: datetime | None = Field(
        default=None,
        description="`updated_at` of the version the client edited; a mismatch gives 409 "
        "`edit_conflict`.",
    )


class NoteBase(ApiModel):
    id: uuid.UUID
    project_id: uuid.UUID
    title: str
    author: UserPublic
    updated_by: UserPublic
    is_pinned: bool
    created_at: datetime
    updated_at: datetime


class NoteOut(NoteBase):
    content: str


class NoteSummaryOut(NoteBase):
    excerpt: str


class NoteAiSummary(ApiModel):
    summary: str
    action_items: list[str]


# --- meetings ------------------------------------------------------------------------------------


class MeetingIn(RequestModel):
    title: Title
    duration_minutes: int = Field(ge=5, le=600)
    slots: list[datetime] = Field(min_length=MIN_SLOTS, max_length=MAX_SLOTS)

    @field_validator("slots")
    @classmethod
    def _distinct_utc(cls, slots: list[datetime]) -> list[datetime]:
        normalised = sorted({as_utc(slot) for slot in slots})
        if len(normalised) != len(slots):
            raise PydanticCustomError("invalid_value", "Time slots must be different")
        return normalised


class MeetingAnswerIn(RequestModel):
    slot_id: uuid.UUID
    answer: MeetingAnswerLiteral


class MeetingRespondIn(RequestModel):
    answers: list[MeetingAnswerIn] = Field(min_length=1, max_length=MAX_SLOTS)


class MeetingChooseIn(RequestModel):
    slot_id: uuid.UUID


class MeetingSlotOut(ApiModel):
    id: uuid.UUID
    starts_at: datetime
    yes: list[UserPublic]
    maybe: list[UserPublic]
    me: MeetingAnswerLiteral | None


class MeetingOut(ApiModel):
    id: uuid.UUID
    project_id: uuid.UUID
    title: str
    duration_minutes: int
    slots: list[MeetingSlotOut]
    chosen_slot_id: uuid.UUID | None
    created_by: UserPublic
    created_at: datetime


# --- templates -----------------------------------------------------------------------------------


class TemplateOut(ApiModel):
    id: str
    key: str
    name: str
    description: str
    icon: str
    tasks_count: int
    duration_days: int


# --- activity feed -------------------------------------------------------------------------------


class ProjectRef(ApiModel):
    id: uuid.UUID
    name: str
    color: str


class FeedEventOut(ApiModel):
    id: uuid.UUID
    actor: UserPublic | None
    type: str
    data: dict
    created_at: datetime


class FeedEventWithProjectOut(FeedEventOut):
    project: ProjectRef

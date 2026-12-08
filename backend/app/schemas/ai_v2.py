"""Schemas of the v2 AI features: assistant conversations, proposals and the extra endpoints."""

import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import Field, StringConstraints

from app.schemas.ai import ChatMessageIn
from app.schemas.common import ApiModel, LanguageLiteral, RequestModel
from app.schemas.projects import HealthLiteral
from app.schemas.tasks import TaskOut
from app.schemas.users import UserPublic

ActionType = Literal[
    "create_task",
    "update_task",
    "delete_task",
    "add_subtasks",
    "post_chat_message",
    # Only the site-wide assistant proposes these:
    "create_project",
    "accept_invitation",
    "reject_invitation",
]
ProposalStatusLiteral = Literal["pending", "applied", "dismissed", "expired"]


# --- assistant -----------------------------------------------------------------------------------


class AssistantChatIn(RequestModel):
    messages: list[ChatMessageIn] = Field(min_length=1, max_length=40)
    conversation_id: uuid.UUID | None = Field(
        default=None,
        description="Continue this stored conversation: the server-side history is used and "
        "only the last user message is appended",
    )


class AssistantPageIn(RequestModel):
    path: Annotated[str, StringConstraints(max_length=300)] = Field(
        description="The frontend path the user is on, e.g. `/app/projects/<id>/board`"
    )
    project_id: uuid.UUID | None = Field(
        default=None,
        description="The project shown on this page; its snapshot is added when the caller "
        "can open it (ignored otherwise)",
    )


class GlobalAssistantChatIn(AssistantChatIn):
    page: AssistantPageIn | None = Field(
        default=None, description="Where the user is right now, so 'what should I do here?' works"
    )


class SuggestionsOut(ApiModel):
    suggestions: list[str] = Field(description="3 or 4 short starter questions, localized")


class ProposalAction(ApiModel):
    type: ActionType
    summary: str = Field(description="One human line in the user's language, built by the server")
    payload: dict


class ProposalResult(ApiModel):
    index: int
    type: ActionType
    ok: bool
    error: str | None = None
    task_id: uuid.UUID | None = None
    project_id: uuid.UUID | None = None
    team_id: uuid.UUID | None = None


class ProposalOut(ApiModel):
    id: uuid.UUID
    actions: list[ProposalAction]
    status: ProposalStatusLiteral
    expires_at: datetime
    results: list[ProposalResult] | None = None


class ApplyProposalIn(RequestModel):
    action_indexes: list[int] | None = Field(
        default=None,
        min_length=1,
        max_length=100,
        description="0-based indexes into the proposal's `actions`; all of them when omitted",
    )


class AppliedAction(ApiModel):
    index: int
    type: ActionType
    ok: bool
    task: TaskOut | None = None
    project_id: uuid.UUID | None = Field(
        default=None, description="The created project (`create_project`)"
    )
    team_id: uuid.UUID | None = Field(
        default=None,
        description="The team of the invitation (`accept_invitation`, `reject_invitation`)",
    )
    error: str | None = Field(default=None, description="Error code when `ok` is false")


class ApplyProposalOut(ApiModel):
    applied: list[AppliedAction]


class ConversationSummary(ApiModel):
    id: uuid.UUID
    title: str
    updated_at: datetime


class ConversationMessageOut(ApiModel):
    role: Literal["user", "assistant"]
    content: str
    created_at: datetime
    proposal: ProposalOut | None = None


class ConversationOut(ConversationSummary):
    scope: Literal["project", "global"] = Field(
        description="`global`: a conversation with the site-wide assistant (no `project_id`)"
    )
    project_id: uuid.UUID | None = None
    messages: list[ConversationMessageOut]


# --- extras ---------------------------------------------------------------------------------------


class NotesToTasksIn(RequestModel):
    notes: Annotated[str, StringConstraints(min_length=20, max_length=8000)]


class BalanceMove(ApiModel):
    task_id: uuid.UUID
    task_title: str
    from_: UserPublic | None = Field(serialization_alias="from")
    to: UserPublic
    reason: str


class BalanceOut(ApiModel):
    summary: str
    moves: list[BalanceMove]


class BriefingFocus(ApiModel):
    task_id: uuid.UUID
    title: str
    project_name: str
    why: str


class BriefingOut(ApiModel):
    generated_at: datetime
    greeting: str
    focus: list[BriefingFocus]
    warnings: list[str]
    tip: str


class DigestIn(RequestModel):
    period: Literal["day", "week"]


class DigestOut(ApiModel):
    period: Literal["day", "week"]
    summary: str
    done: list[str]
    in_progress: list[str]
    blocked: list[str]
    next: list[str]


class PortfolioReportProject(ApiModel):
    project_id: uuid.UUID
    name: str
    health: HealthLiteral
    note: str


class PortfolioReportOut(ApiModel):
    generated_at: datetime
    summary: str
    projects: list[PortfolioReportProject]
    recommendations: list[str]


class ImproveTextIn(RequestModel):
    text: Annotated[str, StringConstraints(min_length=1, max_length=8000)]
    mode: Literal["shorter", "clearer", "formal", "fix"]
    language: LanguageLiteral | None = None


class ImproveTextOut(ApiModel):
    text: str

"""Agentic assistant: stored conversations and confirm-to-apply proposals (v2, C1 and F).

The streaming endpoints are ``POST /projects/{id}/ai/chat`` in :mod:`app.api.routes.ai` and
``POST /ai/assistant/chat`` in :mod:`app.api.routes.ai_global`; proposals and the conversation
endpoints here serve both.
"""

import uuid

from fastapi import APIRouter, Response, status

from app.ai import conversations, proposals
from app.api.deps import DB, CurrentUser, ProjectView
from app.api.responses import CONFLICT, PROTECTED
from app.core.errors import not_found
from app.models import AiConversation
from app.schemas.ai_v2 import (
    ApplyProposalIn,
    ApplyProposalOut,
    ConversationOut,
    ConversationSummary,
)
from app.services import access
from app.services.outbox import commit

router = APIRouter(tags=["AI"])


@router.post(
    "/ai/proposals/{proposal_id}/apply",
    response_model=ApplyProposalOut,
    response_model_exclude_none=True,
    summary="Apply the changes the assistant proposed (all or some of them)",
    description="Runs each chosen action as the caller, with the caller's current rights, "
    "through the same code as the normal endpoints; each action is its own transaction, so "
    "one failure does not undo the others (`ok: false` with an error code). A proposal can "
    "be applied once: afterwards it is `applied`, including the actions that were not "
    "chosen. 409 `proposal_expired` after one hour, 409 `conflict` if it was already applied "
    "or dismissed.",
    responses={**PROTECTED, **CONFLICT},
)
async def apply_proposal(
    proposal_id: uuid.UUID, user: CurrentUser, db: DB, payload: ApplyProposalIn | None = None
) -> ApplyProposalOut:
    applied = await proposals.apply(
        db, user, proposal_id, payload.action_indexes if payload else None
    )
    return ApplyProposalOut(applied=applied)


@router.post(
    "/ai/proposals/{proposal_id}/dismiss",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Dismiss a proposal of the assistant",
    responses={**PROTECTED, **CONFLICT},
)
async def dismiss_proposal(proposal_id: uuid.UUID, user: CurrentUser, db: DB) -> Response:
    await proposals.dismiss(db, user, proposal_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get(
    "/projects/{project_id}/ai/conversations",
    response_model=list[ConversationSummary],
    summary="My assistant conversations in this project, newest first",
    responses=PROTECTED,
)
async def list_conversations(project_access: ProjectView, db: DB) -> list[AiConversation]:
    return await conversations.list_own(db, project_access.user, project_access.project.id)


async def _own_conversation(
    db: DB, user: CurrentUser, conversation_id: uuid.UUID
) -> AiConversation:
    """The caller's conversation: global, or in a project they can still open; else 404."""
    conversation = await conversations.load_own(db, user, conversation_id)
    if conversation.project_id is None:
        return conversation
    if await access.get_project_access(db, user, conversation.project_id) is None:
        raise not_found("Conversation not found")
    return conversation


@router.get(
    "/ai/conversations/{conversation_id}",
    response_model=ConversationOut,
    response_model_exclude_none=True,
    summary="One of my assistant conversations with its messages and proposals",
    responses=PROTECTED,
)
async def get_conversation(
    conversation_id: uuid.UUID, user: CurrentUser, db: DB
) -> ConversationOut:
    conversation = await _own_conversation(db, user, conversation_id)
    return await conversations.to_conversation_out(db, conversation)


@router.delete(
    "/ai/conversations/{conversation_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete one of my assistant conversations",
    responses=PROTECTED,
)
async def delete_conversation(conversation_id: uuid.UUID, user: CurrentUser, db: DB) -> Response:
    # Deleting does not need project access: it is the caller's own data.
    conversation = await conversations.load_own(db, user, conversation_id)
    await db.delete(conversation)
    await commit(db)
    return Response(status_code=status.HTTP_204_NO_CONTENT)

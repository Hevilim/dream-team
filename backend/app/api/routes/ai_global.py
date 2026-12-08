"""The site-wide AI assistant (v2, F): available on every page, not tied to one project.

Proposals are applied and dismissed with the same endpoints as the project assistant
(``/ai/proposals/{id}/...``), and a conversation is read or deleted with
``/ai/conversations/{id}`` (:mod:`app.api.routes.ai_assistant`).
"""

from fastapi import APIRouter, Query
from fastapi.responses import StreamingResponse

from app.ai import assistant, conversations, global_assistant, usage
from app.api.deps import DB, CurrentUser
from app.api.responses import AI_ERRORS, AUTHENTICATED
from app.models import AiConversation
from app.schemas.ai_v2 import ConversationSummary, GlobalAssistantChatIn, SuggestionsOut

router = APIRouter(tags=["AI"])


@router.post(
    "/ai/assistant/chat",
    summary="Site-wide AI assistant (SSE stream)",
    description="Answers questions about everything the caller can access and about how "
    "DreamTeam works, and prepares changes (`create_project`, `create_tasks`, `update_task`, "
    "`accept_invitation`, `reject_invitation`) as a proposal that the user applies with "
    "`POST /ai/proposals/{id}/apply`. `page` says where the user is; with a `project_id` the "
    "caller can open (or a `/app/projects/{id}/...` path), that project's snapshot is added. "
    "Same stream as `POST /projects/{id}/ai/chat`: `delta`, `tool`, at most one `proposal`, "
    "then `done` (with `conversation_id`), or `error`. Usage feature `assistant_global`.",
    response_class=StreamingResponse,
    responses={**AUTHENTICATED, **AI_ERRORS, 200: {"content": {"text/event-stream": {}}}},
)
async def chat(payload: GlobalAssistantChatIn, user: CurrentUser, db: DB) -> StreamingResponse:
    # Everything that needs the request's database session happens before streaming starts.
    turn = await global_assistant.prepare_turn(db, user, payload)
    await usage.ensure_available(db, user)
    return StreamingResponse(
        assistant.stream_turn(turn),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no"},
    )


@router.get(
    "/ai/assistant/conversations",
    response_model=list[ConversationSummary],
    summary="My conversations with the site-wide assistant, newest first",
    responses=AUTHENTICATED,
)
async def list_conversations(user: CurrentUser, db: DB) -> list[AiConversation]:
    return await conversations.list_global(db, user)


@router.get(
    "/ai/assistant/suggestions",
    response_model=SuggestionsOut,
    summary="3 or 4 starter questions for the assistant, from my data and the page",
    description="Computed without a model call (no quota), localized to the user's language.",
    responses=AUTHENTICATED,
)
async def get_suggestions(
    user: CurrentUser,
    db: DB,
    path: str = Query("", max_length=300, description="The frontend path the user is on"),
) -> SuggestionsOut:
    return SuggestionsOut(suggestions=await global_assistant.suggestions(db, user, path))

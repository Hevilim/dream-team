"""AI endpoints (Claude). All of them are metered and rate-limited per user and globally."""

from fastapi import APIRouter
from fastapi.responses import StreamingResponse
from sqlalchemy import select

from app.ai import assistant, service, usage
from app.api.deps import (
    DB,
    CurrentUser,
    ProjectManage,
    ProjectView,
    ensure_manager,
    load_project_access,
)
from app.api.responses import AI_ERRORS, AUTHENTICATED, PROTECTED
from app.core.config import settings
from app.models import AiReport
from app.schemas.ai import (
    AiPlan,
    AiReportOut,
    AiUsageOut,
    ChatSummary,
    PlanIn,
    SummarizeChatIn,
    TaskDraft,
    TaskDraftIn,
)
from app.schemas.ai_v2 import AssistantChatIn

router = APIRouter(tags=["AI"])

_AI_RESPONSES = {**PROTECTED, **AI_ERRORS}


@router.get(
    "/ai/usage",
    response_model=AiUsageOut,
    summary="My AI quota for today",
    responses=AUTHENTICATED,
)
async def get_usage(user: CurrentUser, db: DB) -> AiUsageOut:
    return AiUsageOut(
        used_today=await usage.used_today(db, user.id),
        daily_limit=usage.daily_limit(user),
        enabled=settings.ai_enabled,
    )


@router.post(
    "/projects/{project_id}/ai/plan",
    response_model=AiPlan,
    summary="AI planner: turn a brief into tasks (manager)",
    description="Returns 5 to 20 proposed tasks with deadlines inside the project dates and a "
    "balanced assignment. Nothing is saved: review the plan and store it with "
    "`POST /projects/{id}/tasks/bulk`.",
    responses=_AI_RESPONSES,
)
async def plan_project(payload: PlanIn, project_access: ProjectManage, db: DB) -> AiPlan:
    await usage.ensure_available(db, project_access.user)
    return await service.generate_plan(db, project_access, payload.brief)


@router.post(
    "/projects/{project_id}/ai/chat",
    summary="AI assistant: ask about the project or have it prepare changes (SSE stream)",
    description="The assistant looks things up in this project with read tools and can "
    "prepare changes. Changes are never executed directly: they arrive as a proposal that the "
    "user applies with `POST /ai/proposals/{id}/apply`. Every call is stored in a "
    "conversation; pass `conversation_id` to continue one (the server-side history is then "
    "used and only the last user message is appended). The response is `text/event-stream`: "
    '`delta` events (`{"text"}`), `tool` events (`{"name", "label"}`, a progress hint), at '
    'most one `proposal` event (`{"id", "actions", "expires_at"}`), then one `done` event '
    '(`{"usage", "conversation_id", "title"}`), or an `error` event (`{"code"}`).',
    response_class=StreamingResponse,
    responses={**_AI_RESPONSES, 200: {"content": {"text/event-stream": {}}}},
)
async def chat(payload: AssistantChatIn, project_access: ProjectView, db: DB) -> StreamingResponse:
    # Everything that needs the request's database session happens before streaming starts:
    # the generator below runs after this handler has returned.
    turn = await assistant.prepare_turn(db, project_access, payload)
    await usage.ensure_available(db, project_access.user)
    return StreamingResponse(
        assistant.stream_turn(turn),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no"},
    )


@router.get(
    "/projects/{project_id}/ai/report",
    response_model=AiReportOut | None,
    summary="Latest stored AI health report (or null)",
    responses=PROTECTED,
)
async def get_report(project_access: ProjectView, db: DB) -> AiReport | None:
    return await db.scalar(
        select(AiReport)
        .where(AiReport.project_id == project_access.project.id)
        .order_by(AiReport.generated_at.desc())
        .limit(1)
    )


@router.post(
    "/projects/{project_id}/ai/report",
    response_model=AiReportOut,
    summary="Generate and store a new AI health report",
    responses=_AI_RESPONSES,
)
async def create_report(project_access: ProjectView, db: DB) -> AiReport:
    await usage.ensure_available(db, project_access.user)
    return await service.generate_report(db, project_access)


@router.post(
    "/projects/{project_id}/ai/summarize-chat",
    response_model=ChatSummary,
    summary="Summarise the recent project chat",
    responses=_AI_RESPONSES,
)
async def summarize_chat(
    project_access: ProjectView, db: DB, payload: SummarizeChatIn | None = None
) -> ChatSummary:
    await usage.ensure_available(db, project_access.user)
    limit = payload.limit if payload else SummarizeChatIn().limit
    return await service.summarize_chat(db, project_access, limit)


@router.post(
    "/ai/task-draft",
    response_model=TaskDraft,
    summary="Draft a task description, priority and checklist from a title (manager)",
    responses=_AI_RESPONSES,
)
async def draft_task(payload: TaskDraftIn, user: CurrentUser, db: DB) -> TaskDraft:
    project_access = await load_project_access(db, user, payload.project_id)
    await ensure_manager(project_access, "use the AI task draft")
    await usage.ensure_available(db, user)
    return await service.draft_task(project_access, payload.title)

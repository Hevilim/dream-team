"""More AI features: notes to tasks, balance, briefing, digest, portfolio report, text aid (v2, C2).

All of them are metered and limited like the v1 AI endpoints.
"""

from fastapi import APIRouter

from app.ai import extras, usage
from app.api.deps import DB, CurrentUser, PortfolioUser, ProjectManage, ProjectView
from app.api.responses import AI_ERRORS, AUTHENTICATED, PROTECTED
from app.schemas.ai import AiPlan
from app.schemas.ai_v2 import (
    BalanceOut,
    BriefingOut,
    DigestIn,
    DigestOut,
    ImproveTextIn,
    ImproveTextOut,
    NotesToTasksIn,
    PortfolioReportOut,
)
from app.services.outbox import commit

router = APIRouter(tags=["AI"])

_AI_RESPONSES = {**PROTECTED, **AI_ERRORS}


@router.post(
    "/projects/{project_id}/ai/notes-to-tasks",
    response_model=AiPlan,
    summary="Turn meeting notes into tasks (manager)",
    description="Extracts the action items of the notes as tasks, in the shape of the AI "
    "planner: deadlines inside the project dates, an assignee only when the notes name a "
    "project member. Nothing is saved: review the result and store it with "
    "`POST /projects/{id}/tasks/bulk`.",
    responses=_AI_RESPONSES,
)
async def notes_to_tasks(payload: NotesToTasksIn, project_access: ProjectManage, db: DB) -> AiPlan:
    await usage.ensure_available(db, project_access.user)
    return await extras.notes_to_tasks(db, project_access, payload.notes)


@router.post(
    "/projects/{project_id}/ai/balance",
    response_model=BalanceOut,
    summary="Suggest how to rebalance the workload (manager)",
    description="Suggests moving open tasks between members. Nothing is applied: the client "
    "saves the moves the manager accepts with `PATCH /tasks/{id}`. With fewer than two "
    "members or no open tasks the answer is empty and the model is not called.",
    responses=_AI_RESPONSES,
)
async def balance(project_access: ProjectManage, db: DB) -> BalanceOut:
    await usage.ensure_available(db, project_access.user)
    return await extras.balance(db, project_access)


@router.get(
    "/ai/briefing",
    response_model=BriefingOut | None,
    summary="My cached plan for today (or null)",
    description="Returns the briefing generated in the last 3 hours in my current language, "
    "otherwise `null`. Never calls the model.",
    responses=AUTHENTICATED,
)
async def get_briefing(user: CurrentUser, db: DB) -> BriefingOut | None:
    return await extras.cached_briefing(db, user)


@router.post(
    "/ai/briefing",
    response_model=BriefingOut,
    summary="My plan for today",
    description="A personal plan from my open tasks, deadlines and unread chats across my "
    "projects. Cached for 3 hours per user: within that time the stored briefing is returned "
    "without a model call, unless my language has changed.",
    responses={**AUTHENTICATED, **AI_ERRORS},
)
async def create_briefing(user: CurrentUser, db: DB) -> BriefingOut:
    cached = await extras.cached_briefing(db, user)
    if cached is not None:
        return cached
    await usage.ensure_available(db, user)
    briefing = await extras.generate_briefing(db, user)
    await commit(db)
    return briefing


@router.post(
    "/projects/{project_id}/ai/digest",
    response_model=DigestOut,
    summary="Digest of the last day or week of a project",
    description="Built from the project activity feed, the tasks completed or changed in the "
    "period and the chat. A project with no tasks and no activity gets an empty digest "
    "without a model call.",
    responses=_AI_RESPONSES,
)
async def digest(payload: DigestIn, project_access: ProjectView, db: DB) -> DigestOut:
    await usage.ensure_available(db, project_access.user)
    return await extras.digest(db, project_access, payload.period)


@router.post(
    "/portfolio/ai/report",
    response_model=PortfolioReportOut,
    summary="AI report over my portfolio (global manager or admin)",
    description="Covers the same projects as `GET /portfolio`. `health` of each project is "
    "the rule-based value of the portfolio, not the model's opinion.",
    responses={**PROTECTED, **AI_ERRORS},
)
async def portfolio_report(user: PortfolioUser, db: DB) -> PortfolioReportOut:
    await usage.ensure_available(db, user)
    return await extras.portfolio_report(db, user)


@router.post(
    "/ai/improve-text",
    response_model=ImproveTextOut,
    summary="Improve a piece of text (shorter, clearer, formal, fix)",
    description="For task descriptions, notes and messages. The text keeps its own language "
    "unless `language` is given.",
    responses={**AUTHENTICATED, **AI_ERRORS},
)
async def improve_text(payload: ImproveTextIn, user: CurrentUser, db: DB) -> ImproveTextOut:
    await usage.ensure_available(db, user)
    text = await extras.improve_text(user, payload.text, payload.mode, payload.language)
    return ImproveTextOut(text=text)

"""The five AI features.

Model split: the fast, cheap model drafts tasks and summarises chats; the stronger model plans,
reports and answers questions. Every JSON feature uses structured outputs (a schema the API
enforces), the assistant streams, and every call has a hard ``max_tokens`` cap and is metered.
"""

import json
import logging
import uuid
from collections.abc import AsyncIterator
from datetime import date
from typing import Any

import anthropic
from pydantic import BaseModel, ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai import prompts
from app.ai.client import get_client
from app.ai.context import build_project_context, chat_lines, clean, wrap
from app.ai.outputs import ChatSummaryOutput, PlanOutput, ReportOutput, TaskDraftOutput
from app.ai.pricing import TokenUsage
from app.ai.usage import ai_unavailable, record
from app.core.config import settings
from app.core.database import SessionLocal
from app.models import AiReport, User
from app.schemas.ai import AiPlan, AiPlanTask, ChatMessageIn, ChatSummary, TaskDraft
from app.services import achievements, projects
from app.services.access import ProjectAccess
from app.services.outbox import commit

logger = logging.getLogger("dreamteam.ai")

FALLBACK_BETA = "server-side-fallback-2026-07-01"
# Models whose safety classifiers can decline a request and that support server-side fallback.
_FALLBACK_CAPABLE = {"claude-sonnet-5-5"}

MAX_TOKENS = {
    "plan": 8000,
    "report": 4000,
    "chat": 2500,
    "summarize_chat": 1500,
    "task_draft": 1000,
}
MAX_PLAN_TASKS = 20
CHAT_HISTORY_LIMIT = 20

_UPSTREAM_ERRORS = (anthropic.APIError, ValidationError, ValueError)


def _request_options(model: str) -> tuple[bool, dict[str, Any]]:
    """Whether to use the beta endpoint, and the extra arguments for refusal fallback."""
    if settings.ai_refusal_fallback and model in _FALLBACK_CAPABLE:
        return True, {"betas": [FALLBACK_BETA], "fallbacks": "default"}
    return False, {}


async def structured[T: BaseModel](
    *,
    user: User,
    project_id: uuid.UUID | None,
    feature: str,
    model: str,
    system: str,
    content: str,
    output_type: type[T],
    effort: str | None = None,
    thinking: dict | None = None,
    max_tokens: int | None = None,
) -> T:
    """One request that must come back as ``output_type``; raises 503 ``ai_unavailable`` if not."""
    client = get_client()
    use_beta, extra = _request_options(model)
    api = client.beta.messages if use_beta else client.messages
    if effort:
        extra["output_config"] = {"effort": effort}
    if thinking:
        extra["thinking"] = thinking
    try:
        response = await api.parse(
            model=model,
            max_tokens=max_tokens or MAX_TOKENS[feature],
            system=system,
            messages=[{"role": "user", "content": content}],
            output_format=output_type,
            **extra,
        )
    except _UPSTREAM_ERRORS as exc:
        logger.warning("AI %s failed: %s: %s", feature, type(exc).__name__, exc)
        raise ai_unavailable() from exc

    await record(
        user,
        project_id,
        feature,
        getattr(response, "model", None) or model,
        TokenUsage.from_sdk(response.usage),
    )
    parsed = getattr(response, "parsed_output", None)
    if response.stop_reason in ("refusal", "max_tokens") or parsed is None:
        logger.warning(
            "AI %s returned no usable output (stop_reason=%s)", feature, response.stop_reason
        )
        raise ai_unavailable("The AI could not produce a result for this request")
    return parsed


async def generate_text(
    *,
    user: User,
    project_id: uuid.UUID | None,
    feature: str,
    model: str,
    system: str | list[dict],
    messages: list[dict],
    max_tokens: int,
    effort: str | None = "low",
) -> str:
    """One non-streaming request that returns plain text; raises 503 ``ai_unavailable`` if not.

    For short free-form answers (chat replies, rewrites). ``system`` may be a list of blocks so
    a large stable part (a project snapshot) can carry ``cache_control``.
    """
    client = get_client()
    use_beta, extra = _request_options(model)
    api = client.beta.messages if use_beta else client.messages
    if effort:
        extra["output_config"] = {"effort": effort}
    try:
        response = await api.create(
            model=model, max_tokens=max_tokens, system=system, messages=messages, **extra
        )
    except _UPSTREAM_ERRORS as exc:
        logger.warning("AI %s failed: %s: %s", feature, type(exc).__name__, exc)
        raise ai_unavailable() from exc

    await record(
        user,
        project_id,
        feature,
        getattr(response, "model", None) or model,
        TokenUsage.from_sdk(response.usage),
    )
    text = "".join(
        block.text for block in response.content if getattr(block, "type", None) == "text"
    ).strip()
    if response.stop_reason == "refusal" or not text:
        logger.warning("AI %s returned no text (stop_reason=%s)", feature, response.stop_reason)
        raise ai_unavailable("The AI could not produce a result for this request")
    return text


def _clamp(day: date, first: date, last: date) -> date:
    return min(max(day, first), last)


async def generate_plan(db: AsyncSession, project_access: ProjectAccess, brief: str) -> AiPlan:
    """Turn a brief into a balanced task plan. Nothing is saved; the manager reviews it first."""
    project, user = project_access.project, project_access.user
    snapshot, _ = await build_project_context(
        db, project_access, with_member_ids=True, with_chat=False
    )
    content = (
        f"{snapshot}\n\n"
        f"Planning date: {projects.today().isoformat()}\n\n"
        f"Brief from the project manager:\n{wrap(clean(brief, 6000))}"
    )
    output = await structured(
        user=user,
        project_id=project.id,
        feature="plan",
        model=settings.ai_model_smart,
        system=prompts.planner_system(user.language),
        content=content,
        output_type=PlanOutput,
        effort="medium",
    )

    # The schema guarantees the shape; these checks guarantee the values fit *this* project.
    member_ids = {
        str(member.user.id) for member in await projects.effective_members(db, project.id)
    }
    tasks = [
        AiPlanTask(
            title=task.title.strip()[:200] or "Task",
            description=task.description.strip(),
            priority=task.priority,
            deadline=_clamp(task.deadline, project.start_date, project.deadline),
            assignee_id=task.assignee_id if task.assignee_id in member_ids else None,
            estimate_hours=round(max(task.estimate_hours, 0.5), 1),
        )
        for task in output.tasks[:MAX_PLAN_TASKS]
    ]
    async with SessionLocal() as session:  # own transaction: the plan itself stores nothing
        await achievements.on_planner_used(session, user.id)
        await commit(session)
    return AiPlan(summary=output.summary, tasks=tasks)


async def generate_report(db: AsyncSession, project_access: ProjectAccess) -> AiReport:
    """Generate and store a health report. The health status itself is rule-based."""
    project, user = project_access.project, project_access.user
    snapshot, health = await build_project_context(db, project_access)
    output = await structured(
        user=user,
        project_id=project.id,
        feature="report",
        model=settings.ai_model_smart,
        system=prompts.report_system(user.language),
        content=f"{snapshot}\n\nWrite the health report for this project.",
        output_type=ReportOutput,
        effort="medium",
    )
    report = AiReport(
        project_id=project.id,
        generated_by_id=user.id,
        health=health,
        summary=output.summary,
        risks=[risk.model_dump() for risk in output.risks[:5]],
        highlights=output.highlights[:5],
        next_steps=output.next_steps[:6],
    )
    db.add(report)
    await db.commit()
    await db.refresh(report)
    return report


async def summarize_chat(
    db: AsyncSession, project_access: ProjectAccess, limit: int
) -> ChatSummary:
    project, user = project_access.project, project_access.user
    lines = await chat_lines(db, project, limit)
    if not lines:
        return ChatSummary(summary="", action_items=[], decisions=[])  # nothing to spend tokens on
    content = (
        f"Project: {clean(project.name, 120)}\n\n"
        + wrap("\n".join(lines))
        + "\n\nSummarise this chat."
    )
    output = await structured(
        user=user,
        project_id=project.id,
        feature="summarize_chat",
        model=settings.ai_model_fast,
        system=prompts.chat_summary_system(user.language),
        content=content,
        output_type=ChatSummaryOutput,
        thinking={"type": "disabled"},
    )
    return ChatSummary(**output.model_dump())


async def draft_task(project_access: ProjectAccess, title: str) -> TaskDraft:
    project, user = project_access.project, project_access.user
    content = (
        wrap(
            f"Project: {clean(project.name, 120)}\n"
            f"Project description: {clean(project.description, 1000) or '(none)'}\n"
            f"Project deadline: {project.deadline.isoformat()}\n"
            f"Task title: {clean(title, 200)}"
        )
        + "\n\nDraft this task."
    )
    output = await structured(
        user=user,
        project_id=project.id,
        feature="task_draft",
        model=settings.ai_model_fast,
        system=prompts.task_draft_system(user.language),
        content=content,
        output_type=TaskDraftOutput,
        thinking={"type": "disabled"},
    )
    return TaskDraft(
        description=output.description, priority=output.priority, checklist=output.checklist[:8]
    )


def sse(event: str, data: dict) -> str:
    """Format one server-sent event."""
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


async def stream_chat(
    user: User, project_id: uuid.UUID, snapshot: str, messages: list[ChatMessageIn]
) -> AsyncIterator[str]:
    """Stream the assistant's answer as SSE: ``delta`` events, then ``done`` (or ``error``).

    The project snapshot goes into a cached system block: follow-up questions within a few
    minutes re-read it from the prompt cache at a fraction of the input price.
    """
    model = settings.ai_model_smart
    use_beta, extra = _request_options(model)
    client = get_client()
    api = client.beta.messages if use_beta else client.messages
    history = [{"role": m.role, "content": m.content} for m in messages[-CHAT_HISTORY_LIMIT:]]
    while history and history[0]["role"] != "user":
        history.pop(0)

    usage: TokenUsage | None = None
    served_by = model
    try:
        async with api.stream(
            model=model,
            max_tokens=MAX_TOKENS["chat"],
            system=[
                {"type": "text", "text": prompts.assistant_system(user.language)},
                {"type": "text", "text": snapshot, "cache_control": {"type": "ephemeral"}},
            ],
            messages=history,
            output_config={"effort": "low"},
            **extra,
        ) as stream:
            async for text in stream.text_stream:
                yield sse("delta", {"text": text})
            final = await stream.get_final_message()
        usage = TokenUsage.from_sdk(final.usage)
        served_by = getattr(final, "model", None) or model
        if final.stop_reason == "refusal":
            yield sse("error", {"code": "ai_unavailable"})
        else:
            yield sse(
                "done",
                {
                    "usage": {
                        "input_tokens": usage.total_input_tokens,
                        "output_tokens": usage.output_tokens,
                    }
                },
            )
    except _UPSTREAM_ERRORS as exc:
        logger.warning("AI chat failed: %s: %s", type(exc).__name__, exc)
        yield sse("error", {"code": "ai_unavailable"})
    finally:
        if usage is not None:
            await record(user, project_id, "chat", served_by, usage)

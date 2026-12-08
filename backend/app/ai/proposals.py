"""Applying and dismissing the assistant's proposals.

A proposal is only data until its owner confirms it. Applying runs every chosen action through
the same services the normal endpoints use, as the caller and with the caller's *current*
rights, so permissions, notifications, live events and audit records are exactly those of a
user clicking through the UI. Each action is its own transaction: one failing action is rolled
back and reported, the others still apply.
"""

import logging
import uuid

from pydantic import ValidationError
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.conversations import proposal_status
from app.api.deps import ensure_manager
from app.core.database import SessionLocal
from app.core.errors import AppError, conflict, invalid_field, not_found
from app.models import AiProposal, Task, User
from app.models.base import utcnow
from app.models.enums import ProposalStatus
from app.schemas.ai_v2 import AppliedAction
from app.schemas.tasks import TaskCreateIn, TaskOut, TaskUpdateIn
from app.services import access, activity, messages, tasks
from app.services.access import ProjectAccess
from app.services.outbox import commit

logger = logging.getLogger("dreamteam.ai")


async def load_own(db: AsyncSession, user: User, proposal_id: uuid.UUID) -> AiProposal:
    """The caller's proposal, or 404 (someone else's looks exactly like a missing one)."""
    proposal = await db.get(AiProposal, proposal_id)
    if proposal is None or proposal.user_id != user.id:
        raise not_found("Proposal not found")
    return proposal


async def _task(db: AsyncSession, project_access: ProjectAccess, payload: dict) -> Task:
    """The action's task, which must (still) exist in the proposal's own project."""
    task = await db.get(Task, uuid.UUID(str(payload["task_id"])))
    if task is None or task.project_id != project_access.project.id:
        raise not_found("Task not found")
    return task


async def _reloaded(db: AsyncSession, task: Task) -> Task:
    (task,) = await tasks.reload_tasks(db, [task.id])
    return task


async def _run(db: AsyncSession, project_access: ProjectAccess, action: dict) -> Task | None:
    """Execute one action as ``project_access.user``; returns the affected task, if any."""
    kind, payload = action["type"], action["payload"]
    if kind == "create_task":
        await ensure_manager(project_access, "create a task proposed by the assistant")
        (task,) = await tasks.create_tasks(db, project_access, [TaskCreateIn(**payload)])
        return task
    if kind == "update_task":
        task = await _task(db, project_access, payload)
        return await tasks.update_task(db, project_access, task, TaskUpdateIn(**payload["fields"]))
    if kind == "delete_task":
        task = await _task(db, project_access, payload)
        await ensure_manager(project_access, "delete a task proposed by the assistant")
        await tasks.delete_task(db, project_access, task)
        return None
    if kind == "add_subtasks":
        task = await _task(db, project_access, payload)
        await tasks.add_subtasks(db, project_access, task, list(payload["titles"]))
        return await _reloaded(db, task)
    if kind == "post_chat_message":
        await messages.create_user_message(db, project_access, payload["body"])
        return None
    raise invalid_field("type", "invalid_value", "Unknown action type")


async def _apply_one(
    user_id: uuid.UUID, project_id: uuid.UUID, index: int, action: dict
) -> AppliedAction:
    """One action in its own session and transaction; a failure leaves no trace of it."""
    error = "internal_error"
    async with SessionLocal() as db:
        try:
            user = await db.get(User, user_id)
            project_access = await access.get_project_access(db, user, project_id) if user else None
            if project_access is None:
                raise not_found("Project not found")
            task = await _run(db, project_access, action)
            result = AppliedAction(
                index=index,
                type=action["type"],
                ok=True,
                task=TaskOut.model_validate(task) if task is not None else None,
            )
            await commit(db)
            return result
        except AppError as exc:
            error = exc.code
        except (ValidationError, KeyError, TypeError, ValueError):
            error = "validation_error"
        except Exception:
            logger.exception("Applying a proposed %s failed", action.get("type"))
        await db.rollback()
    return AppliedAction(index=index, type=action["type"], ok=False, error=error)


async def apply(
    db: AsyncSession,
    user: User,
    proposal_id: uuid.UUID,
    action_indexes: list[int] | None,
) -> list[AppliedAction]:
    """Apply a pending proposal once; returns the outcome of every chosen action in order."""
    proposal = await load_own(db, user, proposal_id)
    project_access = await access.get_project_access(db, user, proposal.project_id)
    if project_access is None:  # access lost since the proposal was made
        raise not_found("Proposal not found")
    status = proposal_status(proposal)
    if status == "expired":
        raise conflict("proposal_expired", "This proposal has expired; ask the assistant again")
    if status != ProposalStatus.PENDING.value:
        raise conflict("conflict", "This proposal has already been applied or dismissed")

    actions: list[dict] = list(proposal.actions)
    indexes = list(range(len(actions))) if action_indexes is None else action_indexes
    if len(set(indexes)) != len(indexes) or any(not 0 <= index < len(actions) for index in indexes):
        raise invalid_field("action_indexes", "invalid_value", "Unknown or repeated action index")

    # Claim the proposal first (single use, also against two simultaneous clicks).
    claimed = await db.execute(
        update(AiProposal)
        .where(AiProposal.id == proposal.id, AiProposal.status == ProposalStatus.PENDING.value)
        .values(status=ProposalStatus.APPLIED.value, resolved_at=utcnow())
    )
    await commit(db)
    if claimed.rowcount != 1:
        raise conflict("conflict", "This proposal has already been applied or dismissed")

    project_id, project_name = proposal.project_id, project_access.project.name
    applied = [
        await _apply_one(user.id, project_id, index, actions[index]) for index in sorted(indexes)
    ]

    await db.execute(
        update(AiProposal)
        .where(AiProposal.id == proposal_id)
        .values(
            results=[
                {
                    "index": item.index,
                    "type": item.type,
                    "ok": item.ok,
                    "error": item.error,
                    "task_id": str(item.task.id) if item.task else None,
                }
                for item in applied
            ]
        )
    )
    succeeded = sum(item.ok for item in applied)
    activity.log(
        db,
        "ai.proposal_applied",
        f"Applied {succeeded} of {len(applied)} chosen AI-proposed actions "
        f"({len(actions)} proposed) in project '{project_name}'",
        user=user,
        entity_type="project",
        entity_id=project_id,
    )
    await commit(db)
    return applied


async def dismiss(db: AsyncSession, user: User, proposal_id: uuid.UUID) -> None:
    """Throw a pending proposal away. Dismissing twice is fine; an applied one is a conflict."""
    proposal = await load_own(db, user, proposal_id)
    if proposal.status == ProposalStatus.APPLIED.value:
        raise conflict("conflict", "This proposal has already been applied")
    if proposal.status == ProposalStatus.PENDING.value:
        proposal.status = ProposalStatus.DISMISSED.value
        proposal.resolved_at = utcnow()
    await commit(db)

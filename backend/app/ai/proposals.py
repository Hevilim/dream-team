"""Applying and dismissing the assistant's proposals.

A proposal is only data until its owner confirms it. Applying runs every chosen action through
the same services the normal endpoints use, as the caller and with the caller's *current*
rights, so permissions, notifications, live events and audit records are exactly those of a
user clicking through the UI. Each action is its own transaction: one failing action is rolled
back and reported, the others still apply.

A proposal of the project assistant belongs to one project. A proposal of the site-wide
assistant has no project: its task actions carry ``project_id`` in the payload (access is
resolved per action), and it may also create a project or answer a team invitation, which are
done as the caller without any project.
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
from app.models.enums import InvitationStatus, ProposalStatus
from app.models.team import TeamInvitation
from app.realtime import events
from app.schemas.ai_v2 import AppliedAction
from app.schemas.projects import ProjectIn
from app.schemas.tasks import TaskCreateIn, TaskOut, TaskUpdateIn
from app.services import access, activity, messages, new_project, tasks, teams
from app.services.access import ProjectAccess
from app.services.outbox import commit

# Actions of the site-wide assistant that need no project access.
USER_ACTIONS = ("create_project", "accept_invitation", "reject_invitation")
# Keys the site-wide assistant adds to task actions; not part of the task payload itself.
_SCOPE_KEYS = ("project_id", "project_name")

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


async def _pending_invitation(db: AsyncSession, user: User, payload: dict) -> TeamInvitation:
    """The caller's own invitation, still waiting for an answer."""
    invitation = await db.get(TeamInvitation, uuid.UUID(str(payload["invitation_id"])))
    if (
        invitation is None
        or invitation.invitee_id != user.id
        or invitation.status != InvitationStatus.PENDING.value
    ):
        raise not_found("Invitation not found")
    return invitation


async def _run_user_action(
    db: AsyncSession, user: User, index: int, action: dict
) -> tuple[AppliedAction, list[uuid.UUID]]:
    """A project-less action as ``user``; also returns projects whose presence changed."""
    kind, payload = action["type"], action["payload"]
    if kind == "create_project":
        project = await new_project.create_project(db, user, ProjectIn(**payload))
        return AppliedAction(index=index, type=kind, ok=True, project_id=project.id), []
    invitation = await _pending_invitation(db, user, payload)
    team_id = invitation.team_id
    if kind == "accept_invitation":
        project_ids = await teams.accept_invitation(db, invitation)
        return AppliedAction(index=index, type=kind, ok=True, team_id=team_id), project_ids
    teams.reject_invitation(db, invitation)
    return AppliedAction(index=index, type=kind, ok=True, team_id=team_id), []


def _action_project(project_id: uuid.UUID | None, action: dict) -> uuid.UUID:
    """The project an action runs in: the proposal's, or the one stored in a global action."""
    if project_id is not None:
        return project_id
    return uuid.UUID(str(action["payload"]["project_id"]))


async def _apply_one(
    user_id: uuid.UUID, project_id: uuid.UUID | None, index: int, action: dict
) -> AppliedAction:
    """One action in its own session and transaction; a failure leaves no trace of it."""
    error = "internal_error"
    async with SessionLocal() as db:
        try:
            user = await db.get(User, user_id)
            if user is None or not user.is_active:
                raise not_found("User not found")
            changed_presence: list[uuid.UUID] = []
            if action["type"] in USER_ACTIONS:
                if project_id is not None:  # never part of a project proposal
                    raise invalid_field("type", "invalid_value", "Unknown action type")
                result, changed_presence = await _run_user_action(db, user, index, action)
            else:
                target = _action_project(project_id, action)
                project_access = await access.get_project_access(db, user, target)
                if project_access is None:
                    raise not_found("Project not found")
                payload = {
                    key: value
                    for key, value in action["payload"].items()
                    if project_id is not None or key not in _SCOPE_KEYS
                }
                task = await _run(db, project_access, {**action, "payload": payload})
                result = AppliedAction(
                    index=index,
                    type=action["type"],
                    ok=True,
                    task=TaskOut.model_validate(task) if task is not None else None,
                )
            await commit(db)
            if changed_presence:
                await events.broadcast_presence(db, changed_presence)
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
    project_access = None
    if proposal.project_id is not None:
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

    project_id = proposal.project_id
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
                    "project_id": str(item.project_id) if item.project_id else None,
                    "team_id": str(item.team_id) if item.team_id else None,
                }
                for item in applied
            ]
        )
    )
    succeeded = sum(item.ok for item in applied)
    where = (
        f"in project '{project_access.project.name}'"
        if project_access is not None
        else "from the site-wide assistant"
    )
    activity.log(
        db,
        "ai.proposal_applied",
        f"Applied {succeeded} of {len(applied)} chosen AI-proposed actions "
        f"({len(actions)} proposed) {where}",
        user=user,
        entity_type="project" if project_id else None,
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

"""User serialisation helpers: the onboarding checklist computed from real data (v2, E3)."""

from sqlalchemy import and_, exists, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import ActivityLog, AiUsage, Project, Task, TeamInvitation, User


def _logged(action: str):
    return exists().where(and_(ActivityLog.user_id == User.id, ActivityLog.action == action))


async def attach_onboarding(db: AsyncSession, users: list[User]) -> None:
    """Compute the onboarding steps of the given users in one query.

    The result is attached to the objects and read by ``User.onboarding`` when a ``UserOut`` is
    built; users that were not passed through here report every step as not done.
    """
    if not users:
        return
    rows = await db.execute(
        select(
            User.id,
            exists().where(Project.owner_id == User.id),
            exists().where(Task.created_by_id == User.id),
            exists().where(TeamInvitation.inviter_id == User.id) | _logged("project.member_added"),
            _logged("task.status_changed"),
            exists().where(AiUsage.user_id == User.id),
        ).where(User.id.in_([user.id for user in users]))
    )
    states = {
        user_id: {
            "created_project": created_project,
            "created_task": created_task,
            "invited_member": invited_member,
            "moved_task": moved_task,
            "used_ai": used_ai,
        }
        for user_id, created_project, created_task, invited_member, moved_task, used_ai in rows
    }
    for user in users:
        user._onboarding_state = states.get(user.id)

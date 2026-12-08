"""Team queries and membership changes."""

import uuid

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import conflict, not_found
from app.models import (
    Project,
    ProjectMember,
    ProjectTeam,
    Team,
    TeamInvitation,
    TeamMember,
    User,
)
from app.models.base import utcnow
from app.models.enums import InvitationStatus, MemberRole
from app.realtime import events
from app.schemas.teams import ProjectRef, TeamDetailOut, TeamMemberOut, TeamOut
from app.services import access, activity, feed, messages, projects
from app.services.notifications import notify


async def get_team_role(
    db: AsyncSession, user: User, team_id: uuid.UUID
) -> tuple[Team, MemberRole]:
    """The team and the caller's role in it; 404 unless the caller is a member (or an admin)."""
    team = await db.get(Team, team_id)
    membership = await db.get(TeamMember, (team_id, user.id)) if team else None
    if team is None or (membership is None and not user.is_admin):
        raise not_found("Team not found")
    if user.is_admin:
        return team, MemberRole.MANAGER
    return team, MemberRole(membership.role)


async def to_team_outs(db: AsyncSession, user: User, teams: list[Team]) -> list[TeamOut]:
    ids = [team.id for team in teams]
    if not ids:
        return []
    counts = dict(
        (
            await db.execute(
                select(TeamMember.team_id, func.count())
                .where(TeamMember.team_id.in_(ids))
                .group_by(TeamMember.team_id)
            )
        ).all()
    )
    my_roles = dict(
        (
            await db.execute(
                select(TeamMember.team_id, TeamMember.role).where(
                    TeamMember.team_id.in_(ids), TeamMember.user_id == user.id
                )
            )
        ).all()
    )
    default_role = MemberRole.MANAGER if user.is_admin else MemberRole.MEMBER
    return [
        TeamOut(
            id=team.id,
            name=team.name,
            description=team.description,
            my_role=my_roles.get(team.id, default_role),
            member_count=counts.get(team.id, 0),
            created_at=team.created_at,
        )
        for team in teams
    ]


async def to_team_detail(db: AsyncSession, user: User, team: Team) -> TeamDetailOut:
    (summary,) = await to_team_outs(db, user, [team])
    members = await db.scalars(
        select(TeamMember).where(TeamMember.team_id == team.id).order_by(TeamMember.joined_at)
    )
    assigned = await db.execute(
        select(Project.id, Project.name, Project.color)
        .join(ProjectTeam, ProjectTeam.project_id == Project.id)
        .where(ProjectTeam.team_id == team.id)
        .order_by(Project.name)
    )
    return TeamDetailOut(
        **summary.model_dump(),
        members=[TeamMemberOut.model_validate(member) for member in members],
        projects=[ProjectRef(id=pid, name=name, color=color) for pid, name, color in assigned],
    )


async def team_project_ids(db: AsyncSession, team_id: uuid.UUID) -> list[uuid.UUID]:
    return list(
        await db.scalars(select(ProjectTeam.project_id).where(ProjectTeam.team_id == team_id))
    )


async def ensure_another_manager(db: AsyncSession, team_id: uuid.UUID, user_id: uuid.UUID) -> None:
    others = await db.scalar(
        select(func.count())
        .select_from(TeamMember)
        .where(
            TeamMember.team_id == team_id,
            TeamMember.role == MemberRole.MANAGER.value,
            TeamMember.user_id != user_id,
        )
    )
    if not others:
        raise conflict("last_manager", "A team must keep at least one manager")


async def announce_membership_change(
    db: AsyncSession, team_id: uuid.UUID, audiences: dict[uuid.UUID, set[uuid.UUID]] | None = None
) -> list[uuid.UUID]:
    """Tell the team's projects that their member list changed (clients refetch)."""
    project_ids = await team_project_ids(db, team_id) if audiences is None else list(audiences)
    for project_id in project_ids:
        await events.emit_to_project(
            db,
            project_id,
            "project.updated",
            {},
            audience=audiences[project_id] if audiences else None,
        )
    return project_ids


async def remove_member(
    db: AsyncSession, team: Team, membership: TeamMember, actor: User
) -> list[uuid.UUID]:
    """Remove a member (or let them leave). Returns the ids of the affected projects."""
    project_ids = await team_project_ids(db, team.id)
    audiences = await access.project_audiences(db, project_ids)
    removed = membership.user
    await db.delete(membership)
    await db.flush()
    # Losing the team may mean losing project access: their tasks there become unassigned.
    await projects.unassign_tasks_without_access(db, project_ids)
    notify(
        db,
        [removed.id],
        "team_removed",
        {"team_id": str(team.id), "team_name": team.name},
        actor=actor,
    )
    verb = "left" if removed.id == actor.id else "was removed from"
    activity.log(
        db,
        "team.member_removed",
        f"{removed.username} {verb} team '{team.name}'",
        user=actor,
        entity_type="team",
        entity_id=team.id,
    )
    await announce_membership_change(db, team.id, audiences)
    return project_ids


def reject_invitation(db: AsyncSession, invitation: TeamInvitation) -> None:
    """Mark an invitation rejected and tell the inviter (not committed)."""
    invitation.status = InvitationStatus.REJECTED.value
    invitation.responded_at = utcnow()
    team, invitee = invitation.team, invitation.invitee
    notify(
        db,
        [invitation.inviter_id],
        "invitation_rejected",
        {"team_id": str(team.id), "team_name": team.name},
        actor=invitee,
    )
    activity.log(
        db,
        "team.invitation_rejected",
        f"{invitee.username} declined team '{team.name}'",
        user=invitee,
        entity_type="team",
        entity_id=team.id,
    )


async def accept_invitation(db: AsyncSession, invitation: TeamInvitation) -> list[uuid.UUID]:
    """Mark an invitation accepted and add the invitee to the team."""
    invitation.status = InvitationStatus.ACCEPTED.value
    invitation.responded_at = utcnow()
    team, invitee = invitation.team, invitation.invitee
    if await db.get(TeamMember, (team.id, invitee.id)) is None:
        db.add(TeamMember(team_id=team.id, user_id=invitee.id, role=MemberRole.MEMBER.value))
    await db.flush()
    notify(
        db,
        [invitation.inviter_id],
        "invitation_accepted",
        {"team_id": str(team.id), "team_name": team.name},
        actor=invitee,
    )
    activity.log(
        db,
        "team.invitation_accepted",
        f"{invitee.username} joined team '{team.name}'",
        user=invitee,
        entity_type="team",
        entity_id=team.id,
    )
    project_ids = await announce_membership_change(db, team.id)
    joined = feed.public_user(invitee)
    already_direct = set(
        await db.scalars(
            select(ProjectMember.project_id).where(
                ProjectMember.user_id == invitee.id, ProjectMember.project_id.in_(project_ids)
            )
        )
    )
    for project_id in project_ids:
        if project_id in already_direct:  # was a member before joining the team
            continue
        feed.add(db, project_id, invitee, "member_joined", {"user": joined})
        await messages.post_system_message(db, project_id, "member_joined", user=joined)
    return project_ids

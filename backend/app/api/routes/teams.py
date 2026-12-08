"""Teams, team membership and invitations."""

import uuid

from fastapi import APIRouter, Response, status
from sqlalchemy import delete, select

from app.api.deps import DB, CurrentUser, demo_restricted
from app.api.responses import AUTHENTICATED, CONFLICT, PROTECTED
from app.core.errors import conflict, forbidden, invalid_field, not_found
from app.models import Team, TeamInvitation, TeamMember, User
from app.models.base import utcnow
from app.models.enums import InvitationStatus, MemberRole
from app.realtime import events
from app.schemas.teams import (
    InvitationOut,
    InviteIn,
    MemberRoleIn,
    TeamDetailOut,
    TeamIn,
    TeamMemberOut,
    TeamOut,
    TeamUpdateIn,
)
from app.services import access, activity, projects, teams
from app.services.notifications import notify
from app.services.outbox import commit

router = APIRouter(prefix="/teams", tags=["Teams"])
invitations_router = APIRouter(prefix="/invitations", tags=["Invitations"])


async def _managed_team(db, user: User, team_id: uuid.UUID, action: str) -> Team:
    """The team, provided the caller manages it (404 if invisible, 403 if only a member)."""
    team, role = await teams.get_team_role(db, user, team_id)
    if role != MemberRole.MANAGER:
        await activity.deny(
            user, f"Member tried to {action} in team '{team.name}'", "team", team.id
        )
        raise forbidden("Only a team manager can do this")
    return team


@router.get("", response_model=list[TeamOut], summary="List my teams", responses=AUTHENTICATED)
async def list_teams(user: CurrentUser, db: DB) -> list[TeamOut]:
    mine = await db.scalars(
        select(Team)
        .join(TeamMember, TeamMember.team_id == Team.id)
        .where(TeamMember.user_id == user.id)
        .order_by(Team.created_at.desc())
    )
    return await teams.to_team_outs(db, user, list(mine))


@router.post(
    "",
    response_model=TeamDetailOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create a team",
    description="The creator becomes the team manager.",
    responses=AUTHENTICATED,
)
async def create_team(payload: TeamIn, user: CurrentUser, db: DB) -> TeamDetailOut:
    team = Team(
        id=uuid.uuid4(), name=payload.name, description=payload.description, created_by_id=user.id
    )
    db.add(team)
    await db.flush()
    db.add(TeamMember(team_id=team.id, user_id=user.id, role=MemberRole.MANAGER.value))
    await db.flush()
    await db.refresh(team)
    activity.log(
        db,
        "team.created",
        f"Team '{team.name}' created",
        user=user,
        entity_type="team",
        entity_id=team.id,
    )
    result = await teams.to_team_detail(db, user, team)
    await commit(db)
    return result


@router.get("/{team_id}", response_model=TeamDetailOut, summary="Get a team", responses=PROTECTED)
async def get_team(team_id: uuid.UUID, user: CurrentUser, db: DB) -> TeamDetailOut:
    team, _ = await teams.get_team_role(db, user, team_id)
    return await teams.to_team_detail(db, user, team)


@router.patch(
    "/{team_id}",
    response_model=TeamDetailOut,
    summary="Edit a team (team manager)",
    responses=PROTECTED,
)
async def update_team(
    team_id: uuid.UUID, payload: TeamUpdateIn, user: CurrentUser, db: DB
) -> TeamDetailOut:
    team = await _managed_team(db, user, team_id, "edit the team")
    fields = {k: v for k, v in payload.model_dump(exclude_unset=True).items() if v is not None}
    changed = [name for name, value in fields.items() if getattr(team, name) != value]
    for name in changed:
        setattr(team, name, fields[name])
    if changed:
        activity.log(
            db,
            "team.updated",
            f"Team '{team.name}' updated: {', '.join(sorted(changed))}",
            user=user,
            entity_type="team",
            entity_id=team.id,
        )
        await teams.announce_membership_change(db, team.id)
    result = await teams.to_team_detail(db, user, team)
    await commit(db)
    return result


@router.delete(
    "/{team_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a team (team manager)",
    description="Members lose the project access they had through this team.",
    responses=PROTECTED,
)
async def delete_team(team_id: uuid.UUID, user: CurrentUser, db: DB) -> Response:
    team = await _managed_team(db, user, team_id, "delete the team")
    project_ids = await teams.team_project_ids(db, team.id)
    audiences = await access.project_audiences(db, project_ids)
    member_ids = list(
        await db.scalars(select(TeamMember.user_id).where(TeamMember.team_id == team.id))
    )
    await db.execute(delete(Team).where(Team.id == team.id))
    await projects.unassign_tasks_without_access(db, project_ids)
    notify(
        db,
        member_ids,
        "team_removed",
        {"team_id": str(team.id), "team_name": team.name},
        actor=user,
    )
    activity.log(
        db,
        "team.deleted",
        f"Team '{team.name}' deleted",
        user=user,
        entity_type="team",
        entity_id=team.id,
    )
    await teams.announce_membership_change(db, team.id, audiences)
    await commit(db)
    await events.broadcast_presence(db, project_ids)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- Invitations of one team ------------------------------------------------------------------


@router.get(
    "/{team_id}/invitations",
    response_model=list[InvitationOut],
    summary="List pending invitations of a team (team manager)",
    responses=PROTECTED,
)
async def list_team_invitations(
    team_id: uuid.UUID, user: CurrentUser, db: DB
) -> list[TeamInvitation]:
    team = await _managed_team(db, user, team_id, "view invitations")
    found = await db.scalars(
        select(TeamInvitation)
        .where(
            TeamInvitation.team_id == team.id,
            TeamInvitation.status == InvitationStatus.PENDING.value,
        )
        .order_by(TeamInvitation.created_at.desc())
    )
    return list(found)


@router.post(
    "/{team_id}/invitations",
    response_model=InvitationOut,
    status_code=status.HTTP_201_CREATED,
    summary="Invite a user to a team (team manager)",
    description="409 `already_member` if the user is in the team, 409 `already_invited` if an "
    "invitation is pending. In a demo sandbox only sample teammates can be invited; they "
    "accept immediately.",
    responses={**PROTECTED, **CONFLICT},
)
async def invite(
    team_id: uuid.UUID, payload: InviteIn, user: CurrentUser, db: DB
) -> TeamInvitation:
    team = await _managed_team(db, user, team_id, "invite a user")
    invitee = await db.get(User, payload.user_id)
    if invitee is None or not invitee.is_active or invitee.is_demo or invitee.id == user.id:
        raise invalid_field("user_id", "invalid_value", "User not found")
    if user.is_demo and not invitee.is_sample:
        raise demo_restricted("Demo accounts can only invite the sample teammates")
    if invitee.is_sample and not user.is_demo:
        raise invalid_field("user_id", "invalid_value", "User not found")
    if await db.get(TeamMember, (team.id, invitee.id)) is not None:
        raise conflict("already_member", "This user is already a member of the team")
    pending = await db.scalar(
        select(TeamInvitation.id).where(
            TeamInvitation.team_id == team.id,
            TeamInvitation.invitee_id == invitee.id,
            TeamInvitation.status == InvitationStatus.PENDING.value,
        )
    )
    if pending is not None:
        raise conflict("already_invited", "This user already has a pending invitation")

    invitation = TeamInvitation(
        id=uuid.uuid4(),
        team_id=team.id,
        inviter_id=user.id,
        invitee_id=invitee.id,
        created_at=utcnow(),
    )
    db.add(invitation)
    await db.flush()
    await db.refresh(invitation)
    notify(
        db,
        [invitee.id],
        "team_invitation",
        {"invitation_id": str(invitation.id), "team_id": str(team.id), "team_name": team.name},
        actor=user,
    )
    activity.log(
        db,
        "team.invitation_sent",
        f"{invitee.username} invited to team '{team.name}'",
        user=user,
        entity_type="team",
        entity_id=team.id,
    )
    project_ids: list[uuid.UUID] = []
    if invitee.is_sample:
        # Sample teammates cannot log in, so they say yes right away to keep the demo flowing.
        project_ids = await teams.accept_invitation(db, invitation)
    await commit(db)
    await events.broadcast_presence(db, project_ids)
    return invitation


@router.delete(
    "/{team_id}/invitations/{invitation_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Cancel a pending invitation (team manager)",
    responses=PROTECTED,
)
async def cancel_invitation(
    team_id: uuid.UUID, invitation_id: uuid.UUID, user: CurrentUser, db: DB
) -> Response:
    team = await _managed_team(db, user, team_id, "cancel an invitation")
    invitation = await db.get(TeamInvitation, invitation_id)
    if (
        invitation is None
        or invitation.team_id != team.id
        or invitation.status != InvitationStatus.PENDING.value
    ):
        raise not_found("Invitation not found")
    invitation.status = InvitationStatus.CANCELLED.value
    invitation.responded_at = utcnow()
    await commit(db)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- Members ---------------------------------------------------------------------------------


async def _get_member(db, team_id: uuid.UUID, user_id: uuid.UUID) -> TeamMember:
    membership = await db.get(TeamMember, (team_id, user_id))
    if membership is None:
        raise not_found("This user is not a member of the team")
    return membership


@router.patch(
    "/{team_id}/members/{user_id}",
    response_model=TeamMemberOut,
    summary="Change a member's team role (team manager)",
    responses={**PROTECTED, **CONFLICT},
)
async def update_member_role(
    team_id: uuid.UUID, user_id: uuid.UUID, payload: MemberRoleIn, user: CurrentUser, db: DB
) -> TeamMember:
    team = await _managed_team(db, user, team_id, "change a member's role")
    membership = await _get_member(db, team.id, user_id)
    if membership.role == MemberRole.MANAGER and payload.role != MemberRole.MANAGER:
        await teams.ensure_another_manager(db, team.id, user_id)
    if membership.role != payload.role:
        membership.role = payload.role
        activity.log(
            db,
            "team.updated",
            f"{membership.user.username} is now {payload.role} of team '{team.name}'",
            user=user,
            entity_type="team",
            entity_id=team.id,
        )
        await commit(db)
    return membership


@router.delete(
    "/{team_id}/members/{user_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Remove a member (team manager) or leave the team",
    description="The last manager cannot leave (409 `last_manager`).",
    responses={**PROTECTED, **CONFLICT},
)
async def remove_member(
    team_id: uuid.UUID, user_id: uuid.UUID, user: CurrentUser, db: DB
) -> Response:
    if user_id == user.id:
        team, _ = await teams.get_team_role(db, user, team_id)
    else:
        team = await _managed_team(db, user, team_id, "remove a member")
    membership = await _get_member(db, team.id, user_id)
    if membership.role == MemberRole.MANAGER:
        await teams.ensure_another_manager(db, team.id, user_id)
    project_ids = await teams.remove_member(db, team, membership, user)
    await commit(db)
    await events.broadcast_presence(db, project_ids)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- My invitations ---------------------------------------------------------------------------


async def _my_pending_invitation(db, user: User, invitation_id: uuid.UUID) -> TeamInvitation:
    invitation = await db.get(TeamInvitation, invitation_id)
    if (
        invitation is None
        or invitation.invitee_id != user.id
        or invitation.status != InvitationStatus.PENDING.value
    ):
        raise not_found("Invitation not found")
    return invitation


@invitations_router.get(
    "",
    response_model=list[InvitationOut],
    summary="List my pending invitations",
    responses=AUTHENTICATED,
)
async def list_my_invitations(user: CurrentUser, db: DB) -> list[TeamInvitation]:
    found = await db.scalars(
        select(TeamInvitation)
        .where(
            TeamInvitation.invitee_id == user.id,
            TeamInvitation.status == InvitationStatus.PENDING.value,
        )
        .order_by(TeamInvitation.created_at.desc())
    )
    return list(found)


@invitations_router.post(
    "/{invitation_id}/accept",
    response_model=InvitationOut,
    summary="Accept an invitation and join the team",
    responses=PROTECTED,
)
async def accept_invitation(invitation_id: uuid.UUID, user: CurrentUser, db: DB) -> TeamInvitation:
    invitation = await _my_pending_invitation(db, user, invitation_id)
    project_ids = await teams.accept_invitation(db, invitation)
    await commit(db)
    await events.broadcast_presence(db, project_ids)
    return invitation


@invitations_router.post(
    "/{invitation_id}/reject",
    response_model=InvitationOut,
    summary="Reject an invitation",
    responses=PROTECTED,
)
async def reject_invitation(invitation_id: uuid.UUID, user: CurrentUser, db: DB) -> TeamInvitation:
    invitation = await _my_pending_invitation(db, user, invitation_id)
    invitation.status = InvitationStatus.REJECTED.value
    invitation.responded_at = utcnow()
    team = invitation.team
    notify(
        db,
        [invitation.inviter_id],
        "invitation_rejected",
        {"team_id": str(team.id), "team_name": team.name},
        actor=user,
    )
    activity.log(
        db,
        "team.invitation_rejected",
        f"{user.username} declined team '{team.name}'",
        user=user,
        entity_type="team",
        entity_id=team.id,
    )
    await commit(db)
    return invitation

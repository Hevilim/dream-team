"""Projects: CRUD, members, assigned teams and the progress dashboard."""

import uuid
from typing import Literal

from fastapi import APIRouter, Query, Response, status
from sqlalchemy import delete, func, select

from app.api.deps import (
    DB,
    CurrentUser,
    ProjectManage,
    ProjectView,
    demo_restricted,
    ensure_manager,
)
from app.api.responses import AUTHENTICATED, CONFLICT, PROTECTED
from app.core.errors import conflict, invalid_field, not_found
from app.models import Project, ProjectFile, ProjectMember, ProjectTeam, Team, TeamMember, User
from app.models.enums import MemberRole
from app.models.project import DEFAULT_COLOR
from app.realtime import events
from app.schemas.projects import (
    AddMemberIn,
    AssignTeamIn,
    DashboardOut,
    ProjectIn,
    ProjectMemberOut,
    ProjectOut,
    ProjectUpdateIn,
)
from app.schemas.teams import MemberRoleIn, TeamOut
from app.schemas.users import UserPublic
from app.services import access, activity, feed, messages, projects, storage, teams, templates
from app.services.notifications import notify
from app.services.outbox import commit, get_outbox

router = APIRouter(prefix="/projects", tags=["Projects"])


@router.get(
    "",
    response_model=list[ProjectOut],
    summary="List the projects I can access",
    responses=AUTHENTICATED,
)
async def list_projects(
    user: CurrentUser,
    db: DB,
    status_filter: Literal["active", "archived"] | None = Query(None, alias="status"),
) -> list[ProjectOut]:
    found = await projects.list_projects(db, user, status_filter)
    return await projects.to_project_outs(db, user, found)


@router.post(
    "",
    response_model=ProjectOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create a project",
    description="The creator becomes the project's owner and first manager. With `template_key` "
    "(see `GET /templates`) the project starts with the template's labels, tasks and a starter "
    "note, written in the creator's language; task deadlines are spread between `start_date` "
    "and `deadline`.",
    responses=AUTHENTICATED,
)
async def create_project(payload: ProjectIn, user: CurrentUser, db: DB) -> ProjectOut:
    template = templates.get_template(payload.template_key) if payload.template_key else None
    project = Project(
        id=uuid.uuid4(),
        name=payload.name,
        description=payload.description,
        start_date=payload.start_date,
        deadline=payload.deadline,
        color=payload.color or DEFAULT_COLOR,
        owner_id=user.id,
    )
    db.add(project)
    await db.flush()
    # Project and its first membership are written in one transaction (NFR-24).
    db.add(ProjectMember(project_id=project.id, user_id=user.id, role=MemberRole.MANAGER.value))
    await db.flush()
    description = f"Project '{project.name}' created"
    feed_data = {"project_name": project.name}
    if template is not None:
        # Labels, tasks and the starter note join the same transaction, without per-task noise.
        created = await templates.apply_template(db, project, user, template)
        description += f" from template '{template.key}' ({len(created)} tasks)"
        feed_data["template_key"] = template.key
    await db.refresh(project)
    activity.log(
        db,
        "project.created",
        description,
        user=user,
        entity_type="project",
        entity_id=project.id,
    )
    feed.add(db, project.id, user, "project_created", feed_data)
    await messages.post_system_message(
        db, project.id, "project_created", user=feed.public_user(user)
    )
    result = await projects.to_project_out(db, user, project)
    await commit(db)
    return result


@router.get(
    "/{project_id}", response_model=ProjectOut, summary="Get a project", responses=PROTECTED
)
async def get_project(project_access: ProjectView, db: DB) -> ProjectOut:
    return await projects.to_project_out(db, project_access.user, project_access.project)


@router.patch(
    "/{project_id}",
    response_model=ProjectOut,
    summary="Edit a project (manager)",
    responses=PROTECTED,
)
async def update_project(
    payload: ProjectUpdateIn, project_access: ProjectManage, db: DB
) -> ProjectOut:
    project = project_access.project
    fields = payload.model_dump(exclude_unset=True)
    for name, value in fields.items():
        if value is None:
            raise invalid_field(name, "required")
    start = fields.get("start_date", project.start_date)
    deadline = fields.get("deadline", project.deadline)
    if deadline < start:
        raise invalid_field(
            "deadline", "deadline_before_start", "Deadline cannot be before the start date"
        )

    changed = [name for name, value in fields.items() if getattr(project, name) != value]
    for name in changed:
        setattr(project, name, fields[name])
    if changed:
        await db.flush()
        activity.log(
            db,
            "project.updated",
            f"Project '{project.name}' updated: {', '.join(sorted(changed))}",
            user=project_access.user,
            entity_type="project",
            entity_id=project.id,
        )
        await events.emit_to_project(db, project.id, "project.updated", {})
    result = await projects.to_project_out(db, project_access.user, project)
    await commit(db)
    return result


@router.delete(
    "/{project_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a project with its tasks, files and messages (manager)",
    responses=PROTECTED,
)
async def delete_project(project_access: ProjectManage, db: DB) -> Response:
    project = project_access.project
    audience = await access.project_member_ids(db, project.id)
    stored = await db.scalars(
        select(ProjectFile.storage_name).where(ProjectFile.project_id == project.id)
    )
    get_outbox(db).files_to_delete.extend(storage.file_path(name) for name in stored)

    # Tasks, files, messages, memberships and reports go with it (ON DELETE CASCADE).
    await db.execute(delete(Project).where(Project.id == project.id))
    activity.log(
        db,
        "project.deleted",
        f"Project '{project.name}' deleted",
        user=project_access.user,
        entity_type="project",
        entity_id=project.id,
    )
    await events.emit_to_project(db, project.id, "project.deleted", {}, audience=audience)
    await commit(db)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- Members ---------------------------------------------------------------------------------


@router.get(
    "/{project_id}/members",
    response_model=list[ProjectMemberOut],
    summary="List effective members (direct and through teams)",
    responses=PROTECTED,
)
async def list_members(project_access: ProjectView, db: DB) -> list[ProjectMemberOut]:
    return await projects.effective_members(db, project_access.project.id)


async def _get_membership(db, project_id: uuid.UUID, user_id: uuid.UUID) -> ProjectMember:
    membership = await db.get(ProjectMember, (project_id, user_id))
    if membership is None:
        raise not_found("This user is not a direct member of the project")
    return membership


async def _ensure_another_manager(db, project_id: uuid.UUID, user_id: uuid.UUID) -> None:
    """Refuse to remove or demote the only manager of a project."""
    others = await db.scalar(
        select(func.count())
        .select_from(ProjectMember)
        .where(
            ProjectMember.project_id == project_id,
            ProjectMember.role == MemberRole.MANAGER.value,
            ProjectMember.user_id != user_id,
        )
    )
    if not others:
        raise conflict("last_manager", "A project must keep at least one manager")


@router.post(
    "/{project_id}/members",
    response_model=ProjectMemberOut,
    status_code=status.HTTP_201_CREATED,
    summary="Add a member directly (manager)",
    responses={**PROTECTED, **CONFLICT},
)
async def add_member(
    payload: AddMemberIn, project_access: ProjectManage, db: DB
) -> ProjectMemberOut:
    project, actor = project_access.project, project_access.user
    user = await db.get(User, payload.user_id)
    if user is None or not user.is_active or user.is_demo:
        raise invalid_field("user_id", "invalid_value", "User not found")
    if actor.is_demo and not user.is_sample:
        raise demo_restricted("Demo accounts can only add the sample teammates")
    if user.is_sample and not actor.is_demo:  # sample teammates exist only inside demo sandboxes
        raise invalid_field("user_id", "invalid_value", "User not found")
    if await db.get(ProjectMember, (project.id, user.id)) is not None:
        raise conflict("already_member", "This user is already a project member")

    membership = ProjectMember(project_id=project.id, user_id=user.id, role=payload.role)
    db.add(membership)
    await db.flush()
    await db.refresh(membership)
    notify(
        db,
        [user.id],
        "project_added",
        {"project_id": str(project.id), "project_name": project.name},
        actor=actor,
    )
    activity.log(
        db,
        "project.member_added",
        f"{user.username} added to project '{project.name}' as {payload.role}",
        user=actor,
        entity_type="project",
        entity_id=project.id,
    )
    feed.add(db, project.id, actor, "member_joined", {"user": feed.public_user(user)})
    await messages.post_system_message(db, project.id, "member_joined", user=feed.public_user(user))
    await events.emit_to_project(db, project.id, "project.updated", {})
    await commit(db)
    await events.broadcast_presence(db, [project.id])
    return ProjectMemberOut(
        user=UserPublic.model_validate(user),
        role=membership.role,
        source="direct",
        team=None,
        joined_at=membership.joined_at,
    )


@router.patch(
    "/{project_id}/members/{user_id}",
    response_model=ProjectMemberOut,
    summary="Change a member's project role (manager)",
    responses={**PROTECTED, **CONFLICT},
)
async def update_member_role(
    user_id: uuid.UUID, payload: MemberRoleIn, project_access: ProjectManage, db: DB
) -> ProjectMemberOut:
    project = project_access.project
    membership = await _get_membership(db, project.id, user_id)
    if membership.role == MemberRole.MANAGER and payload.role != MemberRole.MANAGER:
        await _ensure_another_manager(db, project.id, user_id)
    if membership.role != payload.role:
        membership.role = payload.role
        activity.log(
            db,
            "project.updated",
            f"{membership.user.username} is now {payload.role} of project '{project.name}'",
            user=project_access.user,
            entity_type="project",
            entity_id=project.id,
        )
        await events.emit_to_project(db, project.id, "project.updated", {})
        await commit(db)
    return ProjectMemberOut(
        user=UserPublic.model_validate(membership.user),
        role=membership.role,
        source="direct",
        team=None,
        joined_at=membership.joined_at,
    )


@router.delete(
    "/{project_id}/members/{user_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Remove a direct member (manager), or leave the project",
    description="If the user loses access to the project, their tasks in it become unassigned.",
    responses={**PROTECTED, **CONFLICT},
)
async def remove_member(user_id: uuid.UUID, project_access: ProjectView, db: DB) -> Response:
    project, actor = project_access.project, project_access.user
    if user_id != actor.id:
        await ensure_manager(project_access, "remove a member")
    membership = await _get_membership(db, project.id, user_id)
    if membership.role == MemberRole.MANAGER:
        await _ensure_another_manager(db, project.id, user_id)

    audience = await access.project_member_ids(db, project.id)
    username = membership.user.username
    removed = feed.public_user(membership.user)
    await db.delete(membership)
    await db.flush()
    await projects.unassign_tasks_without_access(db, [project.id])
    if not await access.is_project_member(db, project.id, user_id):  # no access via a team left
        feed.add(db, project.id, actor, "member_left", {"user": removed})
        await messages.post_system_message(db, project.id, "member_left", user=removed)
    activity.log(
        db,
        "project.member_removed",
        f"{username} removed from project '{project.name}'",
        user=actor,
        entity_type="project",
        entity_id=project.id,
    )
    await events.emit_to_project(db, project.id, "project.updated", {}, audience=audience)
    await commit(db)
    await events.broadcast_presence(db, [project.id])
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- Teams -----------------------------------------------------------------------------------


@router.get(
    "/{project_id}/teams",
    response_model=list[TeamOut],
    summary="List the teams assigned to a project",
    responses=PROTECTED,
)
async def list_project_teams(project_access: ProjectView, db: DB) -> list[TeamOut]:
    assigned = await db.scalars(
        select(Team)
        .join(ProjectTeam, ProjectTeam.team_id == Team.id)
        .where(ProjectTeam.project_id == project_access.project.id)
        .order_by(Team.name)
    )
    return await teams.to_team_outs(db, project_access.user, list(assigned))


@router.post(
    "/{project_id}/teams",
    response_model=TeamOut,
    status_code=status.HTTP_201_CREATED,
    summary="Assign a team to a project (manager)",
    description="The caller must manage the project and belong to the team. Every team member "
    "gets member access to the project.",
    responses={**PROTECTED, **CONFLICT},
)
async def assign_team(payload: AssignTeamIn, project_access: ProjectManage, db: DB) -> TeamOut:
    project, actor = project_access.project, project_access.user
    team = await db.get(Team, payload.team_id)
    belongs = team is not None and (
        actor.is_admin or await db.get(TeamMember, (team.id, actor.id)) is not None
    )
    if not belongs:
        raise not_found("Team not found")
    if await db.get(ProjectTeam, (project.id, team.id)) is not None:
        raise conflict("already_assigned", "This team is already assigned to the project")

    before = await access.project_member_ids(db, project.id)
    db.add(ProjectTeam(project_id=project.id, team_id=team.id))
    await db.flush()
    after = await access.project_member_ids(db, project.id)
    notify(
        db,
        after - before,
        "project_added",
        {"project_id": str(project.id), "project_name": project.name},
        actor=actor,
    )
    activity.log(
        db,
        "project.team_assigned",
        f"Team '{team.name}' assigned to project '{project.name}'",
        user=actor,
        entity_type="project",
        entity_id=project.id,
    )
    await events.emit_to_project(db, project.id, "project.updated", {}, audience=after)
    (result,) = await teams.to_team_outs(db, actor, [team])
    await commit(db)
    await events.broadcast_presence(db, [project.id])
    return result


@router.delete(
    "/{project_id}/teams/{team_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Unassign a team from a project (manager)",
    responses=PROTECTED,
)
async def unassign_team(team_id: uuid.UUID, project_access: ProjectManage, db: DB) -> Response:
    project = project_access.project
    link = await db.get(ProjectTeam, (project.id, team_id))
    if link is None:
        raise not_found("This team is not assigned to the project")
    team = await db.get(Team, team_id)
    audience = await access.project_member_ids(db, project.id)
    await db.delete(link)
    await db.flush()
    await projects.unassign_tasks_without_access(db, [project.id])
    activity.log(
        db,
        "project.team_unassigned",
        f"Team '{team.name}' unassigned from project '{project.name}'",
        user=project_access.user,
        entity_type="project",
        entity_id=project.id,
    )
    await events.emit_to_project(db, project.id, "project.updated", {}, audience=audience)
    await commit(db)
    await events.broadcast_presence(db, [project.id])
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- Dashboard -------------------------------------------------------------------------------


@router.get(
    "/{project_id}/dashboard",
    response_model=DashboardOut,
    summary="Project dashboard: overall and per-member progress",
    description="`Progress = N_done / N_total * 100` for the project and for each member "
    "(0 % when there are no tasks).",
    responses=PROTECTED,
)
async def get_dashboard(project_access: ProjectView, db: DB) -> DashboardOut:
    return await projects.build_dashboard(db, project_access)

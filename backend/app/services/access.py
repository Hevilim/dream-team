"""Who may see and manage what.

Project access = direct project member **or** member of a team assigned to the project **or**
global admin. Access that comes only through a team carries the project role ``member``.
"""

import uuid
from dataclasses import dataclass

from sqlalchemy import Select, and_, exists, select, union
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Project, ProjectMember, ProjectTeam, TeamMember, User
from app.models.enums import MemberRole


@dataclass(frozen=True, slots=True)
class ProjectAccess:
    """A project together with the caller's effective role in it."""

    project: Project
    user: User
    role: MemberRole

    @property
    def is_manager(self) -> bool:
        return self.role == MemberRole.MANAGER


def member_project_ids(user_id: uuid.UUID) -> Select:
    """IDs of projects the user belongs to directly or through a team."""
    direct = select(ProjectMember.project_id).where(ProjectMember.user_id == user_id)
    via_team = (
        select(ProjectTeam.project_id)
        .join(TeamMember, TeamMember.team_id == ProjectTeam.team_id)
        .where(TeamMember.user_id == user_id)
    )
    return union(direct, via_team)


def accessible_project_ids(user: User) -> Select:
    """IDs of every project the user may open (admins: all of them)."""
    if user.is_admin:
        return select(Project.id)
    return member_project_ids(user.id)


def _team_access_exists(project_id, user_id):
    return exists().where(
        ProjectTeam.project_id == project_id,
        TeamMember.team_id == ProjectTeam.team_id,
        TeamMember.user_id == user_id,
    )


async def get_project_access(
    db: AsyncSession, user: User, project_id: uuid.UUID
) -> ProjectAccess | None:
    """Resolve the caller's access to one project in a single query; ``None`` = no access."""
    row = (
        await db.execute(
            select(Project, ProjectMember.role, _team_access_exists(Project.id, user.id))
            .outerjoin(
                ProjectMember,
                and_(ProjectMember.project_id == Project.id, ProjectMember.user_id == user.id),
            )
            .where(Project.id == project_id)
        )
    ).first()
    if row is None:
        return None
    project, direct_role, via_team = row
    if user.is_admin:
        return ProjectAccess(project, user, MemberRole.MANAGER)
    if direct_role is not None:
        return ProjectAccess(project, user, MemberRole(direct_role))
    if via_team:
        return ProjectAccess(project, user, MemberRole.MEMBER)
    return None


def effective_member_rows(project_ids) -> Select:
    """``(project_id, user_id)`` for everyone with membership-based access to the projects."""
    direct = select(ProjectMember.project_id, ProjectMember.user_id).where(
        ProjectMember.project_id.in_(project_ids)
    )
    via_team = (
        select(ProjectTeam.project_id, TeamMember.user_id)
        .join(TeamMember, TeamMember.team_id == ProjectTeam.team_id)
        .where(ProjectTeam.project_id.in_(project_ids))
    )
    return union(direct, via_team)


async def project_member_ids(db: AsyncSession, project_id: uuid.UUID) -> set[uuid.UUID]:
    rows = await db.execute(effective_member_rows([project_id]))
    return {user_id for _, user_id in rows}


async def project_audiences(
    db: AsyncSession, project_ids: list[uuid.UUID]
) -> dict[uuid.UUID, set[uuid.UUID]]:
    """Member ids per project, for several projects at once."""
    audiences: dict[uuid.UUID, set[uuid.UUID]] = {project_id: set() for project_id in project_ids}
    if project_ids:
        for project_id, user_id in await db.execute(effective_member_rows(project_ids)):
            audiences[project_id].add(user_id)
    return audiences


async def project_manager_ids(db: AsyncSession, project_id: uuid.UUID) -> set[uuid.UUID]:
    rows = await db.scalars(
        select(ProjectMember.user_id).where(
            ProjectMember.project_id == project_id,
            ProjectMember.role == MemberRole.MANAGER.value,
        )
    )
    return set(rows)


async def is_project_member(db: AsyncSession, project_id: uuid.UUID, user_id: uuid.UUID) -> bool:
    """True if the user reaches the project through membership (direct or team)."""
    direct = exists().where(
        ProjectMember.project_id == project_id, ProjectMember.user_id == user_id
    )
    return bool(await db.scalar(select(direct | _team_access_exists(project_id, user_id))))

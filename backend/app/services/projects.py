"""Project queries: serialisation with progress, effective members, dashboard and portfolio.

All progress numbers come from SQL aggregates (one ``GROUP BY`` per screen), never from loading
tasks into Python, so the cost of a page does not grow with the number of tasks (NFR-05).
"""

import uuid
from datetime import date, timedelta

from sqlalchemy import and_, exists, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    ChatRead,
    Message,
    Project,
    ProjectMember,
    ProjectStar,
    ProjectTeam,
    Task,
    Team,
    TeamMember,
    User,
)
from app.models.base import utcnow
from app.models.enums import (
    Health,
    MemberRole,
    MessageKind,
    Priority,
    ProjectStatus,
    TaskStatus,
)
from app.schemas.projects import (
    DashboardOut,
    DayCount,
    MemberProgress,
    PortfolioOut,
    PortfolioProject,
    PortfolioTotals,
    PriorityCounts,
    Progress,
    ProjectMemberOut,
    ProjectOut,
    WorkloadItem,
)
from app.schemas.tasks import TaskOut
from app.schemas.teams import TeamRef
from app.schemas.users import UserPublic
from app.services import access
from app.services.access import ProjectAccess

DASHBOARD_DAYS = 14
UPCOMING_LIMIT = 8
PORTFOLIO_OVERDUE_LIMIT = 20


def today() -> date:
    """The current date in UTC; the reference for "overdue" and "days left"."""
    return utcnow().date()


def is_overdue():
    """SQL condition: an open task whose deadline has passed."""
    return and_(Task.status != TaskStatus.DONE.value, Task.deadline < today())


def progress_columns() -> tuple:
    """Aggregates in :meth:`Progress.of` order: total, done, in progress, not done, overdue."""
    return (
        func.count(Task.id),
        func.count(Task.id).filter(Task.status == TaskStatus.DONE.value),
        func.count(Task.id).filter(Task.status == TaskStatus.IN_PROGRESS.value),
        func.count(Task.id).filter(Task.status == TaskStatus.NOT_DONE.value),
        func.count(Task.id).filter(is_overdue()),
    )


async def progress_by_project(
    db: AsyncSession, project_ids: list[uuid.UUID]
) -> dict[uuid.UUID, Progress]:
    if not project_ids:
        return {}
    rows = await db.execute(
        select(Task.project_id, *progress_columns())
        .where(Task.project_id.in_(project_ids))
        .group_by(Task.project_id)
    )
    return {project_id: Progress.of(*counts) for project_id, *counts in rows}


async def member_counts(db: AsyncSession, project_ids: list[uuid.UUID]) -> dict[uuid.UUID, int]:
    if not project_ids:
        return {}
    members = access.effective_member_rows(project_ids).subquery()
    rows = await db.execute(
        select(members.c.project_id, func.count()).group_by(members.c.project_id)
    )
    return dict(rows.all())


async def roles_in_projects(
    db: AsyncSession, user: User, project_ids: list[uuid.UUID]
) -> dict[uuid.UUID, MemberRole]:
    """The caller's effective role per project (team-only access counts as ``member``)."""
    if user.is_admin:
        return dict.fromkeys(project_ids, MemberRole.MANAGER)
    roles = dict.fromkeys(project_ids, MemberRole.MEMBER)
    if project_ids:
        rows = await db.execute(
            select(ProjectMember.project_id, ProjectMember.role).where(
                ProjectMember.user_id == user.id, ProjectMember.project_id.in_(project_ids)
            )
        )
        roles.update({project_id: MemberRole(role) for project_id, role in rows})
    return roles


async def unread_counts(
    db: AsyncSession, user: User, project_ids: list[uuid.UUID]
) -> dict[uuid.UUID, int]:
    """Chat messages of other people that arrived after the caller last read each chat."""
    if not project_ids:
        return {}
    rows = await db.execute(
        select(Message.project_id, func.count())
        .outerjoin(
            ChatRead,
            and_(ChatRead.project_id == Message.project_id, ChatRead.user_id == user.id),
        )
        .where(
            Message.project_id.in_(project_ids),
            Message.sender_id != user.id,
            Message.kind != MessageKind.SYSTEM.value,
            ChatRead.last_read_at.is_(None) | (Message.created_at > ChatRead.last_read_at),
        )
        .group_by(Message.project_id)
    )
    return dict(rows.all())


async def starred_ids(db: AsyncSession, user: User, project_ids: list[uuid.UUID]) -> set[uuid.UUID]:
    if not project_ids:
        return set()
    rows = await db.scalars(
        select(ProjectStar.project_id).where(
            ProjectStar.user_id == user.id, ProjectStar.project_id.in_(project_ids)
        )
    )
    return set(rows)


async def to_project_outs(
    db: AsyncSession, user: User, projects: list[Project]
) -> list[ProjectOut]:
    """Serialise projects with the caller's role, counters and progress in five queries."""
    ids = [project.id for project in projects]
    progress = await progress_by_project(db, ids)
    counts = await member_counts(db, ids)
    roles = await roles_in_projects(db, user, ids)
    unread = await unread_counts(db, user, ids)
    starred = await starred_ids(db, user, ids)
    return [
        ProjectOut(
            id=project.id,
            name=project.name,
            description=project.description,
            start_date=project.start_date,
            deadline=project.deadline,
            color=project.color,
            status=project.status,
            owner=UserPublic.model_validate(project.owner),
            my_role=roles[project.id],
            member_count=counts.get(project.id, 0),
            progress=progress.get(project.id, Progress()),
            created_at=project.created_at,
            updated_at=project.updated_at,
            unread_messages=unread.get(project.id, 0),
            is_starred=project.id in starred,
            template_key=project.template_key,
        )
        for project in projects
    ]


async def to_project_out(db: AsyncSession, user: User, project: Project) -> ProjectOut:
    return (await to_project_outs(db, user, [project]))[0]


async def list_projects(
    db: AsyncSession,
    user: User,
    status: str | None = None,
    query_filter=None,
    limit: int | None = None,
) -> list[Project]:
    statement = select(Project).where(Project.id.in_(access.accessible_project_ids(user)))
    if status:
        statement = statement.where(Project.status == status)
    if query_filter is not None:
        statement = statement.where(query_filter)
    # Favourites first, then newest.
    is_starred = exists().where(
        ProjectStar.project_id == Project.id, ProjectStar.user_id == user.id
    )
    statement = statement.order_by(is_starred.desc(), Project.created_at.desc())
    if limit:
        statement = statement.limit(limit)
    return list(await db.scalars(statement))


async def effective_members(db: AsyncSession, project_id: uuid.UUID) -> list[ProjectMemberOut]:
    """Direct members plus members of assigned teams, de-duplicated (direct membership wins)."""
    members: dict[uuid.UUID, ProjectMemberOut] = {}
    direct = await db.scalars(
        select(ProjectMember)
        .where(ProjectMember.project_id == project_id)
        .order_by(ProjectMember.joined_at)
    )
    for membership in direct:
        members[membership.user_id] = ProjectMemberOut(
            user=UserPublic.model_validate(membership.user),
            role=membership.role,
            source="direct",
            team=None,
            joined_at=membership.joined_at,
        )
    via_team = await db.execute(
        select(TeamMember, Team)
        .join(Team, Team.id == TeamMember.team_id)
        .join(ProjectTeam, ProjectTeam.team_id == Team.id)
        .where(ProjectTeam.project_id == project_id)
        .order_by(TeamMember.joined_at)
    )
    for team_member, team in via_team:
        members.setdefault(
            team_member.user_id,
            ProjectMemberOut(
                user=UserPublic.model_validate(team_member.user),
                role=MemberRole.MEMBER,
                source="team",
                team=TeamRef.model_validate(team),
                joined_at=team_member.joined_at,
            ),
        )
    return list(members.values())


async def unassign_tasks_without_access(db: AsyncSession, project_ids: list[uuid.UUID]) -> None:
    """Clear the assignee of tasks whose assignee no longer has access to the project.

    Called after every membership change that can take access away (member removed, team
    unassigned, team member removed, team deleted), so tasks never point at outsiders.
    """
    if not project_ids:
        return
    is_direct_member = exists().where(
        ProjectMember.project_id == Task.project_id, ProjectMember.user_id == Task.assignee_id
    )
    is_team_member = exists().where(
        ProjectTeam.project_id == Task.project_id,
        TeamMember.team_id == ProjectTeam.team_id,
        TeamMember.user_id == Task.assignee_id,
    )
    await db.execute(
        update(Task)
        .where(
            Task.project_id.in_(project_ids),
            Task.assignee_id.is_not(None),
            ~is_direct_member,
            ~is_team_member,
        )
        .values(assignee_id=None)
        .execution_options(synchronize_session=False)
    )


def timeline(start_date: date, deadline: date, on: date | None = None) -> tuple[int, int]:
    """``(days_left, expected_percent)``: days to the deadline and share of the timeline elapsed."""
    on = on or today()
    days_left = (deadline - on).days
    duration = (deadline - start_date).days
    if duration <= 0:
        expected = 100 if on >= start_date else 0
    else:
        elapsed = (on - start_date).days
        expected = round(min(max(elapsed / duration, 0), 1) * 100)
    return days_left, expected


def compute_health(progress: Progress, days_left: int, expected_percent: int) -> Health:
    """Contract rule: compare actual progress with where the timeline says it should be."""
    open_tasks = progress.total - progress.done
    behind = expected_percent - progress.progress_percent
    if (days_left < 0 and open_tasks > 0) or behind > 30:
        return Health.OFF_TRACK
    if behind > 10 or progress.overdue > 0:
        return Health.AT_RISK
    return Health.ON_TRACK


async def build_dashboard(db: AsyncSession, project_access: ProjectAccess) -> DashboardOut:
    project = project_access.project
    current_day = today()

    per_assignee: dict[uuid.UUID | None, Progress] = {}
    totals = [0, 0, 0, 0, 0]
    rows = await db.execute(
        select(Task.assignee_id, *progress_columns())
        .where(Task.project_id == project.id)
        .group_by(Task.assignee_id)
    )
    for assignee_id, *counts in rows:
        per_assignee[assignee_id] = Progress.of(*counts)
        totals = [total + count for total, count in zip(totals, counts, strict=True)]

    members = await effective_members(db, project.id)

    by_priority = dict.fromkeys((p.value for p in Priority), 0)
    priority_rows = await db.execute(
        select(Task.priority, func.count())
        .where(Task.project_id == project.id, Task.status != TaskStatus.DONE.value)
        .group_by(Task.priority)
    )
    by_priority.update(dict(priority_rows.all()))

    first_day = current_day - timedelta(days=DASHBOARD_DAYS - 1)
    completed_day = func.date(func.timezone("UTC", Task.completed_at))
    completed_rows = await db.execute(
        select(completed_day, func.count())
        .where(
            Task.project_id == project.id,
            Task.status == TaskStatus.DONE.value,
            completed_day >= first_day,
        )
        .group_by(completed_day)
    )
    completed = dict(completed_rows.all())

    upcoming = await db.scalars(
        select(Task)
        .where(
            Task.project_id == project.id,
            Task.status != TaskStatus.DONE.value,
            Task.deadline.is_not(None),
        )
        .order_by(Task.deadline, Task.created_at)
        .limit(UPCOMING_LIMIT)
    )

    days_left, expected_percent = timeline(project.start_date, project.deadline, current_day)
    return DashboardOut(
        progress=Progress.of(*totals),
        members=[
            MemberProgress(
                user=member.user,
                role=member.role,
                progress=per_assignee.get(member.user.id, Progress()),
            )
            for member in members
        ],
        unassigned=per_assignee.get(None, Progress()),
        by_priority=PriorityCounts(**by_priority),
        completed_by_day=[
            DayCount(date=day, count=completed.get(day, 0))
            for day in (first_day + timedelta(days=offset) for offset in range(DASHBOARD_DAYS))
        ],
        upcoming=[TaskOut.model_validate(task) for task in upcoming],
        days_left=days_left,
        expected_percent=expected_percent,
    )


async def build_portfolio(db: AsyncSession, user: User) -> PortfolioOut:
    """Cross-project overview: admin sees all active projects, a manager those they manage."""
    statement = select(Project).where(Project.status == ProjectStatus.ACTIVE.value)
    if not user.is_admin:
        statement = statement.where(
            Project.id.in_(
                select(ProjectMember.project_id).where(
                    ProjectMember.user_id == user.id,
                    ProjectMember.role == MemberRole.MANAGER.value,
                )
            )
        )
    projects = list(await db.scalars(statement.order_by(Project.deadline)))
    project_ids = [project.id for project in projects]
    current_day = today()

    portfolio_projects = []
    for project_out in await to_project_outs(db, user, projects):
        days_left, expected_percent = timeline(
            project_out.start_date, project_out.deadline, current_day
        )
        portfolio_projects.append(
            PortfolioProject(
                **project_out.model_dump(),
                overdue_tasks=project_out.progress.overdue,
                days_left=days_left,
                expected_percent=expected_percent,
                health=compute_health(project_out.progress, days_left, expected_percent),
            )
        )

    overdue_tasks: list[Task] = []
    workload: list[WorkloadItem] = []
    distinct_members = 0
    if project_ids:
        overdue_tasks = list(
            await db.scalars(
                select(Task)
                .where(Task.project_id.in_(project_ids), is_overdue())
                .order_by(Task.deadline, Task.created_at)
                .limit(PORTFOLIO_OVERDUE_LIMIT)
            )
        )
        open_count = func.count(Task.id)
        workload_rows = await db.execute(
            select(User, open_count, func.count(Task.id).filter(is_overdue()))
            .join(Task, Task.assignee_id == User.id)
            .where(Task.project_id.in_(project_ids), Task.status != TaskStatus.DONE.value)
            .group_by(User.id)
            .order_by(open_count.desc(), User.username)
        )
        workload = [
            WorkloadItem(
                user=UserPublic.model_validate(member), open_tasks=open_tasks, overdue=overdue
            )
            for member, open_tasks, overdue in workload_rows
        ]
        members = access.effective_member_rows(project_ids).subquery()
        distinct_members = (
            await db.scalar(select(func.count(func.distinct(members.c.user_id)))) or 0
        )

    return PortfolioOut(
        projects=portfolio_projects,
        totals=PortfolioTotals(
            projects=len(portfolio_projects),
            tasks=sum(p.progress.total for p in portfolio_projects),
            done=sum(p.progress.done for p in portfolio_projects),
            overdue=sum(p.progress.overdue for p in portfolio_projects),
            members=distinct_members,
        ),
        overdue=[TaskOut.model_validate(task) for task in overdue_tasks],
        workload=workload,
    )

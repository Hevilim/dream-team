"""Administration: users, projects, statistics and the audit log (global admins only)."""

import asyncio
import csv
import io
import os
import platform
import shutil
import time as clock
import uuid
from collections.abc import AsyncIterator
from datetime import UTC, date, datetime, time, timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, Response, status
from fastapi.responses import StreamingResponse
from sqlalchemy import Select, delete, func, select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import DB, AdminUser, require_admin
from app.api.responses import CONFLICT, PROTECTED
from app.api.routes.announcements import is_active
from app.core.config import APP_VERSION, settings
from app.core.errors import forbidden, invalid_field, not_found
from app.core.security import generate_temporary_password, hash_password
from app.models import (
    ActivityLog,
    AiUsage,
    Announcement,
    Message,
    Note,
    PasswordResetToken,
    Project,
    ProjectFile,
    ProjectMember,
    Task,
    Team,
    TeamMember,
    User,
)
from app.models.base import utcnow
from app.models.enums import LogResult, MemberRole, MessageKind, ProjectStatus, Role, TaskStatus
from app.realtime import events
from app.realtime.hub import hub
from app.schemas.admin import (
    ActivityLogOut,
    ActivityStats,
    AdminStats,
    AdminUserCreateIn,
    AdminUserUpdateIn,
    AiBudget,
    AiStats,
    AiUsageDay,
    AiUsageFeature,
    AiUsageReport,
    AiUsageUser,
    CountStat,
    FileStats,
    PasswordResetRequestOut,
    ProjectStats,
    RoleCounts,
    SystemHealth,
    TaskStats,
    TemporaryPassword,
    UserStats,
)
from app.schemas.common import Page, RoleLiteral
from app.schemas.platform import AnnouncementIn, AnnouncementOut
from app.schemas.projects import DayCount, ProjectOut
from app.schemas.users import UserOut, UserPublic
from app.services import activity, auth, demo, mailer, projects, storage, two_factor
from app.services import users as users_service
from app.services.outbox import commit, get_outbox
from app.services.text_search import contains

router = APIRouter(
    prefix="/admin", tags=["Admin"], dependencies=[Depends(require_admin)], responses=PROTECTED
)

STATS_DAYS = 14
EXPORT_LIMIT = 50_000
TOP_AI_USERS = 10
_STARTED = clock.monotonic()

# Every action the application writes (contract §3, "Activity log actions").
KNOWN_ACTIONS = (
    "auth.register", "auth.login", "auth.login_failed", "auth.logout", "auth.password_changed",
    "auth.password_reset_requested", "auth.password_reset", "auth.session_revoked",
    "user.profile_updated", "admin.user_created", "admin.user_updated",
    "admin.user_role_changed", "admin.user_deactivated", "admin.user_activated",
    "admin.user_deleted", "admin.password_reset", "project.created", "project.updated",
    "project.deleted", "project.member_added", "project.member_removed",
    "project.team_assigned", "project.team_unassigned", "team.created", "team.updated",
    "team.deleted", "team.invitation_sent", "team.invitation_accepted",
    "team.invitation_rejected", "team.member_removed", "task.created", "task.updated",
    "task.status_changed", "task.deleted", "file.uploaded", "file.deleted", "ai.request",
    "access.denied",
    # v2, platform track
    "auth.2fa_enabled", "auth.2fa_disabled", "auth.2fa_failed", "admin.user_2fa_disabled",
    "admin.announcement_created", "admin.announcement_deleted",
    # v2, other tracks
    "task.comment_added", "label.created", "label.updated", "label.deleted", "note.created",
    "note.deleted", "meeting.created", "meeting.scheduled", "meeting.deleted",
    "project.share_created", "project.share_revoked", "user.calendar_token_created",
    "user.calendar_token_revoked", "ai.proposal_applied",
)  # fmt: skip


class Pagination:
    def __init__(
        self,
        page: int = Query(1, ge=1),
        page_size: int = Query(20, ge=1, le=100),
    ) -> None:
        self.page = page
        self.page_size = page_size

    async def paginate(self, db: AsyncSession, statement: Select) -> tuple[list, int]:
        total = await db.scalar(
            select(func.count()).select_from(statement.order_by(None).subquery())
        )
        rows = await db.scalars(
            statement.limit(self.page_size).offset((self.page - 1) * self.page_size)
        )
        return list(rows.unique()), total or 0


Paging = Annotated[Pagination, Depends()]


def _day_series(counts: dict[date, int], days: int = STATS_DAYS) -> list[DayCount]:
    first = utcnow().date() - timedelta(days=days - 1)
    return [
        DayCount(date=day, count=counts.get(day, 0))
        for day in (first + timedelta(days=offset) for offset in range(days))
    ]


async def _count_by_day(db: AsyncSession, column, *conditions) -> list[DayCount]:
    first = utcnow().date() - timedelta(days=STATS_DAYS - 1)
    day = func.date(func.timezone("UTC", column))
    rows = await db.execute(
        select(day, func.count()).where(day >= first, *conditions).group_by(day)
    )
    return _day_series(dict(rows.all()))


# --- Statistics --------------------------------------------------------------------------------


@router.get("/stats", response_model=AdminStats, summary="System dashboard")
async def get_stats(db: DB) -> AdminStats:
    now = utcnow()
    day_ago = now - timedelta(hours=24)
    today_start = datetime.combine(now.date(), time.min, tzinfo=UTC)
    real_user = User.is_sample.is_(False) & User.is_bot.is_(False)

    total_users, active_users, new_users = (
        await db.execute(
            select(
                func.count(),
                func.count().filter(User.is_active),
                func.count().filter(User.created_at >= now - timedelta(days=7)),
            ).where(real_user)
        )
    ).one()
    by_role = dict(
        (
            await db.execute(select(User.role, func.count()).where(real_user).group_by(User.role))
        ).all()
    )
    total_projects, active_projects = (
        await db.execute(
            select(func.count(), func.count().filter(Project.status == ProjectStatus.ACTIVE.value))
        )
    ).one()
    task_counts = dict(
        (await db.execute(select(Task.status, func.count()).group_by(Task.status))).all()
    )
    file_count, file_bytes = (
        await db.execute(select(func.count(), func.coalesce(func.sum(ProjectFile.size), 0)))
    ).one()
    events_24h, failed_logins_24h = (
        await db.execute(
            select(
                func.count(),
                func.count().filter(ActivityLog.action == "auth.login_failed"),
            ).where(ActivityLog.timestamp >= day_ago)
        )
    ).one()
    requests_today, cost_today, cost_total = (
        await db.execute(
            select(
                func.count().filter(AiUsage.created_at >= today_start),
                func.coalesce(
                    func.sum(AiUsage.cost_usd).filter(AiUsage.created_at >= today_start), 0
                ),
                func.coalesce(func.sum(AiUsage.cost_usd), 0),
            )
        )
    ).one()

    return AdminStats(
        users=UserStats(
            total=total_users,
            active=active_users,
            new_7d=new_users,
            by_role=RoleCounts(**{role.value: by_role.get(role.value, 0) for role in Role}),
        ),
        projects=ProjectStats(
            total=total_projects, active=active_projects, archived=total_projects - active_projects
        ),
        teams=CountStat(total=await db.scalar(select(func.count()).select_from(Team)) or 0),
        tasks=TaskStats(
            total=sum(task_counts.values()),
            done=task_counts.get(TaskStatus.DONE.value, 0),
            in_progress=task_counts.get(TaskStatus.IN_PROGRESS.value, 0),
            not_done=task_counts.get(TaskStatus.NOT_DONE.value, 0),
        ),
        messages=CountStat(
            total=await db.scalar(
                select(func.count())
                .select_from(Message)
                .where(Message.kind != MessageKind.SYSTEM.value)
            )
            or 0
        ),
        files=FileStats(total=file_count, bytes=int(file_bytes)),
        activity=ActivityStats(
            events_24h=events_24h,
            failed_logins_24h=failed_logins_24h,
            by_day=await _count_by_day(db, ActivityLog.timestamp),
        ),
        signups_by_day=await _count_by_day(db, User.created_at, real_user),
        ai=AiStats(
            requests_today=requests_today,
            cost_today_usd=round(float(cost_today), 4),
            cost_total_usd=round(float(cost_total), 4),
        ),
    )


# --- Users -------------------------------------------------------------------------------------


async def _get_user(db: AsyncSession, user_id: uuid.UUID) -> User:
    user = await db.get(User, user_id)
    # Sample teammates and the assistant bot are fixtures, not manageable accounts.
    if user is None or user.is_sample or user.is_bot:
        raise not_found("User not found")
    return user


@router.get("/users", response_model=Page[UserOut], summary="List user accounts")
async def list_users(
    db: DB,
    paging: Paging,
    q: str = Query("", max_length=100),
    role: RoleLiteral | None = None,
    is_active: bool | None = None,
) -> Page[UserOut]:
    statement = select(User).where(User.is_sample.is_(False), User.is_bot.is_(False))
    if q.strip():
        statement = statement.where(contains(q.strip(), User.username, User.email, User.full_name))
    if role:
        statement = statement.where(User.role == role)
    if is_active is not None:
        statement = statement.where(User.is_active.is_(is_active))
    items, total = await paging.paginate(db, statement.order_by(User.created_at.desc(), User.id))
    await users_service.attach_onboarding(db, items)
    return Page(items=items, total=total, page=paging.page, page_size=paging.page_size)


@router.post(
    "/users",
    response_model=UserOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create a user account",
    responses=CONFLICT,
)
async def create_user(payload: AdminUserCreateIn, admin: AdminUser, db: DB) -> User:
    user = await auth.create_user(
        db,
        email=payload.email,
        username=payload.username,
        password=payload.password,
        full_name=payload.full_name,
        role=payload.role,
    )
    activity.log(
        db,
        "admin.user_created",
        f"Created account '{user.username}' with role {user.role}",
        user=admin,
        entity_type="user",
        entity_id=user.id,
    )
    await commit(db)
    await users_service.attach_onboarding(db, [user])
    return user


@router.patch(
    "/users/{user_id}",
    response_model=UserOut,
    summary="Edit, activate/deactivate a user or change their role",
    description="Deactivating revokes all of the user's sessions. An admin cannot deactivate "
    "or demote themself.",
    responses=CONFLICT,
)
async def update_user(
    user_id: uuid.UUID, payload: AdminUserUpdateIn, admin: AdminUser, db: DB
) -> User:
    user = await _get_user(db, user_id)
    fields = {
        k: v
        for k, v in payload.model_dump(exclude_unset=True).items()
        if v is not None or k == "full_name"
    }
    if user.id == admin.id:
        if fields.get("is_active") is False:
            raise forbidden("You cannot deactivate your own account")
        if "role" in fields and fields["role"] != Role.ADMIN:
            raise forbidden("You cannot remove your own admin role")
    if "email" in fields and fields["email"] != user.email:
        await auth.ensure_unique_identity(db, email=fields["email"], exclude_user_id=user.id)
    if "username" in fields and fields["username"].lower() != user.username.lower():
        await auth.ensure_unique_identity(db, username=fields["username"], exclude_user_id=user.id)

    def log(action: str, description: str) -> None:
        activity.log(db, action, description, user=admin, entity_type="user", entity_id=user.id)

    if "role" in fields and fields["role"] != user.role:
        log(
            "admin.user_role_changed",
            f"Role of '{user.username}' changed from {user.role} to {fields['role']}",
        )
        user.role = fields["role"]
    if "is_active" in fields and fields["is_active"] != user.is_active:
        user.is_active = fields["is_active"]
        if user.is_active:
            log("admin.user_activated", f"Account '{user.username}' activated")
        else:
            await auth.revoke_user_sessions(db, user.id)
            log("admin.user_deactivated", f"Account '{user.username}' deactivated")
    profile_changes = [
        name
        for name in ("email", "username", "full_name")
        if name in fields and getattr(user, name) != fields[name]
    ]
    for name in profile_changes:
        setattr(user, name, fields[name])
    if profile_changes:
        log(
            "admin.user_updated", f"Account '{user.username}' updated: {', '.join(profile_changes)}"
        )
    await commit(db)
    await users_service.attach_onboarding(db, [user])
    return user


async def _hand_over_teams(db: AsyncSession, user: User) -> None:
    """Keep every team manageable after its only manager is deleted."""
    managed = await db.scalars(
        select(TeamMember.team_id).where(
            TeamMember.user_id == user.id, TeamMember.role == MemberRole.MANAGER.value
        )
    )
    for team_id in list(managed):
        others = list(
            await db.scalars(
                select(TeamMember)
                .where(TeamMember.team_id == team_id, TeamMember.user_id != user.id)
                .order_by(TeamMember.joined_at)
            )
        )
        if not others:
            await db.execute(delete(Team).where(Team.id == team_id))
        elif not any(member.role == MemberRole.MANAGER for member in others):
            others[0].role = MemberRole.MANAGER.value


@router.delete(
    "/users/{user_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a user account",
    description="Projects owned by the user are transferred to the acting admin, together with "
    "the authorship of their tasks and files. An admin cannot delete themself.",
)
async def delete_user(user_id: uuid.UUID, admin: AdminUser, db: DB) -> Response:
    user = await _get_user(db, user_id)
    if user.id == admin.id:
        raise forbidden("You cannot delete your own account")

    if user.is_demo:
        await demo.delete_sandbox(db, user)
    else:
        # One transaction: ownership moves, then the account goes (AC-45).
        owned = list(await db.scalars(select(Project.id).where(Project.owner_id == user.id)))
        sole_manager_of = list(
            await db.scalars(
                select(ProjectMember.project_id)
                .where(
                    ProjectMember.user_id == user.id,
                    ProjectMember.role == MemberRole.MANAGER.value,
                    ~select(ProjectMember.user_id)
                    .where(
                        ProjectMember.project_id == Project.id,
                        ProjectMember.role == MemberRole.MANAGER.value,
                        ProjectMember.user_id != user.id,
                    )
                    .correlate(Project)
                    .exists(),
                )
                .join(Project, Project.id == ProjectMember.project_id)
            )
        )
        for project_id in {*owned, *sole_manager_of}:
            membership = await db.get(ProjectMember, (project_id, admin.id))
            if membership is None:
                db.add(
                    ProjectMember(
                        project_id=project_id, user_id=admin.id, role=MemberRole.MANAGER.value
                    )
                )
            else:
                membership.role = MemberRole.MANAGER.value
        await db.execute(
            update(Project).where(Project.owner_id == user.id).values(owner_id=admin.id)
        )
        await db.execute(
            update(Task).where(Task.created_by_id == user.id).values(created_by_id=admin.id)
        )
        await db.execute(
            update(ProjectFile)
            .where(ProjectFile.uploader_id == user.id)
            .values(uploader_id=admin.id)
        )
        await db.execute(update(Note).where(Note.author_id == user.id).values(author_id=admin.id))
        await db.execute(
            update(Note).where(Note.updated_by_id == user.id).values(updated_by_id=admin.id)
        )
        await _hand_over_teams(db, user)
        outbox = get_outbox(db)
        if user.avatar_file:
            outbox.files_to_delete.append(storage.avatar_path(user.avatar_file))
        outbox.closed_users.append(user.id)
        await db.flush()
        await db.execute(delete(User).where(User.id == user.id))

    activity.log(
        db,
        "admin.user_deleted",
        f"Account '{user.username}' ({user.email}) deleted",
        user=admin,
        entity_type="user",
        entity_id=user.id,
    )
    await commit(db)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/users/{user_id}/reset-password",
    response_model=TemporaryPassword,
    summary="Set a temporary password for a user",
    description="Returns the new password once and revokes all of the user's sessions.",
)
async def reset_user_password(user_id: uuid.UUID, admin: AdminUser, db: DB) -> TemporaryPassword:
    user = await _get_user(db, user_id)
    temporary = generate_temporary_password()
    user.password_hash = await hash_password(temporary)
    await auth.revoke_user_sessions(db, user.id)
    activity.log(
        db,
        "admin.password_reset",
        f"Temporary password issued for '{user.username}'",
        user=admin,
        entity_type="user",
        entity_id=user.id,
    )
    await commit(db)
    return TemporaryPassword(temporary_password=temporary)


@router.post(
    "/users/{user_id}/disable-2fa",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Switch off a user's two-factor authentication",
    description="Rescue for a user who lost both the authenticator and the recovery codes. "
    "Idempotent; the password and the sessions are left alone.",
)
async def disable_user_two_factor(user_id: uuid.UUID, admin: AdminUser, db: DB) -> Response:
    user = await _get_user(db, user_id)
    if user.totp_enabled or user.totp_secret:
        two_factor.clear(user)
        two_factor.clear_failures(user.id)
        activity.log(
            db,
            "admin.user_2fa_disabled",
            f"Two-factor authentication of '{user.username}' switched off",
            user=admin,
            entity_type="user",
            entity_id=user.id,
        )
        await commit(db)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get(
    "/password-resets",
    response_model=list[PasswordResetRequestOut],
    summary="Pending password reset requests",
    description="Used when no SMTP server is configured: the admin copies the link and hands "
    "it to the user.",
)
async def list_password_resets(db: DB) -> list[PasswordResetRequestOut]:
    pending = await db.scalars(
        select(PasswordResetToken)
        .where(PasswordResetToken.used_at.is_(None), PasswordResetToken.expires_at > utcnow())
        .order_by(PasswordResetToken.created_at.desc())
    )
    return [
        PasswordResetRequestOut(
            id=reset.id,
            user=UserPublic.model_validate(reset.user),
            email=reset.user.email,
            created_at=reset.created_at,
            expires_at=reset.expires_at,
            reset_url=mailer.reset_url(reset.token),
        )
        for reset in pending
    ]


# --- Projects ----------------------------------------------------------------------------------


@router.get(
    "/projects",
    response_model=Page[ProjectOut],
    summary="List all projects",
    description="Admins edit and delete any project through the regular `/projects/{id}` "
    "endpoints.",
)
async def list_all_projects(
    admin: AdminUser, db: DB, paging: Paging, q: str = Query("", max_length=100)
) -> Page[ProjectOut]:
    statement = select(Project)
    if q.strip():
        statement = statement.where(contains(q.strip(), Project.name, Project.description))
    found, total = await paging.paginate(
        db, statement.order_by(Project.created_at.desc(), Project.id)
    )
    items = await projects.to_project_outs(db, admin, found)
    return Page(items=items, total=total, page=paging.page, page_size=paging.page_size)


# --- Activity log (read-only: there is no endpoint that modifies it) ---------------------------


class LogFilters:
    def __init__(
        self,
        user_id: uuid.UUID | None = None,
        q: str = Query(
            "", max_length=100, description="Substring of description, username or action"
        ),
        action: str | None = Query(None, max_length=50),
        result: Literal["success", "failure"] | None = None,
        date_from: date | None = Query(None, description="First day (UTC), inclusive"),
        date_to: date | None = Query(None, description="Last day (UTC), inclusive"),
    ) -> None:
        self.user_id, self.q, self.action = user_id, q.strip(), action
        self.result, self.date_from, self.date_to = result, date_from, date_to

    def apply(self, statement: Select) -> Select:
        if self.user_id:
            statement = statement.where(ActivityLog.user_id == self.user_id)
        if self.q:
            statement = statement.where(
                contains(self.q, ActivityLog.description, ActivityLog.username, ActivityLog.action)
            )
        if self.action:
            statement = statement.where(ActivityLog.action == self.action)
        if self.result:
            statement = statement.where(ActivityLog.result == LogResult(self.result).value)
        if self.date_from:
            statement = statement.where(
                ActivityLog.timestamp >= datetime.combine(self.date_from, time.min, tzinfo=UTC)
            )
        if self.date_to:
            statement = statement.where(
                ActivityLog.timestamp
                < datetime.combine(self.date_to + timedelta(days=1), time.min, tzinfo=UTC)
            )
        return statement.order_by(ActivityLog.timestamp.desc(), ActivityLog.id)


@router.get("/logs", response_model=Page[ActivityLogOut], summary="Browse the activity log")
async def list_logs(
    db: DB, paging: Paging, filters: Annotated[LogFilters, Depends()]
) -> Page[ActivityLogOut]:
    items, total = await paging.paginate(db, filters.apply(select(ActivityLog)))
    return Page(items=items, total=total, page=paging.page, page_size=paging.page_size)


@router.get("/logs/actions", response_model=list[str], summary="Action types for the log filter")
async def list_log_actions(db: DB) -> list[str]:
    recorded = await db.scalars(select(ActivityLog.action).distinct())
    return sorted({*KNOWN_ACTIONS, *recorded})


def _csv_cell(value) -> str:
    """Neutralise spreadsheet formula injection in exported text."""
    text = "" if value is None else str(value)
    return f"'{text}" if text.startswith(("=", "+", "-", "@")) else text


@router.get(
    "/logs/export",
    summary="Export the filtered activity log as CSV",
    response_class=StreamingResponse,
    responses={200: {"content": {"text/csv": {}}}},
)
async def export_logs(db: DB, filters: Annotated[LogFilters, Depends()]) -> StreamingResponse:
    statement = filters.apply(select(ActivityLog)).limit(EXPORT_LIMIT)

    async def rows() -> AsyncIterator[str]:
        buffer = io.StringIO()
        writer = csv.writer(buffer)
        writer.writerow(
            [
                "id",
                "timestamp",
                "user_id",
                "username",
                "action",
                "description",
                "entity_type",
                "entity_id",
                "result",
                "ip",
            ]
        )
        stream = await db.stream_scalars(statement.execution_options(yield_per=500))
        async for entry in stream:
            writer.writerow(
                [
                    entry.id,
                    entry.timestamp.isoformat(),
                    entry.user_id or "",
                    _csv_cell(entry.username),
                    entry.action,
                    _csv_cell(entry.description),
                    entry.entity_type or "",
                    entry.entity_id or "",
                    entry.result,
                    entry.ip or "",
                ]
            )
            if buffer.tell() > 64 * 1024:
                yield buffer.getvalue()
                buffer.seek(0)
                buffer.truncate()
        yield buffer.getvalue()

    filename = f"activity-log-{utcnow():%Y%m%d-%H%M}.csv"
    return StreamingResponse(
        rows(),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


# --- AI usage (v2) -----------------------------------------------------------------------------


def _usd(value) -> float:
    return round(float(value or 0), 4)


@router.get(
    "/ai-usage",
    response_model=AiUsageReport,
    summary="AI requests and spend by day, feature and user",
    description="Covers the last `days` days (UTC, today included). `by_day` has one entry per "
    "day, also for days without requests.",
)
async def get_ai_usage(db: DB, days: int = Query(14, ge=1, le=90)) -> AiUsageReport:
    today = utcnow().date()
    first = today - timedelta(days=days - 1)
    since = datetime.combine(first, time.min, tzinfo=UTC)
    in_window = AiUsage.created_at >= since
    requests, cost = func.count(), func.coalesce(func.sum(AiUsage.cost_usd), 0)

    day = func.date(func.timezone("UTC", AiUsage.created_at))
    per_day = {
        found: (count, spent)
        for found, count, spent in await db.execute(
            select(day, requests, cost).where(in_window).group_by(day)
        )
    }
    per_feature = await db.execute(
        select(AiUsage.feature, requests, cost)
        .where(in_window)
        .group_by(AiUsage.feature)
        .order_by(requests.desc(), AiUsage.feature)
    )
    per_user = await db.execute(
        select(User, requests, cost)
        .join(User, User.id == AiUsage.user_id)
        .where(in_window)
        .group_by(User.id)
        .order_by(cost.desc(), requests.desc(), User.id)
        .limit(TOP_AI_USERS)
    )
    spent_today = await db.scalar(
        select(cost).where(AiUsage.created_at >= datetime.combine(today, time.min, tzinfo=UTC))
    )
    return AiUsageReport(
        by_day=[
            AiUsageDay(
                date=current,
                requests=per_day.get(current, (0, 0))[0],
                cost_usd=_usd(per_day.get(current, (0, 0))[1]),
            )
            for current in (first + timedelta(days=offset) for offset in range(days))
        ],
        by_feature=[
            AiUsageFeature(feature=feature, requests=count, cost_usd=_usd(spent))
            for feature, count, spent in per_feature
        ],
        top_users=[
            AiUsageUser(user=UserPublic.model_validate(user), requests=count, cost_usd=_usd(spent))
            for user, count, spent in per_user
        ],
        budget=AiBudget(daily_usd=settings.ai_daily_budget_usd, spent_today_usd=_usd(spent_today)),
    )


# --- System health (v2) ------------------------------------------------------------------------


def _last_backup_at() -> datetime | None:
    """Modification time of the newest file in the backup directory, if there is one."""
    if not settings.backup_dir:
        return None
    try:
        with os.scandir(settings.backup_dir) as entries:
            newest = max(
                (entry.stat().st_mtime for entry in entries if entry.is_file()), default=None
            )
    except OSError:
        return None
    return datetime.fromtimestamp(newest, UTC) if newest is not None else None


def _disk_free_gb() -> float:
    try:
        return round(shutil.disk_usage(settings.upload_dir).free / 1024**3, 2)
    except OSError:
        return 0.0


@router.get("/health", response_model=SystemHealth, summary="State of the server")
async def get_health(db: DB) -> SystemHealth:
    started = clock.perf_counter()
    await db.execute(text("SELECT 1"))
    db_ms = round((clock.perf_counter() - started) * 1000, 2)
    return SystemHealth(
        uptime_seconds=int(clock.monotonic() - _STARTED),
        version=APP_VERSION,
        db_ms=db_ms,
        ws_connections=hub.connection_count(),
        online_users=len(hub.online_user_ids()),
        disk_free_gb=await asyncio.to_thread(_disk_free_gb),
        uploads_bytes=int(
            await db.scalar(select(func.coalesce(func.sum(ProjectFile.size), 0))) or 0
        ),
        last_backup_at=await asyncio.to_thread(_last_backup_at),
        python=platform.python_version(),
        postgres=str(await db.scalar(text("SHOW server_version"))),
    )


# --- Announcements (v2) ------------------------------------------------------------------------


@router.get(
    "/announcements",
    response_model=list[AnnouncementOut],
    summary="All announcements, newest first",
    description="Also the ones that are scheduled for later or already over.",
)
async def list_announcements(db: DB) -> list[Announcement]:
    found = await db.scalars(
        select(Announcement).order_by(Announcement.created_at.desc(), Announcement.id).limit(200)
    )
    return list(found)


@router.post(
    "/announcements",
    response_model=AnnouncementOut,
    status_code=status.HTTP_201_CREATED,
    summary="Publish an announcement",
    description="Shown to every user between `starts_at` and `ends_at` (a missing bound leaves "
    "that side open). If it is active right away, all connected clients get `announcement.new`.",
)
async def create_announcement(payload: AnnouncementIn, admin: AdminUser, db: DB) -> Announcement:
    if payload.starts_at and payload.ends_at and payload.ends_at <= payload.starts_at:
        raise invalid_field("ends_at", "invalid_value", "The end must be after the start")
    announcement = Announcement(
        id=uuid.uuid4(),
        title=payload.title,
        body=payload.body,
        level=payload.level.value,
        starts_at=payload.starts_at,
        ends_at=payload.ends_at,
        created_by_id=admin.id,
        created_at=utcnow(),
    )
    db.add(announcement)
    activity.log(
        db,
        "admin.announcement_created",
        f"Announcement '{announcement.title}' published",
        user=admin,
        entity_type="announcement",
        entity_id=announcement.id,
    )
    await commit(db)
    if is_active(announcement, utcnow()):
        hub.send_to_all(
            {
                "type": "announcement.new",
                "data": events.to_json(
                    {"announcement": AnnouncementOut.model_validate(announcement)}
                ),
            }
        )
    return announcement


@router.delete(
    "/announcements/{announcement_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete an announcement",
    description="Connected clients get `announcement.deleted` and drop the banner.",
)
async def delete_announcement(announcement_id: uuid.UUID, admin: AdminUser, db: DB) -> Response:
    announcement = await db.get(Announcement, announcement_id)
    if announcement is None:
        raise not_found("Announcement not found")
    await db.delete(announcement)
    activity.log(
        db,
        "admin.announcement_deleted",
        f"Announcement '{announcement.title}' deleted",
        user=admin,
        entity_type="announcement",
        entity_id=announcement.id,
    )
    await commit(db)
    hub.send_to_all({"type": "announcement.deleted", "data": {"id": str(announcement_id)}})
    return Response(status_code=status.HTTP_204_NO_CONTENT)

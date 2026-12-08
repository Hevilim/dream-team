"""Reusable FastAPI dependencies: database session, authentication and permission checks.

Every protected route obtains its subject through one of these dependencies, so the access
rules of the contract live in exactly one place (AC-39):

* a resource the caller may not see  -> 404 ``not_found`` (no existence leak)
* a resource the caller sees but may not change -> 403 ``forbidden`` (+ audit record)
"""

import uuid
from datetime import timedelta
from typing import Annotated

from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.errors import AppError, forbidden, not_found
from app.core.security import TokenExpiredError, TokenInvalidError, decode_access_token
from app.models import (
    Label,
    Meeting,
    Message,
    Note,
    Poll,
    ProjectFile,
    Session,
    Subtask,
    Task,
    TaskComment,
    User,
)
from app.models.base import utcnow
from app.models.enums import Role
from app.services import access, activity
from app.services.access import ProjectAccess

DB = Annotated[AsyncSession, Depends(get_db)]

bearer_scheme = HTTPBearer(
    auto_error=False,
    description="Access token from `POST /auth/login` (JWT, valid for 15 minutes).",
)

_LAST_USED_RESOLUTION = timedelta(minutes=1)


def not_authenticated(message: str = "Authentication required") -> AppError:
    return AppError(401, "not_authenticated", message, headers={"WWW-Authenticate": "Bearer"})


async def authenticate_token(db: AsyncSession, token: str) -> Session:
    """Validate an access token and return its live session (with ``session.user`` loaded).

    Shared by HTTP requests and the WebSocket handshake. Besides the JWT signature and expiry it
    checks on every call that the session was not revoked and the account is still active.
    """
    try:
        claims = decode_access_token(token)
    except TokenExpiredError as exc:
        raise AppError(401, "token_expired", "Access token has expired") from exc
    except TokenInvalidError as exc:
        raise not_authenticated("Invalid access token") from exc

    session = await db.get(Session, claims.session_id)
    now = utcnow()
    if (
        session is None
        or session.user_id != claims.user_id
        or session.revoked_at is not None
        or session.expires_at <= now
    ):
        raise not_authenticated("Session is no longer valid")
    if not session.user.is_active:
        raise AppError(403, "account_disabled", "This account has been deactivated")
    return session


async def get_current_session(
    db: DB,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer_scheme)],
) -> Session:
    if credentials is None:
        raise not_authenticated()
    session = await authenticate_token(db, credentials.credentials)
    now = utcnow()
    if now - session.last_used_at > _LAST_USED_RESOLUTION:
        # Coarse "last seen" for the session list, without a write on every request.
        await db.execute(update(Session).where(Session.id == session.id).values(last_used_at=now))
        await db.commit()
    return session


CurrentSession = Annotated[Session, Depends(get_current_session)]


async def get_current_user(session: CurrentSession) -> User:
    return session.user


CurrentUser = Annotated[User, Depends(get_current_user)]


async def require_admin(user: CurrentUser) -> User:
    if not user.is_admin:
        await activity.deny(user, "Attempt to use the administration API without the admin role")
        raise forbidden("Administrator role required")
    return user


AdminUser = Annotated[User, Depends(require_admin)]


async def require_portfolio_role(user: CurrentUser) -> User:
    if user.role not in (Role.MANAGER.value, Role.ADMIN.value):
        await activity.deny(user, "Attempt to open the portfolio without the manager role")
        raise forbidden("Manager role required")
    return user


PortfolioUser = Annotated[User, Depends(require_portfolio_role)]


async def load_project_access(db: AsyncSession, user: User, project_id: uuid.UUID) -> ProjectAccess:
    """Access to a project or 404 — also when the project exists but is not the caller's."""
    project_access = await access.get_project_access(db, user, project_id)
    if project_access is None:
        raise not_found("Project not found")
    return project_access


async def ensure_manager(
    project_access: ProjectAccess, action: str = "manage this project"
) -> None:
    if not project_access.is_manager:
        await activity.deny(
            project_access.user,
            f"Member tried to {action} in project '{project_access.project.name}'",
            "project",
            project_access.project.id,
        )
        raise forbidden("Only a project manager can do this")


async def get_project_access(project_id: uuid.UUID, user: CurrentUser, db: DB) -> ProjectAccess:
    return await load_project_access(db, user, project_id)


ProjectView = Annotated[ProjectAccess, Depends(get_project_access)]


async def get_project_manager_access(project_access: ProjectView) -> ProjectAccess:
    await ensure_manager(project_access)
    return project_access


ProjectManage = Annotated[ProjectAccess, Depends(get_project_manager_access)]


async def get_task_access(
    task_id: uuid.UUID, user: CurrentUser, db: DB
) -> tuple[Task, ProjectAccess]:
    task = await db.get(Task, task_id)
    if task is None:
        raise not_found("Task not found")
    project_access = await access.get_project_access(db, user, task.project_id)
    if project_access is None:
        raise not_found("Task not found")
    return task, project_access


TaskView = Annotated[tuple[Task, ProjectAccess], Depends(get_task_access)]


async def get_file_access(
    file_id: uuid.UUID, user: CurrentUser, db: DB
) -> tuple[ProjectFile, ProjectAccess]:
    file = await db.get(ProjectFile, file_id)
    if file is None:
        raise not_found("File not found")
    project_access = await access.get_project_access(db, user, file.project_id)
    if project_access is None:
        raise not_found("File not found")
    return file, project_access


FileView = Annotated[tuple[ProjectFile, ProjectAccess], Depends(get_file_access)]


async def get_message_access(
    message_id: uuid.UUID, user: CurrentUser, db: DB
) -> tuple[Message, ProjectAccess]:
    message = await db.get(Message, message_id)
    if message is None:
        raise not_found("Message not found")
    project_access = await access.get_project_access(db, user, message.project_id)
    if project_access is None:
        raise not_found("Message not found")
    return message, project_access


MessageView = Annotated[tuple[Message, ProjectAccess], Depends(get_message_access)]


async def _load_in_project(db: AsyncSession, user: User, model, object_id: uuid.UUID, name: str):
    """An object with a ``project_id`` plus the caller's access to that project, or 404."""
    found = await db.get(model, object_id)
    if found is None:
        raise not_found(f"{name} not found")
    project_access = await access.get_project_access(db, user, found.project_id)
    if project_access is None:
        raise not_found(f"{name} not found")
    return found, project_access


async def _load_in_task(db: AsyncSession, user: User, model, object_id: uuid.UUID, name: str):
    """A child of a task (subtask, comment) with its task and the caller's project access."""
    found = await db.get(model, object_id)
    task = await db.get(Task, found.task_id) if found is not None else None
    if task is None:
        raise not_found(f"{name} not found")
    project_access = await access.get_project_access(db, user, task.project_id)
    if project_access is None:
        raise not_found(f"{name} not found")
    return found, task, project_access


async def get_label_access(
    label_id: uuid.UUID, user: CurrentUser, db: DB
) -> tuple[Label, ProjectAccess]:
    return await _load_in_project(db, user, Label, label_id, "Label")


LabelView = Annotated[tuple[Label, ProjectAccess], Depends(get_label_access)]


async def get_subtask_access(
    subtask_id: uuid.UUID, user: CurrentUser, db: DB
) -> tuple[Subtask, Task, ProjectAccess]:
    return await _load_in_task(db, user, Subtask, subtask_id, "Subtask")


SubtaskView = Annotated[tuple[Subtask, Task, ProjectAccess], Depends(get_subtask_access)]


async def get_comment_access(
    comment_id: uuid.UUID, user: CurrentUser, db: DB
) -> tuple[TaskComment, Task, ProjectAccess]:
    return await _load_in_task(db, user, TaskComment, comment_id, "Comment")


CommentView = Annotated[tuple[TaskComment, Task, ProjectAccess], Depends(get_comment_access)]


async def get_note_access(
    note_id: uuid.UUID, user: CurrentUser, db: DB
) -> tuple[Note, ProjectAccess]:
    return await _load_in_project(db, user, Note, note_id, "Note")


NoteView = Annotated[tuple[Note, ProjectAccess], Depends(get_note_access)]


async def get_poll_access(
    poll_id: uuid.UUID, user: CurrentUser, db: DB
) -> tuple[Poll, ProjectAccess]:
    return await _load_in_project(db, user, Poll, poll_id, "Poll")


PollView = Annotated[tuple[Poll, ProjectAccess], Depends(get_poll_access)]


async def get_meeting_access(
    meeting_id: uuid.UUID, user: CurrentUser, db: DB
) -> tuple[Meeting, ProjectAccess]:
    return await _load_in_project(db, user, Meeting, meeting_id, "Meeting")


MeetingView = Annotated[tuple[Meeting, ProjectAccess], Depends(get_meeting_access)]


def demo_restricted(message: str = "This action is not available in the demo sandbox") -> AppError:
    return forbidden(message, code="demo_restricted")

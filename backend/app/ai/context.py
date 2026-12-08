"""Builds the textual project snapshot that is given to Claude.

The snapshot is deterministic (stable ordering, no clock values finer than the date), so
consecutive assistant questions about the same project reuse the prompt cache.
"""

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Message, Project, Task
from app.models.enums import MessageKind, TaskStatus
from app.schemas.projects import Progress
from app.services import projects
from app.services.tasks import STATUS_ORDER

MAX_TASKS = 150
MAX_CHAT_MESSAGES = 30
_STATUS_LABEL = {
    TaskStatus.NOT_DONE.value: "not done",
    TaskStatus.IN_PROGRESS.value: "in progress",
    TaskStatus.DONE.value: "done",
}


def clean(text: str | None, limit: int) -> str:
    """Flatten user text for the prompt: one line, bounded, unable to close the data tag."""
    flat = " ".join((text or "").split()).replace("<", "‹").replace(">", "›")
    return flat if len(flat) <= limit else f"{flat[: limit - 1]}…"


def wrap(body: str) -> str:
    return f"<project_data>\n{body}\n</project_data>"


def _progress_line(progress: Progress) -> str:
    return (
        f"{progress.total} tasks: {progress.done} done, {progress.in_progress} in progress, "
        f"{progress.not_done} not done, {progress.overdue} overdue "
        f"({progress.progress_percent}% complete)"
    )


async def chat_lines(db: AsyncSession, project: Project, limit: int) -> list[str]:
    """The last ``limit`` chat messages, oldest first, as ``Name: text`` lines."""
    newest_first = await db.scalars(
        select(Message)
        .where(Message.project_id == project.id, Message.kind != MessageKind.SYSTEM.value)
        .order_by(Message.created_at.desc(), Message.id.desc())
        .limit(limit)
    )
    return [
        f"- {clean(message.sender.display_name, 60)}: {clean(message.body, 500)}"
        for message in reversed(list(newest_first))
    ]


async def build_project_context(
    db: AsyncSession,
    project_access,
    *,
    with_member_ids: bool = False,
    with_chat: bool = True,
) -> tuple[str, str]:
    """Return ``(snapshot, health)`` for a project.

    The snapshot covers project info, members with their workload, every task (status,
    assignee, deadline) and optionally the recent chat.
    """
    project = project_access.project
    dashboard = await projects.build_dashboard(db, project_access)
    health = projects.compute_health(
        dashboard.progress, dashboard.days_left, dashboard.expected_percent
    ).value
    today = projects.today()

    lines = [
        f"Project: {clean(project.name, 120)}",
        f"Description: {clean(project.description, 1500) or '(none)'}",
        f"Start date: {project.start_date.isoformat()}",
        f"Deadline: {project.deadline.isoformat()}",
        f"Today: {today.isoformat()} ({dashboard.days_left} days to the deadline, "
        f"{dashboard.expected_percent}% of the timeline elapsed)",
        f"Progress: {_progress_line(dashboard.progress)}",
        f"Health computed by the platform: {health}",
        "",
        "Members:",
    ]
    for member in dashboard.members:
        identity = f" id={member.user.id}" if with_member_ids else ""
        name = clean(member.user.full_name or member.user.username, 60)
        lines.append(
            f"- {name} (@{member.user.username}){identity}, {member.role}; "
            f"{_progress_line(member.progress)}"
        )
    lines.append(f"- Unassigned: {_progress_line(dashboard.unassigned)}")

    tasks = list(
        await db.scalars(
            select(Task)
            .where(Task.project_id == project.id)
            .order_by(STATUS_ORDER, Task.position, Task.created_at)
            .limit(MAX_TASKS)
        )
    )
    lines += ["", "Tasks:" if tasks else "Tasks: (none yet)"]
    for task in tasks:
        assignee = clean(task.assignee.display_name, 60) if task.assignee else "unassigned"
        deadline = task.deadline.isoformat() if task.deadline else "no deadline"
        overdue = (
            " OVERDUE"
            if task.deadline and task.deadline < today and task.status != TaskStatus.DONE
            else ""
        )
        line = (
            f"- [{_STATUS_LABEL[task.status]}] {clean(task.title, 200)} | priority {task.priority}"
            f" | {assignee} | due {deadline}{overdue}"
        )
        if task.description:
            line += f" | {clean(task.description, 200)}"
        lines.append(line)
    if dashboard.progress.total > len(tasks):
        lines.append(f"(and {dashboard.progress.total - len(tasks)} more tasks not listed)")

    if with_chat:
        chat = await chat_lines(db, project, MAX_CHAT_MESSAGES)
        lines += ["", "Recent team chat (oldest first):" if chat else "Recent team chat: (empty)"]
        lines += chat
    return wrap("\n".join(lines)), health

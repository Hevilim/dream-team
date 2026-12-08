"""Project exports: the task list as CSV and the data behind the PDF report."""

import csv
import io
import re
from urllib.parse import quote

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Project, Task, User
from app.models.base import utcnow
from app.services import contribution, projects
from app.services.access import ProjectAccess
from app.services.pdf_report import ReportData, ReportTask
from app.services.tasks import STATUS_ORDER

CSV_TASK_LIMIT = 5000
PDF_TASK_LIMIT = 500
CSV_COLUMNS = (
    "title",
    "description",
    "status",
    "priority",
    "assignee",
    "labels",
    "start_date",
    "deadline",
    "estimate_hours",
    "subtasks_done",
    "subtasks_total",
    "created_at",
    "completed_at",
)
# A cell starting with one of these is run as a formula by Excel / LibreOffice / Sheets.
_FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")
_BOM = "﻿"


def csv_cell(value) -> str:
    """Neutralise spreadsheet formula injection in user-written text."""
    text = "" if value is None else str(value)
    return f"'{text}" if text.startswith(_FORMULA_PREFIXES) else text


def export_filename(prefix: str, project: Project, extension: str) -> str:
    return f"{prefix}-{project.name.strip()}-{utcnow():%Y%m%d}.{extension}"


def content_disposition(filename: str) -> str:
    """``attachment`` header with an ASCII fallback and the real (possibly Cyrillic) name."""
    fallback = re.sub(r"[^A-Za-z0-9._-]+", "_", filename).strip("_") or "export"
    encoded = quote(re.sub(r'[\x00-\x1f\x7f"\\/]+', "_", filename), safe="")
    return f"attachment; filename=\"{fallback}\"; filename*=UTF-8''{encoded}"


async def tasks_csv(db: AsyncSession, project: Project) -> bytes:
    """The project's tasks in board order. Two queries: tasks (with counters) and their labels."""
    tasks = await db.scalars(
        select(Task)
        .where(Task.project_id == project.id)
        .order_by(STATUS_ORDER, Task.position, Task.created_at)
        .limit(CSV_TASK_LIMIT)
    )
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(CSV_COLUMNS)
    for task in tasks:
        writer.writerow(
            [
                csv_cell(task.title),
                csv_cell(task.description),
                task.status,
                task.priority,
                csv_cell(task.assignee.display_name) if task.assignee else "",
                csv_cell(", ".join(label.name for label in task.labels)),
                task.start_date.isoformat() if task.start_date else "",
                task.deadline.isoformat() if task.deadline else "",
                f"{float(task.estimate_hours):g}" if task.estimate_hours is not None else "",
                task.subtasks_done,
                task.subtasks_total,
                task.created_at.isoformat(),
                task.completed_at.isoformat() if task.completed_at else "",
            ]
        )
    # The BOM makes Excel read the file as UTF-8, so Cyrillic titles open correctly.
    return (_BOM + buffer.getvalue()).encode("utf-8")


async def load_report_data(db: AsyncSession, project_access: ProjectAccess) -> ReportData:
    """Collect everything the PDF needs as plain values, so it can be drawn in a worker thread."""
    project, user = project_access.project, project_access.user
    dashboard = await projects.build_dashboard(db, project_access)
    task_rows = await db.execute(
        select(Task.title, Task.status, Task.priority, Task.deadline, User)
        .outerjoin(User, User.id == Task.assignee_id)
        .where(Task.project_id == project.id)
        .order_by(STATUS_ORDER, Task.position, Task.created_at)
        .limit(PDF_TASK_LIMIT)
    )
    tasks = [
        ReportTask(
            title=title,
            status=status,
            priority=priority,
            deadline=deadline,
            assignee=assignee.display_name if assignee is not None else None,
        )
        for title, status, priority, deadline, assignee in task_rows
    ]
    return ReportData(
        language=user.language,
        project_name=project.name,
        description=project.description,
        start_date=project.start_date,
        deadline=project.deadline,
        color=project.color,
        generated_at=utcnow(),
        progress=dashboard.progress,
        days_left=dashboard.days_left,
        expected_percent=dashboard.expected_percent,
        members=dashboard.members,
        unassigned=dashboard.unassigned,
        tasks=tasks,
        tasks_total=dashboard.progress.total,
        # The contribution section is for managers only.
        contribution=(
            await contribution.build_contribution(db, project)
            if project_access.is_manager
            else None
        ),
    )

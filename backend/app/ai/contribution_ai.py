"""AI contribution report: a constructive reading of the contribution numbers for the manager."""

import uuid

from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai import prompts, service
from app.ai.context import clean, wrap
from app.core.config import settings
from app.core.text import plain_dashes_deep
from app.models.base import utcnow
from app.schemas.contribution import ContributionOut, ContributionReportOut, MemberNote
from app.services import contribution, projects
from app.services.access import ProjectAccess

FEATURE = "contribution_report"
MAX_TOKENS = 3000
MAX_SUGGESTIONS = 6


class MemberNoteOutput(BaseModel):
    user_id: str = Field(description="The id of one listed member, copied exactly")
    note: str = Field(description="1-2 sentences about this member, based on their numbers")


class ContributionReportOutput(BaseModel):
    summary: str = Field(description="3-5 sentences on how the work is shared in the team")
    per_member: list[MemberNoteOutput] = Field(description="One entry per listed member")
    suggestions: list[str] = Field(description="2-5 concrete ways to balance or speed up the work")


def system_prompt(language: str) -> str:
    return (
        "You help the manager of a student project team in DreamTeam understand how the work "
        "is shared between the members. You receive contribution numbers computed by the "
        "platform: tasks assigned and completed, overdue tasks, on-time rate, hours of completed "
        "estimates, comments, chat messages, uploaded files, each member's weighted share of the "
        "completed work, tasks completed per week, and a fairness coefficient.\n\n"
        "Write a short summary, one note for every listed member (use the member's id exactly "
        "as listed) and a few suggestions. Use only the numbers you are given: do not guess "
        "reasons, personal circumstances or facts that are not in the data, and do not rank "
        "people as good or bad. The tone is constructive and respectful: say what each member "
        "has done, point out where the load is uneven or where someone may need help, and "
        "suggest specific actions such as reassigning open tasks or splitting large ones. A "
        "member with few completed tasks may simply have been assigned little or large tasks; "
        "say so when the numbers allow it.\n\n"
        "Do not use em dashes or en dashes; use commas, colons or plain hyphens.\n\n"
        f"{prompts._language_rule(language)}\n\n{prompts._DATA_RULE}"
    )


def build_content(project_access: ProjectAccess, data: ContributionOut) -> str:
    project = project_access.project
    lines = [
        f"Project: {clean(project.name, 120)}",
        f"Dates: {project.start_date.isoformat()} to {project.deadline.isoformat()}, "
        f"today is {projects.today().isoformat()}",
        f"Fairness: Gini coefficient {data.fairness.gini} ({data.fairness.verdict})",
        "",
        "Members:",
    ]
    for member in data.members:
        name = clean(member.user.full_name or member.user.username, 60)
        last_active = member.last_active_at.date().isoformat() if member.last_active_at else "never"
        lines.append(
            f"- {name} id={member.user.id}: {member.tasks_done} of {member.tasks_total} assigned "
            f"tasks done, {member.tasks_overdue} overdue, on-time rate {member.on_time_rate}%, "
            f"{member.estimate_hours_done} estimated hours done, {member.comments} comments, "
            f"{member.messages} chat messages, {member.files} files, "
            f"share of completed work {member.share_percent}%, last active {last_active}"
        )
    lines += ["", "Tasks completed per week (week start: member id=count):"]
    for week in data.timeline:
        done = ", ".join(f"{entry.user_id}={entry.done}" for entry in week.by_user if entry.done)
        lines.append(f"- {week.week_start.isoformat()}: {done or 'none'}")
    return wrap("\n".join(lines)) + "\n\nWrite the contribution report for this team."


async def generate_contribution_report(
    db: AsyncSession, project_access: ProjectAccess
) -> ContributionReportOut:
    """Ask the model to explain the numbers. Nothing is stored."""
    project, user = project_access.project, project_access.user
    data = await contribution.build_contribution(db, project)
    output = await service.structured(
        user=user,
        project_id=project.id,
        feature=FEATURE,
        model=settings.ai_model_smart,
        system=system_prompt(user.language),
        content=build_content(project_access, data),
        output_type=ContributionReportOutput,
        effort="medium",
        max_tokens=MAX_TOKENS,
    )
    # The schema guarantees the shape; this guarantees the notes are about members of *this*
    # project (one per member at most).
    member_ids = {str(member.user.id) for member in data.members}
    notes: dict[str, str] = {}
    for entry in output.per_member:
        if entry.user_id in member_ids and entry.note.strip():
            notes.setdefault(entry.user_id, entry.note.strip())
    report = ContributionReportOut(
        generated_at=utcnow(),
        summary=output.summary.strip(),
        per_member=[MemberNote(user_id=uuid.UUID(key), note=note) for key, note in notes.items()],
        suggestions=[item.strip() for item in output.suggestions if item.strip()][:MAX_SUGGESTIONS],
    )
    return plain_dashes_deep(report)

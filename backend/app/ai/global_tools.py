"""Tools of the site-wide assistant: everything the caller can see, nothing they cannot.

The security boundary of the global assistant, built on the same rules as the project one
(:mod:`app.ai.assistant_tools`, whose read and write helpers are reused once the project is
resolved):

* every tool that names a project, task or invitation resolves it *for the caller* exactly like
  the HTTP endpoints do (:func:`app.services.access.get_project_access`, the caller's own pending
  invitations). Anything else, including what exists but is not theirs, is simply "not found";
* lists and searches are filtered by :func:`app.services.access.accessible_project_ids` inside
  the query itself;
* write tools never change anything: a valid call becomes a proposed action that the user has to
  confirm, and :mod:`app.ai.proposals` checks the caller's rights again when it is applied;
* every input is validated with Pydantic, and every result is cleaned and wrapped as data.
"""

import uuid
from datetime import date
from typing import Annotated, Any, Literal

from pydantic import Field, StringConstraints, ValidationError
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai import assistant_texts as texts
from app.ai import assistant_tools as project_tools
from app.ai.assistant_tools import (
    CreateTasksInput,
    ListTasksInput,
    NewTaskInput,
    NoInput,
    TaskIdInput,
    ToolError,
    ToolOutcome,
    UpdateTaskInput,
    _data,
    _Input,
    _task_brief,
    _tool,
    _validation_message,
)
from app.ai.context import clean
from app.core.errors import AppError
from app.models import Project, Task, User
from app.models.enums import InvitationStatus, TaskStatus
from app.models.team import TeamInvitation
from app.schemas.projects import Progress, ProjectIn
from app.services import access, projects, templates
from app.services.access import ProjectAccess
from app.services.tasks import STATUS_ORDER
from app.services.text_search import contains, normalize_query
from app.templates_data import TEMPLATES

MAX_LISTED_PROJECTS = 50
MAX_LISTED_TASKS = 60
MAX_FOUND_PROJECTS = 10
MAX_FOUND_TASKS = 20

_STATUS = ["not_done", "in_progress", "done"]
_PRIORITY = ["low", "medium", "high"]
_ID = {"type": "string", "description": "An id copied exactly from the context or a tool result"}
_PROJECT_ID = {
    "type": "string",
    "description": "A project id from the context or from list_my_projects",
}
_PROPOSAL_NOTE = (
    " This tool does not change anything: it adds the change to a proposal that the user "
    "reviews and confirms in the app."
)
_TEMPLATE_KEYS = sorted(TEMPLATES)

READ_DEFINITIONS = [
    _tool(
        "list_my_projects",
        "Projects the user can open, with their role, progress, deadline, overdue tasks and "
        "health. Active projects unless status says otherwise.",
        {
            "status": {"type": "string", "enum": ["active", "archived"]},
            "query": {"type": "string", "description": "Text to find in names and descriptions"},
        },
        [],
    ),
    _tool(
        "get_project",
        "One project: description, dates, the user's role, progress, health and members.",
        {"project_id": _PROJECT_ID},
        ["project_id"],
    ),
    _tool(
        "list_tasks",
        "List tasks (id, title, status, priority, deadline, assignee, project). With project_id "
        "only that project; without it, all projects the user can open. Filters combine with "
        'AND. assignee: "me", "unassigned", or (with project_id) a member id from get_project.',
        {
            "project_id": _PROJECT_ID,
            "status": {"type": "string", "enum": _STATUS},
            "priority": {"type": "string", "enum": _PRIORITY},
            "assignee": {"type": "string"},
            "overdue": {
                "type": "boolean",
                "description": "true: only open tasks whose deadline has passed",
            },
            "query": {"type": "string", "description": "Text to find in titles and descriptions"},
        },
        [],
    ),
    _tool(
        "get_task",
        "One task in full: project, description, checklist and the most recent comments.",
        {"task_id": _ID},
        ["task_id"],
    ),
    _tool(
        "list_my_tasks",
        "Tasks assigned to the user across all their projects, most urgent first. Open tasks "
        "only unless include_done is true.",
        {
            "status": {"type": "string", "enum": _STATUS},
            "priority": {"type": "string", "enum": _PRIORITY},
            "overdue": {"type": "boolean"},
            "due_before": {"type": "string", "description": "YYYY-MM-DD, inclusive"},
            "include_done": {"type": "boolean"},
        },
        [],
    ),
    _tool(
        "search",
        "Find projects and tasks the user can open by a word or phrase in names, titles and "
        "descriptions.",
        {"q": {"type": "string", "description": "At least 2 characters"}},
        ["q"],
    ),
    _tool(
        "list_invitations",
        "The user's pending team invitations (team, who invited them, when).",
        {},
        [],
    ),
    _tool(
        "get_dashboard",
        "Numbers of one project: progress and workload per member, open tasks by priority, "
        "days left, expected progress, health and the next deadlines.",
        {"project_id": _PROJECT_ID},
        ["project_id"],
    ),
]

_NEW_TASK = {
    "type": "object",
    "properties": {
        "title": {"type": "string", "description": "Short imperative title, max 200 characters"},
        "description": {"type": "string"},
        "priority": {"type": "string", "enum": _PRIORITY},
        "deadline": {"type": "string", "description": "YYYY-MM-DD"},
        "assignee_id": {"type": "string", "description": "A member id from get_project"},
    },
    "required": ["title"],
    "additionalProperties": False,
}

WRITE_DEFINITIONS = [
    _tool(
        "create_project",
        "Propose creating a new project; the user becomes its manager. Dates are YYYY-MM-DD and "
        "the deadline cannot be before the start. template_key starts it with the template's "
        "tasks, labels and a starter note." + _PROPOSAL_NOTE,
        {
            "name": {"type": "string", "description": "1 to 120 characters"},
            "description": {"type": "string"},
            "start_date": {"type": "string"},
            "deadline": {"type": "string"},
            "template_key": {"type": "string", "enum": _TEMPLATE_KEYS},
        },
        ["name", "start_date", "deadline"],
    ),
    _tool(
        "create_tasks",
        "Propose creating tasks in one project. Only a manager of that project may create "
        "tasks." + _PROPOSAL_NOTE,
        {"project_id": _PROJECT_ID, "tasks": {"type": "array", "items": _NEW_TASK}},
        ["project_id", "tasks"],
    ),
    _tool(
        "update_task",
        "Propose changing fields of a task. Send only the fields that change. A project "
        "manager may change anything; other members only the status of their own tasks."
        + _PROPOSAL_NOTE,
        {
            "task_id": _ID,
            "status": {"type": "string", "enum": _STATUS},
            "title": {"type": "string"},
            "description": {"type": "string"},
            "priority": {"type": "string", "enum": _PRIORITY},
            "deadline": {
                "type": ["string", "null"],
                "description": "YYYY-MM-DD, or null to remove the deadline",
            },
            "assignee_id": {
                "type": ["string", "null"],
                "description": "A member id from get_project, or null to unassign",
            },
        },
        ["task_id"],
    ),
    _tool(
        "accept_invitation",
        "Propose accepting one of the user's pending team invitations." + _PROPOSAL_NOTE,
        {"invitation_id": _ID},
        ["invitation_id"],
    ),
    _tool(
        "reject_invitation",
        "Propose declining one of the user's pending team invitations." + _PROPOSAL_NOTE,
        {"invitation_id": _ID},
        ["invitation_id"],
    ),
]


def tool_definitions() -> list[dict]:
    """Everyone gets the same fixed list, so it stays in the prompt cache; rights are enforced
    when a tool runs."""
    return [*READ_DEFINITIONS, *WRITE_DEFINITIONS]


# --- inputs ---------------------------------------------------------------------------------------

_Status = Literal["not_done", "in_progress", "done"]
_Priority = Literal["low", "medium", "high"]


class ListProjectsInput(_Input):
    status: Literal["active", "archived"] = "active"
    query: str | None = Field(default=None, max_length=100)


class ProjectIdInput(_Input):
    project_id: uuid.UUID


class GlobalListTasksInput(ListTasksInput):
    project_id: uuid.UUID | None = None


class ListMyTasksInput(_Input):
    status: _Status | None = None
    priority: _Priority | None = None
    overdue: bool | None = None
    due_before: date | None = None
    include_done: bool = False


class SearchInput(_Input):
    q: Annotated[str, StringConstraints(min_length=2, max_length=100)]


class CreateProjectInput(_Input):
    name: Annotated[str, StringConstraints(min_length=1, max_length=120)]
    description: str = Field(default="", max_length=5000)
    start_date: date
    deadline: date
    template_key: str | None = Field(default=None, max_length=40)


class GlobalCreateTasksInput(_Input):
    project_id: uuid.UUID
    tasks: list[NewTaskInput] = Field(min_length=1, max_length=project_tools.MAX_TASKS_PER_CALL)


class InvitationIdInput(_Input):
    invitation_id: uuid.UUID


_INPUTS: dict[str, type[_Input]] = {
    "list_my_projects": ListProjectsInput,
    "get_project": ProjectIdInput,
    "list_tasks": GlobalListTasksInput,
    "get_task": TaskIdInput,
    "list_my_tasks": ListMyTasksInput,
    "search": SearchInput,
    "list_invitations": NoInput,
    "get_dashboard": ProjectIdInput,
    "create_project": CreateProjectInput,
    "create_tasks": GlobalCreateTasksInput,
    "update_task": UpdateTaskInput,
    "accept_invitation": InvitationIdInput,
    "reject_invitation": InvitationIdInput,
}

_NO_PROJECT = (
    "There is no project with this id that the user can open. Use list_my_projects to get "
    "valid ids."
)
_NO_TASK = "There is no task with this id that the user can open. Use list_tasks to get valid ids."
_NO_INVITATION = (
    "There is no pending invitation with this id for the user. Use list_invitations to get "
    "valid ids."
)


def canonical_name(name: Any) -> str | None:
    """The declared tool a model-written name refers to (letter case is forgiven)."""
    lowered = name.strip().lower() if isinstance(name, str) else ""
    return lowered if lowered in _INPUTS else None


async def _project_access(db: AsyncSession, user: User, project_id: uuid.UUID) -> ProjectAccess:
    """The caller's access to a project, resolved like ``GET /projects/{id}``; else not found."""
    project_access = await access.get_project_access(db, user, project_id)
    if project_access is None:
        raise ToolError(_NO_PROJECT)
    return project_access


async def _task_access(db: AsyncSession, user: User, task_id: uuid.UUID) -> ProjectAccess:
    """Access to the project of a task, resolved like ``GET /tasks/{id}``; else not found."""
    task = await db.get(Task, task_id)
    project_access = (
        await access.get_project_access(db, user, task.project_id) if task is not None else None
    )
    if project_access is None:
        raise ToolError(_NO_TASK)
    return project_access


def _project_line(project: Project, role: str, progress: Progress, today: date) -> dict:
    days_left, expected = projects.timeline(project.start_date, project.deadline, today)
    return {
        "id": str(project.id),
        "name": clean(project.name, 120),
        "my_role": role,
        "status": project.status,
        "deadline": project.deadline.isoformat(),
        "days_left": days_left,
        "progress_percent": progress.progress_percent,
        "tasks": progress.total,
        "done": progress.done,
        "overdue": progress.overdue,
        "health": projects.compute_health(progress, days_left, expected).value,
    }


def _with_project(task: Task, today: date) -> dict:
    return {
        **_task_brief(task, today),
        "project": {"id": str(task.project_id), "name": clean(task.project_name, 120)},
    }


# --- read tools -----------------------------------------------------------------------------------


async def _list_my_projects(db: AsyncSession, user: User, args: ListProjectsInput) -> str:
    query = normalize_query(args.query)
    found = await projects.list_projects(
        db,
        user,
        status=args.status,
        query_filter=contains(query, Project.name, Project.description) if query else None,
        limit=MAX_LISTED_PROJECTS,
    )
    ids = [project.id for project in found]
    progress = await projects.progress_by_project(db, ids)
    roles = await projects.roles_in_projects(db, user, ids)
    today = projects.today()
    return _data(
        {
            "today": today.isoformat(),
            "projects": [
                _project_line(
                    project, roles[project.id].value, progress.get(project.id, Progress()), today
                )
                for project in found
            ],
        }
    )


async def _get_project(db: AsyncSession, user: User, args: ProjectIdInput) -> str:
    project_access = await _project_access(db, user, args.project_id)
    project = project_access.project
    progress = (await projects.progress_by_project(db, [project.id])).get(project.id, Progress())
    members = await projects.effective_members(db, project.id)
    today = projects.today()
    _, expected = projects.timeline(project.start_date, project.deadline, today)
    return _data(
        {
            **_project_line(project, project_access.role.value, progress, today),
            "description": clean(project.description, 1500),
            "start_date": project.start_date.isoformat(),
            "expected_percent": expected,
            "members": [
                {
                    "id": str(member.user.id),
                    "name": clean(member.user.full_name or member.user.username, 60),
                    "role": member.role,
                    "is_current_user": member.user.id == user.id,
                }
                for member in members
            ],
        }
    )


async def _list_tasks(db: AsyncSession, user: User, args: GlobalListTasksInput) -> str:
    if args.project_id is not None:
        project_access = await _project_access(db, user, args.project_id)
        filters = ListTasksInput(**args.model_dump(exclude={"project_id"}, exclude_none=True))
        return await project_tools._list_tasks(db, project_access, filters)

    today = projects.today()
    conditions = [Task.project_id.in_(access.accessible_project_ids(user))]
    if args.status:
        conditions.append(Task.status == args.status)
    if args.priority:
        conditions.append(Task.priority == args.priority)
    if args.assignee:
        who = args.assignee.lower()
        if who == "me":
            conditions.append(Task.assignee_id == user.id)
        elif who in ("unassigned", "none", "nobody"):
            conditions.append(Task.assignee_id.is_(None))
        else:
            raise ToolError(
                'Without project_id, assignee can only be "me" or "unassigned". Pass project_id '
                "to filter by a member."
            )
    if args.overdue:
        conditions.append(projects.is_overdue())
    if query := normalize_query(args.query):
        conditions.append(contains(query, Task.title, Task.description))
    total = await db.scalar(select(func.count()).select_from(Task).where(*conditions)) or 0
    tasks = await db.scalars(
        select(Task)
        .where(*conditions)
        .order_by(STATUS_ORDER, Task.deadline.asc().nulls_last(), Task.created_at)
        .limit(MAX_LISTED_TASKS)
    )
    listed = [_with_project(task, today) for task in tasks]
    result: dict = {"today": today.isoformat(), "total": total, "tasks": listed}
    if total > len(listed):
        result["note"] = f"Only the first {len(listed)} are listed; narrow the filters."
    return _data(result)


async def _get_task(db: AsyncSession, user: User, args: TaskIdInput) -> str:
    project_access = await _task_access(db, user, args.task_id)
    detail = await project_tools._get_task(db, project_access, args)
    project = project_access.project
    note = f"Project: {clean(project.name, 120)} (id {project.id}), your role: "
    return f"{note}{project_access.role.value}\n{detail}"


async def _list_my_tasks(db: AsyncSession, user: User, args: ListMyTasksInput) -> str:
    today = projects.today()
    conditions = [
        Task.assignee_id == user.id,
        Task.project_id.in_(access.accessible_project_ids(user)),
    ]
    if args.status:
        conditions.append(Task.status == args.status)
    elif not args.include_done:
        conditions.append(Task.status != TaskStatus.DONE.value)
    if args.priority:
        conditions.append(Task.priority == args.priority)
    if args.overdue:
        conditions.append(projects.is_overdue())
    if args.due_before:
        conditions.append(Task.deadline <= args.due_before)
    tasks = await db.scalars(
        select(Task)
        .where(*conditions)
        .order_by(Task.deadline.asc().nulls_last(), STATUS_ORDER, Task.created_at)
        .limit(MAX_LISTED_TASKS)
    )
    return _data({"today": today.isoformat(), "tasks": [_with_project(t, today) for t in tasks]})


async def _search(db: AsyncSession, user: User, args: SearchInput) -> str:
    query = normalize_query(args.q)
    if not query:
        raise ToolError("q must contain at least 2 characters.")
    found_projects = await projects.list_projects(
        db, user, query_filter=contains(query, Project.name, Project.description), limit=10
    )
    tasks = await db.scalars(
        select(Task)
        .where(
            Task.project_id.in_(access.accessible_project_ids(user)),
            contains(query, Task.title, Task.description),
        )
        .order_by(STATUS_ORDER, Task.deadline.asc().nulls_last(), Task.created_at.desc())
        .limit(MAX_FOUND_TASKS)
    )
    today = projects.today()
    return _data(
        {
            "query": clean(args.q, 100),
            "projects": [
                {"id": str(project.id), "name": clean(project.name, 120), "status": project.status}
                for project in found_projects[:MAX_FOUND_PROJECTS]
            ],
            "tasks": [_with_project(task, today) for task in tasks],
        }
    )


async def pending_invitations(db: AsyncSession, user: User) -> list[TeamInvitation]:
    """The caller's pending team invitations, newest first (as ``GET /invitations``)."""
    found = await db.scalars(
        select(TeamInvitation)
        .where(
            TeamInvitation.invitee_id == user.id,
            TeamInvitation.status == InvitationStatus.PENDING.value,
        )
        .order_by(TeamInvitation.created_at.desc())
    )
    return list(found)


def invitation_line(invitation: TeamInvitation) -> dict:
    return {
        "id": str(invitation.id),
        "team": clean(invitation.team.name, 80),
        "invited_by": clean(invitation.inviter.display_name, 60),
        "date": invitation.created_at.date().isoformat(),
    }


async def _list_invitations(db: AsyncSession, user: User, args: NoInput) -> str:
    invitations = await pending_invitations(db, user)
    return _data({"invitations": [invitation_line(invitation) for invitation in invitations]})


async def _get_dashboard(db: AsyncSession, user: User, args: ProjectIdInput) -> str:
    project_access = await _project_access(db, user, args.project_id)
    return await project_tools._get_dashboard(db, project_access, NoInput())


# --- write tools: validate, never execute ---------------------------------------------------------


def _scoped(actions: list[dict], project_access: ProjectAccess, language: str) -> list[dict]:
    """Tie project actions to their project: the proposal itself has none."""
    project = project_access.project
    return [
        {
            **action,
            "summary": texts.in_project(action["summary"], language, project.name),
            "payload": {
                **action["payload"],
                "project_id": str(project.id),
                "project_name": project.name,
            },
        }
        for action in actions
    ]


async def _create_project(db: AsyncSession, user: User, args: CreateProjectInput) -> list[dict]:
    try:
        payload = ProjectIn(
            name=args.name,
            description=args.description,
            start_date=args.start_date,
            deadline=args.deadline,
            template_key=args.template_key,
        )
        template = templates.get_template(args.template_key) if args.template_key else None
    except ValidationError as exc:
        raise ToolError(_validation_message(exc)) from None
    except AppError:
        raise ToolError(
            "Unknown template_key. Valid keys: " + ", ".join(_TEMPLATE_KEYS) + "."
        ) from None
    template_name = templates.texts_for(template, user.language).name if template else None
    return [
        project_tools._action(
            "create_project",
            texts.create_project_summary(
                user.language,
                projects.today(),
                name=payload.name,
                start=payload.start_date,
                deadline=payload.deadline,
                template=template_name,
            ),
            {
                "name": payload.name,
                "description": payload.description,
                "start_date": payload.start_date.isoformat(),
                "deadline": payload.deadline.isoformat(),
                "template_key": payload.template_key,
            },
        )
    ]


async def _create_tasks(db: AsyncSession, user: User, args: GlobalCreateTasksInput) -> list[dict]:
    project_access = await _project_access(db, user, args.project_id)
    actions = await project_tools._create_tasks(
        db, project_access, CreateTasksInput(tasks=args.tasks)
    )
    return _scoped(actions, project_access, user.language)


async def _update_task(db: AsyncSession, user: User, args: UpdateTaskInput) -> list[dict]:
    project_access = await _task_access(db, user, args.task_id)
    actions = await project_tools._update_task(db, project_access, args)
    return _scoped(actions, project_access, user.language)


async def _invitation(db: AsyncSession, user: User, invitation_id: uuid.UUID) -> TeamInvitation:
    invitation = await db.get(TeamInvitation, invitation_id)
    if (
        invitation is None
        or invitation.invitee_id != user.id
        or invitation.status != InvitationStatus.PENDING.value
    ):
        raise ToolError(_NO_INVITATION)
    return invitation


async def _answer_invitation(
    db: AsyncSession, user: User, args: InvitationIdInput, accept: bool
) -> list[dict]:
    invitation = await _invitation(db, user, args.invitation_id)
    team = invitation.team
    return [
        project_tools._action(
            "accept_invitation" if accept else "reject_invitation",
            texts.invitation_summary(
                user.language,
                accept=accept,
                team=team.name,
                inviter=invitation.inviter.display_name,
            ),
            {"invitation_id": str(invitation.id), "team_id": str(team.id), "team_name": team.name},
        )
    ]


async def _accept_invitation(db: AsyncSession, user: User, args: InvitationIdInput) -> list[dict]:
    return await _answer_invitation(db, user, args, accept=True)


async def _reject_invitation(db: AsyncSession, user: User, args: InvitationIdInput) -> list[dict]:
    return await _answer_invitation(db, user, args, accept=False)


_READ = {
    "list_my_projects": _list_my_projects,
    "get_project": _get_project,
    "list_tasks": _list_tasks,
    "get_task": _get_task,
    "list_my_tasks": _list_my_tasks,
    "search": _search,
    "list_invitations": _list_invitations,
    "get_dashboard": _get_dashboard,
}
_WRITE = {
    "create_project": _create_project,
    "create_tasks": _create_tasks,
    "update_task": _update_task,
    "accept_invitation": _accept_invitation,
    "reject_invitation": _reject_invitation,
}


async def run_tool(db: AsyncSession, user: User, name: Any, raw_input: Any) -> ToolOutcome:
    """Serve one tool call of the model for ``user``.

    Never raises for anything the model did: a bad name, a bad input, a foreign id or a missing
    right all come back as an error result the model can read.
    """
    tool = canonical_name(name)
    if tool is None:
        return ToolOutcome(
            "Unknown tool. The available tools are: " + ", ".join(_INPUTS) + ".", is_error=True
        )
    try:
        args = _INPUTS[tool].model_validate(raw_input if isinstance(raw_input, dict) else {})
    except ValidationError as exc:
        return ToolOutcome(_validation_message(exc), is_error=True)
    try:
        if tool in _READ:
            return ToolOutcome(await _READ[tool](db, user, args))
        actions = await _WRITE[tool](db, user, args)
    except ToolError as exc:
        return ToolOutcome(str(exc), is_error=True)
    return project_tools.proposed_outcome(actions)

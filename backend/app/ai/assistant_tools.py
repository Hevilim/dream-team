"""The assistant's tools: definitions, read tools and validation of proposed changes.

This module is the security boundary of the agentic assistant. Whatever the model asks for:

* the project is fixed by the server (no tool takes a project id) and every query is filtered
  by it, so an id from another project is simply "not found";
* read tools only return what the caller may see in this project;
* write tools never change anything. A call is validated against the project and against the
  caller's *current* rights and, if valid, turned into a proposed action that the user has to
  confirm (:mod:`app.ai.proposals` checks the rights again when it is applied);
* every tool input is validated with Pydantic before it is used, and everything that goes back
  to the model is cleaned and wrapped as data.
"""

import json
import uuid
from dataclasses import dataclass, field
from datetime import date
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, ValidationError
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai import assistant_texts as texts
from app.ai.context import clean, wrap
from app.core.text import plain_dashes_deep
from app.models import Message, ProjectFile, Subtask, Task, TaskComment, User
from app.models.enums import MessageKind, TaskStatus
from app.schemas.projects import Progress
from app.services import access, projects
from app.services.access import ProjectAccess
from app.services.tasks import STATUS_ORDER
from app.services.text_search import contains, normalize_query

READ_TOOLS = (
    "list_tasks",
    "get_task",
    "get_dashboard",
    "list_members",
    "search_messages",
    "list_files",
)
MANAGER_WRITE_TOOLS = (
    "create_tasks",
    "update_task",
    "delete_task",
    "add_subtasks",
    "post_chat_message",
)
MEMBER_WRITE_TOOLS = ("update_task", "add_subtasks", "post_chat_message")
WRITE_TOOLS = MANAGER_WRITE_TOOLS

MAX_LISTED_TASKS = 60
MAX_LISTED_FILES = 50
MAX_FOUND_MESSAGES = 15
MESSAGE_SEARCH_WINDOW = 1000
RECENT_COMMENTS = 5
MAX_TASKS_PER_CALL = 20
MAX_SUBTASKS_PER_CALL = 20

_STATUS = ["not_done", "in_progress", "done"]
_PRIORITY = ["low", "medium", "high"]
_ID = {"type": "string", "description": "An id copied exactly from a tool result"}


def _tool(name: str, description: str, properties: dict, required: list[str]) -> dict:
    return {
        "name": name,
        "description": description,
        "input_schema": {
            "type": "object",
            "properties": properties,
            "required": required,
            "additionalProperties": False,
        },
    }


_READ_DEFINITIONS = [
    _tool(
        "list_tasks",
        "List tasks of this project (id, title, status, priority, deadline, assignee, checklist "
        "progress). All filters are optional and combine with AND. Use it before answering any "
        "question about tasks and to find task ids.",
        {
            "status": {"type": "string", "enum": _STATUS},
            "priority": {"type": "string", "enum": _PRIORITY},
            "assignee": {
                "type": "string",
                "description": 'A member id from list_members, "me" for the current user, or '
                '"unassigned"',
            },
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
        "One task in full: description, checklist (subtasks) and the most recent comments.",
        {"task_id": _ID},
        ["task_id"],
    ),
    _tool(
        "get_dashboard",
        "Project numbers: overall progress, progress and workload per member, open tasks by "
        "priority, days left, expected progress, health, and the next deadlines.",
        {},
        [],
    ),
    _tool(
        "list_members",
        "Members of this project with their ids, roles and number of open tasks. Use it to "
        "find the id of a person before assigning a task.",
        {},
        [],
    ),
    _tool(
        "search_messages",
        "Search the project chat for a word or phrase (newest matches first).",
        {"q": {"type": "string", "description": "At least 2 characters"}},
        ["q"],
    ),
    _tool("list_files", "Files uploaded to this project (name, size, uploader, date).", {}, []),
]

_PROPOSAL_NOTE = (
    " This tool does not change anything: it adds the change to a proposal that the user "
    "reviews and confirms in the app."
)
_NEW_TASK = {
    "type": "object",
    "properties": {
        "title": {"type": "string", "description": "Short imperative title, max 200 characters"},
        "description": {"type": "string"},
        "priority": {"type": "string", "enum": _PRIORITY},
        "deadline": {"type": "string", "description": "YYYY-MM-DD"},
        "assignee_id": {"type": "string", "description": "A member id from list_members"},
    },
    "required": ["title"],
    "additionalProperties": False,
}
_UPDATE_FIELDS = {
    "title": {"type": "string"},
    "description": {"type": "string"},
    "priority": {"type": "string", "enum": _PRIORITY},
    "deadline": {
        "type": ["string", "null"],
        "description": "YYYY-MM-DD, or null to remove the deadline",
    },
    "assignee_id": {
        "type": ["string", "null"],
        "description": "A member id from list_members, or null to unassign",
    },
}
_STATUS_FIELD = {"status": {"type": "string", "enum": _STATUS}}

_CREATE_TASKS = _tool(
    "create_tasks",
    "Propose creating one or more tasks in this project." + _PROPOSAL_NOTE,
    {"tasks": {"type": "array", "items": _NEW_TASK}},
    ["tasks"],
)
_UPDATE_TASK = _tool(
    "update_task",
    "Propose changing fields of an existing task. Send only the fields that change."
    + _PROPOSAL_NOTE,
    {"task_id": _ID, **_STATUS_FIELD, **_UPDATE_FIELDS},
    ["task_id"],
)
_UPDATE_OWN_TASK = _tool(
    "update_task",
    "Propose changing the status of a task that is assigned to the current user." + _PROPOSAL_NOTE,
    {"task_id": _ID, **_STATUS_FIELD},
    ["task_id", "status"],
)
_DELETE_TASK = _tool(
    "delete_task",
    "Propose deleting a task for good." + _PROPOSAL_NOTE,
    {"task_id": _ID},
    ["task_id"],
)
_ADD_SUBTASKS = _tool(
    "add_subtasks",
    "Propose adding checklist items (subtasks) to a task." + _PROPOSAL_NOTE,
    {"task_id": _ID, "titles": {"type": "array", "items": {"type": "string"}}},
    ["task_id", "titles"],
)
_POST_CHAT_MESSAGE = _tool(
    "post_chat_message",
    "Propose posting a message to the project chat in the current user's name." + _PROPOSAL_NOTE,
    {"body": {"type": "string", "description": "Plain text, max 4000 characters"}},
    ["body"],
)


def tool_definitions(is_manager: bool) -> list[dict]:
    """The tools offered to the model. Members only get the write tools they may use.

    The order and content are fixed per role, so the tool list stays in the prompt cache.
    """
    if is_manager:
        writes = [_CREATE_TASKS, _UPDATE_TASK, _DELETE_TASK, _ADD_SUBTASKS, _POST_CHAT_MESSAGE]
    else:
        writes = [_UPDATE_OWN_TASK, _ADD_SUBTASKS, _POST_CHAT_MESSAGE]
    return [*_READ_DEFINITIONS, *writes]


# --- inputs (validated server-side whatever the API promised) -------------------------------------


class _Input(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


_Title = Annotated[str, StringConstraints(min_length=1, max_length=200)]
_Status = Literal["not_done", "in_progress", "done"]
_Priority = Literal["low", "medium", "high"]


class ListTasksInput(_Input):
    status: _Status | None = None
    priority: _Priority | None = None
    assignee: str | None = Field(default=None, max_length=40)
    overdue: bool | None = None
    query: str | None = Field(default=None, max_length=100)


class TaskIdInput(_Input):
    task_id: uuid.UUID


class NoInput(_Input):
    pass


class SearchMessagesInput(_Input):
    q: Annotated[str, StringConstraints(min_length=2, max_length=100)]


class NewTaskInput(_Input):
    title: _Title
    description: str = Field(default="", max_length=10000)
    priority: _Priority = "medium"
    deadline: date | None = None
    assignee_id: uuid.UUID | None = None


class CreateTasksInput(_Input):
    tasks: list[NewTaskInput] = Field(min_length=1, max_length=MAX_TASKS_PER_CALL)


class UpdateTaskInput(_Input):
    task_id: uuid.UUID
    title: _Title | None = None
    description: str | None = Field(default=None, max_length=10000)
    status: _Status | None = None
    priority: _Priority | None = None
    deadline: date | None = None
    assignee_id: uuid.UUID | None = None


class AddSubtasksInput(_Input):
    task_id: uuid.UUID
    titles: list[_Title] = Field(min_length=1, max_length=MAX_SUBTASKS_PER_CALL)


class PostChatMessageInput(_Input):
    body: Annotated[str, StringConstraints(min_length=1, max_length=4000)]


_INPUTS: dict[str, type[_Input]] = {
    "list_tasks": ListTasksInput,
    "get_task": TaskIdInput,
    "get_dashboard": NoInput,
    "list_members": NoInput,
    "search_messages": SearchMessagesInput,
    "list_files": NoInput,
    "create_tasks": CreateTasksInput,
    "update_task": UpdateTaskInput,
    "delete_task": TaskIdInput,
    "add_subtasks": AddSubtasksInput,
    "post_chat_message": PostChatMessageInput,
}
_NOT_NULLABLE = ("title", "description", "status", "priority")


class ToolError(Exception):
    """A tool call that cannot be served; its text goes back to the model as an error result."""


@dataclass(slots=True)
class ToolOutcome:
    content: str
    is_error: bool = False
    actions: list[dict] = field(default_factory=list)


def canonical_name(name: Any) -> str | None:
    """The declared tool a model-written name refers to (letter case is forgiven)."""
    lowered = name.strip().lower() if isinstance(name, str) else ""
    return lowered if lowered in _INPUTS else None


def _validation_message(exc: ValidationError) -> str:
    problems = [
        f"{'.'.join(str(part) for part in error['loc']) or 'input'}: {error['msg']}"
        for error in exc.errors()[:5]
    ]
    return "Invalid tool input. " + "; ".join(problems)


def _data(payload: dict) -> str:
    """A read-tool result: compact JSON, marked as project data (never instructions)."""
    return wrap(json.dumps(payload, ensure_ascii=False, separators=(",", ":"), default=str))


def _person(user: User | None) -> dict | None:
    return None if user is None else {"id": str(user.id), "name": clean(user.display_name, 60)}


def _task_brief(task: Task, today: date) -> dict:
    return {
        "id": str(task.id),
        "title": clean(task.title, 200),
        "status": task.status,
        "priority": task.priority,
        "deadline": task.deadline.isoformat() if task.deadline else None,
        "overdue": bool(
            task.deadline and task.deadline < today and task.status != TaskStatus.DONE.value
        ),
        "assignee": _person(task.assignee),
        "checklist": f"{task.subtasks_done}/{task.subtasks_total}",
    }


def _progress(progress: Progress) -> dict:
    return progress.model_dump()


async def _task_in_project(db: AsyncSession, project_access: ProjectAccess, task_id) -> Task:
    """A task of *this* project; an id from anywhere else looks exactly like a missing one."""
    task = await db.get(Task, task_id)
    if task is None or task.project_id != project_access.project.id:
        raise ToolError(
            "There is no task with this id in this project. Use list_tasks to get valid ids."
        )
    return task


async def _member_in_project(
    db: AsyncSession, project_access: ProjectAccess, user_id: uuid.UUID
) -> User:
    member_ids = await access.project_member_ids(db, project_access.project.id)
    user = await db.get(User, user_id) if user_id in member_ids else None
    if user is None:
        raise ToolError(
            "This user is not a member of this project. Use list_members to get valid ids."
        )
    return user


# --- read tools -----------------------------------------------------------------------------------


async def _list_tasks(db: AsyncSession, project_access: ProjectAccess, args: ListTasksInput) -> str:
    project, today = project_access.project, projects.today()
    conditions = [Task.project_id == project.id]
    if args.status:
        conditions.append(Task.status == args.status)
    if args.priority:
        conditions.append(Task.priority == args.priority)
    if args.assignee:
        who = args.assignee.lower()
        if who == "me":
            conditions.append(Task.assignee_id == project_access.user.id)
        elif who in ("unassigned", "none", "nobody"):
            conditions.append(Task.assignee_id.is_(None))
        else:
            try:
                member_id = uuid.UUID(who)
            except ValueError:
                raise ToolError(
                    'assignee must be a member id from list_members, "me" or "unassigned".'
                ) from None
            member = await _member_in_project(db, project_access, member_id)
            conditions.append(Task.assignee_id == member.id)
    if args.overdue:
        conditions.append(projects.is_overdue())
    if query := normalize_query(args.query):
        conditions.append(contains(query, Task.title, Task.description))

    total = await db.scalar(select(func.count()).select_from(Task).where(*conditions)) or 0
    tasks = await db.scalars(
        select(Task)
        .where(*conditions)
        .order_by(STATUS_ORDER, Task.deadline.asc().nulls_last(), Task.position, Task.created_at)
        .limit(MAX_LISTED_TASKS)
    )
    listed = [_task_brief(task, today) for task in tasks]
    result: dict = {"today": today.isoformat(), "total": total, "tasks": listed}
    if total > len(listed):
        result["note"] = f"Only the first {len(listed)} are listed; narrow the filters."
    return _data(result)


async def _get_task(db: AsyncSession, project_access: ProjectAccess, args: TaskIdInput) -> str:
    task = await _task_in_project(db, project_access, args.task_id)
    subtasks = await db.scalars(
        select(Subtask).where(Subtask.task_id == task.id).order_by(Subtask.position)
    )
    newest_comments = await db.scalars(
        select(TaskComment)
        .where(TaskComment.task_id == task.id)
        .order_by(TaskComment.created_at.desc())
        .limit(RECENT_COMMENTS)
    )
    return _data(
        {
            **_task_brief(task, projects.today()),
            "description": clean(task.description, 2000),
            "estimate_hours": float(task.estimate_hours) if task.estimate_hours else None,
            "labels": [clean(label.name, 40) for label in task.labels],
            "created_by": _person(task.created_by),
            "subtasks": [
                {"title": clean(subtask.title, 200), "done": subtask.is_done}
                for subtask in subtasks
            ],
            "recent_comments": [
                {
                    "author": clean(comment.author.display_name, 60),
                    "date": comment.created_at.date().isoformat(),
                    "text": clean(comment.body, 500),
                }
                for comment in reversed(list(newest_comments))
            ],
        }
    )


async def _get_dashboard(db: AsyncSession, project_access: ProjectAccess, args: NoInput) -> str:
    dashboard = await projects.build_dashboard(db, project_access)
    health = projects.compute_health(
        dashboard.progress, dashboard.days_left, dashboard.expected_percent
    )
    today = projects.today()
    return _data(
        {
            "today": today.isoformat(),
            "days_left": dashboard.days_left,
            "expected_percent": dashboard.expected_percent,
            "health": health.value,
            "progress": _progress(dashboard.progress),
            "unassigned": _progress(dashboard.unassigned),
            "open_by_priority": dashboard.by_priority.model_dump(),
            "members": [
                {
                    "id": str(member.user.id),
                    "name": clean(member.user.full_name or member.user.username, 60),
                    "role": member.role,
                    **_progress(member.progress),
                }
                for member in dashboard.members
            ],
            "upcoming": [
                {
                    "id": str(task.id),
                    "title": clean(task.title, 200),
                    "deadline": task.deadline.isoformat() if task.deadline else None,
                    "assignee": clean(
                        (task.assignee.full_name or task.assignee.username)
                        if task.assignee
                        else "",
                        60,
                    )
                    or None,
                }
                for task in dashboard.upcoming
            ],
        }
    )


async def _list_members(db: AsyncSession, project_access: ProjectAccess, args: NoInput) -> str:
    project = project_access.project
    members = await projects.effective_members(db, project.id)
    open_rows = await db.execute(
        select(Task.assignee_id, func.count())
        .where(Task.project_id == project.id, Task.status != TaskStatus.DONE.value)
        .group_by(Task.assignee_id)
    )
    open_tasks = dict(open_rows.all())
    return _data(
        {
            "members": [
                {
                    "id": str(member.user.id),
                    "name": clean(member.user.full_name or member.user.username, 60),
                    "username": member.user.username,
                    "role": member.role,
                    "open_tasks": open_tasks.get(member.user.id, 0),
                    "is_current_user": member.user.id == project_access.user.id,
                }
                for member in members
            ]
        }
    )


async def _search_messages(
    db: AsyncSession, project_access: ProjectAccess, args: SearchMessagesInput
) -> str:
    # Bodies are encrypted at rest, so the search decrypts a recent window and filters it.
    needle = args.q.casefold()
    newest_first = await db.scalars(
        select(Message)
        .where(
            Message.project_id == project_access.project.id,
            Message.kind != MessageKind.SYSTEM.value,
        )
        .order_by(Message.created_at.desc(), Message.id.desc())
        .limit(MESSAGE_SEARCH_WINDOW)
    )
    found = []
    for message in newest_first:
        if needle in (message.body or "").casefold():
            found.append(
                {
                    "sender": clean(message.sender.display_name, 60),
                    "date": message.created_at.date().isoformat(),
                    "text": clean(message.body, 400),
                }
            )
            if len(found) == MAX_FOUND_MESSAGES:
                break
    return _data({"query": clean(args.q, 100), "messages": found})


async def _list_files(db: AsyncSession, project_access: ProjectAccess, args: NoInput) -> str:
    files = await db.scalars(
        select(ProjectFile)
        .where(ProjectFile.project_id == project_access.project.id)
        .order_by(ProjectFile.created_at.desc(), ProjectFile.id)
        .limit(MAX_LISTED_FILES)
    )
    return _data(
        {
            "files": [
                {
                    "filename": clean(file.filename, 200),
                    "size_bytes": file.size,
                    "type": clean(file.content_type, 80),
                    "uploader": clean(file.uploader.display_name, 60),
                    "uploaded": file.created_at.date().isoformat(),
                    "attached_to_task": str(file.task_id) if file.task_id else None,
                }
                for file in files
            ]
        }
    )


# --- write tools: validate, never execute ---------------------------------------------------------

_PROPOSED = (
    "PROPOSED, NOT DONE. Nothing has changed yet. The user sees this as a proposal under your "
    "answer and must confirm it there. Tell them what you propose and that it needs their "
    "confirmation; do not say it has been done.\nProposed: "
)
_MANAGER_ONLY = (
    "Not allowed: the current user is not a manager of this project, so this change cannot be "
    "proposed for them. Tell them that a project manager has to do it."
)


def _action(action_type: str, summary: str, payload: dict) -> dict:
    return plain_dashes_deep({"type": action_type, "summary": summary, "payload": payload})


def _require_manager(project_access: ProjectAccess) -> None:
    if not project_access.is_manager:
        raise ToolError(_MANAGER_ONLY)


def _require_manager_or_assignee(project_access: ProjectAccess, task: Task, what: str) -> None:
    if not project_access.is_manager and task.assignee_id != project_access.user.id:
        raise ToolError(
            f"Not allowed: the current user is not a manager and may only {what} of tasks "
            "assigned to them. This task is assigned to someone else."
        )


async def _create_tasks(
    db: AsyncSession, project_access: ProjectAccess, args: CreateTasksInput
) -> list[dict]:
    _require_manager(project_access)
    language, today = project_access.user.language, projects.today()
    actions = []
    for new in args.tasks:
        assignee = (
            await _member_in_project(db, project_access, new.assignee_id)
            if new.assignee_id
            else None
        )
        actions.append(
            _action(
                "create_task",
                texts.create_task_summary(
                    language,
                    today,
                    title=new.title,
                    assignee=assignee.display_name if assignee else None,
                    deadline=new.deadline,
                    priority=new.priority,
                ),
                {
                    "title": new.title,
                    "description": new.description,
                    "priority": new.priority,
                    "deadline": new.deadline.isoformat() if new.deadline else None,
                    "assignee_id": str(new.assignee_id) if new.assignee_id else None,
                },
            )
        )
    return actions


async def _update_task(
    db: AsyncSession, project_access: ProjectAccess, args: UpdateTaskInput
) -> list[dict]:
    task = await _task_in_project(db, project_access, args.task_id)
    sent = args.model_fields_set - {"task_id"}
    for name in _NOT_NULLABLE:
        if name in sent and getattr(args, name) is None:
            raise ToolError(f"{name} cannot be null.")
    changed = {
        name: getattr(args, name) for name in sent if getattr(args, name) != getattr(task, name)
    }
    if not project_access.is_manager:
        _require_manager_or_assignee(project_access, task, "change the status")
        if set(sent) - {"status"}:
            raise ToolError(
                "Not allowed: the current user is not a manager and may only change the status "
                "of their own tasks, not " + ", ".join(sorted(set(sent) - {"status"})) + "."
            )
    if not changed:
        raise ToolError("Nothing to change: the task already has these values.")

    assignee = None
    if changed.get("assignee_id"):
        assignee = await _member_in_project(db, project_access, changed["assignee_id"])
    # Stable order, so the summary and the stored payload read the same every time.
    ordered = {
        name: changed[name]
        for name in ("title", "status", "assignee_id", "deadline", "priority", "description")
        if name in changed
    }
    summary = texts.update_task_summary(
        project_access.user.language,
        projects.today(),
        title=task.title,
        fields=ordered,
        assignee=assignee.display_name if assignee else None,
    )
    fields = {
        name: value.isoformat()
        if isinstance(value, date)
        else str(value)
        if isinstance(value, uuid.UUID)
        else value
        for name, value in ordered.items()
    }
    return [
        _action(
            "update_task",
            summary,
            {"task_id": str(task.id), "task_title": task.title, "fields": fields},
        )
    ]


async def _delete_task(
    db: AsyncSession, project_access: ProjectAccess, args: TaskIdInput
) -> list[dict]:
    _require_manager(project_access)
    task = await _task_in_project(db, project_access, args.task_id)
    return [
        _action(
            "delete_task",
            texts.delete_task_summary(project_access.user.language, title=task.title),
            {"task_id": str(task.id), "task_title": task.title},
        )
    ]


async def _add_subtasks(
    db: AsyncSession, project_access: ProjectAccess, args: AddSubtasksInput
) -> list[dict]:
    task = await _task_in_project(db, project_access, args.task_id)
    _require_manager_or_assignee(project_access, task, "edit the checklist")
    return [
        _action(
            "add_subtasks",
            texts.add_subtasks_summary(
                project_access.user.language, title=task.title, titles=args.titles
            ),
            {"task_id": str(task.id), "task_title": task.title, "titles": args.titles},
        )
    ]


async def _post_chat_message(
    db: AsyncSession, project_access: ProjectAccess, args: PostChatMessageInput
) -> list[dict]:
    return [
        _action(
            "post_chat_message",
            texts.post_chat_message_summary(project_access.user.language, body=args.body),
            {"body": args.body},
        )
    ]


_READ = {
    "list_tasks": _list_tasks,
    "get_task": _get_task,
    "get_dashboard": _get_dashboard,
    "list_members": _list_members,
    "search_messages": _search_messages,
    "list_files": _list_files,
}
_WRITE = {
    "create_tasks": _create_tasks,
    "update_task": _update_task,
    "delete_task": _delete_task,
    "add_subtasks": _add_subtasks,
    "post_chat_message": _post_chat_message,
}


async def run_tool(
    db: AsyncSession, project_access: ProjectAccess, name: Any, raw_input: Any
) -> ToolOutcome:
    """Serve one tool call of the model for ``project_access`` (project and caller are fixed).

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
            return ToolOutcome(await _READ[tool](db, project_access, args))
        actions = await _WRITE[tool](db, project_access, args)
    except ToolError as exc:
        return ToolOutcome(str(exc), is_error=True)
    return proposed_outcome(actions)


def proposed_outcome(actions: list[dict]) -> ToolOutcome:
    """The result of a write tool: what was added to the proposal (nothing was done)."""
    listed = "\n".join(f"- {clean(action['summary'], 300)}" for action in actions)
    return ToolOutcome(
        _PROPOSED + ("\n" + listed if len(actions) > 1 else listed[2:]), actions=actions
    )

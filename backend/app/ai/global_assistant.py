"""The site-wide assistant: one helper on every page, about everything the user can access.

It reuses the project assistant's machinery (:mod:`app.ai.assistant`): the same streamed tool
loop and SSE events, conversation storage (``project_id`` null), proposals, metering, the dash
sanitiser and prompt caching. What differs is prepared here:

* the system prompt: the rules (:func:`app.ai.prompts.global_assistant_instructions`) and the
  product guide (:mod:`app.ai.product_guide`), identical for everyone and cached together with
  the fixed tool list; then a compact picture of the user (projects, open tasks, invitations,
  unread notifications), cached as well because it only changes when their data does; then the
  page the user is on (not cached), with that project's snapshot when they can open it;
* the tools (:mod:`app.ai.global_tools`), served as the caller with their current rights;
* the starter questions (:func:`suggestions`), computed from real data without a model call.
"""

import re
import uuid

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai import assistant, global_tools, prompts
from app.ai.assistant import ToolServer, Turn
from app.ai.context import build_project_context, clean, wrap
from app.ai.product_guide import GUIDE
from app.models import Notification, ProjectMember, Task, User
from app.models.enums import MemberRole, ProjectStatus, Role, TaskStatus
from app.schemas.ai_v2 import AssistantPageIn, GlobalAssistantChatIn
from app.schemas.projects import Progress
from app.services import access, projects

FEATURE = "assistant_global"
MAX_TOKENS_PER_ROUND = 2000  # answers are short by design; includes thinking
MAX_ROUNDS = 5
MAX_CONTEXT_PROJECTS = 20
MAX_CONTEXT_TASKS = 40

_UUID = r"[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"
_PROJECT_PATH = re.compile(rf"^/app/projects/({_UUID})(?:/([a-z-]+))?(?:/([a-z-]+))?")
_ROLE_LINE = {
    Role.MEMBER.value: "member (can create projects and teams)",
    Role.MANAGER.value: "manager (can create projects and teams, and sees Portfolio)",
    Role.ADMIN.value: "admin (can open and manage every project, has the Admin section)",
}
_PROJECT_TABS = {
    "overview": "Overview",
    "board": "Board",
    "chat": "Chat",
    "files": "Files",
    "notes": "Notes",
    "team": "Team",
    "members": "Team → Members",
    "ai": "AI",
}
_PAGES = {
    "/app": "Dashboard",
    "/app/projects": "Projects (list of my projects)",
    "/app/tasks": "My tasks",
    "/app/calendar": "Calendar",
    "/app/teams": "Teams (list of my teams)",
    "/app/invitations": "Invitations",
    "/app/search": "Search",
    "/app/portfolio": "Portfolio",
}

SYSTEM_RULES = f"{prompts.global_assistant_instructions()}\n\n{GUIDE}"


# --- context --------------------------------------------------------------------------------------


def _weekday(day) -> str:
    return day.strftime("%A")


async def _user_context(db: AsyncSession, user: User) -> str:
    """Who the user is and their current situation: stable for a day unless their data changes."""
    today = projects.today()
    lines = [
        f"User: {clean(user.display_name, 60)} (@{user.username})",
        f"Global role: {_ROLE_LINE.get(user.role, user.role)}",
        "Account: demo (temporary sandbox with sample data, deleted after 48 hours; only sample "
        "teammates can be added)"
        if user.is_demo
        else "Account: regular",
        f"Interface language: {prompts.LANGUAGE_NAMES.get(user.language, 'English')}",
        f"Today: {_weekday(today)}, {today.isoformat()}",
    ]

    found = await projects.list_projects(db, user, status=ProjectStatus.ACTIVE.value)
    shown = found[:MAX_CONTEXT_PROJECTS]
    ids = [project.id for project in shown]
    progress = await projects.progress_by_project(db, ids)
    roles = await projects.roles_in_projects(db, user, ids)
    lines += ["", f"Active projects I can open: {len(found)}" + (":" if found else "")]
    for project in shown:
        counts = progress.get(project.id, Progress())
        days_left, expected = projects.timeline(project.start_date, project.deadline, today)
        health = projects.compute_health(counts, days_left, expected).value
        lines.append(
            f"- id={project.id} | {clean(project.name, 120)} | my role {roles[project.id].value} | "
            f"{counts.progress_percent}% done ({counts.done}/{counts.total} tasks) | "
            f"deadline {project.deadline.isoformat()} ({days_left} days left) | "
            f"{counts.overdue} overdue | {health}"
        )
    if len(found) > len(shown):
        lines.append(f"(and {len(found) - len(shown)} more: use list_my_projects)")

    open_mine = (
        select(Task)
        .where(
            Task.assignee_id == user.id,
            Task.status != TaskStatus.DONE.value,
            Task.project_id.in_(access.accessible_project_ids(user)),
        )
        # Most urgent first: overdue and soonest deadlines, then high priority, undated last.
        .order_by(
            Task.deadline.asc().nulls_last(),
            (Task.priority == "high").desc(),
            Task.created_at,
        )
    )
    total_open = await db.scalar(select(func.count()).select_from(open_mine.subquery())) or 0
    tasks = list(await db.scalars(open_mine.limit(MAX_CONTEXT_TASKS)))
    lines += ["", f"My open tasks: {total_open}" + (" (most urgent first):" if tasks else "")]
    for task in tasks:
        deadline = task.deadline.isoformat() if task.deadline else "no deadline"
        overdue = " OVERDUE" if task.deadline and task.deadline < today else ""
        lines.append(
            f"- id={task.id} | {clean(task.title, 160)} | project {clean(task.project_name, 80)} "
            f"| {task.status} | priority {task.priority} | due {deadline}{overdue}"
        )
    if total_open > len(tasks):
        lines.append(f"(and {total_open - len(tasks)} more: use list_my_tasks)")

    invitations = await global_tools.pending_invitations(db, user)
    lines += ["", f"Pending team invitations: {len(invitations)}" + (":" if invitations else "")]
    for invitation in invitations:
        line = global_tools.invitation_line(invitation)
        lines.append(
            f"- id={line['id']} | team {line['team']} | from {line['invited_by']} | {line['date']}"
        )
    return f"{wrap(chr(10).join(lines))}\n\n{prompts._language_rule(user.language)}"


def _page_project_id(page: AssistantPageIn) -> uuid.UUID | None:
    if page.project_id is not None:
        return page.project_id
    match = _PROJECT_PATH.match(page.path)
    return uuid.UUID(match.group(1)) if match else None


def describe_page(path: str, project_name: str | None = None) -> str:
    """A human name for a frontend path (unknown paths are just shown)."""
    path = path.split("?")[0].split("#")[0].rstrip("/") or "/"
    if match := _PROJECT_PATH.match(path):
        tab, section = match.group(2), match.group(3)
        where = f"the project {project_name}" if project_name else "a project workspace"
        label = _PROJECT_TABS.get(tab or "overview", tab or "Overview")
        if tab == "team" and section:
            label = f"Team → {section.capitalize()}"
        if tab == "notes" and section:
            label = "Notes (one note open)"
        return f"{label} tab of {where}"
    if path in _PAGES:
        return _PAGES[path]
    if path.startswith("/app/teams/"):
        return "a team page (members and invitations of one team)"
    if path.startswith("/app/settings"):
        tab = path.removeprefix("/app/settings").strip("/") or "profile"
        return f"Settings → {tab.capitalize()}"
    if path.startswith("/app/admin"):
        tab = path.removeprefix("/app/admin").strip("/") or "overview"
        return f"Admin → {tab.replace('-', ' ').capitalize()}"
    return "an unknown page"


async def _page_context(db: AsyncSession, user: User, page: AssistantPageIn | None) -> str:
    """The part that changes between questions (not cached): notifications and the page."""
    unread = await db.scalar(
        select(func.count())
        .select_from(Notification)
        .where(Notification.user_id == user.id, Notification.read_at.is_(None))
    )
    head = f"Unread notifications: {unread or 0}\n"
    if page is None:
        return head + "Current page: not given."
    project_id = _page_project_id(page)
    project_access = (
        await access.get_project_access(db, user, project_id) if project_id is not None else None
    )
    name = clean(project_access.project.name, 120) if project_access else None
    text = f"{head}Current page: {describe_page(page.path, name)} (path {clean(page.path, 200)})"
    if project_access is None:
        return text
    snapshot, _ = await build_project_context(
        db, project_access, with_member_ids=True, with_chat=False
    )
    return (
        f"{text}\nThe user's role in this project: {project_access.role.value}. "
        f"Snapshot of the project on this page:\n{snapshot}"
    )


# --- the turn -------------------------------------------------------------------------------------


async def _serve(db: AsyncSession, user: User, turn: Turn) -> ToolServer:
    return lambda name, raw_input: global_tools.run_tool(db, user, name, raw_input)


async def prepare_turn(db: AsyncSession, user: User, payload: GlobalAssistantChatIn) -> Turn:
    """Validate the request and collect what the stream needs (it has no request session)."""
    conversation_id, title, history, to_store = await assistant.conversation_history(
        db, user, payload, None
    )
    ephemeral = {"type": "ephemeral"}
    return Turn(
        user=user,
        project_id=None,
        conversation_id=conversation_id,
        title=title,
        system=[
            {"type": "text", "text": SYSTEM_RULES, "cache_control": ephemeral},
            {"type": "text", "text": await _user_context(db, user), "cache_control": ephemeral},
            {"type": "text", "text": await _page_context(db, user, payload.page)},
        ],
        tools=global_tools.tool_definitions(),
        history=history,
        to_store=to_store,
        feature=FEATURE,
        max_tokens=MAX_TOKENS_PER_ROUND,
        max_rounds=MAX_ROUNDS,
        serve=_serve,
        tool_name=global_tools.canonical_name,
    )


# --- starter questions (no model call) ------------------------------------------------------------

_TEXTS: dict[str, dict[str, str]] = {
    "today": {
        "en": "What should I do today?",
        "ru": "Что мне сделать сегодня?",
        "kk": "Бүгін не істеуім керек?",
    },
    "overdue": {
        "en": "Which overdue task should I do first?",
        "ru": "С какой просроченной задачи начать?",
        "kk": "Мерзімі өткен қай тапсырмадан бастаймын?",
    },
    "first_project": {
        "en": "How do I create my first project?",
        "ru": "Как создать первый проект?",
        "kk": "Алғашқы жобаны қалай құрамын?",
    },
    "template": {
        "en": "Which project template suits a group presentation?",
        "ru": "Какой шаблон подойдёт для групповой презентации?",
        "kk": "Топтық презентацияға қай үлгі сәйкес келеді?",
    },
    "invitations": {
        "en": "What are my pending invitations?",
        "ru": "Какие у меня есть приглашения?",
        "kk": "Маған қандай шақырулар келді?",
    },
    "at_risk": {
        "en": "Which of my projects is at risk?",
        "ru": "Какой из моих проектов под угрозой?",
        "kk": "Қай жобам тәуекелде?",
    },
    "admin": {
        "en": "What can I manage in the Admin section?",
        "ru": "Что можно делать в разделе администратора?",
        "kk": "Әкімші бөлімінде не істей аламын?",
    },
    "demo": {
        "en": "What can I try in this demo?",
        "ru": "Что попробовать в этом демо?",
        "kk": "Бұл демода нені байқап көруге болады?",
    },
    "invite": {
        "en": "How do I invite a teammate?",
        "ru": "Как пригласить участника команды?",
        "kk": "Командаға адамды қалай шақырамын?",
    },
    "progress": {
        "en": "How is project progress calculated?",
        "ru": "Как считается прогресс проекта?",
        "kk": "Жобаның прогресі қалай есептеледі?",
    },
    "help": {
        "en": "What can you help me with?",
        "ru": "Чем ты можешь помочь?",
        "kk": "Маған қалай көмектесе аласың?",
    },
    # Page-specific.
    "page_project": {
        "en": "How is this project doing?",
        "ru": "Как дела у этого проекта?",
        "kk": "Бұл жоба қалай жүріп жатыр?",
    },
    "page_board": {
        "en": "How do I add a task here?",
        "ru": "Как добавить задачу здесь?",
        "kk": "Мұнда тапсырманы қалай қосамын?",
    },
    "page_chat": {
        "en": "How do I ask the AI in this chat?",
        "ru": "Как спросить ИИ в этом чате?",
        "kk": "Осы чатта ЖИ-ден қалай сұраймын?",
    },
    "page_files": {
        "en": "Which files can I upload here?",
        "ru": "Какие файлы сюда можно загрузить?",
        "kk": "Мұнда қандай файлдарды жүктеуге болады?",
    },
    "page_members": {
        "en": "How do I add someone to this project?",
        "ru": "Как добавить человека в этот проект?",
        "kk": "Бұл жобаға адамды қалай қосамын?",
    },
    "page_tasks": {
        "en": "Which of my tasks are most urgent?",
        "ru": "Какие мои задачи самые срочные?",
        "kk": "Қай тапсырмаларым ең шұғыл?",
    },
    "page_calendar": {
        "en": "What is due this week?",
        "ru": "Что нужно сдать на этой неделе?",
        "kk": "Осы аптада қандай мерзімдер бар?",
    },
    "page_security": {
        "en": "How do I turn on two-factor authentication?",
        "ru": "Как включить двухфакторную аутентификацию?",
        "kk": "Екі факторлы аутентификацияны қалай қосамын?",
    },
    "page_language": {
        "en": "How do I change the interface language?",
        "ru": "Как сменить язык интерфейса?",
        "kk": "Интерфейс тілін қалай ауыстырамын?",
    },
}
MAX_SUGGESTIONS = 4
MIN_SUGGESTIONS = 3


def _page_suggestion(path: str) -> str | None:
    path = path.split("?")[0].rstrip("/")
    if match := _PROJECT_PATH.match(path):
        return {
            "board": "page_board",
            "chat": "page_chat",
            "files": "page_files",
            "team": "page_members",
            "members": "page_members",
        }.get(match.group(2) or "", "page_project")
    if path == "/app/tasks":
        return "page_tasks"
    if path == "/app/calendar":
        return "page_calendar"
    if path in ("/app/teams", "/app/invitations") or path.startswith("/app/teams/"):
        return "invite"
    if path == "/app/settings/security":
        return "page_security"
    if path.startswith("/app/settings"):
        return "page_language"
    if path == "/app/portfolio":
        return "at_risk"
    if path.startswith("/app/admin"):
        return "admin"
    return None


async def suggestions(db: AsyncSession, user: User, path: str) -> list[str]:
    """3 or 4 starter questions from the user's real state and the page (no model call)."""
    accessible = Task.project_id.in_(access.accessible_project_ids(user))
    project_count = len(await projects.list_projects(db, user, status=ProjectStatus.ACTIVE.value))
    mine_open = (
        Task.assignee_id == user.id,
        Task.status != TaskStatus.DONE.value,
        accessible,
    )
    open_count = await db.scalar(select(func.count()).select_from(Task).where(*mine_open)) or 0
    overdue_count = (
        await db.scalar(
            select(func.count()).select_from(Task).where(*mine_open, projects.is_overdue())
        )
        or 0
    )
    invitation_count = len(await global_tools.pending_invitations(db, user))
    manages = bool(
        user.is_admin
        or await db.scalar(
            select(func.count())
            .select_from(ProjectMember)
            .where(
                ProjectMember.user_id == user.id,
                ProjectMember.role == MemberRole.MANAGER.value,
            )
        )
    )

    keys: list[str] = []
    if page := _page_suggestion(path or ""):
        keys.append(page)
    if invitation_count:
        keys.append("invitations")
    if project_count == 0:
        keys += ["first_project", "template"]
    if overdue_count:
        keys.append("overdue")
    if open_count:
        keys.append("today")
    if manages and project_count:
        keys.append("at_risk")
    if user.is_demo:
        keys.append("demo")
    if user.role == Role.ADMIN.value:
        keys.append("admin")
    keys += ["invite", "progress", "help"]  # fallbacks

    language = user.language if user.language in ("en", "ru", "kk") else "en"
    chosen: list[str] = []
    for key in keys:
        if key not in chosen:
            chosen.append(key)
    chosen = chosen[:MAX_SUGGESTIONS]  # the fallbacks guarantee at least MIN_SUGGESTIONS
    return [_TEXTS[key][language] for key in chosen]

"""Texts of web push notifications in en / ru / kk (contract v2, E2).

In-app notifications are rendered by the frontend from ``type`` + ``data``; a push is shown by
the browser while the app is closed, so the server has to produce the words. Everything a push
can say lives in this module: one title/body template per notification type and language, plus
the page to open (``url``, a frontend path) and the ``tag`` that lets a newer push about the same
thing replace the older one.

Wording rules: the actor's name is always the grammatical subject in the nominative (names are
never declined), Russian uses the present tense so no gender has to be guessed, and no text
contains an em or en dash.
"""

from dataclasses import dataclass
from datetime import date, datetime

from app.core.text import plain_dashes
from app.models.enums import Language

DEFAULT_LANGUAGE = Language.EN.value
APP_NAME = "DreamTeam"

_MAX_NAME = 80
_MAX_EXCERPT = 140
_MAX_BODY = 240


@dataclass(frozen=True, slots=True)
class PushText:
    title: str
    body: str
    url: str
    tag: str

    def payload(self) -> dict[str, str]:
        return {"title": self.title, "body": self.body, "url": self.url, "tag": self.tag}


# type -> language -> (title, body). ``mention`` has one body per place (see MENTION_BODIES).
TEMPLATES: dict[str, dict[str, tuple[str, str]]] = {
    "task_assigned": {
        "en": ("New task", "{actor} assigned you the task “{task_title}” in {project_name}"),
        "ru": (
            "Новая задача",
            "{actor} назначает вам задачу «{task_title}» в проекте «{project_name}»",
        ),
        "kk": (
            "Жаңа тапсырма",
            "{actor} сізге «{project_name}» жобасындағы «{task_title}» тапсырмасын берді",
        ),
    },
    "task_updated": {
        "en": ("Task updated", "{actor} updated the task “{task_title}” in {project_name}"),
        "ru": (
            "Задача изменена",
            "Задача «{task_title}» в проекте «{project_name}» изменена ({actor})",
        ),
        "kk": (
            "Тапсырма өзгертілді",
            "{actor} «{project_name}» жобасындағы «{task_title}» тапсырмасын өзгертті",
        ),
    },
    "task_status_changed": {
        "en": ("Task status changed", "{actor} moved “{task_title}” to “{status}”"),
        "ru": (
            "Статус задачи изменён",
            "Задача «{task_title}» теперь в статусе «{status}» ({actor})",
        ),
        "kk": (
            "Тапсырма күйі өзгерді",
            "{actor} «{task_title}» тапсырмасын «{status}» күйіне ауыстырды",
        ),
    },
    "deadline_soon": {
        "en": ("Deadline is close", "“{task_title}” in {project_name} is due on {deadline}"),
        "ru": (
            "Скоро дедлайн",
            "Срок задачи «{task_title}» в проекте «{project_name}» истекает {deadline}",
        ),
        "kk": (
            "Мерзімі таяп қалды",
            "«{project_name}» жобасындағы «{task_title}» тапсырмасының мерзімі: {deadline}",
        ),
    },
    "task_overdue": {
        "en": ("Task overdue", "“{task_title}” in {project_name} is past its deadline"),
        "ru": (
            "Задача просрочена",
            "Срок задачи «{task_title}» в проекте «{project_name}» истёк",
        ),
        "kk": (
            "Мерзімі өтіп кетті",
            "«{project_name}» жобасындағы «{task_title}» тапсырмасының мерзімі өтіп кетті",
        ),
    },
    "team_invitation": {
        "en": ("Team invitation", "{actor} invited you to the team “{team_name}”"),
        "ru": ("Приглашение в команду", "{actor} приглашает вас в команду «{team_name}»"),
        "kk": ("Командаға шақыру", "{actor} сізді «{team_name}» командасына шақырды"),
    },
    "invitation_accepted": {
        "en": ("Invitation accepted", "{actor} joined the team “{team_name}”"),
        "ru": ("Приглашение принято", "{actor} теперь в команде «{team_name}»"),
        "kk": ("Шақыру қабылданды", "{actor} «{team_name}» командасына қосылды"),
    },
    "invitation_rejected": {
        "en": ("Invitation declined", "{actor} declined the invitation to “{team_name}”"),
        "ru": (
            "Приглашение отклонено",
            "{actor} отклоняет приглашение в команду «{team_name}»",
        ),
        "kk": (
            "Шақыру қабылданбады",
            "{actor} «{team_name}» командасына шақырудан бас тартты",
        ),
    },
    "project_added": {
        "en": ("New project", "{actor} added you to the project “{project_name}”"),
        "ru": ("Новый проект", "{actor} добавляет вас в проект «{project_name}»"),
        "kk": ("Жаңа жоба", "{actor} сізді «{project_name}» жобасына қосты"),
    },
    "team_removed": {
        "en": ("Removed from a team", "You are no longer a member of the team “{team_name}”"),
        "ru": ("Вы больше не в команде", "Вы больше не состоите в команде «{team_name}»"),
        "kk": (
            "Сіз командадан шығарылдыңыз",
            "Сіз енді «{team_name}» командасының мүшесі емессіз",
        ),
    },
    "task_comment": {
        "en": ("New comment", "{actor} commented on “{task_title}”: {excerpt}"),
        "ru": ("Новый комментарий", "{actor} комментирует задачу «{task_title}»: {excerpt}"),
        "kk": ("Жаңа пікір", "{actor} «{task_title}» тапсырмасына пікір жазды: {excerpt}"),
    },
    "mention": {
        "en": ("You were mentioned", "{actor} mentioned you in {project_name}: {excerpt}"),
        "ru": (
            "Вас упомянули",
            "{actor} упоминает вас в проекте «{project_name}»: {excerpt}",
        ),
        "kk": (
            "Сізді атап өтті",
            "{actor} сізді «{project_name}» жобасында атап өтті: {excerpt}",
        ),
    },
    "meeting_scheduled": {
        "en": ("Meeting scheduled", "“{title}” in {project_name}: {starts_at}"),
        "ru": ("Встреча назначена", "«{title}» в проекте «{project_name}»: {starts_at}"),
        "kk": ("Кездесу белгіленді", "«{project_name}» жобасындағы «{title}»: {starts_at}"),
    },
    "achievement_unlocked": {
        "en": ("Achievement unlocked", "You earned “{achievement}”"),
        "ru": ("Новое достижение", "Вы получили достижение «{achievement}»"),
        "kk": ("Жаңа жетістік", "Сіз «{achievement}» жетістігіне ие болдыңыз"),
    },
    "poll_created": {
        "en": ("New poll", "{actor} started a poll in {project_name}: {question}"),
        "ru": ("Новый опрос", "{actor} проводит опрос в проекте «{project_name}»: {question}"),
        "kk": (
            "Жаңа сауалнама",
            "{actor} «{project_name}» жобасында сауалнама бастады: {question}",
        ),
    },
}

# Body of a ``mention`` by the place it happened in (``data.where``).
MENTION_BODIES: dict[str, dict[str, str]] = {
    "chat": {
        "en": "{actor} mentioned you in the chat of {project_name}: {excerpt}",
        "ru": "{actor} упоминает вас в чате проекта «{project_name}»: {excerpt}",
        "kk": "{actor} сізді «{project_name}» жобасының чатында атап өтті: {excerpt}",
    },
    "task_comment": {
        "en": "{actor} mentioned you in a comment on “{task_title}”: {excerpt}",
        "ru": "{actor} упоминает вас в комментарии к задаче «{task_title}»: {excerpt}",
        "kk": "{actor} сізді «{task_title}» тапсырмасының пікірінде атап өтті: {excerpt}",
    },
}

# Shown for a type this module does not know (a newer server feature without a text yet).
FALLBACK: dict[str, tuple[str, str]] = {
    "en": (APP_NAME, "You have a new notification"),
    "ru": (APP_NAME, "У вас новое уведомление"),
    "kk": (APP_NAME, "Сізде жаңа хабарландыру бар"),
}

# Stands in for a missing actor / name, so a sentence never has a hole in it.
SOMEONE = {"en": "Someone", "ru": "Кто-то", "kk": "Біреу"}
UNNAMED = {"en": "untitled", "ru": "без названия", "kk": "атаусыз"}

# The same words the task board uses.
STATUSES: dict[str, dict[str, str]] = {
    "not_done": {"en": "Not done", "ru": "Не начата", "kk": "Басталмаған"},
    "in_progress": {"en": "In progress", "ru": "В работе", "kk": "Орындалуда"},
    "done": {"en": "Done", "ru": "Готово", "kk": "Дайын"},
}

ACHIEVEMENTS: dict[str, dict[str, str]] = {
    "first_task_done": {"en": "First step", "ru": "Первый шаг", "kk": "Алғашқы қадам"},
    "ten_tasks_done": {"en": "Ten tasks done", "ru": "Десять задач", "kk": "Он тапсырма"},
    "fifty_tasks_done": {
        "en": "Fifty tasks done",
        "ru": "Пятьдесят задач",
        "kk": "Елу тапсырма",
    },
    "streak_3": {"en": "3-day streak", "ru": "Три дня подряд", "kk": "Қатарынан үш күн"},
    "streak_7": {"en": "7-day streak", "ru": "Неделя подряд", "kk": "Қатарынан жеті күн"},
    "early_bird": {"en": "Early bird", "ru": "Ранняя пташка", "kk": "Мерзімінен бұрын"},
    "team_player": {"en": "Team player", "ru": "Командный игрок", "kk": "Командалық ойыншы"},
    "planner": {"en": "Planner", "ru": "Планировщик", "kk": "Жоспарлаушы"},
    "on_time_10": {"en": "Always on time", "ru": "Точно в срок", "kk": "Дәл уақытында"},
}

_MONTHS_EN = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")

_APP = "/app"
# The most specific id found in the data names the thing a push is about.
_TAG_KEYS = ("task_id", "meeting_id", "poll_id", "invitation_id", "team_id", "project_id", "key")


def _clip(value, limit: int) -> str:
    text = " ".join(str(value).split())
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"


def _language(language: str | None) -> str:
    return language if language in FALLBACK else DEFAULT_LANGUAGE


def _format_date(value: date, language: str) -> str:
    if language == "en":
        return f"{_MONTHS_EN[value.month - 1]} {value.day}"
    return value.strftime("%d.%m.%Y")


def _date(value, language: str) -> str:
    try:
        return _format_date(date.fromisoformat(str(value)[:10]), language)
    except ValueError:
        return str(value or "")


def _moment(value, language: str) -> str:
    """A UTC timestamp as "Dec 9, 14:30 UTC" / "09.12.2026, 14:30 UTC"."""
    try:
        moment = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return str(value or "")
    return f"{_format_date(moment.date(), language)}, {moment:%H:%M} UTC"


def _actor(data: dict, language: str) -> str:
    actor = data.get("actor")
    if isinstance(actor, dict):
        name = actor.get("full_name") or actor.get("username")
        if name:
            return _clip(name, _MAX_NAME)
    return SOMEONE[language]


def _values(data: dict, language: str) -> dict[str, str]:
    def name(key: str) -> str:
        return _clip(data.get(key) or UNNAMED[language], _MAX_NAME)

    status = str(data.get("status") or "")
    achievement = str(data.get("key") or "")
    return {
        "actor": _actor(data, language),
        "task_title": name("task_title"),
        "project_name": name("project_name"),
        "team_name": name("team_name"),
        "title": name("title"),
        "status": STATUSES.get(status, {}).get(language, status),
        "deadline": _date(data.get("deadline"), language),
        "starts_at": _moment(data.get("starts_at"), language),
        "excerpt": _clip(data.get("excerpt") or "", _MAX_EXCERPT),
        "question": _clip(data.get("question") or "", _MAX_EXCERPT),
        "achievement": ACHIEVEMENTS.get(achievement, {}).get(language, achievement),
    }


def _url(notification_type: str, data: dict) -> str:
    """Frontend page to open when the push is clicked (a path, resolved by the service worker)."""
    project = f"{_APP}/projects/{data['project_id']}" if data.get("project_id") else None
    task = f"{project}/board?task={data['task_id']}" if project and data.get("task_id") else None
    team = f"{_APP}/teams/{data['team_id']}" if data.get("team_id") else None
    chat = f"{project}/chat" if project else None
    by_type = {
        "task_assigned": task,
        "task_updated": task,
        "task_status_changed": task,
        "deadline_soon": task,
        "task_overdue": task,
        "task_comment": task,
        "mention": chat if data.get("where") == "chat" else task,
        "team_invitation": f"{_APP}/invitations",
        "invitation_accepted": team,
        "invitation_rejected": team,
        "team_removed": f"{_APP}/teams",
        "project_added": project,
        "meeting_scheduled": project,
        "poll_created": chat,
        "achievement_unlocked": _APP,
    }
    return by_type.get(notification_type) or project or _APP


def _tag(notification_type: str, data: dict) -> str:
    for key in _TAG_KEYS:
        if data.get(key):
            return f"{notification_type}:{data[key]}"
    return notification_type


def render(notification_type: str, data: dict, language: str | None) -> PushText:
    """The push for one notification in the recipient's language."""
    language = _language(language)
    title, body = TEMPLATES.get(notification_type, {}).get(language) or FALLBACK[language]
    if notification_type == "mention":
        body = MENTION_BODIES.get(str(data.get("where")), {}).get(language, body)
    text = body.format_map(_values(data, language)).strip().removesuffix(":").strip()
    # User-written names and excerpts are interpolated, so the result is normalised as a whole.
    return PushText(
        title=plain_dashes(title),
        body=plain_dashes(_clip(text, _MAX_BODY)),
        url=_url(notification_type, data),
        tag=_tag(notification_type, data),
    )

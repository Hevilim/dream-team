"""Human text the assistant feature itself produces, in en / ru / kk.

Everything else the user reads is either written by the model or rendered by the frontend from
codes. These strings are the exception: the progress hint of the ``tool`` SSE event, the one-line
summary of each proposed action, and the sentence shown when the model produced no answer.
House rule: no em or en dashes in any of them.
"""

from datetime import date

from app.services.messages import excerpt

_LANGUAGES = ("en", "ru", "kk")


def _lang(language: str) -> str:
    return language if language in _LANGUAGES else "en"


TOOL_LABELS: dict[str, dict[str, str]] = {
    "list_tasks": {
        "en": "Looking at tasks…",
        "ru": "Смотрю задачи…",
        "kk": "Тапсырмаларды қарап жатырмын…",
    },
    "get_task": {
        "en": "Opening the task…",
        "ru": "Открываю задачу…",
        "kk": "Тапсырманы ашып жатырмын…",
    },
    "get_dashboard": {
        "en": "Checking project progress…",
        "ru": "Смотрю прогресс проекта…",
        "kk": "Жобаның барысын қарап жатырмын…",
    },
    "list_members": {
        "en": "Looking at the team…",
        "ru": "Смотрю участников…",
        "kk": "Қатысушыларды қарап жатырмын…",
    },
    "search_messages": {
        "en": "Searching the chat…",
        "ru": "Ищу в чате…",
        "kk": "Чаттан іздеп жатырмын…",
    },
    "list_files": {
        "en": "Looking at files…",
        "ru": "Смотрю файлы…",
        "kk": "Файлдарды қарап жатырмын…",
    },
    # The site-wide assistant (``list_tasks``, ``get_task`` and ``get_dashboard`` are shared).
    "list_my_projects": {
        "en": "Looking at your projects…",
        "ru": "Смотрю ваши проекты…",
        "kk": "Жобаларыңызды қарап жатырмын…",
    },
    "get_project": {
        "en": "Opening the project…",
        "ru": "Открываю проект…",
        "kk": "Жобаны ашып жатырмын…",
    },
    "list_my_tasks": {
        "en": "Looking at your tasks…",
        "ru": "Смотрю ваши задачи…",
        "kk": "Тапсырмаларыңызды қарап жатырмын…",
    },
    "search": {
        "en": "Searching…",
        "ru": "Ищу…",
        "kk": "Іздеп жатырмын…",
    },
    "list_invitations": {
        "en": "Checking your invitations…",
        "ru": "Смотрю приглашения…",
        "kk": "Шақыруларды қарап жатырмын…",
    },
}
_PREPARING = {
    "en": "Preparing changes…",
    "ru": "Готовлю изменения…",
    "kk": "Өзгерістерді дайындап жатырмын…",
}
_NO_ANSWER = {
    "en": "I could not finish this answer. Please try again or rephrase the request.",
    "ru": "Не получилось закончить ответ. Попробуйте ещё раз или переформулируйте запрос.",
    "kk": "Жауапты аяқтай алмадым. Қайталап көріңіз немесе сұрауды басқаша жазыңыз.",
}
_PROPOSAL_ONLY = {
    "en": "I have prepared the changes below. Review them and confirm to apply.",
    "ru": "Я подготовил изменения ниже. Проверьте их и подтвердите, чтобы применить.",
    "kk": "Төмендегі өзгерістерді дайындадым. Тексеріп, қолдану үшін растаңыз.",
}


def tool_label(name: str, language: str) -> str:
    """Progress hint for the ``tool`` event (write tools share one label)."""
    return TOOL_LABELS.get(name, _PREPARING)[_lang(language)]


def no_answer(language: str) -> str:
    return _NO_ANSWER[_lang(language)]


def proposal_only(language: str) -> str:
    return _PROPOSAL_ONLY[_lang(language)]


_MONTHS = {
    "en": ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"),
    "ru": (
        "янв.",
        "февр.",
        "марта",
        "апр.",
        "мая",
        "июня",
        "июля",
        "авг.",
        "сент.",
        "окт.",
        "нояб.",
        "дек.",
    ),
    "kk": (
        "қаң.",
        "ақп.",
        "нау.",
        "сәу.",
        "мам.",
        "мау.",
        "шіл.",
        "там.",
        "қыр.",
        "қаз.",
        "қар.",
        "жел.",
    ),
}
_STATUS = {
    "en": {"not_done": "To do", "in_progress": "In progress", "done": "Done"},
    "ru": {"not_done": "Не начата", "in_progress": "В работе", "done": "Готово"},
    "kk": {"not_done": "Басталмаған", "in_progress": "Орындалуда", "done": "Орындалды"},
}
_PRIORITY = {
    "en": {"low": "low", "medium": "medium", "high": "high"},
    "ru": {"low": "низкий", "medium": "средний", "high": "высокий"},
    "kk": {"low": "төмен", "medium": "орташа", "high": "жоғары"},
}
_FIELDS = {
    "en": {
        "title": "title",
        "description": "description",
        "status": "status",
        "priority": "priority",
        "deadline": "deadline",
        "assignee_id": "assignee",
    },
    "ru": {
        "title": "название",
        "description": "описание",
        "status": "статус",
        "priority": "приоритет",
        "deadline": "срок",
        "assignee_id": "исполнитель",
    },
    "kk": {
        "title": "атауы",
        "description": "сипаттамасы",
        "status": "күйі",
        "priority": "басымдығы",
        "deadline": "мерзімі",
        "assignee_id": "орындаушы",
    },
}
_NOBODY = {"en": "nobody", "ru": "без исполнителя", "kk": "орындаушысыз"}
_NO_DEADLINE = {"en": "none", "ru": "без срока", "kk": "мерзімсіз"}
_DESCRIPTION_CHANGED = {
    "en": "new description",
    "ru": "новое описание",
    "kk": "жаңа сипаттама",
}

TITLE_LIMIT = 80


def format_date(day: date, language: str, today: date) -> str:
    """``12 Dec`` (the year is added only when it is not the current one)."""
    text = f"{day.day} {_MONTHS[_lang(language)][day.month - 1]}"
    return text if day.year == today.year else f"{text} {day.year}"


def _quote(text: str, language: str, limit: int = TITLE_LIMIT) -> str:
    short = excerpt(text, limit)
    return f"«{short}»" if _lang(language) in ("ru", "kk") else f"“{short}”"


def create_task_summary(
    language: str,
    today: date,
    *,
    title: str,
    assignee: str | None,
    deadline: date | None,
    priority: str,
) -> str:
    lang = _lang(language)
    name = _quote(title, lang)
    due = format_date(deadline, lang, today) if deadline else None
    level = _PRIORITY[lang][priority]
    if lang == "ru":
        details = [
            f"исполнитель {assignee}" if assignee else None,
            f"срок {due}" if due else None,
            f"приоритет {level}",
        ]
        return f"Создать {name}: " + ", ".join(part for part in details if part)
    if lang == "kk":
        details = [
            f"орындаушы {assignee}" if assignee else None,
            f"мерзімі {due}" if due else None,
            f"басымдығы {level}",
        ]
        return f"{name} тапсырмасын құру: " + ", ".join(part for part in details if part)
    head = f"Create {name}" + (f" for {assignee}" if assignee else "")
    details = [f"due {due}" if due else None, f"{level} priority"]
    return ", ".join([head, *(part for part in details if part)])


def update_task_summary(
    language: str,
    today: date,
    *,
    title: str,
    fields: dict,
    assignee: str | None,
) -> str:
    """``fields`` holds the validated new values (``deadline`` as a date or ``None``)."""
    lang = _lang(language)
    changes = []
    for field, value in fields.items():
        label = _FIELDS[lang][field]
        if field == "description":
            changes.append(_DESCRIPTION_CHANGED[lang])
            continue
        if field == "title":
            shown = _quote(value, lang)
        elif field == "status":
            shown = _STATUS[lang][value]
        elif field == "priority":
            shown = _PRIORITY[lang][value]
        elif field == "deadline":
            shown = format_date(value, lang, today) if value else _NO_DEADLINE[lang]
        else:
            shown = assignee if value else _NOBODY[lang]
        changes.append(f"{label} to {shown}" if lang == "en" else f"{label}: {shown}")
    name = _quote(title, lang)
    listed = ", ".join(changes)
    if lang == "ru":
        return f"Изменить {name}: {listed}"
    if lang == "kk":
        return f"{name} тапсырмасын өзгерту: {listed}"
    return f"Update {name}: {listed}"


def delete_task_summary(language: str, *, title: str) -> str:
    lang = _lang(language)
    name = _quote(title, lang)
    if lang == "ru":
        return f"Удалить задачу {name}"
    if lang == "kk":
        return f"{name} тапсырмасын жою"
    return f"Delete {name}"


def add_subtasks_summary(language: str, *, title: str, titles: list[str]) -> str:
    lang = _lang(language)
    name = _quote(title, lang)
    listed = "; ".join(excerpt(item, 40) for item in titles[:3])
    if len(titles) > 3:
        listed += "…"
    count = len(titles)
    if lang == "ru":
        return f"Добавить подзадачи ({count}) в {name}: {listed}"
    if lang == "kk":
        return f"{name} тапсырмасына {count} ішкі тапсырма қосу: {listed}"
    noun = "subtask" if count == 1 else "subtasks"
    return f"Add {count} {noun} to {name}: {listed}"


def post_chat_message_summary(language: str, *, body: str) -> str:
    lang = _lang(language)
    quoted = _quote(body, lang, 100)
    if lang == "ru":
        return f"Написать в чат проекта: {quoted}"
    if lang == "kk":
        return f"Жоба чатына жазу: {quoted}"
    return f"Post to the project chat: {quoted}"


def create_project_summary(
    language: str, today: date, *, name: str, start: date, deadline: date, template: str | None
) -> str:
    lang = _lang(language)
    quoted = _quote(name, lang)
    period = f"{format_date(start, lang, today)} - {format_date(deadline, lang, today)}"
    if lang == "ru":
        extra = f", шаблон {_quote(template, lang)}" if template else ""
        return f"Создать проект {quoted}: {period}{extra}"
    if lang == "kk":
        extra = f", үлгі {_quote(template, lang)}" if template else ""
        return f"{quoted} жобасын құру: {period}{extra}"
    extra = f", template {_quote(template, lang)}" if template else ""
    return f"Create the project {quoted}: {period}{extra}"


def in_project(summary: str, language: str, project: str) -> str:
    """A task action of the site-wide assistant also names its project."""
    lang = _lang(language)
    quoted = _quote(project, lang, 60)
    if lang == "ru":
        return f"{summary} (проект {quoted})"
    if lang == "kk":
        return f"{summary} ({quoted} жобасы)"
    return f"{summary} (project {quoted})"


def invitation_summary(language: str, *, accept: bool, team: str, inviter: str) -> str:
    lang = _lang(language)
    quoted = _quote(team, lang, 60)
    if lang == "ru":
        verb = "Принять" if accept else "Отклонить"
        return f"{verb} приглашение в команду {quoted} от {inviter}"
    if lang == "kk":
        verb = "қабылдау" if accept else "қабылдамау"
        return f"{inviter} жіберген {quoted} командасына шақыруды {verb}"
    verb = "Accept" if accept else "Decline"
    return f"{verb} the invitation to the team {quoted} from {inviter}"

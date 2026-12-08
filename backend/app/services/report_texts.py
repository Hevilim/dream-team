"""Every string of the PDF project report, in English, Russian and Kazakh.

House style: no em or en dashes anywhere (a test scans this module), "-" for a missing value.
"""

from datetime import date

EMPTY = "-"

_MONTHS_EN = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")

TEXTS: dict[str, dict[str, str]] = {
    "en": {
        "report_title": "Project report",
        "period": "Period",
        "period_value": "{start} - {end}",
        "generated": "Generated on",
        "page": "Page {page}",
        "progress_section": "Progress summary",
        "total_tasks": "Total tasks",
        "done": "Done",
        "in_progress": "In progress",
        "not_done": "Not done",
        "overdue": "Overdue",
        "progress_percent": "Completed",
        "days_left": "Days until the deadline",
        "days_late": "Days past the deadline",
        "expected_percent": "Share of the timeline elapsed",
        "team_section": "Team",
        "member": "Member",
        "role": "Role",
        "role_manager": "Manager",
        "role_member": "Member",
        "tasks": "Tasks",
        "unassigned": "Unassigned",
        "tasks_section": "Tasks",
        "task": "Task",
        "assignee": "Assignee",
        "priority": "Priority",
        "deadline": "Deadline",
        "priority_low": "Low",
        "priority_medium": "Medium",
        "priority_high": "High",
        "no_tasks": "There are no tasks yet.",
        "more_tasks": "Tasks not listed: {count}",
        "contribution_section": "Contribution",
        "done_of_assigned": "Done / assigned",
        "on_time": "On time",
        "hours": "Hours",
        "comments": "Comments",
        "messages": "Messages",
        "files": "Files",
        "share": "Share",
        "fairness": "Balance of work: {verdict} (Gini coefficient {gini})",
        "verdict_balanced": "balanced",
        "verdict_uneven": "uneven",
        "verdict_very_uneven": "very uneven",
        "contribution_note": "Share is the member's part of the completed work, weighted by "
        "the estimate in hours or, when a task has no estimate, by its priority.",
    },
    "ru": {
        "report_title": "Отчёт по проекту",
        "period": "Сроки",
        "period_value": "{start} - {end}",
        "generated": "Дата формирования",
        "page": "Страница {page}",
        "progress_section": "Ход выполнения",
        "total_tasks": "Всего задач",
        "done": "Выполнено",
        "in_progress": "В работе",
        "not_done": "Не выполнено",
        "overdue": "Просрочено",
        "progress_percent": "Завершено",
        "days_left": "Дней до дедлайна",
        "days_late": "Дней после дедлайна",
        "expected_percent": "Прошло времени проекта",
        "team_section": "Команда",
        "member": "Участник",
        "role": "Роль",
        "role_manager": "Менеджер",
        "role_member": "Участник",
        "tasks": "Задачи",
        "unassigned": "Без исполнителя",
        "tasks_section": "Задачи",
        "task": "Задача",
        "assignee": "Исполнитель",
        "priority": "Приоритет",
        "deadline": "Срок",
        "priority_low": "Низкий",
        "priority_medium": "Средний",
        "priority_high": "Высокий",
        "no_tasks": "Задач пока нет.",
        "more_tasks": "Не показано задач: {count}",
        "contribution_section": "Вклад участников",
        "done_of_assigned": "Выполнено / назначено",
        "on_time": "В срок",
        "hours": "Часы",
        "comments": "Комментарии",
        "messages": "Сообщения",
        "files": "Файлы",
        "share": "Доля",
        "fairness": "Распределение работы: {verdict} (коэффициент Джини {gini})",
        "verdict_balanced": "равномерное",
        "verdict_uneven": "неравномерное",
        "verdict_very_uneven": "очень неравномерное",
        "contribution_note": "Доля показывает, какую часть выполненной работы сделал участник. "
        "Учитывается оценка задачи в часах, а если её нет, то приоритет задачи.",
    },
    "kk": {
        "report_title": "Жоба бойынша есеп",
        "period": "Мерзімі",
        "period_value": "{start} - {end}",
        "generated": "Есеп жасалған күн",
        "page": "{page}-бет",
        "progress_section": "Орындалу барысы",
        "total_tasks": "Барлық тапсырма",
        "done": "Орындалды",
        "in_progress": "Орындалуда",
        "not_done": "Орындалмаған",
        "overdue": "Мерзімі өткен",
        "progress_percent": "Аяқталғаны",
        "days_left": "Мерзімге дейін қалған күн",
        "days_late": "Мерзімнен өткен күн",
        "expected_percent": "Жоба уақытының өткен бөлігі",
        "team_section": "Команда",
        "member": "Қатысушы",
        "role": "Рөлі",
        "role_manager": "Менеджер",
        "role_member": "Қатысушы",
        "tasks": "Тапсырмалар",
        "unassigned": "Орындаушысы жоқ",
        "tasks_section": "Тапсырмалар",
        "task": "Тапсырма",
        "assignee": "Орындаушы",
        "priority": "Басымдық",
        "deadline": "Мерзімі",
        "priority_low": "Төмен",
        "priority_medium": "Орташа",
        "priority_high": "Жоғары",
        "no_tasks": "Әзірге тапсырма жоқ.",
        "more_tasks": "Көрсетілмеген тапсырмалар саны: {count}",
        "contribution_section": "Қатысушылардың үлесі",
        "done_of_assigned": "Орындалды / тағайындалды",
        "on_time": "Уақытында",
        "hours": "Сағат",
        "comments": "Пікірлер",
        "messages": "Хабарламалар",
        "files": "Файлдар",
        "share": "Үлесі",
        "fairness": "Жұмыстың бөлінуі: {verdict} (Джини коэффициенті {gini})",
        "verdict_balanced": "біркелкі",
        "verdict_uneven": "біркелкі емес",
        "verdict_very_uneven": "өте біркелкі емес",
        "contribution_note": "Үлес қатысушының орындалған жұмыстың қандай бөлігін атқарғанын "
        "көрсетеді. Тапсырманың сағатпен берілген бағасы, ал ол болмаса, басымдығы ескеріледі.",
    },
}

LANGUAGES = tuple(TEXTS)


def texts_for(language: str) -> dict[str, str]:
    return TEXTS.get(language, TEXTS["en"])


def format_date(day: date | None, language: str) -> str:
    """``09 Dec 2026`` in English, ``09.12.2026`` in Russian and Kazakh."""
    if day is None:
        return EMPTY
    if language in ("ru", "kk"):
        return f"{day:%d.%m.%Y}"
    return f"{day.day:02d} {_MONTHS_EN[day.month - 1]} {day.year}"

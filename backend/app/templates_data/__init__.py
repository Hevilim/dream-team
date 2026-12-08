"""Built-in project templates (contract v2, D4), in English, Russian and Kazakh.

One module per template. The *structure* (labels and their colours, the order of the tasks,
priorities, where each task sits on the project timeline, estimates) is defined once; the *texts*
are looked up per language, so a project created from a template looks the same in every language
and a new language only needs a new ``Texts`` entry per template.

House style for the texts: no em dashes and no en dashes (see ``app/core/text.py``).
"""

from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class LabelDef:
    key: str
    color: str  # '#rrggbb'


@dataclass(frozen=True, slots=True)
class TaskDef:
    key: str
    priority: str  # low | medium | high
    at: float  # position of the deadline on the project timeline: 0 = start date, 1 = deadline
    estimate_hours: float
    labels: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class TaskText:
    title: str
    description: str
    subtasks: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class Texts:
    name: str
    description: str
    labels: dict[str, str]
    tasks: dict[str, TaskText]
    note_title: str
    note: str  # Markdown


@dataclass(frozen=True, slots=True)
class Template:
    key: str
    icon: str  # lucide icon name
    duration_days: int  # typical length of such a project, suggested to the creator
    labels: tuple[LabelDef, ...]
    tasks: tuple[TaskDef, ...]
    texts: dict[str, Texts]  # language code -> texts


from app.templates_data import (  # noqa: E402 - the modules need the classes above
    coursework,
    event_organisation,
    group_presentation,
    hackathon,
    lab_report,
    research_paper,
    software_project,
)

TEMPLATES: dict[str, Template] = {
    module.TEMPLATE.key: module.TEMPLATE
    for module in (
        coursework,
        research_paper,
        group_presentation,
        hackathon,
        lab_report,
        software_project,
        event_organisation,
    )
}

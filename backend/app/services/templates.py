"""Built-in project templates: the localized catalogue and filling a new project from one."""

import uuid
from datetime import timedelta

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import invalid_field
from app.models import Label, Project, Subtask, Task, TaskLabel, User
from app.models.enums import Language, MemberRole, TaskStatus
from app.schemas.collab import NoteIn, TemplateOut
from app.services import notes, tasks
from app.services.access import ProjectAccess
from app.templates_data import TEMPLATES, Template, Texts


def texts_for(template: Template, language: str) -> Texts:
    return template.texts.get(language) or template.texts[Language.EN.value]


def list_templates(language: str) -> list[TemplateOut]:
    """The catalogue in the given language, in its fixed order."""
    result = []
    for template in TEMPLATES.values():
        texts = texts_for(template, language)
        result.append(
            TemplateOut(
                id=template.key,
                key=template.key,
                name=texts.name,
                description=texts.description,
                icon=template.icon,
                tasks_count=len(template.tasks),
                duration_days=template.duration_days,
            )
        )
    return result


def get_template(key: str) -> Template:
    """A template by key, or 422 ``invalid_value`` on ``template_key``."""
    template = TEMPLATES.get(key)
    if template is None:
        raise invalid_field("template_key", "invalid_value", "Unknown project template")
    return template


async def apply_template(
    db: AsyncSession, project: Project, creator: User, template: Template
) -> list[Task]:
    """Fill a freshly created project with the template's labels, tasks, subtasks and note.

    Runs inside the transaction that creates the project. Deliberately quiet: no notifications,
    no feed entries and no audit records per task (the caller logs one ``project.created``).
    The texts are written in the creator's language.
    """
    texts = texts_for(template, creator.language)
    span = (project.deadline - project.start_date).days

    labels = {
        definition.key: Label(
            id=uuid.uuid4(),
            project_id=project.id,
            name=texts.labels[definition.key],
            color=definition.color,
        )
        for definition in template.labels
    }
    created = []
    for position, definition in enumerate(template.tasks):
        text = texts.tasks[definition.key]
        created.append(
            Task(
                id=uuid.uuid4(),
                project_id=project.id,
                title=text.title,
                description=text.description,
                status=TaskStatus.NOT_DONE.value,
                priority=definition.priority,
                # Proportional to the project's own dates, so never outside them.
                deadline=project.start_date + timedelta(days=round(span * definition.at)),
                estimate_hours=definition.estimate_hours,
                created_by_id=creator.id,
                position=position,
            )
        )
    db.add_all([*labels.values(), *created])
    await db.flush()

    for task, definition in zip(created, template.tasks, strict=True):
        db.add_all(TaskLabel(task_id=task.id, label_id=labels[key].id) for key in definition.labels)
        db.add_all(
            Subtask(id=uuid.uuid4(), task_id=task.id, title=title, position=index)
            for index, title in enumerate(texts.tasks[definition.key].subtasks)
        )
        tasks.record_event(db, task.id, creator, "created")
    await db.flush()

    await notes.create_note(
        db,
        ProjectAccess(project, creator, MemberRole.MANAGER),
        NoteIn(title=texts.note_title, content=texts.note),
        announce=False,
    )
    project.template_key = template.key
    await db.flush()
    return created

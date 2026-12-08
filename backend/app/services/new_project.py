"""Creating a project, shared by `POST /projects` and the assistant's `create_project` action."""

import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Project, ProjectMember, User
from app.models.enums import MemberRole
from app.models.project import DEFAULT_COLOR
from app.schemas.projects import ProjectIn
from app.services import activity, feed, messages, templates


async def create_project(db: AsyncSession, user: User, payload: ProjectIn) -> Project:
    """Create the project with ``user`` as owner and first manager (not committed).

    With ``template_key`` the template's labels, tasks and starter note join the same
    transaction. An unknown template key raises 422 ``fields.template_key``.
    """
    template = templates.get_template(payload.template_key) if payload.template_key else None
    project = Project(
        id=uuid.uuid4(),
        name=payload.name,
        description=payload.description,
        start_date=payload.start_date,
        deadline=payload.deadline,
        color=payload.color or DEFAULT_COLOR,
        owner_id=user.id,
    )
    db.add(project)
    await db.flush()
    # Project and its first membership are written in one transaction (NFR-24).
    db.add(ProjectMember(project_id=project.id, user_id=user.id, role=MemberRole.MANAGER.value))
    await db.flush()
    description = f"Project '{project.name}' created"
    feed_data = {"project_name": project.name}
    if template is not None:
        # Labels, tasks and the starter note join the same transaction, without per-task noise.
        created = await templates.apply_template(db, project, user, template)
        description += f" from template '{template.key}' ({len(created)} tasks)"
        feed_data["template_key"] = template.key
    await db.refresh(project)
    activity.log(
        db,
        "project.created",
        description,
        user=user,
        entity_type="project",
        entity_id=project.id,
    )
    feed.add(db, project.id, user, "project_created", feed_data)
    await messages.post_system_message(
        db, project.id, "project_created", user=feed.public_user(user)
    )
    return project

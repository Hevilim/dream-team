"""Favourite projects (v2, E5)."""

from fastapi import APIRouter
from sqlalchemy import delete
from sqlalchemy.dialects.postgresql import insert

from app.api.deps import DB, ProjectView
from app.api.responses import PROTECTED
from app.models import ProjectStar
from app.schemas.projects import ProjectOut
from app.services import projects
from app.services.outbox import commit

router = APIRouter(prefix="/projects", tags=["Projects"])


@router.post(
    "/{project_id}/star",
    response_model=ProjectOut,
    summary="Mark a project as a favourite",
    description="Idempotent. Favourites are personal and come first in `GET /projects`.",
    responses=PROTECTED,
)
async def star_project(project_access: ProjectView, db: DB) -> ProjectOut:
    project, user = project_access.project, project_access.user
    await db.execute(
        insert(ProjectStar).values(project_id=project.id, user_id=user.id).on_conflict_do_nothing()
    )
    await commit(db)
    return await projects.to_project_out(db, user, project)


@router.delete(
    "/{project_id}/star",
    response_model=ProjectOut,
    summary="Remove a project from my favourites",
    description="Idempotent.",
    responses=PROTECTED,
)
async def unstar_project(project_access: ProjectView, db: DB) -> ProjectOut:
    project, user = project_access.project, project_access.user
    await db.execute(
        delete(ProjectStar).where(
            ProjectStar.project_id == project.id, ProjectStar.user_id == user.id
        )
    )
    await commit(db)
    return await projects.to_project_out(db, user, project)

"""Built-in project templates (v2, D4)."""

from fastapi import APIRouter

from app.api.deps import CurrentUser
from app.api.responses import AUTHENTICATED
from app.schemas.collab import TemplateOut
from app.services import templates

router = APIRouter(tags=["Templates"])


@router.get(
    "/templates",
    response_model=list[TemplateOut],
    summary="List the built-in project templates in my language",
    description="Pass a template's `key` as `template_key` to `POST /projects` to start the "
    "project with its labels, tasks and a starter note.",
    responses=AUTHENTICATED,
)
async def list_templates(user: CurrentUser) -> list[TemplateOut]:
    return templates.list_templates(user.language)

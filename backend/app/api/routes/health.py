"""Liveness probe and public media."""

from datetime import datetime

from fastapi import APIRouter
from fastapi.responses import FileResponse
from pydantic import BaseModel
from sqlalchemy import text

from app.api.deps import DB
from app.core.config import APP_VERSION
from app.core.errors import not_found
from app.models.base import utcnow
from app.services import storage

router = APIRouter()


class Health(BaseModel):
    status: str
    version: str
    time: datetime


@router.get(
    "/health", response_model=Health, tags=["Health"], summary="Liveness and database check"
)
async def health(db: DB) -> Health:
    await db.execute(text("SELECT 1"))
    return Health(status="ok", version=APP_VERSION, time=utcnow())


@router.get(
    "/media/avatars/{name}",
    tags=["Users"],
    summary="Public avatar image",
    description="Avatars are public but live under unguessable random names.",
    response_class=FileResponse,
    responses={404: {"description": "No such avatar"}},
)
async def get_avatar(name: str) -> FileResponse:
    if not storage.AVATAR_NAME_RE.match(name):
        raise not_found()
    path = storage.avatar_path(name)
    if not path.is_file():
        raise not_found()
    return FileResponse(
        path,
        media_type="image/webp",
        headers={"Cache-Control": "public, max-age=31536000, immutable"},
    )

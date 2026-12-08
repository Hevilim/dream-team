"""Project files: upload, list, download, delete."""

from fastapi import APIRouter, Request, Response, status
from fastapi.responses import FileResponse
from sqlalchemy import select

from app.api.deps import DB, FileView, ProjectView
from app.api.responses import PROTECTED
from app.core.config import settings
from app.core.errors import forbidden, not_found
from app.core.uploads import MULTIPART_FILE_BODY, read_upload
from app.models import ProjectFile
from app.realtime import events
from app.schemas.content import FileOut
from app.services import activity, feed, storage, task_attachments
from app.services.outbox import commit, get_outbox

router = APIRouter(tags=["Files"])


@router.get(
    "/projects/{project_id}/files",
    response_model=list[FileOut],
    summary="List project files, newest first",
    responses=PROTECTED,
)
async def list_files(project_access: ProjectView, db: DB) -> list[ProjectFile]:
    found = await db.scalars(
        select(ProjectFile)
        .where(ProjectFile.project_id == project_access.project.id)
        .order_by(ProjectFile.created_at.desc())
    )
    return list(found)


@router.post(
    "/projects/{project_id}/files",
    response_model=FileOut,
    status_code=status.HTTP_201_CREATED,
    summary="Upload a file to a project",
    description="Up to 25 MB; the extension must be on the allow-list. The size limit is "
    "enforced while the body is being received.",
    responses={
        **PROTECTED,
        413: {"description": "`file_too_large`"},
        415: {"description": "`file_type_not_allowed`"},
    },
    openapi_extra=MULTIPART_FILE_BODY,
)
async def upload_file(request: Request, project_access: ProjectView, db: DB) -> ProjectFile:
    project, user = project_access.project, project_access.user
    upload = await read_upload(request, max_bytes=settings.max_file_bytes)
    filename = storage.clean_filename(upload.filename or "file")
    storage.check_extension(filename)
    storage_name = await storage.save_project_file(upload)

    file = ProjectFile(
        project_id=project.id,
        filename=filename,
        storage_name=storage_name,
        size=upload.size or 0,
        content_type=storage.content_type_for(filename),
        uploader_id=user.id,
    )
    db.add(file)
    try:
        await db.flush()
        await db.refresh(file)
        activity.log(
            db,
            "file.uploaded",
            f"File '{filename}' uploaded to project '{project.name}'",
            user=user,
            entity_type="file",
            entity_id=file.id,
        )
        feed.add(db, project.id, user, "file_uploaded", {"file_id": file.id, "filename": filename})
        await events.emit_to_project(
            db, project.id, "file.created", {"file": FileOut.model_validate(file)}
        )
        await commit(db)
    except Exception:
        storage.file_path(storage_name).unlink(missing_ok=True)  # no orphan on a failed insert
        raise
    return file


@router.get(
    "/files/{file_id}/download",
    summary="Download a file",
    description="Always served as an attachment (`Content-Disposition: attachment`, `nosniff`), "
    "never rendered inline.",
    response_class=FileResponse,
    responses=PROTECTED,
)
async def download_file(found: FileView) -> FileResponse:
    file, _ = found
    path = storage.file_path(file.storage_name)
    if not path.is_file():
        raise not_found("The file is no longer available")
    return FileResponse(
        path,
        media_type=file.content_type,
        filename=file.filename,
        content_disposition_type="attachment",
        headers={"X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store"},
    )


@router.delete(
    "/files/{file_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a file (uploader or project manager)",
    responses=PROTECTED,
)
async def delete_file(found: FileView, db: DB) -> Response:
    file, project_access = found
    user = project_access.user
    if file.uploader_id != user.id and not project_access.is_manager:
        await activity.deny(
            user,
            f"Tried to delete file '{file.filename}' uploaded by someone else",
            "file",
            file.id,
        )
        raise forbidden("Only the uploader or a project manager can delete this file")
    get_outbox(db).files_to_delete.append(storage.file_path(file.storage_name))
    await db.delete(file)
    activity.log(
        db,
        "file.deleted",
        f"File '{file.filename}' deleted",
        user=user,
        entity_type="file",
        entity_id=file.id,
    )
    await events.emit_to_project(db, file.project_id, "file.deleted", {"file_id": file.id})
    await task_attachments.on_file_deleted(db, project_access, file)  # history of its task
    await commit(db)
    return Response(status_code=status.HTTP_204_NO_CONTENT)

"""Files attached to a task. They are ordinary project files with ``task_id`` set."""

import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.datastructures import UploadFile

from app.models import ProjectFile, Task
from app.realtime import events
from app.schemas.content import FileOut
from app.services import activity, feed, storage, tasks
from app.services.access import ProjectAccess


async def list_attachments(db: AsyncSession, task_id: uuid.UUID) -> list[ProjectFile]:
    found = await db.scalars(
        select(ProjectFile)
        .where(ProjectFile.task_id == task_id)
        .order_by(ProjectFile.created_at, ProjectFile.id)
    )
    return list(found)


async def add_attachment(
    db: AsyncSession, project_access: ProjectAccess, task: Task, upload: UploadFile
) -> ProjectFile:
    """Store an upload as a project file attached to ``task`` (same rules as project files).

    The bytes are already on disk when this returns: the caller commits and removes
    ``storage.file_path(file.storage_name)`` if the commit fails.
    """
    project, user = project_access.project, project_access.user
    filename = storage.clean_filename(upload.filename or "file")
    storage.check_extension(filename)
    storage_name = await storage.save_project_file(upload)
    try:
        file = ProjectFile(
            project_id=project.id,
            task_id=task.id,
            filename=filename,
            storage_name=storage_name,
            size=upload.size or 0,
            content_type=storage.content_type_for(filename),
            uploader_id=user.id,
        )
        db.add(file)
        await db.flush()
        await db.refresh(file)
        activity.log(
            db,
            "file.uploaded",
            f"File '{filename}' attached to task '{task.title}' in project '{project.name}'",
            user=user,
            entity_type="file",
            entity_id=file.id,
        )
        feed.add(db, project.id, user, "file_uploaded", {"file_id": file.id, "filename": filename})
        tasks.record_event(db, task.id, user, "attachment_added", {"filename": filename})
        await events.emit_to_project(
            db, project.id, "file.created", {"file": FileOut.model_validate(file)}
        )
        await tasks.emit_task_updated(db, task)
    except Exception:
        storage.file_path(storage_name).unlink(missing_ok=True)  # no orphan on a failed insert
        raise
    return file


async def on_file_deleted(
    db: AsyncSession, project_access: ProjectAccess, file: ProjectFile
) -> None:
    """Called by ``DELETE /files/{id}`` after the row was deleted: history + ``task.updated``."""
    task = await db.get(Task, file.task_id) if file.task_id else None
    if task is None:
        return
    tasks.record_event(
        db, task.id, project_access.user, "attachment_removed", {"filename": file.filename}
    )
    await tasks.emit_task_updated(db, task)

"""Project notes (wiki) (v2, D1)."""

from fastapi import APIRouter, Response, status

from app.ai import collab_ai, usage
from app.api.deps import DB, NoteView, ProjectView
from app.api.responses import AI_ERRORS, CONFLICT, PROTECTED
from app.models import Note
from app.schemas.collab import NoteAiSummary, NoteIn, NoteOut, NoteSummaryOut, NoteUpdateIn
from app.services import notes
from app.services.outbox import commit

router = APIRouter(tags=["Notes"])


@router.get(
    "/projects/{project_id}/notes",
    response_model=list[NoteSummaryOut],
    summary="List project notes: pinned first, then most recently edited",
    description="Each item carries a plain-text `excerpt` (about 160 characters) instead of the "
    "content.",
    responses=PROTECTED,
)
async def list_notes(project_access: ProjectView, db: DB) -> list[NoteSummaryOut]:
    return [
        notes.to_summary(note) for note in await notes.list_notes(db, project_access.project.id)
    ]


@router.post(
    "/projects/{project_id}/notes",
    response_model=NoteOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create a note",
    responses=PROTECTED,
)
async def create_note(payload: NoteIn, project_access: ProjectView, db: DB) -> Note:
    note = await notes.create_note(db, project_access, payload)
    await commit(db)
    return note


@router.get("/notes/{note_id}", response_model=NoteOut, summary="Get a note", responses=PROTECTED)
async def get_note(found: NoteView) -> Note:
    return found[0]


@router.patch(
    "/notes/{note_id}",
    response_model=NoteOut,
    summary="Edit, rename or pin a note",
    description="Any project member may edit and pin. Send `base_updated_at` (the `updated_at` "
    "of the version being edited) to get 409 `edit_conflict` when somebody else saved in the "
    "meantime. Pinning does not change `updated_at` or `updated_by`.",
    responses={**PROTECTED, **CONFLICT},
)
async def update_note(payload: NoteUpdateIn, found: NoteView, db: DB) -> Note:
    note, project_access = found
    note = await notes.update_note(db, project_access, note, payload)
    await commit(db)
    return note


@router.delete(
    "/notes/{note_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a note (author or manager)",
    responses=PROTECTED,
)
async def delete_note(found: NoteView, db: DB) -> Response:
    note, project_access = found
    await notes.delete_note(db, project_access, note)
    await commit(db)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/notes/{note_id}/ai/summarize",
    response_model=NoteAiSummary,
    summary="AI: summarise a note and extract its action items",
    description="An empty note returns empty values without calling the model.",
    responses={**PROTECTED, **AI_ERRORS},
)
async def summarize_note(found: NoteView, db: DB) -> NoteAiSummary:
    note, project_access = found
    await usage.ensure_available(db, project_access.user)
    return await collab_ai.summarize_note(project_access, note)

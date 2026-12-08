"""Contribution analytics and supervisor share links (v2, D6)."""

from fastapi import APIRouter, Response, status

from app.ai import contribution_ai, usage
from app.api.deps import DB, ProjectManage, ProjectView, ensure_manager
from app.api.responses import AI_ERRORS, PROTECTED
from app.schemas.contribution import (
    ContributionOut,
    ContributionReportOut,
    ShareLinkIn,
    ShareLinkOut,
)
from app.services import contribution, share
from app.services.outbox import commit

router = APIRouter(tags=["Contribution"])


@router.get(
    "/projects/{project_id}/contribution",
    response_model=ContributionOut,
    summary="Contribution analytics of the project's members",
    description="Per member: assigned, done and overdue tasks, on-time rate, completed estimate "
    "hours, comments, chat messages, files and the weighted share of the completed work "
    "(weight of a done task: its `estimate_hours` when set and above zero, otherwise priority "
    "low 1, medium 2, high 3). `timeline` covers the last 8 ISO weeks, `fairness.gini` is the "
    "Gini coefficient of the shares: below 0.2 `balanced`, below 0.4 `uneven`, otherwise "
    "`very_uneven`.",
    responses=PROTECTED,
)
async def get_contribution(project_access: ProjectView, db: DB) -> ContributionOut:
    return await contribution.build_contribution(db, project_access.project)


@router.post(
    "/projects/{project_id}/ai/contribution-report",
    response_model=ContributionReportOut,
    summary="AI reading of the contribution numbers (manager)",
    description="Constructive summary, one note per member and suggestions, based only on the "
    "contribution numbers. Nothing is stored.",
    responses={**PROTECTED, **AI_ERRORS},
)
async def create_contribution_report(
    project_access: ProjectManage, db: DB
) -> ContributionReportOut:
    await usage.ensure_available(db, project_access.user)
    return await contribution_ai.generate_contribution_report(db, project_access)


@router.get(
    "/projects/{project_id}/share",
    response_model=ShareLinkOut | None,
    summary="The project's share link, or null (manager)",
    description="Manager only: the token is the capability that opens the public page.",
    responses=PROTECTED,
)
async def get_share_link(project_access: ProjectView, db: DB) -> ShareLinkOut | None:
    await ensure_manager(project_access, "view the share link")
    link = await share.get_link(db, project_access.project.id)
    return share.to_out(link) if link else None


@router.post(
    "/projects/{project_id}/share",
    response_model=ShareLinkOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create or replace the project's share link (manager)",
    description="A project has one link. Creating it again issues a new token, so the previous "
    "URL stops working and `views` starts from 0. Without `expires_in_days` the link does not "
    "expire.",
    responses=PROTECTED,
)
async def create_share_link(
    payload: ShareLinkIn, project_access: ProjectView, db: DB
) -> ShareLinkOut:
    await ensure_manager(project_access, "create a share link")
    link = await share.create_link(
        db, project_access, payload.include_contribution, payload.expires_in_days
    )
    out = share.to_out(link)
    await commit(db)
    return out


@router.delete(
    "/projects/{project_id}/share",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Revoke the project's share link (manager)",
    description="The public URL answers 404 from now on. Revoking when there is no link is "
    "not an error.",
    responses=PROTECTED,
)
async def revoke_share_link(project_access: ProjectView, db: DB) -> Response:
    await ensure_manager(project_access, "revoke the share link")
    await share.revoke_link(db, project_access)
    await commit(db)
    return Response(status_code=status.HTTP_204_NO_CONTENT)

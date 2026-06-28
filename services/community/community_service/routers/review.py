from __future__ import annotations

import datetime
import uuid
from typing import Literal

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from packages.contracts import ErrorCode

from ..celery_tasks import upload_to_lightrag
from ..dependencies import get_db_session, get_settings
from ..errors import ContractHTTPError
from ..models import KnowledgeConceptModel, ReputationEventModel, ResourceModel, StudentModel
from ..security import require_role

router = APIRouter(prefix="/api/v1", tags=["review"])


class ReviewResourceRequest(BaseModel):
    reviewer_id: uuid.UUID | None = None  # from YAML contract; actual identity taken from JWT
    action: Literal["approve", "reject", "edit"]
    trust_level_override: int | None = None
    feedback: str | None = None


@router.patch("/resources/{resource_id}/review")
async def review_resource(
    resource_id: uuid.UUID,
    body: ReviewResourceRequest,
    db: AsyncSession = Depends(get_db_session),
    principal=Depends(require_role("teacher", "admin")),
    settings=Depends(get_settings),
):
    row = (
        await db.execute(
            select(ResourceModel).where(ResourceModel.id == resource_id).with_for_update()
        )
    ).scalar_one_or_none()
    if row is None:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, "Resource not found")

    if body.action == "approve" and row.status == "rejected":
        raise ContractHTTPError(ErrorCode.CONFLICT, "Cannot approve rejected resource; contributor must re-upload")
    if body.action == "approve" and row.status == "approved":
        raise ContractHTTPError(ErrorCode.CONFLICT, "Resource is already approved")
    if body.action == "reject" and row.status == "rejected":
        raise ContractHTTPError(ErrorCode.CONFLICT, "Resource is already rejected")

    now = datetime.datetime.now(datetime.timezone.utc)
    reputation_delta = 0.0

    if body.action == "approve":
        row.status = "approved"
        row.source_type = "student_approved"
        row.trust_level = body.trust_level_override or 2
        reputation_delta = 5.0
        upload_to_lightrag.delay(
            content_url=row.content_url,
            trust_level=row.trust_level,
            related_kcs=row.related_kcs or [],
            resource_id=str(row.id),
            lightrag_endpoint=settings.LIGHTRAG_ENDPOINT,
            internal_api_key=settings.INTERNAL_API_KEY,
        )
    elif body.action == "reject":
        previous_status = row.status
        row.status = "rejected"
        reputation_delta = -6.0 if previous_status == "approved" else -1.0

    row.reviewed_by = uuid.UUID(principal.student_id)
    row.reviewed_at = now
    if body.feedback:
        row.review_feedback = body.feedback

    if reputation_delta != 0.0:
        db.add(
            ReputationEventModel(
                id=uuid.uuid4(),
                student_id=row.contributor_id,
                event_type="resource_approved" if body.action == "approve" else "resource_rejected",
                delta=reputation_delta,
                resource_id=row.id,
            )
        )
        contributor = (
            await db.execute(
                select(StudentModel)
                .where(StudentModel.id == row.contributor_id)
                .with_for_update()
            )
        ).scalar_one_or_none()
        if contributor:
            contributor.reputation_score = max(
                0.0, min(500.0, float(contributor.reputation_score or 0) + reputation_delta)
            )

    await db.flush()
    return {
        "resource_id": str(row.id),
        "status": row.status,
        "trust_level": row.trust_level,
        "contributor_reputation_delta": reputation_delta,
    }


@router.get("/resources/review-queue")
async def review_queue(
    course_id: uuid.UUID = Query(...),
    status: str = Query("pending"),
    db: AsyncSession = Depends(get_db_session),
    principal=Depends(require_role("teacher", "admin")),
):
    kc_ids = set(
        str(r)
        for r in (
            await db.execute(
                select(KnowledgeConceptModel.id).where(
                    KnowledgeConceptModel.course_id == course_id
                )
            )
        ).scalars()
    )

    rows = (
        await db.execute(
            select(ResourceModel, StudentModel)
            .join(StudentModel, ResourceModel.contributor_id == StudentModel.id)
            .where(ResourceModel.status == status)
        )
    ).all()

    resources = [
        {
            "resource_id": str(r.id),
            "title": r.title,
            "type": r.type,
            "contributor_id": str(r.contributor_id),
            "contributor_reputation": float(s.reputation_score or 0),
            "auto_quality_score": None,
        }
        for r, s in rows
        if not kc_ids or any(str(kc) in kc_ids for kc in (r.related_kcs or []))
    ]
    return {"resources": resources}

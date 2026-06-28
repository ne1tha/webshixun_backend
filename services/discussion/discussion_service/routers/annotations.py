from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import and_, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from packages.contracts import ErrorCode

from ..dependencies import get_current_principal, get_db_session
from ..errors import ContractHTTPError
from ..models import AnnotationModel
from ..security import require_role, verify_internal_key

router = APIRouter(prefix="/api/v1", tags=["annotations"])


class CreateAnnotationRequest(BaseModel):
    course_id: uuid.UUID | None = None
    anchor_type: str
    anchor_id: uuid.UUID
    position_json: dict = {}
    body_md: str | None = None
    is_private: bool = False


@router.post("/annotations", status_code=201)
async def create_annotation(
    body: CreateAnnotationRequest,
    db: AsyncSession = Depends(get_db_session),
    principal=Depends(require_role("student", "teacher", "admin")),
):
    ann = AnnotationModel(
        id=uuid.uuid4(),
        author_id=uuid.UUID(principal.student_id),
        course_id=body.course_id if body.course_id else None,
        anchor_type=body.anchor_type,
        anchor_id=body.anchor_id,
        position_json=body.position_json,
        body_md=body.body_md,
        is_private=body.is_private,
    )
    db.add(ann)
    await db.flush()
    return {"annotation_id": str(ann.id)}


@router.get("/annotations")
async def list_annotations(
    anchor_type: str = Query(...),
    anchor_id: uuid.UUID = Query(...),
    include_private: bool = Query(False),
    db: AsyncSession = Depends(get_db_session),
    principal=Depends(get_current_principal),
):
    base = [
        AnnotationModel.anchor_type == anchor_type,
        AnnotationModel.anchor_id == anchor_id,
    ]
    if include_private:
        caller_id = uuid.UUID(principal.student_id)
        visibility = or_(
            AnnotationModel.is_private == False,  # noqa: E712
            and_(AnnotationModel.is_private == True, AnnotationModel.author_id == caller_id),  # noqa: E712
        )
    else:
        visibility = AnnotationModel.is_private == False  # noqa: E712
    rows = (
        await db.execute(select(AnnotationModel).where(and_(*base, visibility)))
    ).scalars().all()
    return {
        "items": [
            {
                "annotation_id": str(r.id),
                "anchor_type": r.anchor_type,
                "anchor_id": str(r.anchor_id),
                "position_json": r.position_json,
                "body_md": r.body_md,
                "body_html": r.body_html,
                "author_id": str(r.author_id),
                "vote_count": r.vote_count,
                "is_stale": r.is_stale,
                "created_at": r.created_at.isoformat() if r.created_at else None,
            }
            for r in rows
        ]
    }


class MarkStaleRequest(BaseModel):
    is_stale: bool = True


@router.patch("/annotations/{annotation_id}/stale")
async def mark_stale(
    annotation_id: uuid.UUID,
    body: MarkStaleRequest,
    db: AsyncSession = Depends(get_db_session),
    _: None = Depends(verify_internal_key),
):
    ann = (
        await db.execute(
            select(AnnotationModel)
            .where(AnnotationModel.id == annotation_id)
            .with_for_update()
        )
    ).scalar_one_or_none()
    if not ann:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, "Annotation not found")
    ann.is_stale = body.is_stale
    await db.flush()
    return {"annotation_id": str(annotation_id), "is_stale": ann.is_stale}

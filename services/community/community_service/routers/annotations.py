from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import and_, select
from sqlalchemy.ext.asyncio import AsyncSession

from packages.contracts import ErrorCode

from ..dependencies import get_db_session, get_current_principal
from ..errors import ContractHTTPError
from ..models import AnnotationModel
from ..security import require_role, verify_internal_key

router = APIRouter(prefix="/api/v1", tags=["annotations"])


class CreateAnnotationRequest(BaseModel):
    anchor_type: str
    anchor_id: uuid.UUID
    position_json: dict
    body_md: str
    is_private: bool = False


class MarkStaleRequest(BaseModel):
    is_stale: bool


VALID_ANCHOR_TYPES = {"resource", "submission", "thread", "post", "kc"}


@router.post("/annotations", status_code=201)
async def create_annotation(
    body: CreateAnnotationRequest,
    db: AsyncSession = Depends(get_db_session),
    principal=Depends(require_role("student", "teacher", "admin")),
):
    if body.anchor_type not in VALID_ANCHOR_TYPES:
        raise ContractHTTPError(ErrorCode.VALIDATION_ERROR, f"Invalid anchor_type: {body.anchor_type}")
    annotation = AnnotationModel(
        id=uuid.uuid4(),
        anchor_type=body.anchor_type,
        anchor_id=body.anchor_id,
        author_id=uuid.UUID(principal.student_id),
        position_json=body.position_json,
        body_md=body.body_md,
        is_private=body.is_private,
    )
    db.add(annotation)
    await db.flush()
    return {"annotation_id": str(annotation.id)}


@router.get("/annotations")
async def list_annotations(
    anchor_type: str = Query(...),
    anchor_id: uuid.UUID = Query(...),
    include_private: bool = Query(False),
    db: AsyncSession = Depends(get_db_session),
    principal=Depends(get_current_principal),
):
    if anchor_type not in VALID_ANCHOR_TYPES:
        raise ContractHTTPError(ErrorCode.VALIDATION_ERROR, f"Invalid anchor_type: {anchor_type}")
    caller_id = uuid.UUID(principal.student_id)
    cond = and_(
        AnnotationModel.anchor_type == anchor_type,
        AnnotationModel.anchor_id == anchor_id,
    )
    # public OR (private AND mine)
    visibility_cond = and_(AnnotationModel.is_private == False)  # noqa: E712
    if include_private:
        from sqlalchemy import or_
        visibility_cond = or_(
            AnnotationModel.is_private == False,  # noqa: E712
            AnnotationModel.author_id == caller_id,
        )
    rows = (await db.execute(select(AnnotationModel).where(and_(cond, visibility_cond)).order_by(AnnotationModel.created_at))).scalars().all()
    return {
        "items": [
            {
                "annotation_id": str(a.id),
                "anchor_type": a.anchor_type,
                "anchor_id": str(a.anchor_id),
                "position_json": a.position_json,
                "body_md": a.body_md,
                "body_html": a.body_html,
                "author_id": str(a.author_id),
                "vote_count": a.vote_count,
                "is_stale": a.is_stale,
                "created_at": a.created_at.isoformat() if a.created_at else None,
            }
            for a in rows
        ]
    }


@router.patch("/annotations/{annotation_id}/stale")
async def mark_annotation_stale(
    annotation_id: uuid.UUID,
    body: MarkStaleRequest,
    db: AsyncSession = Depends(get_db_session),
    _=Depends(verify_internal_key),
):
    annotation = (await db.execute(select(AnnotationModel).where(AnnotationModel.id == annotation_id).with_for_update())).scalar_one_or_none()
    if not annotation:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, "Annotation not found")
    annotation.is_stale = body.is_stale
    await db.flush()
    return {"annotation_id": str(annotation.id), "is_stale": annotation.is_stale}

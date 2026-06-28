from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Header, Query
from fastapi.responses import JSONResponse
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from packages.contracts import ErrorCode

from ..celery_tasks import ai_quality_check, rag_cleanup
from ..dependencies import get_current_principal, get_db_session
from ..errors import ContractHTTPError
from ..models import KnowledgeConceptModel, ResourceModel
from pydantic import BaseModel

from ..schemas import ResourceDetailResponse, ResourceUploadRequest, ResourceUploadResponse
from ..security import require_role


class UpdateResourceRequest(BaseModel):
    title: str | None = None
    description: str | None = None
    related_kcs: list[uuid.UUID] | None = None
    content_url: str | None = None


router = APIRouter(prefix="/api/v1", tags=["resources"])


@router.get("/resources")
async def list_resources(
    trust_level_min: int = Query(1, ge=1, le=3),
    sort: str = Query("newest"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    course_id: uuid.UUID | None = Query(None),
    db: AsyncSession = Depends(get_db_session),
    _principal=Depends(get_current_principal),
):
    q = select(ResourceModel).where(
        ResourceModel.status == "approved",
        ResourceModel.trust_level >= trust_level_min,
    )
    if course_id is not None:
        kc_ids = (await db.execute(
            select(KnowledgeConceptModel.id).where(KnowledgeConceptModel.course_id == course_id)
        )).scalars().all()
        kc_ids_str = [str(k) for k in kc_ids]
        if kc_ids_str:
            q = q.where(ResourceModel.related_kcs.overlap(kc_ids_str))
        else:
            return {"total": 0, "page": page, "items": []}
    total = (await db.execute(select(func.count()).select_from(q.subquery()))).scalar_one()
    if sort == "newest":
        q = q.order_by(ResourceModel.updated_at.desc())
    rows = (await db.execute(q.offset((page - 1) * page_size).limit(page_size))).scalars().all()
    return {
        "total": total,
        "page": page,
        "items": [
            {
                "resource_id": str(r.id),
                "title": r.title,
                "type": r.type,
                "trust_level": r.trust_level,
                "contributor_id": str(r.contributor_id),
                "updated_at": r.updated_at.isoformat() if r.updated_at else None,
            }
            for r in rows
        ],
    }


@router.post("/resources", status_code=201, response_model=ResourceUploadResponse)
async def upload_resource(
    body: ResourceUploadRequest,
    db: AsyncSession = Depends(get_db_session),
    principal=Depends(require_role("student", "teacher", "admin")),
):
    if principal.role == "student" and str(body.student_id) != principal.student_id:
        raise ContractHTTPError(ErrorCode.FORBIDDEN, "Cannot upload for another student")
    resource = ResourceModel(
        id=uuid.uuid4(),
        title=body.title,
        type=body.type,
        status="pending",
        source_type="student_pending",
        trust_level=1,
        contributor_id=uuid.UUID(principal.student_id),
        content_url=str(body.content_url),
        related_kcs=[str(k) for k in (body.related_kcs or [])],
        description=body.description,
    )
    db.add(resource)
    await db.flush()
    return ResourceUploadResponse(
        resource_id=resource.id,
        status=resource.status,
        created_at=resource.created_at,
    )


@router.get("/resources/{resource_id}", response_model=ResourceDetailResponse)
async def get_resource(
    resource_id: uuid.UUID,
    db: AsyncSession = Depends(get_db_session),
    principal=Depends(get_current_principal),
):
    row = (await db.execute(select(ResourceModel).where(ResourceModel.id == resource_id))).scalar_one_or_none()
    if row is None:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, "Resource not found")
    if principal.role == "student" and str(row.contributor_id) != principal.student_id:
        raise ContractHTTPError(ErrorCode.FORBIDDEN, "Access denied")
    return ResourceDetailResponse(
        resource_id=row.id,
        title=row.title,
        type=row.type,
        status=row.status,
        source_type=row.source_type,
        trust_level=row.trust_level,
        contributor_id=row.contributor_id,
        content_url=row.content_url,
        related_kcs=row.related_kcs or [],
        description=row.description,
        reviewed_by=row.reviewed_by,
        reviewed_at=row.reviewed_at,
        review_feedback=row.review_feedback,
        created_at=row.created_at,
        updated_at=row.updated_at,
    )


@router.patch("/resources/{resource_id}")
async def update_resource(
    resource_id: uuid.UUID,
    body: UpdateResourceRequest,
    if_match: str | None = Header(None, alias="If-Match"),
    db: AsyncSession = Depends(get_db_session),
    principal=Depends(require_role("student", "teacher", "admin")),
):
    row = (await db.execute(select(ResourceModel).where(ResourceModel.id == resource_id).with_for_update())).scalar_one_or_none()
    if row is None:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, "Resource not found")
    if principal.role == "student" and str(row.contributor_id) != principal.student_id:
        raise ContractHTTPError(ErrorCode.FORBIDDEN, "Access denied")
    if row.status != "pending":
        raise ContractHTTPError(ErrorCode.CONFLICT, "Only pending resources can be updated")
    if if_match is None:
        return JSONResponse(status_code=412, content={"error_code": "PRECONDITION_FAILED", "message": "If-Match header is required"})
    _ua = row.updated_at.isoformat().replace("+00:00", "Z") if row.updated_at else ""
    current_etag = '"' + _ua + '"'
    if if_match.replace("+00:00", "Z") != current_etag:
        return JSONResponse(status_code=412, content={"error_code": "PRECONDITION_FAILED", "message": "ETag mismatch"})
    if body.title is not None:
        row.title = body.title
    if body.description is not None:
        row.description = body.description
    if body.related_kcs is not None:
        row.related_kcs = [str(k) for k in body.related_kcs]
    if body.content_url is not None:
        row.content_url = body.content_url
    await db.flush()
    await db.refresh(row)
    new_etag = '"' + (row.updated_at.isoformat() if row.updated_at else "") + '"'
    ai_quality_check.delay(str(resource_id))
    return JSONResponse(
        status_code=200,
        headers={"ETag": new_etag},
        content={
            "resource_id": str(row.id),
            "status": row.status,
            "updated_at": row.updated_at.isoformat() if row.updated_at else None,
            "ai_recheck_queued": True,
        },
    )


@router.delete("/resources/{resource_id}", status_code=200)
async def delete_resource(
    resource_id: uuid.UUID,
    force: bool = Query(False),
    db: AsyncSession = Depends(get_db_session),
    principal=Depends(require_role("student", "teacher", "admin")),
):
    import datetime as _dt
    import structlog
    row = (await db.execute(select(ResourceModel).where(ResourceModel.id == resource_id).with_for_update())).scalar_one_or_none()
    if row is None:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, "Resource not found")
    if principal.role == "student" and str(row.contributor_id) != principal.student_id:
        raise ContractHTTPError(ErrorCode.FORBIDDEN, "Access denied")
    now = _dt.datetime.now(_dt.timezone.utc)
    if row.status == "withdrawn":
        withdrawn_at = row.updated_at.isoformat() if row.updated_at else now.isoformat()
        return {"resource_id": str(resource_id), "status": "withdrawn", "rag_cleanup_queued": False, "withdrawn_at": withdrawn_at}
    was_approved = row.status == "approved"
    if was_approved and not force:
        raise ContractHTTPError(ErrorCode.CONFLICT, "Approved resource requires force=true to withdraw; this will also remove from RAG")
    row.status = "withdrawn"
    await db.flush()
    if was_approved:
        structlog.get_logger().info("rag_removal_queued", resource_id=str(resource_id))
        rag_cleanup.delay(str(resource_id))
    await db.refresh(row)
    withdrawn_at = row.updated_at.isoformat() if row.updated_at else now.isoformat()
    return {"resource_id": str(resource_id), "status": "withdrawn", "rag_cleanup_queued": was_approved, "withdrawn_at": withdrawn_at}

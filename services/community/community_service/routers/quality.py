from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends
from pydantic import BaseModel

from ..dependencies import get_db_session
from ..errors import ContractHTTPError
from ..security import verify_internal_key
from packages.contracts import ErrorCode
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from ..models import ResourceModel

router = APIRouter(prefix="/api/v1", tags=["quality"])


class AutoAssessRequest(BaseModel):
    resource_id: str
    content_text: str
    resource_type: str
    related_kcs: list[uuid.UUID] = []


class CrowdAggregateRequest(BaseModel):
    resource_id: uuid.UUID
    ratings: list[dict] = []


@router.post("/content-quality/auto-assess")
async def auto_assess(
    body: AutoAssessRequest,
    _: None = Depends(verify_internal_key),
):
    quality_score = 0.75
    return {
        "quality_score": quality_score,
        "dimensions": {"technical_accuracy": 0.8, "readability": 0.7, "kc_coverage": 0.75},
        "auto_recommendation": "human_review",
    }


@router.post("/content-quality/crowd-aggregate")
async def crowd_aggregate(
    body: CrowdAggregateRequest,
    db: AsyncSession = Depends(get_db_session),
    _: None = Depends(verify_internal_key),
):
    resource = (
        await db.execute(select(ResourceModel).where(ResourceModel.id == body.resource_id))
    ).scalar_one_or_none()
    if not resource:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, "Resource not found")
    # Compute aggregated true score (simple mean of "score" field) and per-reviewer reliability stubs
    scores = [float(r["score"]) for r in body.ratings if "score" in r]
    aggregated_true_score = round(sum(scores) / len(scores), 4) if scores else 0.0
    reviewer_reliabilities = {str(r["reviewer_id"]): 1.0 for r in body.ratings if "reviewer_id" in r}
    return {
        "aggregated_true_score": aggregated_true_score,
        "reviewer_reliabilities": reviewer_reliabilities,
    }

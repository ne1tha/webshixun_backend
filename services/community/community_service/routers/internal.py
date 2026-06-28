from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from packages.contracts import ErrorCode

from ..dependencies import get_db_session
from ..errors import ContractHTTPError
from ..models import ReputationEventModel, StudentModel
from ..security import verify_internal_key

router = APIRouter(prefix="/api/v1/internal", tags=["internal"])


class AddReputationRequest(BaseModel):
    student_id: uuid.UUID
    delta: float
    event_type: str = "other"
    resource_id: uuid.UUID | None = None


@router.post("/reputation/add")
async def add_reputation(
    body: AddReputationRequest,
    db: AsyncSession = Depends(get_db_session),
    _: None = Depends(verify_internal_key),
):
    student_id = body.student_id
    delta = body.delta
    event_type = body.event_type
    resource_id = body.resource_id

    student = (
        await db.execute(
            select(StudentModel).where(StudentModel.id == student_id).with_for_update()
        )
    ).scalar_one_or_none()
    if not student:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, "Student not found")

    new_score = max(0.0, min(500.0, float(student.reputation_score or 0) + delta))
    student.reputation_score = new_score

    ev = ReputationEventModel(
        id=uuid.uuid4(),
        student_id=student_id,
        event_type=event_type,
        delta=delta,
        resource_id=uuid.UUID(resource_id) if resource_id else None,
    )
    db.add(ev)
    await db.flush()
    return {"student_id": str(student_id), "new_reputation_score": float(new_score)}


@router.get("/reputation/{student_id}")
async def get_reputation(
    student_id: uuid.UUID,
    db: AsyncSession = Depends(get_db_session),
    _: None = Depends(verify_internal_key),
):
    student = (
        await db.execute(select(StudentModel).where(StudentModel.id == student_id))
    ).scalar_one_or_none()
    if not student:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, "Student not found")
    return {
        "student_id": str(student_id),
        "reputation_score": float(student.reputation_score or 0),
        "trust_level": student.trust_level,
    }

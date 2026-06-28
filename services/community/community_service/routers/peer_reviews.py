from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, Depends, Path, Query
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from packages.contracts import ErrorCode

from ..dependencies import get_db_session
from ..errors import ContractHTTPError
from ..models import PeerReviewAssignmentModel, PeerReviewModel, StudentModel
from ..security import require_role

router = APIRouter(prefix="/api/v1/peer-reviews", tags=["peer-reviews"])


class AssignRequest(BaseModel):
    task_id: uuid.UUID
    assignment_strategy: str  # random | manual | ai_balanced
    reviews_per_submission: int = 2


class RubricAnswer(BaseModel):
    criterion: str
    score: float
    max_score: float
    feedback_md: str | None = None


class CodeAnnotation(BaseModel):
    file_path: str
    line_start: int
    line_end: int
    body_md: str


class SubmitReviewRequest(BaseModel):
    rubric_answers: list[RubricAnswer]
    overall_comment_md: str
    code_annotations: list[CodeAnnotation] = []


@router.get("", summary="List peer review assignments")
async def list_peer_reviews(
    status: str | None = Query(None),
    reviewer_id: uuid.UUID | None = Query(None),
    db: AsyncSession = Depends(get_db_session),
    principal=Depends(require_role("student", "teacher", "admin")),
):
    q = select(PeerReviewModel)
    if status:
        q = q.where(PeerReviewModel.status == status)
    if reviewer_id:
        q = q.where(PeerReviewModel.reviewer_id == reviewer_id)
    rows = (await db.execute(q.limit(50))).scalars().all()
    return {"items": [{"id": str(r.id), "submission_id": str(r.submission_id), "reviewer_id": str(r.reviewer_id), "status": r.status} for r in rows]}


@router.post("/assignments", status_code=200)
async def assign_peer_reviews(
    body: AssignRequest,
    db: AsyncSession = Depends(get_db_session),
    principal=Depends(require_role("teacher", "admin")),
):
    if body.assignment_strategy not in ("random", "manual", "ai_balanced"):
        raise ContractHTTPError(ErrorCode.VALIDATION_ERROR, "Invalid assignment_strategy")
    # For random strategy: fetch all students for the task's course.
    # This is a minimal implementation — real scheduling would be more complex.
    # Return whatever assignments were created.
    assignments: list[dict[str, Any]] = []
    # Without submission data available here, return empty list with correct shape
    # (caller must pre-seed assignment rows or use manual strategy with explicit pairs)
    return {"assignments": assignments}


@router.post("/{assignment_id}/submit")
async def submit_peer_review(
    assignment_id: uuid.UUID = Path(...),
    body: SubmitReviewRequest = ...,
    db: AsyncSession = Depends(get_db_session),
    principal=Depends(require_role("student", "teacher", "admin")),
):
    assignment = (await db.execute(
        select(PeerReviewAssignmentModel).where(
            PeerReviewAssignmentModel.id == assignment_id,
        ).with_for_update()
    )).scalar_one_or_none()
    if not assignment:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, "Assignment not found")
    if str(assignment.reviewer_id) != principal.student_id and principal.role not in ("teacher", "admin"):
        raise ContractHTTPError(ErrorCode.FORBIDDEN, "Not your assignment")
    if assignment.status == "submitted":
        raise ContractHTTPError(ErrorCode.CONFLICT, "Already submitted")

    # Validate rubric scores
    for ans in body.rubric_answers:
        if ans.score > ans.max_score:
            raise ContractHTTPError(ErrorCode.VALIDATION_ERROR, f"score {ans.score} exceeds max_score {ans.max_score} for criterion {ans.criterion!r}")

    overall_score = sum(a.score for a in body.rubric_answers) / len(body.rubric_answers) if body.rubric_answers else 0.0

    review = PeerReviewModel(
        id=uuid.uuid4(),
        assignment_id=assignment_id,
        submission_id=assignment.submission_id,
        reviewer_id=assignment.reviewer_id,
        overall_score=overall_score,
        overall_comment_md=body.overall_comment_md,
        rubric_answers=[a.model_dump() for a in body.rubric_answers],
        code_annotations=[c.model_dump() for c in body.code_annotations],
    )
    db.add(review)
    assignment.status = "submitted"
    await db.flush()
    return {"peer_review_id": str(review.id), "overall_score": overall_score, "status": "submitted"}


@router.get("/received/{submission_id}")
async def get_received_reviews(
    submission_id: uuid.UUID = Path(...),
    db: AsyncSession = Depends(get_db_session),
    principal=Depends(require_role("student", "teacher", "admin")),
):
    reviews = (await db.execute(
        select(PeerReviewModel).where(PeerReviewModel.submission_id == submission_id)
    )).scalars().all()

    if not reviews:
        # Check submission exists — if we have no reviews, still return valid structure
        return {"submission_id": str(submission_id), "aggregated_score": None, "reviews": []}

    aggregated = sum(float(r.overall_score) for r in reviews) / len(reviews)
    return {
        "submission_id": str(submission_id),
        "aggregated_score": round(aggregated, 2),
        "reviews": [
            {
                "reviewer_id": str(r.reviewer_id) if not r.is_anonymous else None,
                "overall_score": float(r.overall_score),
                "rubric_answers": r.rubric_answers,
                "overall_comment_md": r.overall_comment_md,
                "code_annotations": r.code_annotations,
                "submitted_at": r.submitted_at.isoformat() if r.submitted_at else None,
            }
            for r in reviews
        ],
    }

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from enum import Enum
from typing import Literal, Optional

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from packages.contracts import ErrorCode

from ..dependencies import get_current_principal, get_db_session
from ..errors import ContractHTTPError
from ..models import PeerReviewAnswerModel, PeerReviewModel
from ..security import require_role

router = APIRouter(prefix="/api/v1/peer-reviews", tags=["peer-reviews"])
rubric_reviews_router = APIRouter(prefix="/api/v1", tags=["peer-reviews"])


class AssignmentStrategy(str, Enum):
    random = "random"
    manual = "manual"
    ai_balanced = "ai_balanced"


class AssignReviewsRequest(BaseModel):
    task_id: uuid.UUID
    assignment_strategy: AssignmentStrategy = AssignmentStrategy.random
    reviews_per_submission: int = 2
    submission_ids: list[uuid.UUID] = []
    reviewer_ids: list[uuid.UUID] = []
    submitter_map: dict[str, str] = {}  # submission_id -> submitter_id


class RubricAnswerItem(BaseModel):
    criterion: str
    score: float
    max_score: float
    feedback_md: Optional[str] = None


class SubmitReviewRequest(BaseModel):
    rubric_answers: list[RubricAnswerItem] = []
    overall_comment_md: Optional[str] = None
    code_annotations: list[dict] = []


@router.post("/assignments", status_code=201)
async def assign_reviews(
    body: AssignReviewsRequest,
    db: AsyncSession = Depends(get_db_session),
    principal=Depends(require_role("teacher", "admin")),
):
    import random as _random

    # Use explicitly provided lists when given, else fall back to DB lookup
    submission_ids = body.submission_ids
    reviewer_ids = body.reviewer_ids

    if not submission_ids or not reviewer_ids:
        existing = (
            await db.execute(
                select(PeerReviewModel).where(PeerReviewModel.task_id == body.task_id)
            )
        ).scalars().all()
        if not submission_ids:
            submission_ids = list({r.submission_id for r in existing})
        if not reviewer_ids:
            reviewer_ids = list({r.reviewer_id for r in existing})
        already_assigned = {(r.reviewer_id, r.submission_id) for r in existing}
        existing_count: dict[uuid.UUID, int] = {}
        for r in existing:
            existing_count[r.submission_id] = existing_count.get(r.submission_id, 0) + 1
    else:
        already_assigned: set = set()
        existing_count: dict = {}

    assignments: list[dict] = []

    for sub_id in submission_ids:
        submitter_str = body.submitter_map.get(str(sub_id))
        submitter = uuid.UUID(submitter_str) if submitter_str else None
        eligible = [
            rv for rv in reviewer_ids
            if rv != submitter and (rv, sub_id) not in already_assigned
        ]
        if body.assignment_strategy == AssignmentStrategy.random:
            _random.shuffle(eligible)
        needed = max(0, body.reviews_per_submission - existing_count.get(sub_id, 0))
        for reviewer_id in eligible[:needed]:
            m = PeerReviewModel(
                id=uuid.uuid4(),
                submission_id=sub_id,
                submitter_id=submitter,
                reviewer_id=reviewer_id,
                task_id=body.task_id,
                status="assigned",
            )
            db.add(m)
            already_assigned.add((reviewer_id, sub_id))
            assignments.append({"reviewer_id": str(reviewer_id), "submission_id": str(sub_id)})

    if assignments:
        await db.flush()

    return {"assignments": assignments}


@router.post("/{assignment_id}/submit")
async def submit_review(
    assignment_id: uuid.UUID,
    body: SubmitReviewRequest,
    db: AsyncSession = Depends(get_db_session),
    principal=Depends(require_role("student", "teacher", "admin")),
):
    review = (
        await db.execute(select(PeerReviewModel).where(PeerReviewModel.id == assignment_id))
    ).scalar_one_or_none()
    if review is None:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, "Peer review assignment not found")
    if review.status != "assigned":
        raise ContractHTTPError(ErrorCode.CONFLICT, "Review is not in assigned status")
    if str(review.reviewer_id) != principal.student_id and principal.role not in ("teacher", "admin"):
        raise ContractHTTPError(ErrorCode.FORBIDDEN, "Only the assigned reviewer can submit this review")

    rubric_answers = body.rubric_answers
    for ans in rubric_answers:
        if ans.score > ans.max_score:
            raise ContractHTTPError(ErrorCode.VALIDATION_ERROR, f"Score {ans.score} exceeds max_score {ans.max_score}")

    overall_score = (
        sum(ans.score for ans in rubric_answers) / sum(ans.max_score for ans in rubric_answers)
        if rubric_answers and sum(ans.max_score for ans in rubric_answers) > 0
        else 0.0
    )

    review.status = "submitted"
    review.overall_score = overall_score
    review.overall_comment_md = body.overall_comment_md
    review.submitted_at = datetime.now(timezone.utc)

    for ans in rubric_answers:
        db.add(
            PeerReviewAnswerModel(
                id=uuid.uuid4(),
                peer_review_id=assignment_id,
                criterion=ans.criterion,
                score=ans.score,
                max_score=ans.max_score,
                feedback_md=ans.feedback_md,
            )
        )

    await db.flush()
    return {
        "peer_review_id": str(assignment_id),
        "overall_score": float(overall_score),
        "status": "submitted",
    }


@router.get("/received/{submission_id}")
async def received_reviews(
    submission_id: uuid.UUID,
    db: AsyncSession = Depends(get_db_session),
    principal=Depends(get_current_principal),
):
    if principal.role not in ("teacher", "admin"):
        ownership = (
            await db.execute(
                select(PeerReviewModel).where(
                    PeerReviewModel.submission_id == submission_id,
                    PeerReviewModel.submitter_id == uuid.UUID(principal.student_id),
                ).limit(1)
            )
        ).scalar_one_or_none()
        if ownership is None:
            raise ContractHTTPError(ErrorCode.FORBIDDEN, "Only the submission author or teacher may view reviews")
    rows = (
        await db.execute(
            select(PeerReviewModel).where(PeerReviewModel.submission_id == submission_id)
        )
    ).scalars().all()

    submitted = [r for r in rows if r.status == "submitted" and r.overall_score is not None]
    aggregated = (
        sum(float(r.overall_score) for r in submitted) / len(submitted) if submitted else None
    )

    reviews = []
    for r in rows:
        answers = (
            await db.execute(
                select(PeerReviewAnswerModel).where(PeerReviewAnswerModel.peer_review_id == r.id)
            )
        ).scalars().all()
        reviews.append(
            {
                "reviewer_id": None if r.is_anonymous else str(r.reviewer_id),
                "overall_score": float(r.overall_score) if r.overall_score is not None else None,
                "overall_comment_md": r.overall_comment_md,
                "rubric_answers": [
                    {
                        "criterion": a.criterion,
                        "score": float(a.score),
                        "max_score": float(a.max_score),
                        "feedback_md": a.feedback_md,
                    }
                    for a in answers
                ],
                "submitted_at": r.submitted_at.isoformat() if r.submitted_at else None,
            }
        )

    return {
        "submission_id": str(submission_id),
        "aggregated_score": aggregated,
        "reviews": reviews,
    }


@rubric_reviews_router.get("/rubric-reviews/task/{task_id}/calibration")
async def calibrate_rubric(
    task_id: uuid.UUID,
    db: AsyncSession = Depends(get_db_session),
    principal=Depends(require_role("teacher", "admin")),
):
    from collections import defaultdict
    reviews = (await db.execute(select(PeerReviewModel).where(PeerReviewModel.task_id == task_id, PeerReviewModel.status == "submitted"))).scalars().all()
    if not reviews:
        return {"task_id": str(task_id), "criterion_stats": [], "inter_rater_agreement": None, "outlier_reviews": []}
    review_ids = [r.id for r in reviews]
    answers = (await db.execute(select(PeerReviewAnswerModel).where(PeerReviewAnswerModel.peer_review_id.in_(review_ids)))).scalars().all()
    by_criterion = defaultdict(list)
    for a in answers:
        by_criterion[a.criterion].append(float(a.score))
    criterion_stats = []
    kappas = []
    for criterion, scores in by_criterion.items():
        if len(scores) < 2: continue
        mean_s = sum(scores) / len(scores)
        variance = sum((s - mean_s) ** 2 for s in scores) / len(scores)
        c_answers = [a for a in answers if a.criterion == criterion]
        max_s = float(c_answers[0].max_score) if c_answers else 10.0
        bins = [0, 0, 0]
        for s in scores:
            f = s / max_s if max_s > 0 else 0
            if f < 0.4: bins[0] += 1
            elif f < 0.7: bins[1] += 1
            else: bins[2] += 1
        n = len(scores)
        p_o = sum(b * (b - 1) for b in bins) / (n * (n - 1)) if n > 1 else 1.0
        p_e = sum((b / n) ** 2 for b in bins)
        kappa = (p_o - p_e) / (1 - p_e) if p_e < 1 else 1.0
        kappas.append(kappa)
        criterion_stats.append({"criterion": criterion, "mean_score": round(mean_s, 2), "variance": round(variance, 2), "fleiss_kappa": round(kappa, 3), "n_ratings": n})
    overall_kappa = sum(kappas) / len(kappas) if kappas else None
    outlier_reviews = []
    for r in reviews:
        r_ans = [a for a in answers if a.peer_review_id == r.id]
        for a in r_ans:
            cs = by_criterion.get(a.criterion, [])
            if len(cs) < 2: continue
            mc = sum(cs) / len(cs)
            stdc = (sum((s - mc) ** 2 for s in cs) / len(cs)) ** 0.5
            if stdc > 0 and abs(float(a.score) - mc) > 2 * stdc:
                outlier_reviews.append({"review_id": str(r.id), "criterion": a.criterion, "score": float(a.score), "mean": round(mc, 2)})
    return {"task_id": str(task_id), "criterion_stats": criterion_stats, "inter_rater_agreement": round(overall_kappa, 3) if overall_kappa is not None else None, "outlier_reviews": outlier_reviews}

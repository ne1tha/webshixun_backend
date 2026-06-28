from __future__ import annotations

import uuid
import statistics

from fastapi import APIRouter, Depends, Path
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from packages.contracts import ErrorCode

from ..dependencies import get_db_session
from ..errors import ContractHTTPError
from ..models import PeerReviewAssignmentModel, PeerReviewModel
from ..security import require_role

router = APIRouter(prefix="/api/v1/rubric-reviews", tags=["rubric-reviews"])


@router.get("/task/{task_id}/calibration")
async def get_calibration(
    task_id: uuid.UUID = Path(...),
    db: AsyncSession = Depends(get_db_session),
    _principal=Depends(require_role("teacher", "admin")),
):
    # Get all assignment ids for this task
    assignment_ids = (await db.execute(
        select(PeerReviewAssignmentModel.id).where(PeerReviewAssignmentModel.task_id == task_id)
    )).scalars().all()

    if not assignment_ids:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, "No assignments found for this task")

    reviews = (await db.execute(
        select(PeerReviewModel).where(PeerReviewModel.assignment_id.in_(assignment_ids))
    )).scalars().all()

    if not reviews:
        return {"task_id": str(task_id), "criterion_stats": [], "inter_rater_agreement": None, "outlier_reviews": []}

    # Collect per-criterion scores
    criterion_scores: dict[str, list[float]] = {}
    for review in reviews:
        for ans in (review.rubric_answers or []):
            crit = ans.get("criterion", "")
            score = float(ans.get("score", 0))
            criterion_scores.setdefault(crit, []).append(score)

    criterion_stats = []
    all_scores: list[float] = []
    for criterion, scores in criterion_scores.items():
        all_scores.extend(scores)
        mean = statistics.mean(scores)
        std = statistics.stdev(scores) if len(scores) > 1 else 0.0
        criterion_stats.append({
            "criterion": criterion,
            "mean": round(mean, 4),
            "std": round(std, 4),
            "min": min(scores),
            "max": max(scores),
            "score_distribution": sorted(scores),
        })

    # Simple inter-rater agreement approximation (Fleiss' kappa requires category bins;
    # use ICC-like normalized std as proxy when only 1 criterion or mixed types)
    global_mean = statistics.mean(all_scores) if all_scores else 0.0
    global_std = statistics.stdev(all_scores) if len(all_scores) > 1 else 0.0
    # kappa proxy: 1 - (std / range) clamped to [0,1]
    score_range = (max(all_scores) - min(all_scores)) if len(all_scores) > 1 else 1.0
    kappa = max(0.0, min(1.0, 1.0 - (global_std / score_range))) if score_range > 0 else 1.0

    # Outliers: reviews whose mean rubric score deviates > 2σ from global mean
    outlier_reviews = []
    if global_std > 0:
        for review in reviews:
            scores_in_review = [float(a.get("score", 0)) for a in (review.rubric_answers or [])]
            if not scores_in_review:
                continue
            review_mean = statistics.mean(scores_in_review)
            deviation = abs(review_mean - global_mean) / global_std
            if deviation > 2.0:
                outlier_reviews.append({
                    "peer_review_id": str(review.id),
                    "reviewer_id": str(review.reviewer_id),
                    "deviation_score": round(deviation, 4),
                })

    return {
        "task_id": str(task_id),
        "criterion_stats": criterion_stats,
        "inter_rater_agreement": round(kappa, 4),
        "outlier_reviews": outlier_reviews,
    }

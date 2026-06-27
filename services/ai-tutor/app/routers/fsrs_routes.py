"""Spaced repetition / FSRS routes.

GET  /api/v1/spaced-repetition/{student_id}/due
POST /api/v1/spaced-repetition/{student_id}/review-result
"""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from app.agents.fsrs_scheduler import (
    _get_engine,
    get_due_cards,
    save_review_result,
)
from app.security import CurrentPrincipal, check_student_ownership, require_jwt

router = APIRouter(prefix="/api/v1/spaced-repetition", tags=["spaced-repetition"])


class DueCard(BaseModel):
    kc_id: str
    kc_name: str
    mastery_prob: float
    next_review_at: str | None
    stability: float | None
    difficulty: float | None
    reps: int
    lapses: int


class DueCardsResponse(BaseModel):
    student_id: str
    due_count: int
    cards: list[DueCard]


class ReviewResultRequest(BaseModel):
    kc_id: str
    rating: int = Field(..., ge=1, le=4, description="1=Again 2=Hard 3=Good 4=Easy")


class ReviewResultResponse(BaseModel):
    kc_id: str
    next_review_at: str | None
    stability: float | None
    difficulty: float | None
    reps: int
    lapses: int
    last_rating: int


@router.get(
    "/{student_id}/due",
    response_model=DueCardsResponse,
    dependencies=[Depends(require_jwt)],
)
async def get_due(
    student_id: str,
    principal: CurrentPrincipal,
) -> DueCardsResponse:
    """Return all knowledge concept cards due for review for a student."""
    check_student_ownership(principal, student_id)
    try:
        cards = await get_due_cards(student_id)
        return DueCardsResponse(
            student_id=student_id,
            due_count=len(cards),
            cards=[DueCard(**c) for c in cards],
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.post(
    "/{student_id}/review-result",
    response_model=ReviewResultResponse,
    dependencies=[Depends(require_jwt)],
)
async def submit_review_result(
    student_id: str,
    req: ReviewResultRequest,
    principal: CurrentPrincipal,
) -> ReviewResultResponse:
    """Submit a review result for one KC card.

    Rating: 1=Again, 2=Hard, 3=Good, 4=Easy (standard FSRS scale).
    """
    check_student_ownership(principal, student_id)
    try:
        _, session_factory = _get_engine()
        async with session_factory() as db:
            async with db.begin():
                updated = await save_review_result(
                    db=db,
                    student_id=student_id,
                    kc_id=req.kc_id,
                    rating=req.rating,
                )
        return ReviewResultResponse(
            kc_id=req.kc_id,
            next_review_at=updated.get("next_review_at"),
            stability=updated.get("stability"),
            difficulty=updated.get("difficulty"),
            reps=updated.get("reps", 0),
            lapses=updated.get("lapses", 0),
            last_rating=req.rating,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc

"""Misconception detection and learner-state update routes.

POST /api/v1/misconception/diagnose
POST /api/v1/misconception/update-learner-state
"""
from __future__ import annotations

import json
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.agents.misconception_module import (
    MisconceptionLabel,
    diagnose_misconceptions,
    merge_misconceptions_jsonb,
)
from app.config import get_settings
from app.security import CurrentPrincipal, require_jwt

router = APIRouter(prefix="/api/v1/misconception", tags=["misconception"])

_engine = None
_sessions: async_sessionmaker | None = None


def _get_sessions() -> async_sessionmaker:
    global _engine, _sessions
    if _engine is None:
        _engine = create_async_engine(get_settings().database_url, pool_pre_ping=True)
        _sessions = async_sessionmaker(_engine, expire_on_commit=False)
    return _sessions


# ── Request / Response models ─────────────────────────────────────────────────


class DiagnoseRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    student_id: str = Field(..., description="Student UUID")
    code: str = Field(..., min_length=1, description="Student code")
    error_output: str = Field(..., description="Runtime or compilation error output")
    question_id: str = Field(..., description="Question UUID")
    prior_misconceptions: list[str] = Field(default_factory=list)


class MisconceptionItem(BaseModel):
    label: str
    chinese_name: str
    domain: str
    confidence: float
    evidence: str
    session_id: str
    submission_id: str
    kc_id: str
    detected_at: str
    resolved: bool
    resolved_at: str | None


class DiagnoseResponse(BaseModel):
    misconception_labels: list[dict[str, Any]]
    suggested_remediation: str


class UpdateLearnerStateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    student_id: str = Field(..., description="Student UUID")
    misconception_labels: list[str] = Field(default_factory=list)
    resolved_labels: list[str] = Field(default_factory=list)


class UpdateLearnerStateResponse(BaseModel):
    updated_at: str


# ── Endpoints ─────────────────────────────────────────────────────────────────


@router.post(
    "/diagnose",
    response_model=DiagnoseResponse,
    status_code=status.HTTP_200_OK,
    dependencies=[Depends(require_jwt)],
    summary="Run 3-phase misconception detection pipeline",
)
async def diagnose(
    req: DiagnoseRequest,
    principal: CurrentPrincipal,
) -> DiagnoseResponse:
    """Run the Generate → Retrieve → Rerank pipeline against the provided dialogue.

    Returns up to 3 ranked misconception labels with confidence scores and
    evidence sentences drawn from the dialogue.
    """
    if principal.role == "student" and principal.student_id != req.student_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="无权诊断其他学生的提交")

    turns_raw = [
        {
            "question": f"Question {req.question_id}",
            "response": req.error_output,
        }
    ]
    try:
        results = await diagnose_misconceptions(
            turns=turns_raw,
            code_snippet=req.code,
            error_message=req.error_output,
            kc_id=req.question_id,
            session_id=req.question_id,
            submission_id=req.question_id,
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc

    labels = [
        {
            "label": r.get("label", ""),
            "confidence": r.get("confidence", 0.0),
            "evidence": r.get("evidence", ""),
            "related_kc": r.get("kc_id", req.question_id),
        }
        for r in results
    ]
    suggested = (
        "Review the related concept and retry with a smaller example."
        if labels
        else "No specific misconception label was detected."
    )
    return DiagnoseResponse(misconception_labels=labels, suggested_remediation=suggested)


@router.post(
    "/update-learner-state",
    response_model=UpdateLearnerStateResponse,
    status_code=status.HTTP_200_OK,
    dependencies=[Depends(require_jwt)],
    summary="Merge new misconceptions into learner JSONB state",
)
async def update_learner_state(
    req: UpdateLearnerStateRequest,
    principal: CurrentPrincipal,
) -> UpdateLearnerStateResponse:
    """Update all learner_state misconception labels owned by the student."""
    if principal.role == "student" and principal.student_id != req.student_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="无权更新其他学生的学习者状态")
    try:
        from datetime import datetime, timezone

        updated_at = datetime.now(timezone.utc).isoformat()
        new_items = [
            {"label": label, "confidence": 1.0, "resolved": False}
            for label in req.misconception_labels
        ]
        session_factory = _get_sessions()
        async with session_factory() as db:
            async with db.begin():
                rows = await db.execute(
                    text(
                        """
                        SELECT id, misconceptions
                        FROM learner_state
                        WHERE student_id = :student_id
                        """
                    ),
                    {"student_id": req.student_id},
                )
                found = False
                for row in rows.fetchall():
                    found = True
                    existing = row.misconceptions or []
                    if isinstance(existing, str):
                        existing = json.loads(existing)
                    merged = merge_misconceptions_jsonb(
                        existing=existing,
                        new_items=new_items,
                        max_items=20,
                    )
                    if req.resolved_labels:
                        for item in merged:
                            if item.get("label") in req.resolved_labels:
                                item["resolved"] = True
                                item["resolved_at"] = updated_at
                    await db.execute(
                        text(
                            """
                            UPDATE learner_state
                            SET misconceptions = CAST(:misconceptions AS json)
                            WHERE id = :id
                            """
                        ),
                        {
                            "id": row.id,
                            "misconceptions": json.dumps(merged),
                        },
                    )
                if not found:
                    raise HTTPException(
                        status_code=status.HTTP_404_NOT_FOUND,
                        detail="learner_state row not found",
                    )
                result = await db.execute(
                    text(
                        """
                        SELECT 1
                        """
                    )
                )
    except Exception as exc:
        if isinstance(exc, HTTPException):
            raise
        raise HTTPException(status_code=500, detail=str(exc)) from exc

    return UpdateLearnerStateResponse(updated_at=updated_at)

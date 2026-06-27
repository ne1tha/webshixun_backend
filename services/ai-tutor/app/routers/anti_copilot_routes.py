"""Anti-copilot routes.

POST /api/v1/anti-copilot/start-task
POST /api/v1/anti-copilot/{session_id}/request-hint
"""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from app.agents.anti_copilot import (
    create_anti_copilot_session,
    request_hint,
    submit_session,
)
from app.security import CurrentPrincipal, check_student_ownership, require_jwt

router = APIRouter(prefix="/api/v1/anti-copilot", tags=["anti-copilot"])


class StartTaskRequest(BaseModel):
    student_id: str
    task_id: str
    independent_phase_minutes: int | None = None
    deadline_epoch: int | None = None  # Unix timestamp for Redis TTL


class StartTaskResponse(BaseModel):
    session_id: str
    independent_phase_duration_minutes: int
    ai_assist_unlocked: bool
    phase: str


class RequestHintRequest(BaseModel):
    student_id: str
    current_code: str = ""
    question: str = ""
    # Progress signals for gate evaluation
    T: float = Field(default=0.0, ge=0.0, le=1.0, description="Time ratio [0,1]")
    D: float = Field(default=0.0, ge=0.0, le=1.0, description="Code diff ratio [0,1]")
    C: float = Field(default=0.0, ge=0.0, le=1.0, description="Complexity ratio [0,1]")


class RequestHintResponse(BaseModel):
    allowed: bool
    gate_score: float
    probe_type: str | None = None
    probe_question: str | None = None
    hint_type: str | None = None
    hint_content: str | None = None
    hints_remaining: int
    ai_assist_unlocked: bool = False


class SubmitRequest(BaseModel):
    student_id: str
    T: float = Field(default=0.0, ge=0.0, le=1.0)
    D: float = Field(default=0.0, ge=0.0, le=1.0)
    C: float = Field(default=0.0, ge=0.0, le=1.0)


class SubmitResponse(BaseModel):
    submitted: bool
    session_score: float
    ema_score: float


@router.post(
    "/start-task",
    response_model=StartTaskResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_jwt)],
)
async def start_task(
    req: StartTaskRequest,
    principal: CurrentPrincipal,
) -> StartTaskResponse:
    """Create a new anti-copilot session for a task.

    Initialises the IndependentPhase timer and stores session in Redis.
    """
    check_student_ownership(principal, req.student_id)
    try:
        result = await create_anti_copilot_session(
            student_id=req.student_id,
            task_id=req.task_id,
            independent_phase_minutes=req.independent_phase_minutes,
            deadline_epoch=req.deadline_epoch,
        )
        return StartTaskResponse(**result)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.post(
    "/{session_id}/request-hint",
    response_model=RequestHintResponse,
    dependencies=[Depends(require_jwt)],
)
async def anti_copilot_request_hint(
    session_id: str,
    req: RequestHintRequest,
    principal: CurrentPrincipal,
) -> RequestHintResponse:
    """Request a hint through the anti-copilot gate.

    If gate_score < 0.40 → returns probe question (allowed=False).
    If gate_score >= 0.40 and independent phase still active → returns temporal probe.
    Otherwise → returns guided hint.
    """
    check_student_ownership(principal, req.student_id)
    try:
        result = await request_hint(
            session_id=session_id,
            student_id=req.student_id,
            current_code=req.current_code,
            question=req.question,
            T=req.T,
            D=req.D,
            C=req.C,
        )
        return RequestHintResponse(
            allowed=result.get("allowed", False),
            gate_score=result.get("gate_score", 0.0),
            probe_type=result.get("probe_type"),
            probe_question=result.get("probe_question"),
            hint_type=result.get("hint_type"),
            hint_content=result.get("hint_content"),
            hints_remaining=result.get("hints_remaining", 3),
            ai_assist_unlocked=result.get("ai_assist_unlocked", False),
        )
    except ValueError as exc:
        msg = str(exc)
        if "SESSION_NOT_FOUND" in msg:
            raise HTTPException(status_code=404, detail="Anti-copilot session not found") from exc
        raise HTTPException(status_code=400, detail=msg) from exc
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail="Session does not belong to this student") from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.post(
    "/{session_id}/submit",
    response_model=SubmitResponse,
    dependencies=[Depends(require_jwt)],
)
async def anti_copilot_submit(
    session_id: str,
    req: SubmitRequest,
    principal: CurrentPrincipal,
) -> SubmitResponse:
    """Record final task submission and update independent-progress EMA once."""
    check_student_ownership(principal, req.student_id)
    try:
        result = await submit_session(
            session_id=session_id,
            student_id=req.student_id,
            T=req.T,
            D=req.D,
            C=req.C,
        )
        return SubmitResponse(**result)
    except ValueError as exc:
        msg = str(exc)
        if "SESSION_NOT_FOUND" in msg:
            raise HTTPException(status_code=404, detail="Anti-copilot session not found") from exc
        raise HTTPException(status_code=400, detail=msg) from exc
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail="Session does not belong to this student") from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc

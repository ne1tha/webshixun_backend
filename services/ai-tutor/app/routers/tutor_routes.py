"""POST /api/v1/tutor/turn — capability routing endpoint."""
from __future__ import annotations

import uuid
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.agents.cap_router import handle_tutor_turn
from app.security import CurrentPrincipal, check_student_ownership, require_jwt

router = APIRouter(prefix="/api/v1/tutor", tags=["tutor"])


class TutorTurnRequest(BaseModel):
    student_id: str
    capability: Literal["chat", "socratic_debug", "quiz", "path_guide", "misconception_probe"]
    query: str
    context: dict[str, Any] = Field(default_factory=dict)
    session_id: str | None = None


class TutorTurnResponse(BaseModel):
    turn_id: str
    session_id: str
    capability: str
    response: str
    routed_to: str
    xai_explanation: str | None = None
    error: str | None = None
    suggested_next_capability: str | None = None


@router.post("/turn", response_model=TutorTurnResponse, dependencies=[Depends(require_jwt)])
async def tutor_turn(
    req: TutorTurnRequest,
    principal: CurrentPrincipal,
) -> TutorTurnResponse:
    """Route a student message to the appropriate capability handler."""
    check_student_ownership(principal, req.student_id)
    try:
        result = await handle_tutor_turn(
            student_id=req.student_id,
            capability=req.capability,
            user_message=req.query,
            context=req.context,
            session_id=req.session_id,
        )
        result.setdefault("turn_id", str(uuid.uuid4()))
        return TutorTurnResponse(**result)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc

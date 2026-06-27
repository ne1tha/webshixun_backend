"""Socratic debug dialog routes.

POST /api/v1/socratic/start
POST /api/v1/socratic/{dialog_session_id}/respond
"""
from __future__ import annotations

import json
from typing import Any, AsyncIterator

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from app.agents.socratic_engine import (
    load_session,
    pause_session,
    respond_to_session,
    resume_session,
    start_session,
)
from app.security import CurrentPrincipal, check_student_ownership, require_jwt

router = APIRouter(prefix="/api/v1/socratic", tags=["socratic"])

MIN_RESPONSE_LENGTH = 10  # kept in sync with engine constant


class SocraticStartRequest(BaseModel):
    student_id: str
    submission_id: str
    code: str
    error_type: str = "logic_error"
    error_message: str
    kc_id: str = ""
    kc_name: str = ""
    misconception_labels: list[str] = Field(default_factory=list)


class SocraticStartResponse(BaseModel):
    dialog_session_id: str
    first_question: str
    hint_level: int
    target_kc: str


class SocraticRespondRequest(BaseModel):
    student_response: str


class SocraticRespondResponse(BaseModel):
    next_question: str | None = None
    hint_level: int
    understanding_score: float | None = None
    score_available: bool = True
    is_resolved: bool
    terminated: bool = False
    kc_update: dict[str, Any] | None = None


@router.post(
    "/start",
    response_model=SocraticStartResponse,
    status_code=status.HTTP_200_OK,
    dependencies=[Depends(require_jwt)],
)
async def socratic_start(
    req: SocraticStartRequest,
    principal: CurrentPrincipal,
) -> SocraticStartResponse:
    """Start a new Socratic debug session.

    Returns the first question and session ID.
    Raises 429 when daily limit (2 sessions per student/KC) is reached.
    """
    check_student_ownership(principal, req.student_id)
    try:
        result = await start_session(
            student_id=req.student_id,
            submission_id=req.submission_id,
            code=req.code,
            error_type=req.error_type,
            error_message=req.error_message,
            kc_id=req.kc_id,
            kc_name=req.kc_name,
            misconception_labels=req.misconception_labels,
        )
        return SocraticStartResponse(**result)
    except ValueError as exc:
        msg = str(exc)
        if "DAILY_LIMIT_REACHED" in msg:
            raise HTTPException(
                status_code=429,
                detail="今天已多次讨论该知识点，建议明天再试或联系教师",
            ) from exc
        raise HTTPException(status_code=400, detail=msg) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.post(
    "/{dialog_session_id}/pause",
    summary="Pause a Socratic session",
    dependencies=[Depends(require_jwt)],
)
async def pause_socratic_session(
    dialog_session_id: str,
    principal: CurrentPrincipal,
) -> dict:
    """Pause an active Socratic session.  The session state is preserved in Redis."""
    try:
        session = await load_session(dialog_session_id)
        if session is None:
            raise HTTPException(status_code=404, detail="Dialog session not found")
        check_student_ownership(principal, session["student_id"])
        return await pause_session(dialog_session_id)
    except HTTPException:
        raise
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.post(
    "/{dialog_session_id}/resume",
    summary="Resume a paused Socratic session",
    dependencies=[Depends(require_jwt)],
)
async def resume_socratic_session(
    dialog_session_id: str,
    principal: CurrentPrincipal,
) -> StreamingResponse:
    """Resume a previously paused Socratic session."""
    try:
        session = await load_session(dialog_session_id)
        if session is None:
            raise HTTPException(status_code=404, detail="Dialog session not found")
        check_student_ownership(principal, session["student_id"])
        result = await resume_session(dialog_session_id)

        async def event_stream() -> AsyncIterator[str]:
            event_id = result.get("event_id", dialog_session_id)
            resume_context = {
                "hint_level": result.get("hint_level", 1),
                "turns": result.get("turns", 0),
                "last_question": result.get("last_question_text", ""),
                "conversation_summary": result.get("conversation_summary", ""),
            }
            yield (
                "event: resumed\n"
                f"id: {event_id}:resumed\n"
                "retry: 3000\n"
                f"data: {json.dumps({'resume_context': resume_context}, ensure_ascii=False)}\n\n"
            )
            yield (
                "event: question\n"
                f"id: {event_id}:question\n"
                f"data: {json.dumps({'next_question': result.get('last_question_text', ''), 'hint_level': result.get('hint_level', 1), 'understanding_score': None, 'is_resolved': False}, ensure_ascii=False)}\n\n"
            )

        return StreamingResponse(
            event_stream(),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )
    except HTTPException:
        raise
    except ValueError as exc:
        msg = str(exc)
        if "SESSION_NOT_FOUND" in msg:
            raise HTTPException(status_code=404, detail="Dialog session not found") from exc
        if "SESSION_NOT_PAUSED" in msg:
            raise HTTPException(status_code=400, detail="Session is not paused") from exc
        raise HTTPException(status_code=400, detail=msg) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.post(
    "/{dialog_session_id}/respond",
    response_model=SocraticRespondResponse,
    dependencies=[Depends(require_jwt)],
)
async def socratic_respond(
    dialog_session_id: str,
    req: SocraticRespondRequest,
    principal: CurrentPrincipal,
) -> SocraticRespondResponse:
    """Submit a student response to a Socratic session."""
    try:
        session = await load_session(dialog_session_id)
        if session is None:
            raise HTTPException(status_code=404, detail="Dialog session not found")
        check_student_ownership(principal, session["student_id"])
        result = await respond_to_session(
            dialog_session_id=dialog_session_id,
            student_response=req.student_response,
        )
        return SocraticRespondResponse(**result)
    except HTTPException:
        raise
    except ValueError as exc:
        msg = str(exc)
        if "SESSION_NOT_FOUND" in msg:
            raise HTTPException(status_code=404, detail="Dialog session not found") from exc
        raise HTTPException(status_code=400, detail=msg) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc

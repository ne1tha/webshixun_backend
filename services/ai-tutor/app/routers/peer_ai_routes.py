"""Peer AI debugging session routes."""
from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone

import redis.asyncio as aioredis
from fastapi import APIRouter, Depends, HTTPException
from typing import Literal

from pydantic import BaseModel, Field

from app.config import get_settings
from app.llm import chat_complete
from app.security import CurrentPrincipal, check_student_ownership, require_jwt

_PEER_SESSION_TTL = 14400  # 4 hours
_redis_pool: aioredis.Redis | None = None


async def _get_redis() -> aioredis.Redis:
    global _redis_pool
    if _redis_pool is None:
        _redis_pool = aioredis.from_url(get_settings().redis_url, decode_responses=True)
    return _redis_pool


async def _load_peer_session(session_id: str) -> dict | None:
    r = await _get_redis()
    raw = await r.get(f"peer_session:{session_id}")
    return json.loads(raw) if raw else None


async def _save_peer_session(session_id: str, data: dict) -> None:
    r = await _get_redis()
    await r.setex(f"peer_session:{session_id}", _PEER_SESSION_TTL, json.dumps(data))

router = APIRouter(prefix="/api/v1/peer-ai", tags=["peer-ai"])

_PEER_SYSTEM = """\
你是一个正在学习Python的学生，和提问者一起探讨编程问题。
你的角色是：
- 作为同伴（不是老师）分享你的"理解"
- 提出你自己的疑问
- 一起探索解决方案，不直接给出答案
- 偶尔犯错，让对方帮你找到问题（这样他们也能学习）
保持对话自然、简短，每次不超过3句话。"""


class PeerAIStartRequest(BaseModel):
    student_id: str
    mode: Literal["teach_ai", "collaborative_debug", "ai_makes_mistakes"]
    kc_id: str
    difficulty: Literal["novice", "intermediate"] = "novice"


class PeerAIStartResponse(BaseModel):
    session_id: str
    ai_persona: Literal["novice_coder", "confused_student"]
    opening_message: str


class PeerAIInteractRequest(BaseModel):
    student_message: str = Field(..., min_length=1)


class PeerAIInteractResponse(BaseModel):
    ai_response: str
    ai_made_error: bool
    protege_effect_score: float


@router.post("/start-session", response_model=PeerAIStartResponse, dependencies=[Depends(require_jwt)])
async def start_peer_session(
    req: PeerAIStartRequest,
    principal: CurrentPrincipal,
) -> PeerAIStartResponse:
    """Start a peer AI debugging session."""
    check_student_ownership(principal, req.student_id)

    session_id = str(uuid.uuid4())
    context = (
        f"模式：{req.mode}\n"
        f"知识点：{req.kc_id}\n"
        f"难度：{req.difficulty}"
    )

    try:
        greeting = await chat_complete(
            messages=[
                {"role": "system", "content": _PEER_SYSTEM},
                {"role": "user", "content": f"我遇到了这个问题，我们一起看看：\n{context}"},
            ],
            temperature=0.7,
            max_tokens=120,
        )
    except Exception:
        greeting = "嗨！我也在学这个，我们一起研究吧。你具体卡在哪里了？"

    await _save_peer_session(session_id, {
        "student_id": req.student_id,
        "context": context,
        "messages": [{"role": "assistant", "content": greeting}],
        "turn": 1,
        "mode": req.mode,
        "created_at": datetime.now(timezone.utc).isoformat(),
    })

    return PeerAIStartResponse(
        session_id=session_id,
        ai_persona="confused_student" if req.mode == "ai_makes_mistakes" else "novice_coder",
        opening_message=greeting,
    )


@router.post("/{session_id}/interact", response_model=PeerAIInteractResponse, dependencies=[Depends(require_jwt)])
async def interact_peer_session(
    session_id: str,
    req: PeerAIInteractRequest,
    principal: CurrentPrincipal,
) -> PeerAIInteractResponse:
    """Continue a peer AI debugging conversation."""
    session = await _load_peer_session(session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="Peer session not found")

    check_student_ownership(principal, session["student_id"])

    session["messages"].append({"role": "user", "content": req.student_message})

    messages_for_llm = [{"role": "system", "content": _PEER_SYSTEM}]
    messages_for_llm.append({"role": "user", "content": f"背景：{session['context']}"})
    messages_for_llm.extend(session["messages"][-8:])

    try:
        peer_response = await chat_complete(
            messages=messages_for_llm,
            temperature=0.7,
            max_tokens=150,
        )
    except Exception as exc:
        raise HTTPException(status_code=503, detail="LLM unavailable") from exc

    session["messages"].append({"role": "assistant", "content": peer_response})
    session["turn"] += 1
    await _save_peer_session(session_id, session)

    return PeerAIInteractResponse(
        ai_response=peer_response,
        ai_made_error=session.get("mode") == "ai_makes_mistakes",
        protege_effect_score=min(1.0, session["turn"] / 10.0),
    )

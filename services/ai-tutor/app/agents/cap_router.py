"""CAP Router — LangGraph 0.2 capability router with Redis-backed session state.

Routes capability enum to sub-graphs:
  chat, socratic_debug, quiz, path_guide, misconception_probe
Gate node: capRouter → antiCopilot → socraticEngine
xai_explain: inline WHY-HOW-WHAT function (Miller 1990)
"""
from __future__ import annotations

import json
import logging
import uuid
from datetime import datetime, timezone
from typing import Any, Literal, TypedDict

import redis.asyncio as aioredis
from langgraph.checkpoint.redis.aio import AsyncRedisSaver
from langgraph.graph import END, StateGraph

from app.config import get_settings
from app.llm import chat_complete

logger = logging.getLogger(__name__)
settings = get_settings()

# ── Capability types ──────────────────────────────────────────────────────────

Capability = Literal["chat", "socratic_debug", "quiz", "path_guide", "misconception_probe"]

# ── xai_explain (Miller 1990 WHY-HOW-WHAT) ───────────────────────────────────

_XAI_SYSTEM = """\
You are an explainable AI tutor. Explain your response using the WHY-HOW-WHAT framework \
from Miller (1990) contrastive explanation theory:

WHY: Explain the causal reason — why this is the right approach vs alternatives.
HOW: Explain the process — how to apply this concept step by step.
WHAT: Explain the outcome — what the student should see/understand after applying this.

Keep each section concise (2-3 sentences). Output in this format:
WHY: ...
HOW: ...
WHAT: ..."""


async def xai_explain(
    decision: str,
    context: dict[str, Any],
) -> str:
    """Generate a Miller 1990 WHY-HOW-WHAT explanation for a tutor decision."""
    user = (
        f"Tutor decision: {decision}\n"
        f"Context: {json.dumps(context, ensure_ascii=False)[:1000]}\n\n"
        "Generate a WHY-HOW-WHAT explanation for this tutoring approach."
    )
    return await chat_complete(
        messages=[
            {"role": "system", "content": _XAI_SYSTEM},
            {"role": "user", "content": user},
        ],
        temperature=0.5,
        max_tokens=256,
    )


# ── LangGraph State ───────────────────────────────────────────────────────────


class CapRouterState(TypedDict):
    session_id: str
    student_id: str
    capability: str
    context: dict[str, Any]
    user_message: str
    response: str
    xai_explanation: str | None
    routed_to: str
    error: str | None


# ── Capability handler stubs ──────────────────────────────────────────────────

_CHAT_SYSTEM = """\
You are a helpful Python and data analysis tutor. Answer the student's question \
clearly and concisely. If the question involves code, provide working Python examples."""

_QUIZ_SYSTEM = """\
You are a quiz generator for Python and data analysis concepts. \
Generate a multiple-choice question with 4 options (A-D) and indicate the correct answer. \
Format: Question text, then A/B/C/D options, then "Correct: X"."""

_PATH_GUIDE_SYSTEM = """\
You are a learning path advisor for Python and data analysis. \
Based on the student's current knowledge and goals, recommend the next 3 topics to study \
and explain why each is important for their progression."""


async def _handle_chat(state: CapRouterState) -> dict[str, Any]:
    response = await chat_complete(
        messages=[
            {"role": "system", "content": _CHAT_SYSTEM},
            {"role": "user", "content": state["user_message"]},
        ],
        temperature=0.7,
        max_tokens=1024,
    )
    return {"response": response, "routed_to": "chat"}


async def _handle_socratic_debug(state: CapRouterState) -> dict[str, Any]:
    """Delegate to socratic engine — returns instructions for the router."""
    ctx = state.get("context", {})
    response = json.dumps(
        {
            "action": "start_socratic_session",
            "student_id": state["student_id"],
            "submission_id": ctx.get("submission_id", ""),
            "code": ctx.get("code", ""),
            "error_type": ctx.get("error_type", "logic_error"),
            "error_message": ctx.get("error_message", ""),
            "kc_id": ctx.get("kc_id", ""),
            "kc_name": ctx.get("kc_name", ""),
        }
    )
    return {"response": response, "routed_to": "socratic_debug"}


async def _handle_quiz(state: CapRouterState) -> dict[str, Any]:
    ctx = state.get("context", {})
    kc_name = ctx.get("kc_name", "Python programming")
    user = f"Generate a quiz question about: {kc_name}\nStudent level: {ctx.get('mastery_level', 'beginner')}"
    response = await chat_complete(
        messages=[
            {"role": "system", "content": _QUIZ_SYSTEM},
            {"role": "user", "content": user},
        ],
        temperature=0.8,
        max_tokens=512,
    )
    return {"response": response, "routed_to": "quiz"}


async def _handle_path_guide(state: CapRouterState) -> dict[str, Any]:
    ctx = state.get("context", {})
    user = (
        f"Student's current mastered concepts: {ctx.get('mastered_kcs', [])}\n"
        f"Learning goal: {ctx.get('goal', 'complete the Python course')}\n"
        f"Next 3 recommended topics?"
    )
    response = await chat_complete(
        messages=[
            {"role": "system", "content": _PATH_GUIDE_SYSTEM},
            {"role": "user", "content": user},
        ],
        temperature=0.5,
        max_tokens=512,
    )
    return {"response": response, "routed_to": "path_guide"}


async def _handle_misconception_probe(state: CapRouterState) -> dict[str, Any]:
    ctx = state.get("context", {})
    labels = ctx.get("misconception_labels", [])
    from app.agents.misconception_module import LABEL_META

    enriched = [
        {
            "label": lbl,
            "meta": LABEL_META.get(lbl, {"chinese_name": lbl, "description": ""}),
        }
        for lbl in labels
    ]
    probe_system = (
        "You are a Python tutor. Based on diagnosed misconceptions, generate a targeted "
        "question to check whether the student has overcome their specific misconception. "
        "Be Socratic — do not reveal the correct answer."
    )
    user = (
        f"Diagnosed misconceptions: {json.dumps(enriched, ensure_ascii=False)}\n"
        f"Student message: {state['user_message']}\n\n"
        "Generate ONE targeted probe question."
    )
    response = await chat_complete(
        messages=[
            {"role": "system", "content": probe_system},
            {"role": "user", "content": user},
        ],
        temperature=0.6,
        max_tokens=256,
    )
    return {"response": response, "routed_to": "misconception_probe"}


# ── Router node ───────────────────────────────────────────────────────────────

_CAPABILITY_HANDLERS = {
    "chat": _handle_chat,
    "socratic_debug": _handle_socratic_debug,
    "quiz": _handle_quiz,
    "path_guide": _handle_path_guide,
    "misconception_probe": _handle_misconception_probe,
}


async def router_node(state: CapRouterState) -> dict[str, Any]:
    """Route to the appropriate capability handler."""
    cap = state.get("capability", "chat")
    handler = _CAPABILITY_HANDLERS.get(cap, _handle_chat)
    try:
        result = await handler(state)
        return result
    except Exception as exc:
        logger.error("CAP router error for capability=%s: %s", cap, exc)
        return {"response": f"Error processing request: {exc}", "error": str(exc), "routed_to": cap}


async def xai_node(state: CapRouterState) -> dict[str, Any]:
    """Optional XAI explanation node."""
    ctx = state.get("context", {})
    if not ctx.get("include_xai"):
        return {"xai_explanation": None}
    try:
        explanation = await xai_explain(state.get("response", ""), ctx)
        return {"xai_explanation": explanation}
    except Exception as exc:
        logger.warning("XAI explain failed: %s", exc)
        return {"xai_explanation": None}


# ── Graph ─────────────────────────────────────────────────────────────────────


def build_cap_router_graph() -> StateGraph:
    graph = StateGraph(CapRouterState)

    graph.add_node("router", router_node)
    graph.add_node("xai", xai_node)

    graph.set_entry_point("router")
    graph.add_edge("router", "xai")
    graph.add_edge("xai", END)

    return graph


_compiled_cap_graph = None


async def get_cap_graph():
    global _compiled_cap_graph
    if _compiled_cap_graph is None:
        try:
            checkpointer = AsyncRedisSaver(redis_url=settings.redis_url)
            await checkpointer.asetup()
        except Exception:
            from langgraph.checkpoint.memory import MemorySaver
            checkpointer = MemorySaver()
        _compiled_cap_graph = build_cap_router_graph().compile(checkpointer=checkpointer)
    return _compiled_cap_graph


# ── Redis session helpers ─────────────────────────────────────────────────────


async def _get_redis() -> aioredis.Redis:
    return aioredis.from_url(settings.redis_url, decode_responses=True)


async def get_or_create_cap_session(
    student_id: str,
    session_id: str | None = None,
) -> str:
    """Return existing session_id or create a new one."""
    if session_id:
        r = await _get_redis()
        exists = await r.exists(f"cap:session:{session_id}")
        if exists:
            return session_id
    new_id = str(uuid.uuid4())
    r = await _get_redis()
    await r.setex(
        f"cap:session:{new_id}",
        3600 * 8,  # 8 hour session
        json.dumps(
            {
                "session_id": new_id,
                "student_id": student_id,
                "created_at": datetime.now(timezone.utc).isoformat(),
            }
        ),
    )
    return new_id


# ── High-level turn handler ───────────────────────────────────────────────────


async def handle_tutor_turn(
    student_id: str,
    capability: str,
    user_message: str,
    context: dict[str, Any] | None = None,
    session_id: str | None = None,
) -> dict[str, Any]:
    """Entry point for POST /api/v1/tutor/turn."""
    sid = await get_or_create_cap_session(student_id, session_id)

    initial_state: CapRouterState = {
        "session_id": sid,
        "student_id": student_id,
        "capability": capability,
        "context": context or {},
        "user_message": user_message,
        "response": "",
        "xai_explanation": None,
        "routed_to": "",
        "error": None,
    }

    config = {"configurable": {"thread_id": sid}}
    graph = await get_cap_graph()
    graph_input = (
        initial_state
        if session_id is None
        else {
            "session_id": sid,
            "student_id": student_id,
            "capability": capability,
            "context": context or {},
            "user_message": user_message,
        }
    )
    result = await graph.ainvoke(graph_input, config=config)

    return {
        "session_id": sid,
        "capability": capability,
        "response": result.get("response", ""),
        "routed_to": result.get("routed_to", capability),
        "xai_explanation": result.get("xai_explanation"),
        "error": result.get("error"),
        "suggested_next_capability": _suggest_next(capability, result),
    }


def _suggest_next(capability: str, result: dict[str, Any]) -> str | None:
    """Simple rule-based next capability suggestion."""
    suggestions = {
        "chat": "quiz",
        "quiz": "socratic_debug",
        "socratic_debug": "path_guide",
        "path_guide": "chat",
        "misconception_probe": "socratic_debug",
    }
    return suggestions.get(capability)

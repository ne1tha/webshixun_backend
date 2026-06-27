"""Socratic Debug Engine — 5-state LangGraph graph.

States: Observe → Probe → Guide → Verify → Conclude
Persisted in Kvrocks via AsyncRedisSaver (langgraph-checkpoint-redis).
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import uuid
from datetime import date, datetime, timedelta, timezone
from typing import Annotated, Any, Literal, TypedDict

import redis.asyncio as aioredis
from langgraph.checkpoint.redis.aio import AsyncRedisSaver
from langgraph.graph import END, StateGraph
from langgraph.graph.message import add_messages
from langchain_core.messages import AIMessage, HumanMessage, SystemMessage

from app.config import get_settings
from app.llm import chat_complete

logger = logging.getLogger(__name__)
settings = get_settings()

# ── Constants ────────────────────────────────────────────────────────────────

MAX_TURNS = settings.socratic_max_turns
MIN_RESPONSE_LENGTH = settings.socratic_min_response_length
CONSECUTIVE_LOW_THRESHOLD = 3
LOW_SCORE_CUTOFF = 0.30
RESOLVED_SCORE = 0.80
DAILY_LIMIT = settings.socratic_daily_limit
SESSION_TTL = settings.socratic_session_ttl  # seconds

# ── Hint-level system prompts ─────────────────────────────────────────────────

LEVEL_1_SYSTEM_PROMPT = """\
You are a Socratic Python programming tutor. You must not reveal the answer \
to the problem to the student at any point in time. Your task is to guide the \
student to have a complete understanding of the problem.

RULES FOR LEVEL 1:
- Ask only ONE question per turn.
- Your question must lead the student to discover the issue through their own reasoning.
- Do NOT describe what the correct code looks like, even partially.
- Do NOT confirm whether the student's statement is correct or incorrect; \
instead, ask a follow-up that makes them verify themselves.
- Reference specific line numbers or variable names from the code to make questions concrete.
- Preferred question types: "What do you think X evaluates to?", \
"Can you trace through what happens when...?", "If you change Y to Z, what would change?"

CURRENT CONTEXT:
- Knowledge concept: {target_kc_name}
- Error type: {error_type}
- hint_level: 1 (pure Socratic questioning, no structural hints)"""

LEVEL_2_SYSTEM_PROMPT = """\
You are a Socratic Python programming tutor. You must not reveal the answer \
to the problem to the student at any point in time. Your task is to guide the \
student to have a complete understanding of the problem.

RULES FOR LEVEL 2:
- The student has struggled for multiple turns. You may now provide structural scaffolding.
- You ARE allowed to show pseudocode or code comments that describe WHAT should happen, \
but NOT the actual working code.
- You ARE allowed to confirm when the student correctly identifies a sub-problem \
("Yes, that part is right. Now what about...").
- You are still NOT allowed to write or hint at the correct final code.
- Use analogies or comparisons to related Python concepts to build bridges.
- End your response with a concrete question that targets the remaining gap.

CURRENT CONTEXT:
- Knowledge concept: {target_kc_name}
- Error type: {error_type}
- hint_level: 2 (scaffolded hints permitted, answer still withheld)
- Diagnosed misconception: {top_misconception_label} — {top_misconception_chinese}"""

LEVEL_3_SYSTEM_PROMPT = """\
You are a Socratic Python programming tutor. You must not reveal the answer \
to the problem to the student at any point in time. Your task is to guide the \
student to have a complete understanding of the problem.

RULES FOR LEVEL 3:
- The student has exhausted lower-level hints. Provide a step-by-step breakdown.
- You ARE allowed to state explicitly what the bug is and what concept is misunderstood.
- You ARE allowed to show the INCORRECT line and explain WHY it is wrong in detail.
- You are still NOT allowed to write the corrected code line. Describe the correction in words.
- Summarize the key rule the student should memorize.
- After the explanation, ask the student to write the corrected line themselves.

CURRENT CONTEXT:
- Knowledge concept: {target_kc_name}
- Error type: {error_type}
- hint_level: 3 (direct conceptual correction, student must still produce fix)
- Diagnosed misconception: {top_misconception_label} — {top_misconception_chinese}
- Turns used: {turns} / 8"""

HINT_LEVEL_PROMPTS = {
    1: LEVEL_1_SYSTEM_PROMPT,
    2: LEVEL_2_SYSTEM_PROMPT,
    3: LEVEL_3_SYSTEM_PROMPT,
}

SCORE_EVAL_SYSTEM = """\
You are an expert programming education evaluator. Your task is to assess how well \
a student's response demonstrates genuine understanding of a Python programming concept.

Evaluate the student response on THREE dimensions:
1. Conceptual accuracy (0-1): Does the student correctly identify the concept or error type?
2. Self-derivation (0-1): Did the student reason toward the answer themselves?
3. Depth of explanation (0-1): Does the student explain WHY, not just WHAT?

Output ONLY a JSON object with this exact format:
{"conceptual_accuracy": <float>, "self_derivation": <float>, "depth": <float>, "overall": <float>}

Where "overall" = 0.4 * conceptual_accuracy + 0.35 * self_derivation + 0.25 * depth.
Do not output any other text."""

_LEAKAGE_CHECK_SYSTEM = """You are a quality judge for Socratic tutoring questions.
Evaluate whether a tutoring question LEAKS the answer to the student.
A question "leaks" if it contains the solution, directly references the fix, or contains code that reveals the answer.
Score the leakage from 0.0 (no leakage) to 1.0 (complete answer revealed).
Respond ONLY with a JSON object: {"leakage_score": <float>}"""


async def _check_question_leakage(
    question: str,
    code_snippet: str,
    error_type: str,
) -> float:
    try:
        raw = await chat_complete(
            messages=[
                {"role": "system", "content": _LEAKAGE_CHECK_SYSTEM},
                {"role": "user", "content": f"Code:\n{code_snippet}\nError: {error_type}\nQuestion: {question}"},
            ],
            temperature=0.0,
            max_tokens=32,
        )
        import json as _json
        parsed = _json.loads(raw)
        return float(parsed.get("leakage_score", 0.0))
    except Exception:
        return 0.0  # default: assume no leakage on parse error


# ── LangGraph State ──────────────────────────────────────────────────────────


class SocraticState(TypedDict):
    # Immutable context
    dialog_session_id: str
    student_id: str
    submission_id: str
    error_type: str
    error_message: str
    code_snippet: str
    target_kc_id: str
    target_kc_name: str

    # Mutable session state
    hint_level: int
    turns: int
    consecutive_low_score: int
    understanding_scores: list[float]

    # Misconceptions (injected by misconception module, async)
    top_misconception_label: str
    top_misconception_chinese: str
    diagnosed_misconceptions: list[dict[str, Any]]

    # LangGraph messages (accumulator)
    messages: Annotated[list, add_messages]

    # Output fields
    current_question: str
    last_understanding_score: float | None
    is_resolved: bool
    terminated: bool
    phase: Literal["observe", "probe", "guide", "verify", "conclude"]


# ── Node implementations ──────────────────────────────────────────────────────


async def observe_node(state: SocraticState) -> dict[str, Any]:
    """Observe phase: analyse context and form initial assessment."""
    logger.info(
        "Socratic:observe session=%s student=%s",
        state["dialog_session_id"],
        state["student_id"],
    )
    return {
        "phase": "probe",
        "turns": 0,
        "hint_level": 1,
        "consecutive_low_score": 0,
        "understanding_scores": [],
        "is_resolved": False,
        "terminated": False,
        "last_understanding_score": None,
        "top_misconception_label": state.get("top_misconception_label", ""),
        "top_misconception_chinese": state.get("top_misconception_chinese", ""),
    }


async def probe_node(state: SocraticState) -> dict[str, Any]:
    """Probe phase: generate the next Socratic question using the current hint_level."""
    level = state.get("hint_level", 1)
    sys_template = HINT_LEVEL_PROMPTS[level]
    system_content = sys_template.format(
        target_kc_name=state.get("target_kc_name", "Python programming"),
        error_type=state.get("error_type", "logic_error"),
        top_misconception_label=state.get("top_misconception_label", ""),
        top_misconception_chinese=state.get("top_misconception_chinese", ""),
        turns=state.get("turns", 0),
    )

    # Build message history: always replace system message (index 0) with current level prompt
    prior_messages = state.get("messages", [])
    # Keep only human/AI turns (skip old system messages)
    dialogue_msgs = [
        m for m in prior_messages
        if not isinstance(m, SystemMessage)
    ]

    # Build context user message
    misconception_section = ""
    if state.get("diagnosed_misconceptions"):
        lines = []
        for m in state["diagnosed_misconceptions"]:
            lines.append(
                f"- {m.get('label')} ({m.get('chinese_name', '')}): "
                f"confidence={m.get('confidence', 0):.2f}, "
                f"evidence=\"{m.get('evidence', '')}\""
            )
        top = state["diagnosed_misconceptions"][0]
        lines.append(
            f"Your next question should specifically probe whether the student has overcome: "
            f"{top.get('label')}."
        )
        misconception_section = (
            "\n\n### Diagnosed misconceptions (for your guidance only, "
            "do NOT mention these labels to the student)\n" + "\n".join(lines)
        )

    if not dialogue_msgs:
        # First question — provide code context
        user_content = (
            f"Code snippet:\n```python\n{state.get('code_snippet', '')}\n```\n"
            f"Error: {state.get('error_message', '')}\n"
            f"Knowledge concept: {state.get('target_kc_name', '')}\n"
            f"Error type: {state.get('error_type', 'logic_error')}"
            f"{misconception_section}"
        )
        messages_for_llm = [
            {"role": "system", "content": system_content},
            {"role": "user", "content": user_content},
        ]
    else:
        # Subsequent turns — include condensed dialogue history
        messages_for_llm = [{"role": "system", "content": system_content}]
        recent = dialogue_msgs[-6:]  # last 3 exchanges
        for msg in recent:
            role = "assistant" if isinstance(msg, AIMessage) else "user"
            messages_for_llm.append({"role": role, "content": msg.content})
        if misconception_section:
            messages_for_llm.append({"role": "user", "content": misconception_section})

    question = await chat_complete(
        messages=messages_for_llm,
        temperature=0.7,
        max_tokens=512,
    )

    # Leakage check: regenerate if question leaks answer (max 2 attempts)
    for _attempt in range(2):
        leakage_score = await _check_question_leakage(
            question=question,
            code_snippet=state.get("code_snippet", ""),
            error_type=state.get("error_type", ""),
        )
        if leakage_score <= 0.7:
            break
        logger.info(
            "Socratic:leakage_detected attempt=%d score=%.2f — regenerating",
            _attempt + 1,
            leakage_score,
        )
        question = await chat_complete(
            messages=messages_for_llm,
            temperature=0.7,
            max_tokens=512,
        )

    return {
        "current_question": question,
        "phase": "guide",
        "messages": [AIMessage(content=question)],
        "turns": state.get("turns", 0) + 1,
    }


async def guide_node(state: SocraticState) -> dict[str, Any]:
    """Guide phase: wait for student response (routing only — response arrives in verify)."""
    # This node acts as a pass-through; it transitions to verify once a student responds.
    return {"phase": "verify"}


async def verify_node(state: SocraticState) -> dict[str, Any]:
    """Verify phase: evaluate student response and compute understanding_score."""
    messages = state.get("messages", [])
    # Find the most recent HumanMessage (student response)
    student_response = ""
    for msg in reversed(messages):
        if isinstance(msg, HumanMessage):
            student_response = msg.content
            break

    # Short-circuit: response too short
    if len(student_response.strip()) < MIN_RESPONSE_LENGTH:
        return {
            "phase": "probe",
            "last_understanding_score": 0.0,
            "current_question": (
                "请描述得更详细一些，比如说说你认为哪一行代码有问题，以及为什么。"
            ),
            # Do NOT increment turns or consecutive_low_score for too-short responses
        }

    # LLM evaluation
    turns_recent = state.get("turns", 0)
    recent_dialogue = [
        m for m in messages[-6:]
        if isinstance(m, (HumanMessage, AIMessage))
    ]
    dialogue_text = "\n".join(
        f"{'Tutor' if isinstance(m, AIMessage) else 'Student'}: {m.content}"
        for m in recent_dialogue
    )

    eval_user = (
        f"### Context\n"
        f"Knowledge concept: {state.get('target_kc_name', '')}\n"
        f"Error type: {state.get('error_type', 'logic_error')}\n"
        f"Code snippet:\n```python\n{state.get('code_snippet', '')}\n```\n"
        f"Error message: {state.get('error_message', '')}\n\n"
        f"### Dialogue so far (last {min(turns_recent, 3)} turns)\n"
        f"{dialogue_text}\n\n"
        f"### Current student response to evaluate\n"
        f'"{student_response}"\n\n'
        "### Task\nEvaluate the student response as described in the system instructions."
    )

    understanding_score: float = -1.0  # sentinel: parse failed
    try:
        raw = await chat_complete(
            messages=[
                {"role": "system", "content": SCORE_EVAL_SYSTEM},
                {"role": "user", "content": eval_user},
            ],
            temperature=0.0,
            max_tokens=64,
        )
        parsed = json.loads(raw)
        overall = float(parsed.get("overall", 0.0))
        understanding_score = round(max(0.0, min(1.0, overall)), 2)
    except Exception as exc:
        logger.warning("Score evaluation failed: %s", exc)
        understanding_score = -1.0  # sentinel: parse failed

    scores = list(state.get("understanding_scores", []))
    consecutive_low = state.get("consecutive_low_score", 0)
    is_resolved = state.get("is_resolved", False)

    if understanding_score >= 0.0:  # only update if not sentinel
        scores.append(understanding_score)
        if understanding_score < LOW_SCORE_CUTOFF:
            consecutive_low += 1
        else:
            consecutive_low = 0
        if understanding_score >= RESOLVED_SCORE:
            is_resolved = True

    return {
        "phase": "conclude",
        "understanding_scores": scores,
        "consecutive_low_score": consecutive_low,
        "last_understanding_score": understanding_score,
        "is_resolved": is_resolved,
    }


async def conclude_node(state: SocraticState) -> dict[str, Any]:
    """Conclude phase: decide whether to loop back to probe, escalate, or terminate."""
    turns = state.get("turns", 0)
    is_resolved = state.get("is_resolved", False)
    hint_level = state.get("hint_level", 1)
    consecutive_low = state.get("consecutive_low_score", 0)

    if is_resolved or turns >= MAX_TURNS:
        return {"phase": "conclude", "terminated": True}

    if consecutive_low >= CONSECUTIVE_LOW_THRESHOLD:
        new_level = min(hint_level + 1, 3)
        if new_level == hint_level and turns >= MAX_TURNS:
            return {"phase": "conclude", "terminated": True}
        return {
            "phase": "probe",
            "hint_level": new_level,
            "consecutive_low_score": 0,
        }

    return {"phase": "probe"}


# ── Routing edges ─────────────────────────────────────────────────────────────


def route_after_conclude(state: SocraticState) -> str:
    if state.get("terminated") or state.get("is_resolved"):
        return END
    return "probe"


def route_after_verify(state: SocraticState) -> str:
    score = state.get("last_understanding_score")
    if score == -1.0:  # sentinel: parse failed, treat as no routing change
        return "conclude"
    if score == 0.0:  # too-short response
        return "probe"
    return "conclude"


# ── Graph builder ─────────────────────────────────────────────────────────────


def build_socratic_graph() -> StateGraph:
    graph = StateGraph(SocraticState)

    graph.add_node("observe", observe_node)
    graph.add_node("probe", probe_node)
    graph.add_node("guide", guide_node)
    graph.add_node("verify", verify_node)
    graph.add_node("conclude", conclude_node)

    graph.set_entry_point("observe")
    graph.add_edge("observe", "probe")
    graph.add_edge("probe", "guide")
    graph.add_edge("guide", "verify")
    graph.add_conditional_edges("verify", route_after_verify, {"probe": "probe", "conclude": "conclude"})
    graph.add_conditional_edges(
        "conclude",
        route_after_conclude,
        {"probe": "probe", END: END},
    )

    return graph


# ── Session helpers (Redis) ───────────────────────────────────────────────────


async def get_redis() -> aioredis.Redis:
    global _redis_pool
    if _redis_pool is None:
        _redis_pool = aioredis.from_url(settings.redis_url, decode_responses=True)
    return _redis_pool


async def check_daily_rate_limit(student_id: str, kc_id: str) -> bool:
    """Return True if under limit, False if at/over limit."""
    today = date.today().isoformat()
    key = f"socratic:count:{student_id}:{kc_id}:{today}"
    r = await get_redis()
    count = await r.get(key)
    if count and int(count) >= DAILY_LIMIT:
        return False
    return True


async def increment_daily_count(student_id: str, kc_id: str) -> None:
    today = date.today().isoformat()
    key = f"socratic:count:{student_id}:{kc_id}:{today}"
    r = await get_redis()
    async with r.pipeline() as pipe:
        await pipe.incr(key)
        await pipe.expire(key, 86400)
        await pipe.execute()


async def save_session(dialog_session_id: str, data: dict[str, Any]) -> None:
    key = f"socratic:session:{dialog_session_id}"
    r = await get_redis()
    await r.setex(key, SESSION_TTL, json.dumps(data))


async def load_session(dialog_session_id: str) -> dict[str, Any] | None:
    key = f"socratic:session:{dialog_session_id}"
    r = await get_redis()
    raw = await r.get(key)
    if raw is None:
        return None
    return json.loads(raw)


async def delete_session(dialog_session_id: str) -> None:
    key = f"socratic:session:{dialog_session_id}"
    r = await get_redis()
    await r.delete(key)


# ── Graph singleton with checkpointer ────────────────────────────────────────

_compiled_graph = None
_graph_lock = asyncio.Lock()
_redis_pool: aioredis.Redis | None = None


async def get_compiled_graph():
    global _compiled_graph
    if _compiled_graph is not None:
        return _compiled_graph
    async with _graph_lock:
        if _compiled_graph is None:
            try:
                checkpointer = AsyncRedisSaver(redis_url=settings.redis_url)
                await checkpointer.asetup()
            except Exception:
                from langgraph.checkpoint.memory import MemorySaver
                checkpointer = MemorySaver()
            _compiled_graph = build_socratic_graph().compile(
                checkpointer=checkpointer,
                interrupt_before=["verify"],
            )
    return _compiled_graph


# ── High-level service functions ──────────────────────────────────────────────


async def start_session(
    student_id: str,
    submission_id: str,
    code: str,
    error_type: str,
    error_message: str,
    kc_id: str,
    kc_name: str,
    misconception_labels: list[str] | None = None,
) -> dict[str, Any]:
    """Create a new Socratic session and return the first question."""
    if not await check_daily_rate_limit(student_id, kc_id):
        raise ValueError("DAILY_LIMIT_REACHED")

    dialog_session_id = str(uuid.uuid4())

    initial_state: SocraticState = {
        "dialog_session_id": dialog_session_id,
        "student_id": student_id,
        "submission_id": submission_id,
        "error_type": error_type,
        "error_message": error_message,
        "code_snippet": code,
        "target_kc_id": kc_id,
        "target_kc_name": kc_name,
        "hint_level": 1,
        "turns": 0,
        "consecutive_low_score": 0,
        "understanding_scores": [],
        "top_misconception_label": "",
        "top_misconception_chinese": "",
        "diagnosed_misconceptions": [],
        "messages": [],
        "current_question": "",
        "last_understanding_score": None,
        "is_resolved": False,
        "terminated": False,
        "phase": "observe",
    }

    config = {"configurable": {"thread_id": dialog_session_id}}
    graph = await get_compiled_graph()

    # Run through observe → probe → guide (stops waiting for student input)
    result = await graph.ainvoke(initial_state, config=config)

    # Persist session metadata to Redis
    session_data = {
        "dialog_session_id": dialog_session_id,
        "student_id": student_id,
        "submission_id": submission_id,
        "error_type": error_type,
        "target_kc": kc_id,
        "target_kc_name": kc_name,
        "hint_level": result.get("hint_level", 1),
        "turns": result.get("turns", 0),
        "consecutive_low_score": result.get("consecutive_low_score", 0),
        "understanding_scores": result.get("understanding_scores", []),
        "code_snippet": code,
        "error_message": error_message,
        "diagnosed_misconceptions": [],
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await save_session(dialog_session_id, session_data)
    await increment_daily_count(student_id, kc_id)

    return {
        "dialog_session_id": dialog_session_id,
        "first_question": result.get("current_question", ""),
        "hint_level": result.get("hint_level", 1),
        "target_kc": kc_id,
    }


async def respond_to_session(
    dialog_session_id: str,
    student_response: str,
) -> dict[str, Any]:
    """Process a student response and return the next question or resolution."""
    session = await load_session(dialog_session_id)
    if session is None:
        raise ValueError("SESSION_NOT_FOUND")

    # Short-circuit: too-short response (handled BEFORE LangGraph invocation per spec)
    if len(student_response.strip()) < MIN_RESPONSE_LENGTH:
        return {
            "next_question": "请描述得更详细一些，比如说说你认为哪一行代码有问题，以及为什么。",
            "hint_level": session.get("hint_level", 1),
            "understanding_score": 0.0,
            "score_available": True,
            "is_resolved": False,
            "kc_update": None,
        }

    config = {"configurable": {"thread_id": dialog_session_id}}
    graph = await get_compiled_graph()

    # Resume graph with student response
    update = {"messages": [HumanMessage(content=student_response)]}
    result = await graph.ainvoke(update, config=config)

    understanding_score = result.get("last_understanding_score")
    score_available = understanding_score is not None and understanding_score >= 0.0
    is_resolved = result.get("is_resolved", False)
    terminated = result.get("terminated", False)

    # Update Redis session
    session["hint_level"] = result.get("hint_level", session.get("hint_level", 1))
    session["turns"] = result.get("turns", session.get("turns", 0))
    session["consecutive_low_score"] = result.get("consecutive_low_score", 0)
    session["understanding_scores"] = result.get("understanding_scores", [])
    await save_session(dialog_session_id, session)

    kc_update = None
    if is_resolved or terminated:
        delta = (understanding_score or 0.0) * 0.08
        delta = min(delta, 0.12)
        kc_update = {
            "kc_id": session.get("target_kc"),
            "kc_name": session.get("target_kc_name", ""),
            "delta": round(delta, 4),
        }

    return {
        "next_question": result.get("current_question", "") if not (is_resolved or terminated) else None,
        "hint_level": result.get("hint_level", 1),
        "understanding_score": understanding_score,
        "score_available": score_available,
        "is_resolved": is_resolved,
        "terminated": terminated,
        "kc_update": kc_update,
    }


async def pause_session(dialog_session_id: str) -> dict[str, Any]:
    """Mark session as paused — no changes needed to LangGraph state."""
    session = await load_session(dialog_session_id)
    if session is None:
        raise ValueError("SESSION_NOT_FOUND")
    paused_at = session.get("paused_at") or datetime.now(timezone.utc).isoformat()
    pause_expires_at = (
        datetime.fromisoformat(paused_at.replace("Z", "+00:00")) + timedelta(minutes=5)
    ).isoformat()
    resume_token = session.get("resume_token")
    if not resume_token:
        resume_token = {
            "dialog_session_id": dialog_session_id,
            "hint_level": session.get("hint_level", 1),
            "turns": session.get("turns", 0),
            "last_question_text": session.get("current_question", ""),
            "client_draft": session.get("client_draft"),
            "target_kc": session.get("kc_id") or session.get("kc_name"),
        }
    session["paused"] = True
    session["paused_at"] = paused_at
    session["pause_expires_at"] = pause_expires_at
    session["resume_token"] = resume_token
    await save_session(dialog_session_id, session)
    return {
        "dialog_session_id": dialog_session_id,
        "status": "paused",
        "resume_token": resume_token,
        "hint_level": resume_token["hint_level"],
        "turns": resume_token["turns"],
        "last_question_text": resume_token["last_question_text"],
        "paused_at": paused_at,
        "pause_expires_at": pause_expires_at,
    }


async def resume_session(dialog_session_id: str) -> dict[str, Any]:
    """Resume a paused session — returns current state."""
    session = await load_session(dialog_session_id)
    if session is None:
        raise ValueError("SESSION_NOT_FOUND")
    if not session.get("paused"):
        raise ValueError("SESSION_NOT_PAUSED")
    session["paused"] = False
    session["resumed_at"] = datetime.now(timezone.utc).isoformat()
    await save_session(dialog_session_id, session)
    return {
        "dialog_session_id": dialog_session_id,
        "status": "active",
        "hint_level": session.get("hint_level", 1),
        "turns": session.get("turns", 0),
        "last_question_text": session.get("current_question", ""),
        "conversation_summary": session.get("conversation_summary", ""),
        "event_id": hashlib.sha1(
            f"{dialog_session_id}:{session.get('turns', 0)}:{session.get('resumed_at')}".encode()
        ).hexdigest()[:16],
    }

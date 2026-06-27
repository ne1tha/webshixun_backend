"""Anti-Copilot Gate — Three-phase temporal barrier with gate_score formula.

Phases: IndependentPhase → GuidedPhase → AIAssistedPhase
Gate: gate_score = 0.50 × session_score + 0.50 × history_score
Threshold: 0.40 (BLOCKS below this value)
EMA: α=0.30, stored in student.profile_json
Probe types: rule-based (no LLM)
"""
from __future__ import annotations

import json
import logging
import time
import uuid
from datetime import datetime, timezone
from typing import Any

import redis.asyncio as aioredis
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine, async_sessionmaker

from app.config import get_settings

logger = logging.getLogger(__name__)
settings = get_settings()
_redis_pool: aioredis.Redis | None = None

# ── Constants ────────────────────────────────────────────────────────────────

EMA_ALPHA = settings.anti_copilot_ema_alpha  # 0.30
GATE_THRESHOLD = settings.anti_copilot_gate_threshold  # 0.40
DEFAULT_INDEPENDENT_PHASE_MINUTES = settings.anti_copilot_independent_phase_minutes


# ── independent_progress_score formula ───────────────────────────────────────


def compute_session_score(T: float, D: float, C: float) -> float:
    """Compute independent_progress_score for one session.

    Args:
        T: Time ratio — actual_independent_minutes / expected_minutes, clipped [0,1]
        D: Code diff ratio — lines_added / max(lines_added + lines_unchanged, 1)
        C: Complexity ratio — min(cyclomatic_complexity / expected_complexity, 1.0)

    Returns:
        Score clipped to [0.0, 1.0]
    """
    T = max(0.0, min(1.0, T))
    D = max(0.0, min(1.0, D))
    C = max(0.0, min(1.0, C))
    raw = 0.40 * T + 0.40 * D + 0.20 * C
    return round(max(0.0, min(1.0, raw)), 4)


# ── Gate formula ──────────────────────────────────────────────────────────────


def compute_gate_score(session_score: float, history_score: float | None) -> float:
    """Compute gate_score from session and history scores.

    When history_score is None (first submission), gate_score = session_score.
    """
    if history_score is None:
        return round(session_score, 4)
    return round(0.50 * session_score + 0.50 * history_score, 4)


# ── Probe type selection (rule-based, no LLM) ─────────────────────────────────

PROBE_TEXTS = {
    "time_probe": (
        "你只花了不到5分钟在这道题上。在让我帮你之前，先写下你对这道题的第一个想法——"
        "哪怕只是一句话：你打算用什么数据结构来存储输入？"
    ),
    "code_output_probe": (
        "我看到你还没有写任何代码。不需要完整，先写出函数签名和你认为需要的参数——"
        "比如 `def solve(nums: list) -> int:`，从这里开始。"
    ),
    "complexity_probe": (
        "你的代码目前只有顺序语句，没有分支或循环。"
        "想一想：这道题在什么情况下输入会不同？"
        "写一个 `if` 分支来处理其中一种情况，再来找我。"
    ),
    "general_probe": (
        "在我介入之前，我需要看到你的独立尝试。请完成以下两件事："
        "①用注释写出你的解题思路（3行以内）；"
        "②写出至少一个处理输入的代码片段，不管对不对。完成后再点'需要提示'。"
    ),
}


def select_probe_type(T: float, D: float, C: float) -> tuple[str, str]:
    """Return (probe_type, probe_question) based on bottleneck signal.

    Rules (checked in priority order per design doc §3.5.3):
      T < 0.30 → time probe
      D < 0.10 → code output probe
      C < 0.20 and D >= 0.10 → complexity probe
      else → general probe
    """
    if T < 0.30:
        return "time_probe", PROBE_TEXTS["time_probe"]
    if D < 0.10:
        return "code_output_probe", PROBE_TEXTS["code_output_probe"]
    if C < 0.20 and D >= 0.10:
        return "complexity_probe", PROBE_TEXTS["complexity_probe"]
    return "general_probe", PROBE_TEXTS["general_probe"]


# ── Redis helpers ─────────────────────────────────────────────────────────────


async def _get_redis() -> aioredis.Redis:
    global _redis_pool
    if _redis_pool is None:
        _redis_pool = aioredis.from_url(settings.redis_url, decode_responses=True)
    return _redis_pool


async def create_anti_copilot_session(
    student_id: str,
    task_id: str,
    independent_phase_minutes: int | None = None,
    deadline_epoch: int | None = None,
) -> dict[str, Any]:
    """Create a new anti-copilot session in Redis and return session info."""
    session_id = str(uuid.uuid4())
    now = datetime.now(timezone.utc).isoformat()
    minutes = independent_phase_minutes or DEFAULT_INDEPENDENT_PHASE_MINUTES

    session_data = {
        "session_id": session_id,
        "student_id": student_id,
        "task_id": task_id,
        "phase": "independent",
        "independent_started_at": now,
        "guided_started_at": None,
        "ai_assisted_started_at": None,
        "guided_hints_used": 0,
        "ai_requests_count": 0,
        "paste_events_count": 0,
        "independent_phase_minutes": minutes,
        # Signal scores (set at hint-request time)
        "T": 0.0,
        "D": 0.0,
        "C": 0.0,
    }

    r = await _get_redis()
    key = f"anti_copilot:{session_id}"
    if deadline_epoch is not None:
        ttl = max(1, deadline_epoch - int(time.time()))
    else:
        ttl = minutes * 60 + 3600  # default: phase duration + 1h buffer
    await r.setex(key, ttl, json.dumps(session_data))

    return {
        "session_id": session_id,
        "independent_phase_duration_minutes": minutes,
        "ai_assist_unlocked": False,
        "phase": "independent",
    }


async def load_anti_copilot_session(session_id: str) -> dict[str, Any] | None:
    r = await _get_redis()
    key = f"anti_copilot:{session_id}"
    raw = await r.get(key)
    if raw is None:
        return None
    return json.loads(raw)


async def save_anti_copilot_session(session_id: str, data: dict[str, Any]) -> None:
    r = await _get_redis()
    key = f"anti_copilot:{session_id}"
    ttl = await r.ttl(key)
    if ttl <= 0:  # -2=not exists, -1=no expiry, 0=expired
        ttl = 3600
    await r.setex(key, ttl, json.dumps(data))


# ── DB helper — read/write student.profile_json ───────────────────────────────

_engine = None
_async_session: async_sessionmaker | None = None


def _get_engine():
    global _engine, _async_session
    if _engine is None:
        _engine = create_async_engine(settings.database_url, pool_pre_ping=True)
        _async_session = async_sessionmaker(_engine, expire_on_commit=False)
    return _engine, _async_session


async def get_history_score(student_id: str) -> float | None:
    """Read independent_progress_score from student.profile_json."""
    _, session_factory = _get_engine()
    async with session_factory() as db:
        result = await db.execute(
            text(
                "SELECT profile_json->>'independent_progress_score' AS score "
                "FROM student WHERE id = :sid"
            ),
            {"sid": student_id},
        )
        row = result.fetchone()
        if row is None or row.score is None:
            return None
        try:
            return float(row.score)
        except (TypeError, ValueError):
            return None


async def update_ema_score(db: AsyncSession, student_id: str, session_score: float) -> float:
    """Update student.profile_json.independent_progress_score with EMA.

    Uses SELECT FOR UPDATE to prevent concurrent updates.
    Returns the new EMA score.
    """
    result = await db.execute(
        text(
            "SELECT profile_json->>'independent_progress_score' AS score "
            "FROM student WHERE id = :sid FOR UPDATE"
        ),
        {"sid": student_id},
    )
    row = result.fetchone()
    if row is None:
        raise ValueError(f"student {student_id} not found")

    raw = row.score
    old_score: float = float(raw) if raw is not None else session_score

    new_score = round(EMA_ALPHA * session_score + (1 - EMA_ALPHA) * old_score, 4)

    await db.execute(
        text(
            "UPDATE student "
            "SET profile_json = ("
            "    jsonb_set("
            "        COALESCE(profile_json::jsonb, '{}'), "
            "        '{independent_progress_score}', "
            "        cast(:new_score_str as jsonb), "
            "        true"
            "    )::json"
            ") "
            "WHERE id = :sid"
        ),
        {"new_score_str": str(new_score), "sid": student_id},
    )
    await db.flush()
    return new_score


# ── Gate evaluation ───────────────────────────────────────────────────────────


async def evaluate_gate(
    student_id: str,
    session_id: str,
    T: float,
    D: float,
    C: float,
) -> dict[str, Any]:
    """Evaluate the anti-copilot gate. Returns gate decision dict.

    If gate_score < GATE_THRESHOLD, returns:
        {"allowed": False, "gate_score": ..., "probe_type": ..., "probe_question": ...}
    If gate_score >= GATE_THRESHOLD, returns:
        {"allowed": True, "gate_score": ..., "hint_type": "ai_assist"}
    """
    session_score = compute_session_score(T, D, C)
    history_score = await get_history_score(student_id)
    gate_score = compute_gate_score(session_score, history_score)

    # Update session signals
    session = await load_anti_copilot_session(session_id)
    if session:
        session["T"] = T
        session["D"] = D
        session["C"] = C
        await save_anti_copilot_session(session_id, session)

    if gate_score < GATE_THRESHOLD:
        probe_type, probe_question = select_probe_type(T, D, C)
        return {
            "allowed": False,
            "gate_score": gate_score,
            "probe_type": probe_type,
            "probe_question": probe_question,
        }

    # Unlock AI assist phase
    if session and session.get("phase") == "guided":
        session["phase"] = "ai_assisted"
        session["ai_assisted_started_at"] = datetime.now(timezone.utc).isoformat()
        session["ai_requests_count"] = session.get("ai_requests_count", 0) + 1
        await save_anti_copilot_session(session_id, session)

    return {
        "allowed": True,
        "gate_score": gate_score,
        "hint_type": "ai_assist",
    }


async def submit_session(
    session_id: str,
    student_id: str,
    T: float,
    D: float,
    C: float,
) -> dict[str, Any]:
    """Persist the final independent-progress EMA for a submit action."""
    session = await load_anti_copilot_session(session_id)
    if session is None:
        raise ValueError("SESSION_NOT_FOUND")
    if session.get("student_id") != student_id:
        raise PermissionError("SESSION_FORBIDDEN")

    session_score = compute_session_score(T, D, C)
    _, session_factory = _get_engine()
    async with session_factory() as db:
        async with db.begin():
            ema_score = await update_ema_score(db, student_id, session_score)

    session["T"] = T
    session["D"] = D
    session["C"] = C
    session["submitted_at"] = datetime.now(timezone.utc).isoformat()
    session["session_score"] = session_score
    session["ema_score"] = ema_score
    await save_anti_copilot_session(session_id, session)

    return {
        "submitted": True,
        "session_score": session_score,
        "ema_score": ema_score,
    }


async def request_hint(
    session_id: str,
    student_id: str,
    current_code: str,
    question: str,
    T: float,
    D: float,
    C: float,
) -> dict[str, Any]:
    """Process a hint request through the gate.

    Returns hint response or gate-rejection probe.
    """
    session = await load_anti_copilot_session(session_id)
    if session is None:
        raise ValueError("SESSION_NOT_FOUND")

    # Ownership check
    if session.get("student_id") != student_id:
        raise PermissionError("SESSION_FORBIDDEN")

    phase = session.get("phase", "independent")

    # Check if independent phase is still active (temporal barrier)
    if phase == "independent":
        started = session.get("independent_started_at")
        if started:
            elapsed = (
                datetime.now(timezone.utc)
                - datetime.fromisoformat(started.replace("Z", "+00:00"))
            ).total_seconds() / 60.0
            if elapsed < session.get("independent_phase_minutes", DEFAULT_INDEPENDENT_PHASE_MINUTES):
                return {
                    "allowed": False,
                    "gate_score": 0.0,
                    "probe_type": "time_probe",
                    "probe_question": (
                        f"独立思考阶段还剩 {session['independent_phase_minutes'] - int(elapsed)} 分钟。"
                        "请先自己尝试，计时结束后再请求提示。"
                    ),
                    "hints_remaining": 3,
                }
        # Transition to guided phase
        session["phase"] = "guided"
        session["guided_started_at"] = datetime.now(timezone.utc).isoformat()
        phase = "guided"
        await save_anti_copilot_session(session_id, session)

    # Evaluate gate
    gate_result = await evaluate_gate(student_id, session_id, T, D, C)

    if not gate_result["allowed"]:
        return {**gate_result, "hints_remaining": max(0, 3 - session.get("guided_hints_used", 0))}

    # Guided phase: return socratic hint (no LLM per design — use Socratic text)
    session["guided_hints_used"] = session.get("guided_hints_used", 0) + 1
    hints_used = session["guided_hints_used"]
    await save_anti_copilot_session(session_id, session)

    # Unlock AI assist after 3 hints
    if hints_used >= 3:
        session["phase"] = "ai_assisted"
        session["ai_assisted_started_at"] = datetime.now(timezone.utc).isoformat()
        await save_anti_copilot_session(session_id, session)

    hint_type = "step_guide" if hints_used >= 3 else ("pseudo_code" if hints_used == 2 else "socratic_question")
    hint_content = _generate_guided_hint(question, hint_type)

    return {
        "allowed": True,
        "gate_score": gate_result["gate_score"],
        "hint_type": hint_type,
        "hint_content": hint_content,
        "hints_remaining": max(0, 3 - hints_used),
        "ai_assist_unlocked": hints_used >= 3,
    }


def _generate_guided_hint(question: str, hint_type: str) -> str:
    """Generate a guided hint without using LLM (rule-based per design)."""
    if hint_type == "socratic_question":
        return (
            f"关于你的问题「{question[:80]}」，先想想：这个问题需要哪些基本步骤来解决？"
            "把每个步骤用一句话写下来。"
        )
    if hint_type == "pseudo_code":
        return (
            f"针对「{question[:80]}」，以下是解题结构的伪代码框架——"
            "你需要自己填入具体实现：\n"
            "# 步骤1: 初始化变量\n"
            "# 步骤2: 遍历输入数据\n"
            "#   步骤2a: 对每个元素做判断/处理\n"
            "# 步骤3: 返回/输出结果\n"
            "根据这个结构，你会如何实现步骤2a？"
        )
    # step_guide
    return (
        f"你已经使用了3次提示。接下来是详细步骤分解——"
        f"关于「{question[:80]}」：\n"
        "1. 首先明确输入和输出格式\n"
        "2. 考虑边界情况（空输入、最大值等）\n"
        "3. 选择合适的数据结构\n"
        "4. 逐步实现并测试每个部分\n"
        "现在AI辅助功能已解锁，你可以获得更直接的帮助。"
    )

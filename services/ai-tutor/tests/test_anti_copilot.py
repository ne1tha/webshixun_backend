"""Tests for Anti-Copilot gate logic.

Tests:
- gate_score formula: 0.5×session + 0.5×history
- threshold 0.40 (blocks below, allows above)
- all 4 probe types (rule-based)
- EMA α=0.30
- compute_session_score formula: 0.40T + 0.40D + 0.20C
"""
from __future__ import annotations

import asyncio
import json
import socket
from datetime import datetime, timezone
import uuid

import pytest

from app.agents.anti_copilot import (
    EMA_ALPHA,
    GATE_THRESHOLD,
    compute_gate_score,
    compute_session_score,
    select_probe_type,
)


def _port_open(host: str, port: int) -> bool:
    try:
        s = socket.create_connection((host, port), timeout=1)
        s.close()
        return True
    except OSError:
        return False


_REDIS_OK = _port_open("localhost", 6379)
_DB_OK = _port_open("localhost", 15432)


# ── Session score formula ─────────────────────────────────────────────────────


def test_session_score_formula_nominal():
    """0.40×T + 0.40×D + 0.20×C."""
    score = compute_session_score(T=0.5, D=0.5, C=0.5)
    assert abs(score - 0.50) < 0.001


def test_session_score_formula_weights():
    """T and D each contribute 0.40, C contributes 0.20."""
    # All weight on T
    s_t = compute_session_score(T=1.0, D=0.0, C=0.0)
    assert abs(s_t - 0.40) < 0.001

    # All weight on D
    s_d = compute_session_score(T=0.0, D=1.0, C=0.0)
    assert abs(s_d - 0.40) < 0.001

    # All weight on C
    s_c = compute_session_score(T=0.0, D=0.0, C=1.0)
    assert abs(s_c - 0.20) < 0.001


def test_session_score_clipped_to_0_1():
    """Inputs are clipped to [0,1] so output is in [0,1]."""
    score = compute_session_score(T=2.0, D=2.0, C=2.0)
    assert 0.0 <= score <= 1.0

    score_zero = compute_session_score(T=-1.0, D=-1.0, C=-1.0)
    assert score_zero == 0.0


# ── Gate score formula ────────────────────────────────────────────────────────


def test_gate_score_formula_0_5_0_5():
    """gate_score = 0.5 × session + 0.5 × history."""
    gate = compute_gate_score(session_score=0.5, history_score=0.5)
    assert abs(gate - 0.50) < 0.001


def test_gate_score_formula_first_submission():
    """When history is None (first submission), gate_score = session_score."""
    session = 0.72
    gate = compute_gate_score(session_score=session, history_score=None)
    assert abs(gate - session) < 0.001


def test_gate_score_blocks_below_threshold():
    """gate_score < 0.40 must block."""
    gate = compute_gate_score(session_score=0.20, history_score=0.20)
    assert gate < GATE_THRESHOLD


def test_gate_score_allows_above_threshold():
    """gate_score >= 0.40 must allow."""
    gate = compute_gate_score(session_score=0.60, history_score=0.60)
    assert gate >= GATE_THRESHOLD


def test_gate_threshold_is_0_40():
    """Threshold must be exactly 0.40 per design spec."""
    assert GATE_THRESHOLD == 0.40


def test_gate_exactly_at_threshold():
    """gate_score == 0.40 should allow (>=, not >)."""
    gate = compute_gate_score(session_score=0.40, history_score=0.40)
    assert abs(gate - 0.40) < 0.001
    assert gate >= GATE_THRESHOLD


# ── Probe type selection ──────────────────────────────────────────────────────


def test_probe_type_time_probe():
    """T < 0.30 → time_probe (highest priority)."""
    probe_type, text = select_probe_type(T=0.10, D=0.50, C=0.50)
    assert probe_type == "time_probe"
    assert len(text) > 10


def test_probe_type_code_output_probe():
    """D < 0.10 (and T >= 0.30) → code_output_probe."""
    probe_type, text = select_probe_type(T=0.50, D=0.05, C=0.50)
    assert probe_type == "code_output_probe"
    assert len(text) > 10


def test_probe_type_complexity_probe():
    """C < 0.20 and D >= 0.10 (and T >= 0.30) → complexity_probe."""
    probe_type, text = select_probe_type(T=0.50, D=0.20, C=0.10)
    assert probe_type == "complexity_probe"
    assert len(text) > 10


def test_probe_type_general_probe():
    """No single bottleneck → general_probe."""
    probe_type, text = select_probe_type(T=0.50, D=0.50, C=0.50)
    assert probe_type == "general_probe"
    assert len(text) > 10


def test_all_four_probe_types_distinct():
    """All 4 probe types should produce different text."""
    texts = set()
    for T, D, C in [(0.10, 0.5, 0.5), (0.5, 0.05, 0.5), (0.5, 0.2, 0.1), (0.5, 0.5, 0.5)]:
        _, text = select_probe_type(T=T, D=D, C=C)
        texts.add(text[:30])
    assert len(texts) == 4


# ── EMA α=0.30 ────────────────────────────────────────────────────────────────


def test_ema_alpha_constant():
    """EMA_ALPHA must be 0.30 per design spec."""
    assert EMA_ALPHA == 0.30


def test_ema_formula_with_history():
    """new = 0.30 × session + 0.70 × old."""
    old = 0.60
    session = 0.80
    expected = round(EMA_ALPHA * session + (1 - EMA_ALPHA) * old, 4)
    assert abs(expected - 0.66) < 0.001  # 0.30*0.80 + 0.70*0.60 = 0.24 + 0.42 = 0.66


def test_ema_cold_start_equals_session():
    """First submission: EMA result equals session score (no history)."""
    gate = compute_gate_score(session_score=0.75, history_score=None)
    assert abs(gate - 0.75) < 0.001


@pytest.mark.asyncio
@pytest.mark.skipif(False, reason="")
async def test_update_ema_score_uses_correct_formula():
    """update_ema_score must apply EMA α=0.30 formula using real openGauss DB."""
    import re
    import asyncpg
    import bcrypt
    from sqlalchemy.dialects.postgresql.base import PGDialect
    from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker
    from app.agents.anti_copilot import update_ema_score

    # openGauss version-string monkey-patch (same as lms-core/alembic/env.py)
    _orig = PGDialect._get_server_version_info
    def _patched(self, connection):
        try:
            return _orig(self, connection)
        except AssertionError:
            v = connection.exec_driver_sql("SELECT version()").scalar()
            m = re.search(r"openGauss\s+(\d+)\.(\d+)", v or "")
            return (int(m.group(1)), int(m.group(2))) if m else (14, 0)
    PGDialect._get_server_version_info = _patched

    DB_URL = "postgresql+asyncpg://edu_app:EduApp%232026@localhost:15432/edu_platform"
    student_id = str(uuid.uuid4())

    conn = await asyncpg.connect(
        host="localhost", port=15432, user="edu_app", password="EduApp#2026", database="edu_platform"
    )
    try:
        pw_hash = bcrypt.hashpw(b"pw", bcrypt.gensalt()).decode()
        await conn.execute(
            """INSERT INTO student (id, email, password_hash, role, trust_level, reputation_score, profile_json)
               VALUES ($1, $2, $3, 'student', 1, 0, $4)""",
            student_id, f"ema-test-{student_id}@x.com", pw_hash,
            '{"independent_progress_score": 0.60}',
        )
    finally:
        await conn.close()

    engine = create_async_engine(DB_URL, pool_pre_ping=True)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    try:
        async with factory() as db:
            new_score = await update_ema_score(db, student_id=student_id, session_score=0.80)
            await db.commit()
    finally:
        await engine.dispose()
        await asyncio.sleep(0)  # flush asyncpg cleanup before loop closes
    conn = await asyncpg.connect(
        host="localhost", port=15432, user="edu_app", password="EduApp#2026", database="edu_platform"
    )
    try:
        await conn.execute("DELETE FROM student WHERE id = $1", student_id)
    finally:
        await conn.close()

    # 0.30 × 0.80 + 0.70 × 0.60 = 0.24 + 0.42 = 0.66
    assert abs(new_score - 0.66) < 0.001


@pytest.mark.asyncio
@pytest.mark.skipif(False, reason="")
async def test_ema_updates_only_on_submit_not_hint():
    """request_hint must not change EMA; submit_session must update it once."""
    import asyncpg
    import bcrypt
    from app.agents.anti_copilot import (
        request_hint,
        save_anti_copilot_session,
        submit_session,
    )

    student_id = str(uuid.uuid4())
    session_id = str(uuid.uuid4())
    conn = await asyncpg.connect(
        host="localhost", port=15432, user="edu_app", password="EduApp#2026", database="edu_platform"
    )
    try:
        pw_hash = bcrypt.hashpw(b"pw", bcrypt.gensalt()).decode()
        await conn.execute(
            """INSERT INTO student (id, email, password_hash, role, trust_level, reputation_score, profile_json)
               VALUES ($1, $2, $3, 'student', 1, 0, $4)""",
            student_id, f"ema-submit-{student_id}@x.com", pw_hash,
            '{"independent_progress_score": 0.60}',
        )
    finally:
        await conn.close()

    await save_anti_copilot_session(session_id, {
        "session_id": session_id,
        "student_id": student_id,
        "task_id": str(uuid.uuid4()),
        "phase": "guided",
        "independent_started_at": datetime.now(timezone.utc).isoformat(),
        "independent_phase_minutes": 0,
        "guided_hints_used": 0,
    })

    await request_hint(
        session_id=session_id,
        student_id=student_id,
        current_code="print('hello')",
        question="How should I solve this?",
        T=1.0,
        D=1.0,
        C=1.0,
    )

    conn = await asyncpg.connect(
        host="localhost", port=15432, user="edu_app", password="EduApp#2026", database="edu_platform"
    )
    try:
        unchanged = await conn.fetchval(
            "SELECT profile_json->>'independent_progress_score' FROM student WHERE id = $1",
            student_id,
        )
    finally:
        await conn.close()
    assert abs(float(unchanged) - 0.60) < 0.001

    result = await submit_session(session_id, student_id, T=0.8, D=0.8, C=0.8)
    assert result["submitted"] is True
    assert abs(result["ema_score"] - 0.66) < 0.001

    conn = await asyncpg.connect(
        host="localhost", port=15432, user="edu_app", password="EduApp#2026", database="edu_platform"
    )
    try:
        persisted = await conn.fetchval(
            "SELECT profile_json->>'independent_progress_score' FROM student WHERE id = $1",
            student_id,
        )
        await conn.execute("DELETE FROM student WHERE id = $1", student_id)
    finally:
        await conn.close()
    assert abs(float(persisted) - 0.66) < 0.001

    # Dispose the module-level engine used by submit_session so asyncpg
    # connections are closed before this test's event loop closes.
    import app.agents.anti_copilot as _ac_cleanup
    if _ac_cleanup._engine is not None:
        await _ac_cleanup._engine.dispose()
        _ac_cleanup._engine = None
        _ac_cleanup._async_session = None
    await asyncio.sleep(0)

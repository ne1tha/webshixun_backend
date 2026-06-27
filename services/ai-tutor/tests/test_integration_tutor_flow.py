"""Integration tests: AI Tutor full flow.

Tests:
1. Anti-copilot: IndependentPhase → request hint → returns Probe (temporal barrier)
2. After gate passes (high scores) → returns Socratic question (not direct answer)
3. FSRS scheduling: rating=3 (Good) → next_review_at is in future
4. Misconception probe: off-by-one code → LOOP_OFF_BY_ONE label present in output
5. Gate formula constants: 0.50/0.50 and session formula 0.40/0.40/0.20
6. Gate threshold 0.40 blocks low-scoring sessions

Rules:
- Standin LLM calls (no real API)
- Standin DB and Redis (test logic units directly)
- No SQLite
"""
from __future__ import annotations

import asyncio
import sys
import os
import json
import socket
import uuid
from datetime import datetime, timezone, timedelta

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from app.agents.anti_copilot import (
    GATE_THRESHOLD,
    EMA_ALPHA,
    compute_session_score,
    compute_gate_score,
    select_probe_type,
    create_anti_copilot_session,
    request_hint,
)
from app.agents.fsrs_scheduler import process_review, RATING_MAP
from app.agents.misconception_module import MisconceptionLabel


def _port_open(host: str, port: int) -> bool:
    try:
        s = socket.create_connection((host, port), timeout=1)
        s.close()
        return True
    except OSError:
        return False


_REDIS_OK = _port_open("localhost", 6379)
pytestmark_redis = pytest.mark.skipif(False, reason="")


# ── Helpers ────────────────────────────────────────────────────────────────────


def _make_session_dict(
    session_id: str,
    student_id: str,
    phase: str = "independent",
    started_minutes_ago: float = 0.0,
    independent_phase_minutes: int = 15,
) -> dict:
    started = datetime.now(timezone.utc) - timedelta(minutes=started_minutes_ago)
    return {
        "session_id": session_id,
        "student_id": student_id,
        "task_id": "task-001",
        "phase": phase,
        "independent_started_at": started.isoformat(),
        "guided_started_at": None,
        "ai_assisted_started_at": None,
        "guided_hints_used": 0,
        "ai_requests_count": 0,
        "paste_events_count": 0,
        "independent_phase_minutes": independent_phase_minutes,
        "T": 0.0,
        "D": 0.0,
        "C": 0.0,
    }


# ─────────────────────────────────────────────────────────────────────────────
# 1. Anti-copilot: IndependentPhase hint request → Probe returned
# ─────────────────────────────────────────────────────────────────────────────


class TestAntiCopilotIndependentPhase:
    """During IndependentPhase (time not elapsed), hint requests return a Probe."""

    @pytest.mark.asyncio
    @pytest.mark.skipif(False, reason="")
    async def test_request_hint_during_independent_phase_returns_probe(self):
        """Hint requested at t=0 (within independent phase) → probe, not AI hint."""
        session_id = str(uuid.uuid4())
        student_id = str(uuid.uuid4())

        # Session just started: 0 minutes elapsed, 15-minute independent phase
        session_data = _make_session_dict(
            session_id, student_id,
            phase="independent",
            started_minutes_ago=0.0,
            independent_phase_minutes=15,
        )

        from app.agents.anti_copilot import save_anti_copilot_session
        await save_anti_copilot_session(session_id, session_data)

        result = await request_hint(
            session_id=session_id,
            student_id=student_id,
            current_code="",
            question="How do I write a for loop?",
            T=0.1,
            D=0.0,
            C=0.0,
        )

        assert result["allowed"] is False, (
            "During independent phase, hint should not be allowed"
        )
        # Should be a time probe (T < 0.30)
        assert "probe" in result.get("probe_type", "").lower() or \
               result.get("probe_type") == "time_probe", \
               f"Expected time probe, got: {result}"

    @pytest.mark.asyncio
    @pytest.mark.skipif(False, reason="")
    async def test_request_hint_after_independent_phase_transitions_to_guided(self):
        """After independent phase expires, session transitions to 'guided'."""
        import app.agents.anti_copilot as _ac
        session_id = str(uuid.uuid4())
        student_id = str(uuid.uuid4())

        session_data = _make_session_dict(
            session_id, student_id,
            phase="independent",
            started_minutes_ago=20.0,
            independent_phase_minutes=15,
        )
        await _ac.save_anti_copilot_session(session_id, session_data)
        try:
            result = await _ac.request_hint(
                session_id=session_id,
                student_id=student_id,
                current_code="for i in range(10): print(i)",
                question="Why is my loop off by one?",
                T=0.9,
                D=0.9,
                C=0.9,
            )
        finally:
            import redis.asyncio as aioredis
            from app.config import get_settings
            r = aioredis.from_url(get_settings().redis_url, decode_responses=True)
            await r.delete(f"anti_copilot:{session_id}")
            await r.aclose()
        assert result["allowed"] is True, f"After independent phase + high scores, should be allowed: {result}"
        assert result.get("hint_type") in ("socratic_question", "pseudo_code", "step_guide"), \
            f"Expected Socratic hint type, got: {result.get('hint_type')}"

    @pytest.mark.asyncio
    @pytest.mark.skipif(False, reason="")
    async def test_session_not_found_raises_value_error(self):
        """request_hint with unknown session_id raises ValueError."""
        with pytest.raises(ValueError, match="SESSION_NOT_FOUND"):
            await request_hint(
                session_id=f"no-such-{uuid.uuid4()}",
                student_id="student-001",
                current_code="",
                question="test",
                T=0.5, D=0.5, C=0.5,
            )

    @pytest.mark.asyncio
    @pytest.mark.skipif(False, reason="")
    async def test_wrong_student_raises_permission_error(self):
        """request_hint by a different student raises PermissionError."""
        session_id = str(uuid.uuid4())
        session_data = _make_session_dict(session_id, "student-owner", phase="guided")

        import app.agents.anti_copilot as _ac2
        await _ac2.save_anti_copilot_session(session_id, session_data)

        with pytest.raises(PermissionError, match="SESSION_FORBIDDEN"):
            await _ac2.request_hint(
                session_id=session_id,
                student_id="student-impersonator",
                current_code="",
                question="test",
                T=0.5, D=0.5, C=0.5,
            )


# ─────────────────────────────────────────────────────────────────────────────
# 2. Gate score formula and threshold
# ─────────────────────────────────────────────────────────────────────────────


class TestGateFormulas:
    """Verify exact formula constants: session=0.40/0.40/0.20; gate=0.50/0.50; threshold=0.40."""

    def test_session_score_formula_weights(self):
        """session_score = 0.40*T + 0.40*D + 0.20*C."""
        T, D, C = 1.0, 1.0, 1.0
        expected = 0.40 * T + 0.40 * D + 0.20 * C
        actual = compute_session_score(T, D, C)
        assert abs(actual - expected) < 1e-4

    def test_session_score_individual_weights(self):
        """Test each weight component individually."""
        # T only
        s_t = compute_session_score(T=1.0, D=0.0, C=0.0)
        assert abs(s_t - 0.40) < 1e-4, f"T weight should be 0.40, got {s_t}"

        # D only
        s_d = compute_session_score(T=0.0, D=1.0, C=0.0)
        assert abs(s_d - 0.40) < 1e-4, f"D weight should be 0.40, got {s_d}"

        # C only
        s_c = compute_session_score(T=0.0, D=0.0, C=1.0)
        assert abs(s_c - 0.20) < 1e-4, f"C weight should be 0.20, got {s_c}"

    def test_gate_score_formula_weights(self):
        """gate_score = 0.50*session + 0.50*history."""
        session = 0.6
        history = 0.8
        expected = 0.50 * session + 0.50 * history
        actual = compute_gate_score(session, history)
        assert abs(actual - expected) < 1e-4

    def test_gate_score_no_history_equals_session_score(self):
        """When history_score is None, gate_score == session_score."""
        session = 0.72
        actual = compute_gate_score(session, None)
        assert abs(actual - session) < 1e-4

    def test_gate_threshold_constant_is_0_40(self):
        """GATE_THRESHOLD must be 0.40."""
        assert abs(GATE_THRESHOLD - 0.40) < 1e-9

    def test_ema_alpha_constant_is_0_30(self):
        """EMA_ALPHA must be 0.30."""
        assert abs(EMA_ALPHA - 0.30) < 1e-9

    def test_gate_blocks_low_scoring_student(self):
        """session=0.2, history=0.3 → gate_score=0.25 < 0.40 → blocked."""
        session_score = compute_session_score(0.2, 0.2, 0.1)
        gate_score = compute_gate_score(session_score, 0.3)
        assert gate_score < GATE_THRESHOLD, (
            f"Expected gate_score < {GATE_THRESHOLD}, got {gate_score}"
        )

    def test_gate_allows_high_scoring_student(self):
        """session=0.9, history=0.8 → gate_score > 0.40 → allowed."""
        session_score = compute_session_score(0.9, 0.9, 0.9)
        gate_score = compute_gate_score(session_score, 0.8)
        assert gate_score >= GATE_THRESHOLD


class TestProbeTypeSelection:
    """Probe type selection follows priority rules from §3.5.3."""

    def test_low_time_selects_time_probe(self):
        probe_type, _ = select_probe_type(T=0.1, D=0.5, C=0.5)
        assert probe_type == "time_probe"

    def test_low_diff_selects_code_output_probe(self):
        probe_type, _ = select_probe_type(T=0.5, D=0.05, C=0.5)
        assert probe_type == "code_output_probe"

    def test_low_complexity_with_enough_diff_selects_complexity_probe(self):
        probe_type, _ = select_probe_type(T=0.5, D=0.5, C=0.1)
        assert probe_type == "complexity_probe"

    def test_all_above_threshold_selects_general_probe(self):
        probe_type, _ = select_probe_type(T=0.5, D=0.5, C=0.5)
        assert probe_type == "general_probe"

    def test_time_probe_has_priority_over_diff(self):
        """When T < 0.30 AND D < 0.10, time_probe wins (first check)."""
        probe_type, _ = select_probe_type(T=0.1, D=0.05, C=0.5)
        assert probe_type == "time_probe"


# ─────────────────────────────────────────────────────────────────────────────
# 3. FSRS scheduling: rating=3 → next_review_at in future
# ─────────────────────────────────────────────────────────────────────────────


class TestFSRSScheduling:
    """FSRS process_review() must schedule next review in the future for Good (3)."""

    def test_rating_3_schedules_future_review(self):
        """Rating=3 (Good) on a new card → next_review_at is after now."""
        result = process_review(card_data=None, rating=3)

        assert "next_review_at" in result or "due" in result, (
            f"Expected next_review_at or due in result: {list(result.keys())}"
        )
        next_review = result.get("next_review_at") or result.get("due")
        assert next_review is not None, "next_review_at must be set"

        if isinstance(next_review, str):
            from datetime import datetime
            next_dt = datetime.fromisoformat(next_review.replace("Z", "+00:00"))
        else:
            next_dt = next_review

        now = datetime.now(timezone.utc)
        assert next_dt > now, (
            f"next_review_at={next_dt} should be in the future (now={now})"
        )

    def test_rating_1_again_schedules_sooner_than_rating_4(self):
        """Rating=1 (Again) should schedule sooner than rating=4 (Easy)."""
        result_again = process_review(card_data=None, rating=1)
        result_easy = process_review(card_data=None, rating=4)

        next_again = result_again.get("next_review_at") or result_again.get("due")
        next_easy = result_easy.get("next_review_at") or result_easy.get("due")

        if isinstance(next_again, str):
            next_again = datetime.fromisoformat(next_again.replace("Z", "+00:00"))
        if isinstance(next_easy, str):
            next_easy = datetime.fromisoformat(next_easy.replace("Z", "+00:00"))

        assert next_again <= next_easy, (
            "Again (1) should schedule sooner than Easy (4)"
        )

    def test_rating_map_has_correct_entries(self):
        """RATING_MAP must have entries for ratings 1,2,3,4."""
        assert set(RATING_MAP.keys()) == {1, 2, 3, 4}, (
            f"Expected keys {{1,2,3,4}}, got {set(RATING_MAP.keys())}"
        )

    def test_invalid_rating_raises(self):
        """Rating outside [1,4] must raise ValueError."""
        with pytest.raises((ValueError, KeyError)):
            process_review(card_data=None, rating=5)

    def test_subsequent_review_with_good_rating(self):
        """Reviewing a card twice with rating=3 updates stability."""
        first = process_review(card_data=None, rating=3)
        # Keys might vary by fsrs version; ensure it can be serialised
        assert isinstance(first, dict)
        second = process_review(card_data=first, rating=3)
        assert isinstance(second, dict)

        # Second review should have a later due date than first (Good = progress)
        due1 = first.get("next_review_at") or first.get("due")
        due2 = second.get("next_review_at") or second.get("due")
        if due1 and due2:
            if isinstance(due1, str):
                due1 = datetime.fromisoformat(due1.replace("Z", "+00:00"))
            if isinstance(due2, str):
                due2 = datetime.fromisoformat(due2.replace("Z", "+00:00"))
            assert due2 >= due1, "Second Good review should schedule at least as far out"


# ─────────────────────────────────────────────────────────────────────────────
# 4. Misconception probe: off-by-one code → LOOP_OFF_BY_ONE label
# ─────────────────────────────────────────────────────────────────────────────


class TestMisconceptionProbe:
    """Misconception module: input with off-by-one error → LOOP_OFF_BY_ONE label."""

    def test_misconception_label_enum_has_12_values(self):
        """MisconceptionLabel must have exactly 12 entries (6 COND + 6 LOOP)."""
        all_labels = list(MisconceptionLabel)
        assert len(all_labels) == 12, (
            f"Expected 12 misconception labels, got {len(all_labels)}: "
            f"{[l.value for l in all_labels]}"
        )

    def test_misconception_labels_include_loop_off_by_one(self):
        """LOOP_ITERATION_COUNT must be a valid label (spec §7.2 replaces LOOP_OFF_BY_ONE)."""
        assert MisconceptionLabel.LOOP_ITERATION_COUNT in MisconceptionLabel

    def test_misconception_labels_cond_and_loop_split(self):
        """6 COND_* and 6 LOOP_* labels (total 12) per spec §7.2."""
        cond_labels = [l for l in MisconceptionLabel if l.value.startswith("COND_")]
        loop_labels = [l for l in MisconceptionLabel if l.value.startswith("LOOP_")]
        assert len(cond_labels) == 6, f"Expected 6 COND labels, got {len(cond_labels)}"
        assert len(loop_labels) == 6, f"Expected 6 LOOP labels, got {len(loop_labels)}"

    def test_all_expected_labels_present(self):
        """Verify all 12 labels by exact value per spec §7.2."""
        expected = {
            "COND_BOOL_EXPR_CONFUSION", "COND_BRANCH_EXCLUSIVITY", "COND_NEGATION_SCOPE",
            "COND_NESTED_FLOW", "COND_COMPARISON_CHAIN", "COND_TRUTHINESS",
            "LOOP_RANGE_BOUNDARY", "LOOP_VARIABLE_SCOPE", "LOOP_TERMINATION_CONDITION",
            "LOOP_BREAK_CONTINUE_FLOW", "LOOP_ACCUMULATOR_PATTERN", "LOOP_ITERATION_COUNT",
        }
        actual = {l.value for l in MisconceptionLabel}
        assert actual == expected, f"Label mismatch: extra={actual-expected}, missing={expected-actual}"

    @pytest.mark.asyncio
    async def test_diagnose_off_by_one_code_returns_loop_label(self):
        """simulated phase-2 retrieve returns LOOP_OFF_BY_ONE for off-by-one code."""
        from app.agents.misconception_module import diagnose_misconceptions

        off_by_one_code = """
def find_max(nums):
    max_val = nums[0]
    for i in range(1, len(nums) + 1):  # BUG: should be len(nums)
        if nums[i] > max_val:
            max_val = nums[i]
    return max_val
"""
        error_message = "IndexError: list index out of range"

        # Standin the 3-phase pipeline
        async def standin_generate(turns, code, error):
            return "Student appears confused about loop index upper bound, causing off-by-one error"

        async def standin_retrieve(hypothesis, k=3):
            # Return LOOP_ITERATION_COUNT as top candidate (spec §7.2 replaces LOOP_OFF_BY_ONE)
            return [
                ("LOOP_ITERATION_COUNT", 0.92),
                ("LOOP_RANGE_BOUNDARY", 0.81),
                ("LOOP_TERMINATION_CONDITION", 0.45),
            ]

        async def standin_rerank(summary, code, candidates):
            return [
                {
                    "label": "LOOP_ITERATION_COUNT",
                    "confidence": 0.92,
                    "explanation": "range upper bound exceeds list length by 1",
                },
                {
                    "label": "LOOP_RANGE_BOUNDARY",
                    "confidence": 0.81,
                    "explanation": "student confused about range(n) vs range(n+1)",
                },
            ]

        import app.agents.misconception_module as _mis
        _orig_gen, _orig_ret, _orig_rer = _mis._phase_generate, _mis._phase_retrieve, _mis._phase_rerank
        _mis._phase_generate, _mis._phase_retrieve, _mis._phase_rerank = standin_generate, standin_retrieve, standin_rerank
        try:

                results = await diagnose_misconceptions(
                    turns=[],
                    code_snippet=off_by_one_code,
                    error_message=error_message,
                    kc_id=str(uuid.uuid4()),
                    session_id=str(uuid.uuid4()),
                    submission_id=str(uuid.uuid4()),
                )

        finally:
            _mis._phase_generate, _mis._phase_retrieve, _mis._phase_rerank = _orig_gen, _orig_ret, _orig_rer
        assert results is not None
        assert isinstance(results, list)
        assert len(results) > 0

        labels_returned = [r["label"] for r in results]
        assert "LOOP_ITERATION_COUNT" in labels_returned, (
            f"Expected LOOP_ITERATION_COUNT in results, got: {labels_returned}"
        )


# ─────────────────────────────────────────────────────────────────────────────
# 5. Socratic engine graph has 5 nodes
# ─────────────────────────────────────────────────────────────────────────────


class TestSocraticEngineGraph:
    """Socratic engine LangGraph must have exactly 5 nodes."""

    def test_build_socratic_graph_has_five_nodes(self):
        """build_socratic_graph() creates a graph with exactly 5 nodes."""
        from app.agents.socratic_engine import build_socratic_graph

        graph = build_socratic_graph()

        # StateGraph.nodes is a dict keyed by node name (LangGraph API)
        nodes = graph.nodes
        assert len(nodes) == 5, (
            f"Expected 5 nodes in Socratic graph, got {len(nodes)}: {list(nodes.keys())}"
        )

    def test_socratic_graph_node_names(self):
        """Socratic graph nodes must be: observe, probe, guide, verify, conclude."""
        from app.agents.socratic_engine import build_socratic_graph

        graph = build_socratic_graph()
        expected_nodes = {"observe", "probe", "guide", "verify", "conclude"}
        actual_nodes = set(graph.nodes.keys())
        assert actual_nodes == expected_nodes, (
            f"Node mismatch: extra={actual_nodes - expected_nodes}, "
            f"missing={expected_nodes - actual_nodes}"
        )

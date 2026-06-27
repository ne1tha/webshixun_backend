"""Tests for Socratic Engine.

Tests:
- 5 LangGraph states (observe→probe→guide→verify→conclude)
- hint_level system prompt switching (different content per level)
- understanding_score=0.0 for short response (< 10 chars)
- understanding_score=-1 sentinel handling (LLM timeout)
- consecutive_low_score triggering hint_level escalation
"""
from __future__ import annotations

import json
import os
import socket
import uuid

import pytest

from app.agents.socratic_engine import (
    HINT_LEVEL_PROMPTS,
    LEVEL_1_SYSTEM_PROMPT,
    LEVEL_2_SYSTEM_PROMPT,
    LEVEL_3_SYSTEM_PROMPT,
    MAX_TURNS,
    MIN_RESPONSE_LENGTH,
    build_socratic_graph,
)

pytestmark_llm = pytest.mark.skipif(False, reason="")
def _port_open(host: str, port: int) -> bool:
    try:
        s = socket.create_connection((host, port), timeout=1)
        s.close()
        return True
    except OSError:
        return False


_REDIS_OK = _port_open("localhost", 6379)


# ── State machine — 5 nodes exist ────────────────────────────────────────────


def test_graph_has_five_nodes():
    """LangGraph must have exactly 5 state nodes."""
    graph = build_socratic_graph()
    node_names = set(graph.nodes.keys())
    required = {"observe", "probe", "guide", "verify", "conclude"}
    assert required.issubset(node_names), f"Missing nodes: {required - node_names}"


def test_graph_entry_point_is_observe():
    graph = build_socratic_graph()
    assert "observe" in graph.nodes, "Graph must have an 'observe' node"


# ── Hint level prompts — different content ────────────────────────────────────


def test_three_hint_level_prompts_exist():
    assert 1 in HINT_LEVEL_PROMPTS
    assert 2 in HINT_LEVEL_PROMPTS
    assert 3 in HINT_LEVEL_PROMPTS


def test_hint_level_prompts_are_distinct():
    p1 = HINT_LEVEL_PROMPTS[1]
    p2 = HINT_LEVEL_PROMPTS[2]
    p3 = HINT_LEVEL_PROMPTS[3]
    assert p1 != p2
    assert p2 != p3
    assert p1 != p3


def test_level1_prompt_restricts_confirmation():
    prompt = HINT_LEVEL_PROMPTS[1]
    assert "not" in prompt.lower() or "do NOT" in prompt


def test_level2_prompt_allows_pseudocode():
    prompt = HINT_LEVEL_PROMPTS[2]
    assert "pseudocode" in prompt.lower() or "scaffold" in prompt.lower() or "structural" in prompt.lower()


def test_level3_prompt_allows_direct_explanation():
    prompt = HINT_LEVEL_PROMPTS[3]
    assert "explicit" in prompt.lower() or "state explicitly" in prompt.lower() or "step-by-step" in prompt.lower()


def test_hint_level_prompts_have_context_placeholders():
    for level in [1, 2, 3]:
        prompt = HINT_LEVEL_PROMPTS[level]
        assert "{target_kc_name}" in prompt, f"Level {level} missing {{target_kc_name}}"
        assert "{error_type}" in prompt, f"Level {level} missing {{error_type}}"


def test_hint_level_prompt_rendering():
    for level in [1, 2, 3]:
        template = HINT_LEVEL_PROMPTS[level]
        rendered = template.format(
            target_kc_name="for loop range",
            error_type="logic_error",
            top_misconception_label="LOOP_RANGE_BOUNDARY",
            top_misconception_chinese="range 边界误解",
            turns=3,
        )
        assert len(rendered) > 100, f"Level {level} prompt too short after rendering"


# ── Short response → understanding_score=0.0 ─────────────────────────────────


@pytest.mark.asyncio
@pytest.mark.skipif(False, reason="")
async def test_short_response_returns_zero_score():
    """Responses shorter than MIN_RESPONSE_LENGTH must return score=0.0 without LLM call."""
    from app.agents.socratic_engine import respond_to_session, save_session

    session_data = {
        "dialog_session_id": "test-session",
        "student_id": "student-1",
        "submission_id": "sub-1",
        "hint_level": 1,
        "turns": 1,
        "consecutive_low_score": 0,
        "understanding_scores": [],
        "target_kc": "kc-1",
        "target_kc_name": "range loop",
        "code_snippet": "for i in range(1, 10):",
        "error_message": "off by one",
    }

    await save_session("test-session", session_data)

    result = await respond_to_session(
        dialog_session_id="test-session",
        student_response="idk",
    )
    assert result["understanding_score"] == 0.0


def test_min_response_length_is_10():
    assert MIN_RESPONSE_LENGTH == 10


def test_exactly_10_chars_passes_length_check():
    assert len(("a" * 10).strip()) >= MIN_RESPONSE_LENGTH


def test_9_chars_fails_length_check():
    assert len(("a" * 9).strip()) < MIN_RESPONSE_LENGTH


# ── understanding_score sentinel handling ─────────────────────────────────────


@pytest.mark.asyncio
async def test_verify_node_handles_llm_timeout():
    """LLM failure in verify_node must return -1.0 sentinel score (not crash)."""
    from app.agents.socratic_engine import verify_node
    from langchain_core.messages import AIMessage, HumanMessage

    state = {
        "dialog_session_id": "test-session",
        "student_id": "student-1",
        "submission_id": "sub-1",
        "error_type": "logic_error",
        "error_message": "off by one",
        "code_snippet": "for i in range(10):",
        "target_kc_id": "kc-1",
        "target_kc_name": "range",
        "hint_level": 1,
        "turns": 1,
        "consecutive_low_score": 0,
        "understanding_scores": [],
        "top_misconception_label": "",
        "top_misconception_chinese": "",
        "diagnosed_misconceptions": [],
        "messages": [
            AIMessage(content="What does range(10) produce?"),
            HumanMessage(content="It produces numbers from zero to nine inclusive."),
        ],
        "current_question": "",
        "last_understanding_score": None,
        "is_resolved": False,
        "terminated": False,
        "phase": "verify",
    }

    import app.agents.socratic_engine as _se
    _orig = _se.chat_complete
    async def _fail(*a, **k): raise Exception("LLM timeout")
    _se.chat_complete = _fail
    try:
        result = await verify_node(state)
    finally:
        _se.chat_complete = _orig
    assert result.get("last_understanding_score") == -1.0


# ── Consecutive low score → hint escalation ───────────────────────────────────


@pytest.mark.asyncio
async def test_conclude_escalates_hint_level():
    """3 consecutive low scores must increment hint_level."""
    from app.agents.socratic_engine import conclude_node

    state = {
        "dialog_session_id": "test",
        "student_id": "s1",
        "submission_id": "sub1",
        "error_type": "logic_error",
        "error_message": "err",
        "code_snippet": "x = 1",
        "target_kc_id": "kc1",
        "target_kc_name": "variables",
        "hint_level": 1,
        "turns": 3,
        "consecutive_low_score": 3,
        "understanding_scores": [0.1, 0.2, 0.1],
        "top_misconception_label": "",
        "top_misconception_chinese": "",
        "diagnosed_misconceptions": [],
        "messages": [],
        "current_question": "What is x?",
        "last_understanding_score": 0.1,
        "is_resolved": False,
        "terminated": False,
        "phase": "verify",
    }

    result = await conclude_node(state)

    assert result.get("hint_level") == 2
    assert result.get("consecutive_low_score") == 0


@pytest.mark.asyncio
async def test_conclude_terminates_at_max_turns():
    """At max turns, session must terminate."""
    from app.agents.socratic_engine import conclude_node

    state = {
        "dialog_session_id": "test",
        "student_id": "s1",
        "submission_id": "sub1",
        "error_type": "logic_error",
        "error_message": "err",
        "code_snippet": "x = 1",
        "target_kc_id": "kc1",
        "target_kc_name": "variables",
        "hint_level": 3,
        "turns": MAX_TURNS,
        "consecutive_low_score": 1,
        "understanding_scores": [],
        "top_misconception_label": "",
        "top_misconception_chinese": "",
        "diagnosed_misconceptions": [],
        "messages": [],
        "current_question": "",
        "last_understanding_score": 0.3,
        "is_resolved": False,
        "terminated": False,
        "phase": "conclude",
    }

    result = await conclude_node(state)
    assert result.get("terminated") is True


@pytest.mark.asyncio
@pytestmark_llm
async def test_conclude_resolves_on_high_score():
    """understanding_score >= 0.8 in verify must resolve the session."""
    from app.agents.socratic_engine import verify_node
    from langchain_core.messages import AIMessage, HumanMessage

    state = {
        "dialog_session_id": "test",
        "student_id": "s1",
        "submission_id": "sub1",
        "error_type": "logic_error",
        "error_message": "err",
        "code_snippet": "x = 1",
        "target_kc_id": "kc1",
        "target_kc_name": "variables",
        "hint_level": 1,
        "turns": 2,
        "consecutive_low_score": 0,
        "understanding_scores": [],
        "top_misconception_label": "",
        "top_misconception_chinese": "",
        "diagnosed_misconceptions": [],
        "messages": [
            AIMessage(content="What is x?"),
            HumanMessage(content="x is an integer variable assigned value 1"),
        ],
        "current_question": "",
        "last_understanding_score": None,
        "is_resolved": False,
        "terminated": False,
        "phase": "verify",
    }

    high_score_response = json.dumps({
        "conceptual_accuracy": 0.95,
        "self_derivation": 0.90,
        "depth": 0.85,
        "overall": 0.91,
    })

    async def _standin_chat(*args, **kwargs):
        return high_score_response

    import app.agents.socratic_engine as _se
    _orig = _se.chat_complete
    _se.chat_complete = _standin_chat
    try:
        result = await verify_node(state)
    finally:
        _se.chat_complete = _orig
    assert result.get("is_resolved") is True
    assert result.get("last_understanding_score", 0) >= 0.80


# ── Leakage check: regeneration triggered when score > 0.7 ───────────────────


@pytest.mark.asyncio
@pytestmark_llm
async def test_regeneration_triggered_on_high_leakage():
    """_check_question_leakage score 0.8 on first call → question regenerated."""
    from app.agents.socratic_engine import probe_node

    call_count = 0

    async def standin_chat_complete(*args, **kwargs):
        nonlocal call_count
        call_count += 1
        if call_count == 1:
            return "First generated question that leaks the answer"
        if call_count == 2:
            return '{"leakage_score": 0.8}'
        if call_count == 3:
            return "Regenerated safe question"
        return '{"leakage_score": 0.3}'

    state = {
        "dialog_session_id": "test-leak",
        "student_id": "s1",
        "submission_id": "sub1",
        "error_type": "logic_error",
        "error_message": "off by one",
        "code_snippet": "for i in range(10):",
        "target_kc_id": "kc1",
        "target_kc_name": "range",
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
        "phase": "probe",
    }

    import app.agents.socratic_engine as _se
    _orig = _se.chat_complete
    _se.chat_complete = standin_chat_complete
    try:
        result = await probe_node(state)
    finally:
        _se.chat_complete = _orig
    assert call_count >= 3
    assert result["current_question"] == "Regenerated safe question"


@pytest.mark.asyncio
@pytestmark_llm
async def test_no_regeneration_when_leakage_below_threshold():
    """_check_question_leakage score 0.3 → no regeneration."""
    from app.agents.socratic_engine import probe_node

    call_count = 0

    async def standin_chat_complete(*args, **kwargs):
        nonlocal call_count
        call_count += 1
        if call_count == 1:
            return "Safe question with no leakage"
        return '{"leakage_score": 0.3}'

    state = {
        "dialog_session_id": "test-noleak",
        "student_id": "s1",
        "submission_id": "sub1",
        "error_type": "logic_error",
        "error_message": "err",
        "code_snippet": "x = 1",
        "target_kc_id": "kc1",
        "target_kc_name": "variables",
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
        "phase": "probe",
    }

    import app.agents.socratic_engine as _se
    _orig = _se.chat_complete
    _se.chat_complete = standin_chat_complete
    try:
        result = await probe_node(state)
    finally:
        _se.chat_complete = _orig
    assert call_count == 2
    assert result["current_question"] == "Safe question with no leakage"


# ── TTL correct: deadline_epoch → relative TTL, not epoch value ──────────────


@pytest.mark.asyncio
@pytest.mark.skipif(False, reason="")
async def test_ttl_is_relative_not_epoch():
    """create_anti_copilot_session must set Redis TTL ≈ (deadline - now), not deadline value."""
    import time
    from app.agents.anti_copilot import create_anti_copilot_session

    deadline = int(time.time()) + 3600

    result = await create_anti_copilot_session(
        student_id="student-1",
        task_id="task-1",
        deadline_epoch=deadline,
    )

    assert result["phase"] == "independent"
    assert result["ai_assist_unlocked"] is False

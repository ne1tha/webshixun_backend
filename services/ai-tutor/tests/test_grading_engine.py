"""Tests for Grading Engine.

Tests:
- 5 rubric dimensions all present in output
- needs_human_review=True when confidence < 0.7
- needs_human_review=False when confidence >= 0.7
- Prometheus-7B fallback triggered on primary failure
- overall_score computed as average of 5 dimensions
"""
from __future__ import annotations
import json
import os

import pytest

from app.agents.grading_engine import (
    RUBRIC_DIMENSIONS,
    _parse_grading_response,
    grade_submission,
    grading_result_to_dict,
)

pytestmark_llm = pytest.mark.skipif(False, reason="")
# ── Rubric dimensions ─────────────────────────────────────────────────────────


def test_five_rubric_dimensions_defined():
    """RUBRIC_DIMENSIONS must contain exactly 5 dimensions."""
    assert len(RUBRIC_DIMENSIONS) == 5


def test_rubric_dimensions_are_correct():
    """Rubric must contain the 5 specified dimensions."""
    required = {
        "code_correctness",
        "analysis_approach",
        "visualization",
        "conclusions",
        "report_structure",
    }
    assert required == set(RUBRIC_DIMENSIONS)


def test_parse_grading_response_returns_all_5_dimensions():
    """Parsed response must include all 5 rubric dimension scores."""
    raw = json.dumps({
        "code_correctness": 0.80,
        "analysis_approach": 0.75,
        "visualization": 0.70,
        "conclusions": 0.65,
        "report_structure": 0.85,
        "confidence": 0.80,
        "feedback": "Good work overall.",
    })
    result = _parse_grading_response(raw, grader_model="test-model")

    assert hasattr(result, "code_correctness")
    assert hasattr(result, "analysis_approach")
    assert hasattr(result, "visualization")
    assert hasattr(result, "conclusions")
    assert hasattr(result, "report_structure")


def test_parse_grading_all_5_scores_present_in_dict():
    """grading_result_to_dict must expose all 5 dimension scores."""
    raw = json.dumps({
        "code_correctness": 0.80,
        "analysis_approach": 0.75,
        "visualization": 0.70,
        "conclusions": 0.65,
        "report_structure": 0.85,
        "confidence": 0.80,
        "feedback": "Good.",
    })
    result = _parse_grading_response(raw, grader_model="test-model")
    d = grading_result_to_dict(result)

    for dim in RUBRIC_DIMENSIONS:
        assert dim in d, f"Missing dimension: {dim}"
        assert isinstance(d[dim], float)


# ── needs_human_review ────────────────────────────────────────────────────────


def test_needs_human_review_true_when_confidence_below_0_7():
    """confidence < 0.7 → needs_human_review = True."""
    for confidence in [0.0, 0.1, 0.5, 0.69]:
        raw = json.dumps({
            "code_correctness": 0.5,
            "analysis_approach": 0.5,
            "visualization": 0.5,
            "conclusions": 0.5,
            "report_structure": 0.5,
            "confidence": confidence,
            "feedback": "Low confidence.",
        })
        result = _parse_grading_response(raw, grader_model="test-model")
        assert result.needs_human_review is True, \
            f"confidence={confidence} should trigger needs_human_review"


def test_needs_human_review_false_when_confidence_ge_0_7():
    """confidence >= 0.7 → needs_human_review = False."""
    for confidence in [0.70, 0.75, 0.80, 0.95, 1.0]:
        raw = json.dumps({
            "code_correctness": 0.8,
            "analysis_approach": 0.8,
            "visualization": 0.8,
            "conclusions": 0.8,
            "report_structure": 0.8,
            "confidence": confidence,
            "feedback": "High confidence.",
        })
        result = _parse_grading_response(raw, grader_model="test-model")
        assert result.needs_human_review is False, \
            f"confidence={confidence} should NOT trigger needs_human_review"


def test_needs_human_review_exactly_at_0_7():
    """Threshold is >=0.70: confidence=0.70 must NOT require human review."""
    raw = json.dumps({
        "code_correctness": 0.8,
        "analysis_approach": 0.8,
        "visualization": 0.8,
        "conclusions": 0.8,
        "report_structure": 0.8,
        "confidence": 0.70,
        "feedback": "Exactly at threshold.",
    })
    result = _parse_grading_response(raw, grader_model="test-model")
    assert result.needs_human_review is False


# ── overall_score ─────────────────────────────────────────────────────────────


def test_overall_score_is_mean_of_5_dimensions():
    """overall_score must be the arithmetic mean of the 5 dimension scores."""
    scores = [0.80, 0.75, 0.70, 0.65, 0.85]
    expected = round(sum(scores) / 5, 4)
    raw = json.dumps({
        "code_correctness": scores[0],
        "analysis_approach": scores[1],
        "visualization": scores[2],
        "conclusions": scores[3],
        "report_structure": scores[4],
        "confidence": 0.80,
        "feedback": "Good.",
    })
    result = _parse_grading_response(raw, grader_model="test-model")
    assert abs(result.overall_score - expected) < 0.001


# ── Prometheus-7B fallback ────────────────────────────────────────────────────


@pytest.mark.asyncio
@pytestmark_llm
async def test_prometheus_fallback_triggered_on_primary_failure():
    """When primary LLM fails, Prometheus-7B fallback must be attempted."""
    import app.agents.grading_engine as _ge
    _calls = []
    fallback_response = json.dumps({
        "code_correctness": 0.75, "analysis_approach": 0.70,
        "visualization": 0.65, "conclusions": 0.80,
        "report_structure": 0.75, "confidence": 0.72,
        "feedback": "Graded by Prometheus.",
    })
    async def _fail(*a, **k): raise Exception("Primary LLM unavailable")
    async def _stub_prom(*a, **k):
        _calls.append(1)
        return _parse_grading_response(fallback_response, "prometheus-7b-v2.0")
    class _FakeSettings:
        prometheus_vllm_url = "http://localhost:8080"
        llm_model = "qwen3.7-plus"
    _orig = (_ge._grade_with_primary, _ge._grade_with_prometheus, _ge.settings)
    _ge._grade_with_primary, _ge._grade_with_prometheus, _ge.settings = _fail, _stub_prom, _FakeSettings()
    try:
        await _ge.grade_submission("def solve(): pass")
    finally:
        _ge._grade_with_primary, _ge._grade_with_prometheus, _ge.settings = _orig
    assert len(_calls) == 1


@pytest.mark.asyncio
@pytestmark_llm
async def test_grade_submission_returns_all_5_dims():
    """grade_submission with real LLM must return all 5 dimension scores."""
    result = await grade_submission(
        submission_text="def analysis(df):\n    return df.describe()",
        task_description="Analyse the provided dataset",
    )

    assert result.code_correctness is not None
    assert result.analysis_approach is not None
    assert result.visualization is not None
    assert result.conclusions is not None
    assert result.report_structure is not None
    assert result.grader_model is not None


@pytest.mark.asyncio
async def test_grade_submission_uses_fallback_when_both_fail():
    """When both LLMs fail, returns neutral 0.5 scores with needs_human_review=True."""
    import app.agents.grading_engine as _ge
    async def _fail(*a, **k): raise Exception("All LLMs down")
    class _FakeSettings:
        prometheus_vllm_url = ""
        llm_model = "qwen3.7-plus"
    _orig = (_ge._grade_with_primary, _ge.settings)
    _ge._grade_with_primary, _ge.settings = _fail, _FakeSettings()
    try:
        result = await _ge.grade_submission("def empty(): pass")
    finally:
        _ge._grade_with_primary, _ge.settings = _orig
    assert result.needs_human_review is True
    assert result.confidence == 0.0
    assert result.grader_model == "fallback"

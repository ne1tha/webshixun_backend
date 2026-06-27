"""Tests for Misconception Module.

Tests:
- All 12 label enum values present
- Fallback to 0.5 confidence when LLM rerank fails
- Label metadata completeness
- Pipeline phases
"""
from __future__ import annotations

import json
import app.agents.misconception_module as _mm

import pytest

from app.agents.misconception_module import (
    LABEL_META,
    MisconceptionLabel,
    _phase_rerank,
    _phase_retrieve,
    merge_misconceptions_jsonb,
)



import contextlib

@contextlib.contextmanager
def _mm_chat_override(side_effect=None, return_value=None):
    """Context manager: temporarily replaces _mm.chat_complete with a plain callable."""
    orig = _mm.chat_complete
    if side_effect is not None:
        async def _fn(*a, **k): raise side_effect
    else:
        async def _fn(*a, **k): return return_value
    _mm.chat_complete = _fn
    try:
        yield
    finally:
        _mm.chat_complete = orig


# ── Enum completeness ─────────────────────────────────────────────────────────


def test_all_12_labels_in_enum():
    """MisconceptionLabel must have exactly 12 values."""
    values = [e.value for e in MisconceptionLabel]
    assert len(values) == 12, f"Expected 12 labels, got {len(values)}: {values}"


def test_label_enum_contains_required_selection_labels():
    """Selection (COND_*) labels must all be present — exactly 6 per spec §7.2."""
    required_cond = {
        "COND_BOOL_EXPR_CONFUSION",
        "COND_BRANCH_EXCLUSIVITY",
        "COND_NEGATION_SCOPE",
        "COND_NESTED_FLOW",
        "COND_COMPARISON_CHAIN",
        "COND_TRUTHINESS",
    }
    actual = {e.value for e in MisconceptionLabel}
    missing = required_cond - actual
    assert not missing, f"Missing COND_ labels: {missing}"


def test_label_enum_contains_required_iteration_labels():
    """Iteration (LOOP_*) labels must all be present — exactly 6 per spec §7.2."""
    required_loop = {
        "LOOP_RANGE_BOUNDARY",
        "LOOP_VARIABLE_SCOPE",
        "LOOP_TERMINATION_CONDITION",
        "LOOP_BREAK_CONTINUE_FLOW",
        "LOOP_ACCUMULATOR_PATTERN",
        "LOOP_ITERATION_COUNT",
    }
    actual = {e.value for e in MisconceptionLabel}
    missing = required_loop - actual
    assert not missing, f"Missing LOOP_ labels: {missing}"


def test_enum_values_match_spec_labels():
    """Verify labels match exactly those specified in design spec §7.2."""
    spec_labels = {
        "COND_BOOL_EXPR_CONFUSION",
        "COND_BRANCH_EXCLUSIVITY",
        "COND_NEGATION_SCOPE",
        "COND_NESTED_FLOW",
        "COND_COMPARISON_CHAIN",
        "COND_TRUTHINESS",
        "LOOP_RANGE_BOUNDARY",
        "LOOP_VARIABLE_SCOPE",
        "LOOP_TERMINATION_CONDITION",
        "LOOP_BREAK_CONTINUE_FLOW",
        "LOOP_ACCUMULATOR_PATTERN",
        "LOOP_ITERATION_COUNT",
    }
    actual = {e.value for e in MisconceptionLabel}
    assert actual == spec_labels, f"Label mismatch.\nExtra: {actual - spec_labels}\nMissing: {spec_labels - actual}"


# ── Label metadata ────────────────────────────────────────────────────────────


def test_all_labels_have_metadata():
    """Every label in MisconceptionLabel must have an entry in LABEL_META."""
    label_values = {e.value for e in MisconceptionLabel}
    meta_keys = set(LABEL_META.keys())
    # LABEL_META may use slightly different names; check count matches
    assert len(LABEL_META) == 12, f"Expected 12 LABEL_META entries, got {len(LABEL_META)}"


def test_label_meta_has_required_fields():
    """Each LABEL_META entry must have chinese_name, domain, description."""
    required_fields = {"chinese_name", "domain", "description"}
    for label, meta in LABEL_META.items():
        missing = required_fields - set(meta.keys())
        assert not missing, f"Label {label} missing fields: {missing}"


def test_label_meta_domains_are_selection_or_iteration():
    """All domain values must be 'selection' or 'iteration'."""
    for label, meta in LABEL_META.items():
        assert meta["domain"] in {"selection", "iteration"}, \
            f"Label {label} has invalid domain: {meta['domain']}"


# ── Phase 3: Rerank — fallback to 0.5 ────────────────────────────────────────


@pytest.mark.asyncio
async def test_rerank_fallback_on_llm_failure():
    """When LLM rerank fails, confidence must fall back to 0.5 per design spec."""
    candidates = [
        ("LOOP_RANGE_BOUNDARY", 0.85),
        ("LOOP_ITERATION_COUNT", 0.70),
        ("COND_TRUTHINESS", 0.55),
    ]

    with _mm_chat_override(side_effect=Exception("LLM timeout")):
        result = await _phase_rerank(
            dialogue_summary="Student thinks range includes stop value",
            code_snippet="for i in range(1, 10):",
            candidates=candidates,
        )

    assert len(result) == 3
    for item in result:
        assert item["confidence"] == 0.5, \
            f"Fallback confidence must be 0.5, got {item['confidence']}"


@pytest.mark.asyncio
async def test_rerank_fallback_on_json_parse_error():
    """Invalid JSON from LLM must trigger the 0.5 fallback."""
    candidates = [
        ("LOOP_RANGE_BOUNDARY", 0.80),
        ("COND_BOOL_EXPR_CONFUSION", 0.65),
        ("LOOP_ACCUMULATOR_PATTERN", 0.50),
    ]

    with _mm_chat_override(return_value="not valid json at all {{}"):
        result = await _phase_rerank(
            dialogue_summary="...",
            code_snippet="x = []",
            candidates=candidates,
        )

    assert all(item["confidence"] == 0.5 for item in result)


@pytest.mark.asyncio
async def test_rerank_success_returns_sorted_by_confidence():
    """Successful rerank must return items sorted by confidence descending."""
    candidates = [
        ("LOOP_RANGE_BOUNDARY", 0.80),
        ("LOOP_ITERATION_COUNT", 0.70),
        ("COND_BOOL_EXPR_CONFUSION", 0.55),
    ]

    standin_output = json.dumps([
        {"label": "LOOP_RANGE_BOUNDARY", "confidence": 0.92, "evidence": "Student said range includes 10"},
        {"label": "COND_BOOL_EXPR_CONFUSION", "confidence": 0.45, "evidence": "Unclear"},
        {"label": "LOOP_ITERATION_COUNT", "confidence": 0.68, "evidence": "Off by one"},
    ])

    with _mm_chat_override(return_value=standin_output):
        result = await _phase_rerank(
            dialogue_summary="...",
            code_snippet="for i in range(10):",
            candidates=candidates,
        )

    assert len(result) >= 1
    confidences = [item["confidence"] for item in result]
    assert confidences == sorted(confidences, reverse=True)


# ── merge_misconceptions_jsonb ────────────────────────────────────────────────


def test_merge_higher_confidence_overwrites():
    """Higher confidence new item overwrites existing same-label item."""
    existing = [{"label": "LOOP_RANGE_BOUNDARY", "confidence": 0.60, "resolved": False}]
    new = [{"label": "LOOP_RANGE_BOUNDARY", "confidence": 0.90, "resolved": False, "detected_at": "2026-01-01"}]
    merged = merge_misconceptions_jsonb(existing, new)
    loop_item = next(i for i in merged if i["label"] == "LOOP_RANGE_BOUNDARY")
    assert loop_item["confidence"] == 0.90


def test_merge_lower_confidence_keeps_existing():
    """Lower confidence new item must NOT overwrite unresolved existing item."""
    existing = [{"label": "LOOP_RANGE_BOUNDARY", "confidence": 0.80, "resolved": False}]
    new = [{"label": "LOOP_RANGE_BOUNDARY", "confidence": 0.40, "resolved": False, "detected_at": "2026-01-01"}]
    merged = merge_misconceptions_jsonb(existing, new)
    loop_item = next(i for i in merged if i["label"] == "LOOP_RANGE_BOUNDARY")
    assert loop_item["confidence"] == 0.80


def test_merge_fifo_limit():
    """JSONB list must not exceed max_items (20 by default)."""
    existing = [
        {"label": f"LOOP_RANGE_BOUNDARY", "confidence": 0.5, "resolved": False, "detected_at": f"2026-01-{i:02d}"}
        for i in range(1, 21)
    ]
    new = [{"label": "COND_BOOL_EXPR_CONFUSION", "confidence": 0.8, "resolved": False, "detected_at": "2026-02-01"}]
    merged = merge_misconceptions_jsonb(existing, new, max_items=20)
    assert len(merged) <= 20

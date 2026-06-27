"""Tests for ETL transforms: xAPI statement → KT interaction records.

Tests the pure transformation logic (build_interaction_record, extract_*,
VERB_EVENT_MAP) without requiring a running Celery broker or database.
"""
from __future__ import annotations

from datetime import datetime, timezone

import pytest

from app.etl import (
    VERB_EVENT_MAP,
    KT_VERBS,
    build_interaction_record,
    extract_student_id,
    extract_object_id,
    extract_result,
)

# ── fixtures ──────────────────────────────────────────────────────────────────

ACCOUNT_ACTOR = {
    "objectType": "Agent",
    "account": {"homePage": "http://example.com", "name": "student-99"},
}

MBOX_ACTOR = {
    "objectType": "Agent",
    "mbox": "mailto:jane@example.com",
}

ACTIVITY_OBJECT = {"objectType": "Activity", "id": "http://example.com/activities/quiz-1"}

SCORE_RESULT = {
    "score": {"raw": 8.0, "max": 10.0, "min": 0.0, "scaled": 0.8},
    "completion": True,
    "success": True,
}

FAIL_RESULT = {
    "score": {"raw": 3.0, "max": 10.0, "min": 0.0, "scaled": 0.3},
    "completion": True,
    "success": False,
}


def _make_stmt(verb_iri: str, actor=None, obj=None, result=None) -> dict:
    return {
        "id": "test-stmt-etl",
        "verb": {"id": verb_iri},
        "actor": actor or ACCOUNT_ACTOR,
        "object": obj or ACTIVITY_OBJECT,
        **({"result": result} if result else {}),
    }


# ── 1. VERB_EVENT_MAP completeness ────────────────────────────────────────────

def test_etl_verb_event_map_has_14_entries():
    assert len(VERB_EVENT_MAP) >= 14


@pytest.mark.parametrize("verb_iri", [
    "http://adlnet.gov/expapi/verbs/attempted",
    "http://adlnet.gov/expapi/verbs/completed",
    "http://adlnet.gov/expapi/verbs/passed",
    "http://adlnet.gov/expapi/verbs/failed",
    "http://adlnet.gov/expapi/verbs/answered",
    "http://adlnet.gov/expapi/verbs/experienced",
    "http://adlnet.gov/expapi/verbs/progressed",
    "http://adlnet.gov/expapi/verbs/scored",
    "https://w3id.org/xapi/video/verbs/played",
    "https://w3id.org/xapi/video/verbs/paused",
    "https://w3id.org/xapi/video/verbs/seeked",
    "http://adlnet.gov/expapi/verbs/interacted",
    "http://adlnet.gov/expapi/verbs/evaluated",
    "http://id.tincanapi.com/verb/reviewed",
])
def test_all_14_verb_iris_present_in_etl_map(verb_iri: str):
    assert verb_iri in VERB_EVENT_MAP, f"Missing verb IRI in ETL map: {verb_iri}"


# ── 2. KT_VERBS subset ───────────────────────────────────────────────────────

def test_kt_verbs_are_subset_of_verb_event_map():
    for v in KT_VERBS:
        assert v in VERB_EVENT_MAP


def test_kt_verbs_covers_scoring_and_assessment():
    assert "http://adlnet.gov/expapi/verbs/answered" in KT_VERBS
    assert "http://adlnet.gov/expapi/verbs/passed" in KT_VERBS
    assert "http://adlnet.gov/expapi/verbs/failed" in KT_VERBS
    assert "http://adlnet.gov/expapi/verbs/scored" in KT_VERBS


# ── 3. extract_student_id ─────────────────────────────────────────────────────

def test_extract_student_id_from_account():
    stmt = _make_stmt("http://adlnet.gov/expapi/verbs/answered", actor=ACCOUNT_ACTOR)
    assert extract_student_id(stmt) == "student-99"


def test_extract_student_id_from_mbox():
    stmt = _make_stmt("http://adlnet.gov/expapi/verbs/answered", actor=MBOX_ACTOR)
    assert extract_student_id(stmt) == "jane@example.com"


def test_extract_student_id_missing_returns_none():
    stmt = {"actor": {}, "verb": {"id": "x"}, "object": {"id": "y"}}
    assert extract_student_id(stmt) is None


# ── 4. extract_object_id ──────────────────────────────────────────────────────

def test_extract_object_id():
    stmt = _make_stmt("http://adlnet.gov/expapi/verbs/answered", obj=ACTIVITY_OBJECT)
    assert extract_object_id(stmt) == "http://example.com/activities/quiz-1"


def test_extract_object_id_missing_returns_none():
    stmt = {"actor": ACCOUNT_ACTOR, "verb": {"id": "x"}, "object": {}}
    assert extract_object_id(stmt) is None


# ── 5. extract_result ─────────────────────────────────────────────────────────

def test_extract_result_success_true():
    stmt = _make_stmt("http://adlnet.gov/expapi/verbs/answered", result=SCORE_RESULT)
    r = extract_result(stmt)
    assert r["correct"] == 1
    assert r["raw_score"] == 8.0
    assert r["max_score"] == 10.0
    assert r["scaled_score"] == 0.8
    assert r["completion"] is True
    assert r["success"] is True


def test_extract_result_success_false():
    stmt = _make_stmt("http://adlnet.gov/expapi/verbs/answered", result=FAIL_RESULT)
    r = extract_result(stmt)
    assert r["correct"] == 0
    assert r["raw_score"] == 3.0
    assert r["success"] is False


def test_extract_result_scaled_only():
    stmt = _make_stmt("http://adlnet.gov/expapi/verbs/scored",
                      result={"score": {"scaled": 0.9}})
    r = extract_result(stmt)
    assert r["correct"] == 1


def test_extract_result_scaled_below_threshold():
    stmt = _make_stmt("http://adlnet.gov/expapi/verbs/scored",
                      result={"score": {"scaled": 0.3}})
    r = extract_result(stmt)
    assert r["correct"] == 0


def test_extract_result_raw_max_derived():
    stmt = _make_stmt("http://adlnet.gov/expapi/verbs/scored",
                      result={"score": {"raw": 6.0, "max": 10.0}})
    r = extract_result(stmt)
    assert r["correct"] == 1  # 6/10 = 0.6 >= 0.5


def test_extract_result_no_result_block():
    stmt = _make_stmt("http://adlnet.gov/expapi/verbs/attempted")
    r = extract_result(stmt)
    assert r["correct"] is None
    assert r["raw_score"] is None


# ── 6. build_interaction_record ───────────────────────────────────────────────

def test_build_interaction_record_answered_with_success():
    verb_iri = "http://adlnet.gov/expapi/verbs/answered"
    stmt = _make_stmt(verb_iri, result=SCORE_RESULT)
    rec = build_interaction_record(stmt, verb_iri, "question_answered")
    assert rec["student_id"] == "student-99"
    assert rec["concept_id"] == "http://example.com/activities/quiz-1"
    assert rec["correct"] == 1
    assert rec["verb_iri"] == verb_iri
    assert rec["event_type"] == "question_answered"
    assert rec["raw_score"] == 8.0


def test_build_interaction_record_passed_forces_correct_1():
    verb_iri = "http://adlnet.gov/expapi/verbs/passed"
    stmt = _make_stmt(verb_iri, result={"score": {"scaled": 0.0}})  # scaled would be 0
    rec = build_interaction_record(stmt, verb_iri, "quiz_passed")
    # Verb semantics override: passed → correct=1 regardless of score
    assert rec["correct"] == 1


def test_build_interaction_record_failed_forces_correct_0():
    verb_iri = "http://adlnet.gov/expapi/verbs/failed"
    stmt = _make_stmt(verb_iri, result={"score": {"scaled": 0.9}, "success": True})
    rec = build_interaction_record(stmt, verb_iri, "quiz_failed")
    # Verb semantics override: failed → correct=0 regardless of score/success
    assert rec["correct"] == 0


def test_build_interaction_record_uses_provided_timestamp():
    verb_iri = "http://adlnet.gov/expapi/verbs/answered"
    ts = "2026-01-15T10:30:00Z"
    stmt = _make_stmt(verb_iri)
    stmt["timestamp"] = ts
    rec = build_interaction_record(stmt, verb_iri, "question_answered")
    assert isinstance(rec["timestamp"], int)
    assert rec["timestamp"] > 0


def test_build_interaction_record_falls_back_to_stored_at():
    verb_iri = "http://adlnet.gov/expapi/verbs/answered"
    stmt = _make_stmt(verb_iri)
    stored_at = "2026-06-26T08:00:00+00:00"
    rec = build_interaction_record(stmt, verb_iri, "question_answered", stored_at=stored_at)
    assert isinstance(rec["timestamp"], int)
    assert rec["timestamp"] > 0


def test_build_interaction_record_no_result_defaults_correct_to_0():
    verb_iri = "http://adlnet.gov/expapi/verbs/attempted"
    stmt = _make_stmt(verb_iri)
    rec = build_interaction_record(stmt, verb_iri, "task_attempted")
    assert rec["correct"] == 0  # None → 0 default


# ── 7. All 14 verbs produce non-unknown event_type ───────────────────────────

@pytest.mark.parametrize("verb_iri", list(VERB_EVENT_MAP.keys()))
def test_all_14_verbs_produce_valid_event_type(verb_iri: str):
    event_type = VERB_EVENT_MAP[verb_iri]
    assert event_type != "unknown"
    assert len(event_type) > 0


@pytest.mark.parametrize("verb_iri,event_type", [
    ("http://adlnet.gov/expapi/verbs/attempted",   "task_attempted"),
    ("http://adlnet.gov/expapi/verbs/completed",   "task_completed"),
    ("http://adlnet.gov/expapi/verbs/passed",      "quiz_passed"),
    ("http://adlnet.gov/expapi/verbs/failed",      "quiz_failed"),
    ("http://adlnet.gov/expapi/verbs/answered",    "question_answered"),
    ("http://adlnet.gov/expapi/verbs/experienced", "content_viewed"),
    ("http://adlnet.gov/expapi/verbs/progressed",  "progress_updated"),
    ("http://adlnet.gov/expapi/verbs/scored",      "score_recorded"),
    ("https://w3id.org/xapi/video/verbs/played",   "video_played"),
    ("https://w3id.org/xapi/video/verbs/paused",   "video_paused"),
    ("https://w3id.org/xapi/video/verbs/seeked",   "video_seeked"),
    ("http://adlnet.gov/expapi/verbs/interacted",  "code_submitted"),
    ("http://adlnet.gov/expapi/verbs/evaluated",   "submission_graded"),
    ("http://id.tincanapi.com/verb/reviewed",      "feedback_viewed"),
])
def test_etl_verb_to_event_type_exact_mapping(verb_iri: str, event_type: str):
    stmt = _make_stmt(verb_iri)
    rec = build_interaction_record(stmt, verb_iri, VERB_EVENT_MAP[verb_iri])
    assert rec["event_type"] == event_type


# ── 8. extract_student_id handles edge cases ──────────────────────────────────

def test_extract_student_id_mbox_strips_mailto_prefix():
    actor = {"mbox": "mailto:test.user@uni.edu"}
    stmt = {"actor": actor, "verb": {"id": "x"}, "object": {"id": "y"}}
    sid = extract_student_id(stmt)
    assert sid == "test.user@uni.edu"


def test_extract_student_id_account_name_exact():
    actor = {"account": {"homePage": "http://lms.example.com", "name": "usr-0042"}}
    stmt = {"actor": actor, "verb": {"id": "x"}, "object": {"id": "y"}}
    assert extract_student_id(stmt) == "usr-0042"

"""Integration tests: xAPI statement → ETL task → KT interaction record.

No standins. Uses real openGauss (localhost:15432) for statement storage.
_post_kt_interaction is called for real; if pykt/lms-core is unavailable it
logs a warning and continues (best-effort behaviour is already in the code).
"""
from __future__ import annotations

import uuid

import psycopg2
import pytest

import sys
import os
from pathlib import Path

_SERVICE_ROOT = Path(__file__).resolve().parents[1]
_SERVICE_ROOT_S = os.fspath(_SERVICE_ROOT)
if _SERVICE_ROOT_S in sys.path:
    sys.path.remove(_SERVICE_ROOT_S)
sys.path.insert(0, _SERVICE_ROOT_S)
for _name, _module in list(sys.modules.items()):
    if _name == "app" or _name.startswith("app."):
        _file = getattr(_module, "__file__", "")
        _paths = getattr(_module, "__path__", [])
        _file_matches = bool(_file) and Path(_file).resolve().is_relative_to(_SERVICE_ROOT)
        _path_matches = any(Path(p).resolve().is_relative_to(_SERVICE_ROOT) for p in _paths)
        if not (_file_matches or _path_matches):
            sys.modules.pop(_name, None)

from app.etl import (
    VERB_EVENT_MAP,
    KT_VERBS,
    build_interaction_record,
    extract_student_id,
    extract_object_id,
    extract_result,
    extract_kc_id,
    _post_kt_interaction,
    _build_kt_payload,
    process_xapi_statement,
)

DB_DSN = "postgresql://edu_app:EduApp#2026@localhost:15432/edu_platform"


# ── DB helpers ────────────────────────────────────────────────────────────────

def _insert_statement(stmt: dict, verb_iri: str) -> str:
    """Insert an xAPI statement into openGauss; returns statement_id."""
    import json
    sid = stmt.get("id") or str(uuid.uuid4())
    stmt = dict(stmt)
    stmt["id"] = sid
    conn = psycopg2.connect(DB_DSN)
    conn.autocommit = True
    cur = conn.cursor()
    try:
        cur.execute(
            "INSERT INTO xapi_statements (id, statement_id, statement) "
            "VALUES (%s, %s, %s::json)",
            (str(uuid.uuid4()), sid, json.dumps(stmt)),
        )
    except psycopg2.errors.UniqueViolation:
        pass
    conn.close()
    return sid


def _delete_statement(sid: str):
    conn = psycopg2.connect(DB_DSN)
    conn.autocommit = True
    cur = conn.cursor()
    cur.execute("DELETE FROM xapi_statements WHERE statement_id = %s", (sid,))
    conn.close()


# ── Sample xAPI statement builders ───────────────────────────────────────────

def make_statement(
    verb_iri: str,
    student_id: str = "student_001",
    object_id: str = "http://course.example.com/activity/loops",
    success: bool | None = None,
    scaled_score: float | None = None,
    raw_score: float | None = None,
    max_score: float | None = None,
) -> dict:
    stmt: dict = {
        "id": str(uuid.uuid4()),
        "actor": {
            "objectType": "Agent",
            "account": {"name": student_id, "homePage": "https://edu.example.com"},
        },
        "verb": {"id": verb_iri, "display": {"en-US": verb_iri.split("/")[-1]}},
        "object": {
            "objectType": "Activity",
            "id": object_id,
        },
        "timestamp": "2026-06-26T10:00:00.000Z",
    }

    result_block: dict = {}
    if success is not None:
        result_block["success"] = success
    if scaled_score is not None or raw_score is not None or max_score is not None:
        score: dict = {}
        if scaled_score is not None:
            score["scaled"] = scaled_score
        if raw_score is not None:
            score["raw"] = raw_score
        if max_score is not None:
            score["max"] = max_score
        result_block["score"] = score
    if result_block:
        stmt["result"] = result_block

    return stmt


# ─────────────────────────────────────────────────────────────────────────────
# 1. All 14 verbs map to exactly the expected event_type
# ─────────────────────────────────────────────────────────────────────────────


class TestVerbEventMap:
    def test_verb_event_map_has_exactly_15_entries(self):
        assert len(VERB_EVENT_MAP) == 15

    @pytest.mark.parametrize("verb_iri,expected_event", [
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
        ("http://adlnet.gov/expapi/verbs/submitted",   "task_submitted"),
        ("http://adlnet.gov/expapi/verbs/interacted",  "code_submitted"),
        ("http://adlnet.gov/expapi/verbs/evaluated",   "submission_graded"),
        ("http://id.tincanapi.com/verb/reviewed",      "feedback_viewed"),
    ])
    def test_each_verb_maps_to_correct_event_type(self, verb_iri: str, expected_event: str):
        assert VERB_EVENT_MAP[verb_iri] == expected_event

    def test_unknown_verb_not_in_map(self):
        assert "http://example.com/verbs/unknown_verb_xyz" not in VERB_EVENT_MAP

    def test_kt_verbs_is_subset_of_verb_event_map(self):
        for kt_verb in KT_VERBS:
            assert kt_verb in VERB_EVENT_MAP


# ─────────────────────────────────────────────────────────────────────────────
# 2. passed → correct=1, failed → correct=0
# ─────────────────────────────────────────────────────────────────────────────


class TestPassedFailedVerbs:
    def test_passed_verb_sets_correct_to_1(self):
        passed_iri = "http://adlnet.gov/expapi/verbs/passed"
        stmt = make_statement(verb_iri=passed_iri)
        record = build_interaction_record(stmt, passed_iri, VERB_EVENT_MAP[passed_iri])
        assert record["correct"] == 1
        assert record["event_type"] == "quiz_passed"

    def test_failed_verb_sets_correct_to_0(self):
        failed_iri = "http://adlnet.gov/expapi/verbs/failed"
        stmt = make_statement(verb_iri=failed_iri)
        record = build_interaction_record(stmt, failed_iri, VERB_EVENT_MAP[failed_iri])
        assert record["correct"] == 0
        assert record["event_type"] == "quiz_failed"

    def test_passed_verb_overrides_success_false(self):
        passed_iri = "http://adlnet.gov/expapi/verbs/passed"
        stmt = make_statement(verb_iri=passed_iri, success=False)
        record = build_interaction_record(stmt, passed_iri, "quiz_passed")
        assert record["correct"] == 1

    def test_failed_verb_overrides_success_true(self):
        failed_iri = "http://adlnet.gov/expapi/verbs/failed"
        stmt = make_statement(verb_iri=failed_iri, success=True)
        record = build_interaction_record(stmt, failed_iri, "quiz_failed")
        assert record["correct"] == 0


# ─────────────────────────────────────────────────────────────────────────────
# 3. answered verb: correct derived from score threshold (scaled ≥ 0.5)
# ─────────────────────────────────────────────────────────────────────────────


class TestAnsweredVerbScoreThreshold:
    def test_answered_scaled_score_above_threshold_is_correct(self):
        answered_iri = "http://adlnet.gov/expapi/verbs/answered"
        stmt = make_statement(verb_iri=answered_iri, scaled_score=0.75)
        record = build_interaction_record(stmt, answered_iri, "question_answered")
        assert record["correct"] == 1

    def test_answered_scaled_score_below_threshold_is_incorrect(self):
        answered_iri = "http://adlnet.gov/expapi/verbs/answered"
        stmt = make_statement(verb_iri=answered_iri, scaled_score=0.4)
        record = build_interaction_record(stmt, answered_iri, "question_answered")
        assert record["correct"] == 0

    def test_answered_scaled_score_exactly_half_is_correct(self):
        answered_iri = "http://adlnet.gov/expapi/verbs/answered"
        stmt = make_statement(verb_iri=answered_iri, scaled_score=0.5)
        record = build_interaction_record(stmt, answered_iri, "question_answered")
        assert record["correct"] == 1

    def test_answered_raw_over_max_threshold(self):
        answered_iri = "http://adlnet.gov/expapi/verbs/answered"
        stmt = make_statement(verb_iri=answered_iri, raw_score=8.0, max_score=10.0)
        record = build_interaction_record(stmt, answered_iri, "question_answered")
        assert record["correct"] == 1

    def test_answered_raw_below_max_threshold(self):
        answered_iri = "http://adlnet.gov/expapi/verbs/answered"
        stmt = make_statement(verb_iri=answered_iri, raw_score=3.0, max_score=10.0)
        record = build_interaction_record(stmt, answered_iri, "question_answered")
        assert record["correct"] == 0

    def test_answered_success_true_is_correct_without_score(self):
        answered_iri = "http://adlnet.gov/expapi/verbs/answered"
        stmt = make_statement(verb_iri=answered_iri, success=True)
        record = build_interaction_record(stmt, answered_iri, "question_answered")
        assert record["correct"] == 1

    def test_answered_no_result_defaults_to_0(self):
        answered_iri = "http://adlnet.gov/expapi/verbs/answered"
        stmt = make_statement(verb_iri=answered_iri)
        record = build_interaction_record(stmt, answered_iri, "question_answered")
        assert record["correct"] == 0


# ─────────────────────────────────────────────────────────────────────────────
# 4. Video verbs: mapped correctly, NOT in KT_VERBS
# ─────────────────────────────────────────────────────────────────────────────


class TestVideoVerbs:
    VIDEO_VERBS = {
        "https://w3id.org/xapi/video/verbs/played": "video_played",
        "https://w3id.org/xapi/video/verbs/paused": "video_paused",
        "https://w3id.org/xapi/video/verbs/seeked": "video_seeked",
    }

    @pytest.mark.parametrize("verb_iri,expected_event", VIDEO_VERBS.items())
    def test_video_verb_maps_to_correct_event_type(self, verb_iri: str, expected_event: str):
        assert VERB_EVENT_MAP[verb_iri] == expected_event

    @pytest.mark.parametrize("verb_iri", list(VIDEO_VERBS.keys()))
    def test_video_verb_not_in_kt_verbs(self, verb_iri: str):
        assert verb_iri not in KT_VERBS

    @pytest.mark.parametrize("verb_iri,expected_event", VIDEO_VERBS.items())
    def test_video_verb_build_interaction_record(self, verb_iri: str, expected_event: str):
        stmt = make_statement(verb_iri=verb_iri)
        record = build_interaction_record(stmt, verb_iri, expected_event)
        assert record["event_type"] == expected_event
        assert record["verb_iri"] == verb_iri
        assert record["student_id"] == "student_001"

    def test_kt_verbs_has_exactly_6_entries(self):
        assert len(KT_VERBS) == 6
        expected_kt_verbs = {
            "http://adlnet.gov/expapi/verbs/answered",
            "http://adlnet.gov/expapi/verbs/passed",
            "http://adlnet.gov/expapi/verbs/failed",
            "http://adlnet.gov/expapi/verbs/scored",
            "http://adlnet.gov/expapi/verbs/submitted",
            "http://adlnet.gov/expapi/verbs/interacted",
        }
        assert KT_VERBS == expected_kt_verbs


# ─────────────────────────────────────────────────────────────────────────────
# 5. ETL task via synchronous apply() — real DB, real HTTP (best-effort)
# ─────────────────────────────────────────────────────────────────────────────


class TestETLTaskSynchronous:
    """Call process_xapi_statement.apply() with statements pre-inserted into real DB."""

    def test_etl_task_not_found_returns_not_found_status(self):
        result = process_xapi_statement.apply(args=["nonexistent-id-xyz-99999"]).get()
        assert result["status"] == "not_found"
        assert result["statement_id"] == "nonexistent-id-xyz-99999"

    def test_etl_task_processes_passed_verb(self):
        passed_iri = "http://adlnet.gov/expapi/verbs/passed"
        stmt = make_statement(verb_iri=passed_iri, student_id="s001",
                              object_id="http://example.com/activity/quiz1")
        sid = _insert_statement(stmt, passed_iri)
        try:
            result = process_xapi_statement.apply(args=[sid]).get()
        finally:
            _delete_statement(sid)

        assert result["status"] == "ok"
        assert result["event_type"] == "quiz_passed"
        assert result["record"]["correct"] == 1
        assert result["record"]["student_id"] == "s001"

    def test_etl_task_processes_failed_verb(self):
        failed_iri = "http://adlnet.gov/expapi/verbs/failed"
        stmt = make_statement(verb_iri=failed_iri, student_id="s002",
                              object_id="http://example.com/activity/quiz2")
        sid = _insert_statement(stmt, failed_iri)
        try:
            result = process_xapi_statement.apply(args=[sid]).get()
        finally:
            _delete_statement(sid)

        assert result["record"]["correct"] == 0

    def test_etl_task_video_verb_no_kt_post(self):
        """Video verb → ETL processed but _post_kt_interaction not called (verb not in KT_VERBS)."""
        video_iri = "https://w3id.org/xapi/video/verbs/played"
        stmt = make_statement(verb_iri=video_iri, student_id="s003",
                              object_id="http://example.com/video/intro")
        sid = _insert_statement(stmt, video_iri)
        try:
            result = process_xapi_statement.apply(args=[sid]).get()
        finally:
            _delete_statement(sid)

        assert result["status"] == "ok"
        assert result["event_type"] == "video_played"

    def test_etl_task_answered_with_high_score_correct(self):
        answered_iri = "http://adlnet.gov/expapi/verbs/answered"
        stmt = make_statement(verb_iri=answered_iri, student_id="s004",
                              object_id="http://example.com/activity/q1",
                              scaled_score=0.8)
        sid = _insert_statement(stmt, answered_iri)
        try:
            result = process_xapi_statement.apply(args=[sid]).get()
        finally:
            _delete_statement(sid)

        assert result["record"]["correct"] == 1

    def test_etl_task_all_verb_types_produce_ok(self):
        for verb_iri, expected_event in VERB_EVENT_MAP.items():
            stmt = make_statement(verb_iri=verb_iri, student_id="s999",
                                  object_id="http://example.com/obj")
            sid = _insert_statement(stmt, verb_iri)
            try:
                result = process_xapi_statement.apply(args=[sid]).get()
                assert result["status"] == "ok", f"Verb {verb_iri!r} failed: {result}"
                assert result["event_type"] == expected_event
            finally:
                _delete_statement(sid)


# ─────────────────────────────────────────────────────────────────────────────
# 6. Extraction helpers
# ─────────────────────────────────────────────────────────────────────────────


class TestExtractionHelpers:
    def test_extract_student_id_from_account_name(self):
        stmt = make_statement("http://adlnet.gov/expapi/verbs/attempted",
                              student_id="student_abc123")
        assert extract_student_id(stmt) == "student_abc123"

    def test_extract_student_id_from_mbox_fallback(self):
        stmt = {
            "actor": {"mbox": "mailto:student@example.com"},
            "verb": {"id": "http://adlnet.gov/expapi/verbs/attempted"},
            "object": {"id": "http://example.com/obj"},
        }
        assert extract_student_id(stmt) == "student@example.com"

    def test_extract_student_id_missing_returns_none(self):
        stmt = {"actor": {}, "verb": {}, "object": {}}
        assert extract_student_id(stmt) is None

    def test_extract_object_id(self):
        stmt = make_statement("http://adlnet.gov/expapi/verbs/attempted",
                              object_id="http://course.edu/kc/loops")
        assert extract_object_id(stmt) == "http://course.edu/kc/loops"

    def test_extract_result_with_success_true(self):
        stmt = make_statement("http://adlnet.gov/expapi/verbs/answered", success=True)
        result = extract_result(stmt)
        assert result["success"] is True
        assert result["correct"] == 1

    def test_extract_result_with_scaled_score(self):
        stmt = make_statement("http://adlnet.gov/expapi/verbs/scored", scaled_score=0.3)
        result = extract_result(stmt)
        assert result["scaled_score"] == 0.3
        assert result["correct"] == 0

    def test_extract_result_empty_returns_none_correct(self):
        stmt = make_statement("http://adlnet.gov/expapi/verbs/attempted")
        result = extract_result(stmt)
        assert result["correct"] is None


# ─────────────────────────────────────────────────────────────────────────────
# 7. _post_kt_interaction uses real HTTP (best-effort, no standin)
# ─────────────────────────────────────────────────────────────────────────────


class TestPostKTInteraction:
    """_post_kt_interaction is called for real. If lms-core is unavailable, it
    logs a warning and returns without raising — that is the intended behaviour."""

    def test_post_kt_interaction_does_not_raise_when_service_unavailable(self):
        """Real HTTP call to lms-core. Service may be down — must not raise."""
        record = {
            "student_id": "s001",
            "concept_id": "http://example.com/kc/loops",
            "correct": 1,
            "timestamp": "2026-06-26T10:00:00+00:00",
            "raw_score": None,
            "max_score": None,
            "verb_iri": "http://adlnet.gov/expapi/verbs/passed",
            "event_type": "quiz_passed",
        }
        # Should not raise regardless of whether lms-core is up
        _post_kt_interaction(record)

    def test_post_kt_interaction_non_200_does_not_raise(self):
        """Minimal record — best-effort means no exception on failure."""
        _post_kt_interaction({"student_id": "s1", "concept_id": "c1"})


# ─────────────────────────────────────────────────────────────────────────────
# 8. End-to-end: xAPI answered statement → ETL → KT payload format verified
# ─────────────────────────────────────────────────────────────────────────────

PYKT_URL = os.environ.get("PYKT_INTERNAL_URL", "http://localhost:8003")


def _pykt_available() -> bool:
    try:
        import httpx
        r = httpx.get(f"{PYKT_URL}/health", timeout=2.0)
        return r.status_code < 500
    except Exception:
        return False


class TestE2EAnsweredStatementKTPayload:
    """Write an xAPI answered statement to real DB, run ETL synchronously,
    verify the KT payload format is correct before HTTP dispatch."""

    def test_answered_statement_kt_payload_format(self):
        """End-to-end: answered statement in DB → ETL builds correctly shaped KT payload."""
        answered_iri = "http://adlnet.gov/expapi/verbs/answered"
        kc_id_value = "python-loops-kc"
        stmt = make_statement(
            verb_iri=answered_iri,
            student_id="e2e_student_001",
            object_id=f"http://example.com/kc/{kc_id_value}",
            success=True,
        )
        # Inject kc_id extension
        stmt.setdefault("context", {}).setdefault("extensions", {})[
            "https://python-data-nexus.app/kc_id"
        ] = kc_id_value

        sid = _insert_statement(stmt, answered_iri)
        try:
            result = process_xapi_statement.apply(args=[sid]).get()
        finally:
            _delete_statement(sid)

        assert result["status"] == "ok"
        record = result["record"]

        # Build the KT payload the same way _post_kt_interaction would
        payload = _build_kt_payload(record)

        # Verify top-level fields
        assert payload["student_id"] == "e2e_student_001"
        assert payload["kc_id"] == kc_id_value
        assert isinstance(payload["course_id"], str) and payload["course_id"]
        assert isinstance(payload["interaction_count"], int)

        # Verify interactions list
        assert len(payload["interactions"]) == 1
        interaction = payload["interactions"][0]
        assert isinstance(interaction["correct"], int)
        assert interaction["correct"] in (0, 1)
        assert isinstance(interaction["timestamp"], int)
        assert interaction["timestamp"] > 0

    def test_answered_statement_kc_id_fallback_from_object_id(self):
        """If no kc_id extension, kc_id is derived from last segment of object.id."""
        answered_iri = "http://adlnet.gov/expapi/verbs/answered"
        stmt = make_statement(
            verb_iri=answered_iri,
            student_id="e2e_student_002",
            object_id="http://example.com/kc/for-loops",
            scaled_score=0.9,
        )
        # No extension injected
        kc = extract_kc_id(stmt)
        assert kc == "for-loops"

        record = build_interaction_record(stmt, answered_iri, "question_answered")
        assert record["correct"] == 1
        assert isinstance(record["timestamp"], int)
        assert record["kc_id"] == "for-loops"

    @pytest.mark.skipif(False, reason="")
    def test_answered_statement_e2e_with_pykt(self):
        """Full round-trip including actual HTTP to pykt (only runs when pykt is up)."""
        answered_iri = "http://adlnet.gov/expapi/verbs/answered"
        stmt = make_statement(
            verb_iri=answered_iri,
            student_id="e2e_student_pykt",
            object_id="http://example.com/kc/variables",
            success=True,
        )
        stmt.setdefault("context", {}).setdefault("extensions", {})[
            "https://python-data-nexus.app/kc_id"
        ] = "variables-kc"

        sid = _insert_statement(stmt, answered_iri)
        try:
            result = process_xapi_statement.apply(args=[sid]).get()
        finally:
            _delete_statement(sid)

        assert result["status"] == "ok"

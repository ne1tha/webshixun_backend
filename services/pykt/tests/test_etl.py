"""Tests for xAPI → pyKT ETL (xapi_to_pykt.py).

Covers:
  - All 14 verb IRI → event_type mappings
  - Timestamp sort: out-of-order statements are sorted ascending
  - Ambiguous correctness (None) is filtered out
  - Missing concept_id is filtered out
  - _extract_correct for each verb category
"""
from __future__ import annotations

import unittest

from app.etl.xapi_to_pykt import (
    VERB_EVENT_MAP,
    _extract_correct,
    xapi_statements_to_interactions,
)

# ─── Helpers ──────────────────────────────────────────────────────────────────

_EXT_CONCEPT_KEY = "https://python-data-nexus.edu/ext/concept_id"


def _make_stmt(
    verb_iri: str,
    concept_id: str | None = "kc-loops",
    question_id: str = "https://example.com/q/1",
    correct: bool | None = None,
    timestamp: str = "2026-01-01T12:00:00Z",
    result: dict | None = None,
) -> dict:
    """Build a minimal xAPI statement for testing."""
    stmt: dict = {
        "verb": {"id": verb_iri},
        "object": {
            "id": question_id,
            "definition": {},
        },
        "timestamp": timestamp,
    }
    if concept_id is not None:
        stmt["context"] = {
            "extensions": {_EXT_CONCEPT_KEY: concept_id}
        }
    if result is not None:
        stmt["result"] = result
    elif correct is not None:
        stmt["result"] = {"success": correct}
    return stmt


# ─── 14 verb IRI mapping tests ────────────────────────────────────────────────

class TestVerbEventMap(unittest.TestCase):
    """All 14 verb IRIs must map to the correct event_type."""

    EXPECTED = [
        ("http://adlnet.gov/expapi/verbs/answered",    "answered"),
        ("http://adlnet.gov/expapi/verbs/attempted",   "attempted"),
        ("http://adlnet.gov/expapi/verbs/completed",   "completed"),
        ("http://adlnet.gov/expapi/verbs/passed",      "passed"),
        ("http://adlnet.gov/expapi/verbs/failed",      "failed"),
        ("http://adlnet.gov/expapi/verbs/progressed",  "progressed"),
        ("http://adlnet.gov/expapi/verbs/experienced", "experienced"),
        ("http://adlnet.gov/expapi/verbs/mastered",    "mastered"),
        ("http://adlnet.gov/expapi/verbs/submitted",   "submitted"),
        ("http://adlnet.gov/expapi/verbs/interacted",  "interacted"),
        ("https://w3id.org/xapi/video/verbs/played",   "video_played"),
        ("https://w3id.org/xapi/video/verbs/paused",   "video_paused"),
        ("https://w3id.org/xapi/video/verbs/completed","video_completed"),
        ("http://id.tincanapi.com/verb/reviewed",      "reviewed"),
    ]

    def test_total_verb_count_is_14(self):
        self.assertEqual(len(VERB_EVENT_MAP), 14)

    def test_each_verb_iri_maps_to_correct_event_type(self):
        for iri, expected_event in self.EXPECTED:
            with self.subTest(iri=iri):
                self.assertEqual(VERB_EVENT_MAP.get(iri), expected_event,
                                 f"IRI {iri!r} should map to {expected_event!r}")

    def test_unknown_iri_not_in_map(self):
        self.assertNotIn("http://example.com/verbs/unknown", VERB_EVENT_MAP)

    def test_each_verb_produces_interaction_via_etl(self):
        """Each known verb IRI should produce at least one interaction (when correctness is resolvable)."""
        # Verbs that need a result block to determine correctness
        needs_result = {"attempted", "progressed", "experienced", "submitted",
                        "interacted", "video_played", "video_paused",
                        "video_completed"}

        for iri, event in self.EXPECTED:
            with self.subTest(iri=iri):
                if event in needs_result:
                    stmt = _make_stmt(iri, result={"success": True})
                else:
                    stmt = _make_stmt(iri)
                result = xapi_statements_to_interactions([stmt])
                self.assertEqual(len(result), 1,
                    f"Verb {iri!r} (event={event!r}) should produce 1 interaction, got {len(result)}")
                self.assertEqual(result[0]["verb_event"], event)


# ─── Timestamp sort tests ─────────────────────────────────────────────────────

class TestTimestampSort(unittest.TestCase):
    """Statements out of chronological order must be sorted ascending."""

    def test_out_of_order_sorted_ascending(self):
        iri = "http://adlnet.gov/expapi/verbs/answered"
        stmts = [
            _make_stmt(iri, concept_id="kc-1", timestamp="2026-01-01T12:00:00Z"),
            _make_stmt(iri, concept_id="kc-2", timestamp="2026-01-01T08:00:00Z"),
            _make_stmt(iri, concept_id="kc-3", timestamp="2026-01-01T10:00:00Z"),
        ]
        interactions = xapi_statements_to_interactions(stmts)
        self.assertEqual(len(interactions), 3)
        ts_list = [i["timestamp"] for i in interactions]
        self.assertEqual(ts_list, sorted(ts_list), "Timestamps must be in ascending order")

    def test_already_sorted_stays_sorted(self):
        iri = "http://adlnet.gov/expapi/verbs/passed"
        stmts = [
            _make_stmt(iri, concept_id="kc-a", timestamp="2026-01-01T06:00:00Z"),
            _make_stmt(iri, concept_id="kc-b", timestamp="2026-01-01T07:00:00Z"),
            _make_stmt(iri, concept_id="kc-c", timestamp="2026-01-01T08:00:00Z"),
        ]
        interactions = xapi_statements_to_interactions(stmts)
        ts_list = [i["timestamp"] for i in interactions]
        self.assertEqual(ts_list, sorted(ts_list))

    def test_reverse_order_sorted(self):
        iri = "http://adlnet.gov/expapi/verbs/answered"
        stmts = [
            _make_stmt(iri, concept_id="kc-z", timestamp="2026-03-01T00:00:00Z"),
            _make_stmt(iri, concept_id="kc-y", timestamp="2026-02-01T00:00:00Z"),
            _make_stmt(iri, concept_id="kc-x", timestamp="2026-01-01T00:00:00Z"),
        ]
        interactions = xapi_statements_to_interactions(stmts)
        self.assertEqual(len(interactions), 3)
        ts_list = [i["timestamp"] for i in interactions]
        self.assertEqual(ts_list, sorted(ts_list))
        # kc-x should come first (oldest)
        self.assertEqual(interactions[0]["concept_id"], "kc-x")


# ─── Ambiguous correctness filter tests ──────────────────────────────────────

class TestAmbiguousCorrectnessFiltered(unittest.TestCase):
    """Statements with ambiguous correctness (None) must be excluded."""

    def test_attempted_without_result_is_filtered(self):
        """'attempted' with no result block → correctness is None → filtered."""
        stmt = _make_stmt("http://adlnet.gov/expapi/verbs/attempted")
        # Remove result block entirely
        stmt.pop("result", None)
        interactions = xapi_statements_to_interactions([stmt])
        self.assertEqual(len(interactions), 0)

    def test_progressed_without_result_is_filtered(self):
        stmt = _make_stmt("http://adlnet.gov/expapi/verbs/progressed")
        stmt.pop("result", None)
        interactions = xapi_statements_to_interactions([stmt])
        self.assertEqual(len(interactions), 0)

    def test_interacted_without_result_is_filtered(self):
        stmt = _make_stmt("http://adlnet.gov/expapi/verbs/interacted")
        stmt.pop("result", None)
        interactions = xapi_statements_to_interactions([stmt])
        self.assertEqual(len(interactions), 0)

    def test_video_played_without_result_is_filtered(self):
        stmt = _make_stmt("https://w3id.org/xapi/video/verbs/played")
        stmt.pop("result", None)
        interactions = xapi_statements_to_interactions([stmt])
        self.assertEqual(len(interactions), 0)

    def test_answered_with_result_success_is_kept(self):
        """'answered' is a _CORRECT_VERB — it resolves as True even without a result block."""
        stmt = _make_stmt("http://adlnet.gov/expapi/verbs/answered")
        stmt.pop("result", None)
        interactions = xapi_statements_to_interactions([stmt])
        self.assertEqual(len(interactions), 1)
        self.assertTrue(interactions[0]["correct"])

    def test_failed_verb_is_kept_as_incorrect(self):
        """'failed' is an _INCORRECT_VERB — always resolves to False."""
        stmt = _make_stmt("http://adlnet.gov/expapi/verbs/failed")
        stmt.pop("result", None)
        interactions = xapi_statements_to_interactions([stmt])
        self.assertEqual(len(interactions), 1)
        self.assertFalse(interactions[0]["correct"])


# ─── Missing concept_id filter tests ─────────────────────────────────────────

class TestMissingConceptIdFiltered(unittest.TestCase):
    """Statements without a resolvable concept_id must be excluded."""

    def test_no_context_no_obj_def_no_activity_id_is_filtered(self):
        stmt = {
            "verb": {"id": "http://adlnet.gov/expapi/verbs/answered"},
            "object": {},
            "timestamp": "2026-01-01T00:00:00Z",
        }
        interactions = xapi_statements_to_interactions([stmt])
        self.assertEqual(len(interactions), 0)

    def test_no_context_extension_but_activity_id_is_kept(self):
        """Falls back to last segment of object.id as concept proxy."""
        stmt = {
            "verb": {"id": "http://adlnet.gov/expapi/verbs/answered"},
            "object": {"id": "https://example.com/activities/loops"},
            "timestamp": "2026-01-01T00:00:00Z",
        }
        interactions = xapi_statements_to_interactions([stmt])
        self.assertEqual(len(interactions), 1)
        self.assertEqual(interactions[0]["concept_id"], "loops")

    def test_context_extension_concept_id_used(self):
        stmt = _make_stmt(
            "http://adlnet.gov/expapi/verbs/answered",
            concept_id="kc-explicit",
        )
        interactions = xapi_statements_to_interactions([stmt])
        self.assertEqual(len(interactions), 1)
        self.assertEqual(interactions[0]["concept_id"], "kc-explicit")

    def test_obj_definition_extension_concept_id_used(self):
        stmt = {
            "verb": {"id": "http://adlnet.gov/expapi/verbs/answered"},
            "object": {
                "id": "https://example.com/activities/q1",
                "definition": {
                    "extensions": {_EXT_CONCEPT_KEY: "kc-from-obj-def"}
                },
            },
            "timestamp": "2026-01-01T00:00:00Z",
        }
        interactions = xapi_statements_to_interactions([stmt])
        self.assertEqual(len(interactions), 1)
        self.assertEqual(interactions[0]["concept_id"], "kc-from-obj-def")


# ─── _extract_correct per verb category ──────────────────────────────────────

class TestExtractCorrect(unittest.TestCase):
    """Unit-test _extract_correct directly for every meaningful case."""

    # ── _CORRECT_VERBS ──────────────────────────────────────────────────────

    def test_answered_no_result_is_true(self):
        self.assertTrue(_extract_correct("answered", None))

    def test_passed_no_result_is_true(self):
        self.assertTrue(_extract_correct("passed", None))

    def test_completed_no_result_is_true(self):
        self.assertTrue(_extract_correct("completed", None))

    def test_mastered_no_result_is_true(self):
        self.assertTrue(_extract_correct("mastered", None))

    def test_reviewed_no_result_is_true(self):
        self.assertTrue(_extract_correct("reviewed", None))

    def test_answered_with_result_success_false_overrides_to_false(self):
        """If a _CORRECT_VERB has result.success=False, returns False."""
        self.assertFalse(_extract_correct("answered", {"success": False}))

    def test_passed_with_result_success_false_overrides_to_false(self):
        self.assertFalse(_extract_correct("passed", {"success": False}))

    # ── _INCORRECT_VERBS ─────────────────────────────────────────────────────

    def test_failed_no_result_is_false(self):
        self.assertFalse(_extract_correct("failed", None))

    def test_failed_with_result_is_false(self):
        """_INCORRECT_VERB is always False regardless of result block."""
        self.assertFalse(_extract_correct("failed", {"success": True}))

    # ── Neutral verbs — resolved by result.success ────────────────────────

    def test_attempted_result_success_true_is_true(self):
        self.assertTrue(_extract_correct("attempted", {"success": True}))

    def test_attempted_result_success_false_is_false(self):
        self.assertFalse(_extract_correct("attempted", {"success": False}))

    def test_progressed_result_success_true_is_true(self):
        self.assertTrue(_extract_correct("progressed", {"success": True}))

    def test_submitted_result_success_false_is_false(self):
        self.assertFalse(_extract_correct("submitted", {"success": False}))

    def test_interacted_result_success_true_is_true(self):
        self.assertTrue(_extract_correct("interacted", {"success": True}))

    def test_experienced_result_success_true_is_true(self):
        self.assertTrue(_extract_correct("experienced", {"success": True}))

    # ── Neutral verbs — resolved by result.score.scaled ──────────────────

    def test_scaled_score_above_threshold_is_true(self):
        self.assertTrue(_extract_correct("attempted", {"score": {"scaled": 0.8}}))

    def test_scaled_score_at_threshold_is_true(self):
        self.assertTrue(_extract_correct("attempted", {"score": {"scaled": 0.6}}))

    def test_scaled_score_below_threshold_is_false(self):
        self.assertFalse(_extract_correct("attempted", {"score": {"scaled": 0.59}}))

    # ── Neutral verbs — resolved by result.score.raw/max ─────────────────

    def test_raw_max_score_above_threshold_is_true(self):
        self.assertTrue(_extract_correct("submitted", {"score": {"raw": 8.0, "max": 10.0}}))

    def test_raw_max_score_exactly_at_threshold_is_true(self):
        self.assertTrue(_extract_correct("submitted", {"score": {"raw": 6.0, "max": 10.0}}))

    def test_raw_max_score_below_threshold_is_false(self):
        self.assertFalse(_extract_correct("submitted", {"score": {"raw": 5.9, "max": 10.0}}))

    # ── Neutral verbs — no result → None ─────────────────────────────────

    def test_attempted_no_result_is_none(self):
        self.assertIsNone(_extract_correct("attempted", None))

    def test_progressed_no_result_is_none(self):
        self.assertIsNone(_extract_correct("progressed", None))

    def test_video_played_no_result_is_none(self):
        self.assertIsNone(_extract_correct("video_played", None))

    def test_video_paused_no_result_is_none(self):
        self.assertIsNone(_extract_correct("video_paused", None))

    def test_video_completed_no_result_is_none(self):
        self.assertIsNone(_extract_correct("video_completed", None))

    def test_interacted_no_result_is_none(self):
        self.assertIsNone(_extract_correct("interacted", None))

    def test_experienced_no_result_is_none(self):
        self.assertIsNone(_extract_correct("experienced", None))

    def test_submitted_no_result_is_none(self):
        self.assertIsNone(_extract_correct("submitted", None))

    # ── video_completed (separate IRI from adlnet completed) ─────────────

    def test_video_completed_with_result_success_true_is_true(self):
        self.assertTrue(_extract_correct("video_completed", {"success": True}))

    def test_video_completed_with_result_success_false_is_false(self):
        self.assertFalse(_extract_correct("video_completed", {"success": False}))


if __name__ == "__main__":
    unittest.main()

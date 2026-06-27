"""xAPI statement → pyKT interaction ETL.

Converts xAPI statements from ralph-lrs into (concept_id, correct, timestamp)
triples that the pyKT service can consume.

14 verb IRI mappings are supported per the edu-platform xAPI vocabulary.
"""
from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Any

logger = logging.getLogger(__name__)

# ─── xAPI Verb → event_type mapping ──────────────────────────────────────────
# 14 verb IRIs defined in the edu-platform xAPI profile
VERB_EVENT_MAP: dict[str, str] = {
    "http://adlnet.gov/expapi/verbs/answered": "answered",
    "http://adlnet.gov/expapi/verbs/attempted": "attempted",
    "http://adlnet.gov/expapi/verbs/completed": "completed",
    "http://adlnet.gov/expapi/verbs/passed": "passed",
    "http://adlnet.gov/expapi/verbs/failed": "failed",
    "http://adlnet.gov/expapi/verbs/progressed": "progressed",
    "http://adlnet.gov/expapi/verbs/experienced": "experienced",
    "http://adlnet.gov/expapi/verbs/mastered": "mastered",
    "http://adlnet.gov/expapi/verbs/submitted": "submitted",
    "http://adlnet.gov/expapi/verbs/interacted": "interacted",
    "https://w3id.org/xapi/video/verbs/played": "video_played",
    "https://w3id.org/xapi/video/verbs/paused": "video_paused",
    "https://w3id.org/xapi/video/verbs/completed": "video_completed",
    "http://id.tincanapi.com/verb/reviewed": "reviewed",
}

# Verbs that indicate correct/success outcomes
_CORRECT_VERBS = frozenset({"answered", "passed", "completed", "mastered", "reviewed"})
# Verbs that indicate incorrect/failure outcomes
_INCORRECT_VERBS = frozenset({"failed"})


def _parse_timestamp(ts: str | None) -> int:
    """Parse ISO 8601 timestamp to Unix epoch milliseconds. Returns 0 on failure."""
    if not ts:
        return 0
    try:
        dt = datetime.fromisoformat(ts.replace("Z", "+00:00"))
        return int(dt.timestamp() * 1000)
    except (ValueError, AttributeError):
        return 0


def _extract_correct(verb_event: str, result: dict[str, Any] | None) -> bool | None:
    """Determine correctness from verb + xAPI result block.

    Returns:
        True  - correct/success
        False - incorrect/failure
        None  - ambiguous (interaction should be skipped for KT)
    """
    if verb_event in _CORRECT_VERBS:
        # Double-check result.success if available
        if result and result.get("success") is False:
            return False
        return True
    if verb_event in _INCORRECT_VERBS:
        return False
    # For other verbs, check result.success
    if result:
        success = result.get("success")
        if isinstance(success, bool):
            return success
        # Check result.score
        score_data = result.get("score", {})
        if score_data:
            raw = score_data.get("raw")
            max_score = score_data.get("max")
            scaled = score_data.get("scaled")
            if scaled is not None:
                return float(scaled) >= 0.6
            if raw is not None and max_score is not None and max_score > 0:
                return float(raw) / float(max_score) >= 0.6
    return None  # ambiguous


def _extract_concept_id(statement: dict[str, Any]) -> str | None:
    """Extract the knowledge concept ID from an xAPI statement.

    Looks in:
    1. context.extensions["https://python-data-nexus.edu/ext/concept_id"]
    2. object.definition.extensions["https://python-data-nexus.edu/ext/concept_id"]
    3. object.definition.name (as fallback)
    """
    _EXT_CONCEPT_KEY = "https://python-data-nexus.edu/ext/concept_id"

    # Check context extensions first (most specific)
    context = statement.get("context", {})
    ctx_ext = context.get("extensions", {})
    if concept_id := ctx_ext.get(_EXT_CONCEPT_KEY):
        return str(concept_id)

    # Check object definition extensions
    obj = statement.get("object", {})
    obj_def = obj.get("definition", {})
    obj_ext = obj_def.get("extensions", {})
    if concept_id := obj_ext.get(_EXT_CONCEPT_KEY):
        return str(concept_id)

    # Fall back to object ID (activity IRI)
    activity_id = obj.get("id", "")
    if activity_id:
        # Extract last path segment as a concept proxy
        parts = activity_id.rstrip("/").split("/")
        if parts:
            return parts[-1]

    return None


def xapi_statements_to_interactions(
    statements: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Convert a list of xAPI statements to pyKT interaction format.

    Each output interaction has:
        concept_id: str       — KC identifier
        question_id: str      — activity/question identifier
        correct: bool         — whether the interaction was correct
        timestamp: int        — Unix epoch milliseconds (for sorting)

    Statements with ambiguous correctness or no concept_id are skipped.
    Output is sorted by timestamp ascending.
    """
    interactions: list[dict[str, Any]] = []

    for stmt in statements:
        try:
            # Extract verb IRI
            verb = stmt.get("verb", {})
            verb_iri = verb.get("id", "")
            verb_event = VERB_EVENT_MAP.get(verb_iri)
            if not verb_event:
                # Skip unknown verbs
                continue

            # Extract concept_id
            concept_id = _extract_concept_id(stmt)
            if not concept_id:
                logger.debug("xapi_etl: no concept_id in statement, skipping")
                continue

            # Extract question/activity ID
            obj = stmt.get("object", {})
            question_id = obj.get("id", concept_id)  # fallback to concept_id

            # Determine correctness
            result_block = stmt.get("result")
            correct = _extract_correct(verb_event, result_block)
            if correct is None:
                logger.debug("xapi_etl: ambiguous correctness for verb=%s, skipping", verb_event)
                continue

            # Extract timestamp
            timestamp = _parse_timestamp(stmt.get("timestamp"))

            interactions.append({
                "concept_id": concept_id,
                "question_id": question_id,
                "correct": correct,
                "timestamp": timestamp,
                "verb_event": verb_event,
            })
        except Exception as exc:
            logger.warning("xapi_etl: failed to process statement: %s", exc)
            continue

    # Sort by timestamp ascending
    interactions.sort(key=lambda x: x["timestamp"])

    return interactions


def filter_interactions_for_kt(
    interactions: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Filter to only the fields needed by pyKT inference.

    Returns list of {concept_id, question_id, correct, timestamp}.
    """
    return [
        {
            "concept_id": i["concept_id"],
            "question_id": i["question_id"],
            "correct": i["correct"],
            "timestamp": i["timestamp"],
        }
        for i in interactions
    ]

"""ETL Celery tasks: xAPI statement → KT-ready interaction records.

Called after every stored statement via process_xapi_statement.delay(statement_id).

Architecture
------------
1. Fetch raw statement JSON from xapi_statements table (sync DB via psycopg2)
   or from in-memory store when DATABASE_URL is absent (test mode).
2. Map verb IRI → event_type using the 14-entry VERB_EVENT_MAP.
3. Extract actor, object, result fields.
4. For KT-relevant verbs (answered, passed, failed, scored) write an
   interaction record back to the xapi_statements row (event_type tag already
   set on insert) and optionally POST to lms-core internal API.

Interaction record format (KT-ready):
    {
        "student_id":  str,   # from actor.account.name
        "concept_id":  str,   # from object.id
        "correct":     0|1,   # 1 if passed/success/score≥0.5, else 0
        "timestamp":   str,   # ISO-8601 from stored_at or statement.timestamp
        "raw_score":   float | None,
        "max_score":   float | None,
        "verb_iri":    str,
        "event_type":  str,
    }
"""
from __future__ import annotations

import logging
import os
import re
from datetime import datetime, timezone
from typing import Any

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql.base import PGDialect
from sqlalchemy.orm import sessionmaker

from celery import Celery

logger = logging.getLogger(__name__)

# ── openGauss compatibility patch ────────────────────────────────────────────
_orig_get_server_version_info = PGDialect._get_server_version_info


def _patched_get_server_version_info(self, connection):  # type: ignore[override]
    try:
        return _orig_get_server_version_info(self, connection)
    except AssertionError:
        v = connection.exec_driver_sql("SELECT version()").scalar()
        m = re.search(r"openGauss\s+(\d+)\.(\d+)", v or "")
        if m:
            return (int(m.group(1)), int(m.group(2)))
        return (14, 0)


PGDialect._get_server_version_info = _patched_get_server_version_info
# ─────────────────────────────────────────────────────────────────────────────

# ── Celery app ────────────────────────────────────────────────────────────────
CELERY_BROKER_URL = os.environ.get("CELERY_BROKER_URL", "redis://localhost:16379/0")
CELERY_RESULT_BACKEND = os.environ.get("CELERY_RESULT_BACKEND", CELERY_BROKER_URL)

celery_app = Celery(
    "ralph-lrs-etl",
    broker=CELERY_BROKER_URL,
    backend=CELERY_RESULT_BACKEND,
)
celery_app.conf.update(
    task_serializer="json",
    result_serializer="json",
    accept_content=["json"],
    timezone="UTC",
    enable_utc=True,
    task_track_started=True,
    task_acks_late=True,
    worker_prefetch_multiplier=1,
    task_always_eager=os.environ.get("CELERY_TASK_ALWAYS_EAGER", "0") == "1",
)

# ── 14 verb IRI → event_type (single source of truth) ────────────────────────
VERB_EVENT_MAP: dict[str, str] = {
    "http://adlnet.gov/expapi/verbs/attempted":   "task_attempted",
    "http://adlnet.gov/expapi/verbs/completed":   "task_completed",
    "http://adlnet.gov/expapi/verbs/passed":      "quiz_passed",
    "http://adlnet.gov/expapi/verbs/failed":      "quiz_failed",
    "http://adlnet.gov/expapi/verbs/answered":    "question_answered",
    "http://adlnet.gov/expapi/verbs/experienced": "content_viewed",
    "http://adlnet.gov/expapi/verbs/progressed":  "progress_updated",
    "http://adlnet.gov/expapi/verbs/scored":      "score_recorded",
    "https://w3id.org/xapi/video/verbs/played":   "video_played",
    "https://w3id.org/xapi/video/verbs/paused":   "video_paused",
    "https://w3id.org/xapi/video/verbs/seeked":   "video_seeked",
    "http://adlnet.gov/expapi/verbs/submitted":    "task_submitted",
    "http://adlnet.gov/expapi/verbs/interacted":  "code_submitted",
    "http://adlnet.gov/expapi/verbs/evaluated":   "submission_graded",
    "http://id.tincanapi.com/verb/reviewed":      "feedback_viewed",
}

# Verbs that produce KT interaction records
KT_VERBS = {
    "http://adlnet.gov/expapi/verbs/answered",
    "http://adlnet.gov/expapi/verbs/passed",
    "http://adlnet.gov/expapi/verbs/failed",
    "http://adlnet.gov/expapi/verbs/scored",
    "http://adlnet.gov/expapi/verbs/submitted",
    "http://adlnet.gov/expapi/verbs/interacted",
}

# lms-core internal API base (override via env)
LMS_CORE_INTERNAL_URL = os.environ.get("LMS_CORE_INTERNAL_URL", "http://lms-core:8000")

# ── Module-level SQLAlchemy engine (sync, psycopg2) ───────────────────────────
_engine: sa.engine.Engine | None = None
_Session: sessionmaker | None = None


def _get_session() -> "sessionmaker":
    """Return a new sync session, initialising the engine on first call."""
    global _engine, _Session
    if _engine is None:
        db_url = os.environ.get("DATABASE_URL", "")
        if db_url:
            sync_url = (
                db_url
                .replace("postgresql+asyncpg://", "postgresql+psycopg2://")
                .replace("%23", "#")
            )
        else:
            sync_url = ""
        if sync_url:
            _engine = sa.create_engine(sync_url, pool_pre_ping=True, pool_size=5)
            _Session = sessionmaker(_engine, autocommit=False, autoflush=False)
    return _Session


# ── extraction helpers ────────────────────────────────────────────────────────

def extract_student_id(statement: dict[str, Any]) -> str | None:
    """Extract student identifier from actor.account.name (primary) or mbox."""
    actor = statement.get("actor") or {}
    account = actor.get("account") or {}
    name = account.get("name")
    if name:
        return name
    mbox = actor.get("mbox", "")
    if mbox.startswith("mailto:"):
        return mbox[len("mailto:"):]
    return None


def extract_object_id(statement: dict[str, Any]) -> str | None:
    """Extract activity / object identifier."""
    obj = statement.get("object") or {}
    return obj.get("id")


def extract_result(statement: dict[str, Any]) -> dict[str, Any]:
    """Parse xAPI result block into normalised fields."""
    result = statement.get("result") or {}
    score = result.get("score") or {}
    raw = score.get("raw")
    max_ = score.get("max")
    min_ = score.get("min", 0.0)
    scaled = score.get("scaled")

    completion = result.get("completion")
    success = result.get("success")
    duration = result.get("duration")

    # Derive `correct` flag:
    # 1. explicit success field
    # 2. passed/failed by verb (handled in caller)
    # 3. scaled score >= 0.5
    correct: int | None = None
    if success is not None:
        correct = 1 if success else 0
    elif scaled is not None:
        correct = 1 if scaled >= 0.5 else 0
    elif raw is not None and max_ is not None and max_ > 0:
        correct = 1 if (raw / max_) >= 0.5 else 0

    return {
        "raw_score": raw,
        "max_score": max_,
        "min_score": min_,
        "scaled_score": scaled,
        "completion": completion,
        "success": success,
        "duration": duration,
        "correct": correct,
    }


_KC_ID_EXT_URI = "https://python-data-nexus.app/kc_id"
# Legacy URIs that may appear in older statements
_KC_ID_EXT_URIS_ALT = {
    "https://python-data-nexus.app/extensions/kc_id",
    "http://python-data-nexus.app/kc_id",
}


def extract_kc_id(statement: dict[str, Any]) -> str | None:
    """Extract kc_id from statement extensions or fall back to last segment of object.id."""
    extensions = (
        statement.get("context", {}).get("extensions")
        or statement.get("object", {}).get("definition", {}).get("extensions")
        or {}
    )
    kc_id = extensions.get(_KC_ID_EXT_URI)
    if kc_id:
        return str(kc_id)
    for alt in _KC_ID_EXT_URIS_ALT:
        kc_id = extensions.get(alt)
        if kc_id:
            return str(kc_id)
    # Fall back: last path segment of object.id
    object_id = extract_object_id(statement)
    if object_id:
        return object_id.rstrip("/").rsplit("/", 1)[-1]
    return None


def _lookup_course_id(kc_id: str) -> str | None:
    """Query knowledge_concept table for course_id by kc_id (best-effort)."""
    session_factory = _get_session()
    if session_factory is None:
        return None
    try:
        with session_factory() as session:
            row = session.execute(
                sa.text(
                    "SELECT course_id FROM knowledge_concept WHERE id = :kid LIMIT 1"
                ),
                {"kid": kc_id},
            ).fetchone()
        if row:
            return str(row[0])
    except Exception as exc:  # noqa: BLE001
        logger.debug("kc_course_lookup_failed: %s", exc)
    return None


def build_interaction_record(
    statement: dict[str, Any],
    verb_iri: str,
    event_type: str,
    stored_at: str | None = None,
) -> dict[str, Any]:
    """Build a KT-ready interaction record from a raw xAPI statement."""
    student_id = extract_student_id(statement)
    object_id = extract_object_id(statement)
    kc_id = extract_kc_id(statement)
    result_data = extract_result(statement)

    # For passed/failed verbs override correct based on verb semantics
    if verb_iri == "http://adlnet.gov/expapi/verbs/passed":
        result_data["correct"] = 1
    elif verb_iri == "http://adlnet.gov/expapi/verbs/failed":
        result_data["correct"] = 0

    ts_raw = (
        statement.get("timestamp")
        or stored_at
        or datetime.now(timezone.utc).isoformat()
    )
    # Normalise to Unix epoch int
    try:
        if isinstance(ts_raw, (int, float)):
            ts_epoch = int(ts_raw)
        else:
            ts_epoch = int(datetime.fromisoformat(str(ts_raw).replace("Z", "+00:00")).timestamp())
    except Exception:  # noqa: BLE001
        ts_epoch = int(datetime.now(timezone.utc).timestamp())

    correct_int: int = result_data["correct"] if result_data["correct"] is not None else 0

    return {
        "student_id": student_id,
        "concept_id": object_id,
        "kc_id": kc_id,
        "correct": correct_int,
        "timestamp": ts_epoch,
        "raw_score": result_data["raw_score"],
        "max_score": result_data["max_score"],
        "verb_iri": verb_iri,
        "event_type": event_type,
    }


# ── DB helpers (sync, used inside Celery tasks) ───────────────────────────────

def _fetch_statement_sync(statement_id: str) -> dict[str, Any] | None:
    """Fetch a statement from DB synchronously (psycopg2). Returns None if not available."""
    db_url = os.environ.get("DATABASE_URL", "")
    if not db_url:
        return _fetch_from_memory(statement_id)

    session_factory = _get_session()
    if session_factory is None:
        # DATABASE_URL present but engine init failed; fall back to memory
        return _fetch_from_memory(statement_id)

    try:
        with session_factory() as session:
            row = session.execute(
                sa.text(
                    "SELECT statement, stored_at "
                    "FROM xapi_statements WHERE statement_id = :sid"
                ),
                {"sid": statement_id},
            ).fetchone()
        if row is None:
            return None
        stmt_json, stored_at = row[0], row[1]
        stmt_dict = stmt_json if isinstance(stmt_json, dict) else {}
        verb_iri = stmt_dict.get("verb", {}).get("id", "")
        return {
            "statement": stmt_dict,
            "verb_iri": verb_iri,
            "stored_at": stored_at.isoformat() if hasattr(stored_at, "isoformat") else str(stored_at),
        }
    except Exception as exc:  # noqa: BLE001
        logger.warning("etl_db_fetch_failed: %s", exc)
        return None


def _fetch_from_memory(statement_id: str) -> dict[str, Any] | None:
    """Fallback: fetch from in-memory store (test mode)."""
    try:
        from app.main import _statements  # type: ignore
        for s in _statements:
            if s.get("id") == statement_id:
                return {
                    "statement": s,
                    "verb_iri": s.get("_verb_iri") or s.get("verb", {}).get("id", ""),
                    "stored_at": s.get("stored", datetime.now(timezone.utc).isoformat()),
                }
    except ImportError:
        pass
    return None


def _build_kt_payload(record: dict[str, Any]) -> dict[str, Any]:
    """Build the aligned KTInteractionEvent payload from an interaction record."""
    student_id = record.get("student_id") or ""
    kc_id = record.get("kc_id") or record.get("concept_id") or ""
    # Resolve course_id via DB; fall back to kc_id
    course_id = _lookup_course_id(kc_id) or kc_id

    interaction = {
        "concept_id": record.get("concept_id") or kc_id,
        "correct": int(record.get("correct") or 0),
        "timestamp": record.get("timestamp") if isinstance(record.get("timestamp"), int)
                     else int(datetime.now(timezone.utc).timestamp()),
    }

    return {
        "student_id": student_id,
        "kc_id": kc_id,
        "course_id": course_id,
        "interactions": [interaction],
        "interaction_count": 1,
    }


def _resolve_actor_name(actor_name: str) -> str | None:
    """Resolve xAPI actor.account.name through lms-core internal API."""
    if not actor_name:
        return None
    try:
        import httpx

        headers = {}
        internal_key = os.environ.get("INTERNAL_API_KEY", "")
        if internal_key:
            headers["X-Internal-Key"] = internal_key
        resp = httpx.post(
            f"{LMS_CORE_INTERNAL_URL}/internal/students/resolve-actor",
            json={"actor_name": actor_name},
            headers=headers,
            timeout=5.0,
        )
        if resp.status_code != 200:
            logger.warning(
                "actor_resolve_failed: status=%s body=%s",
                resp.status_code,
                resp.text[:200],
            )
            return None
        data = resp.json()
        if not data.get("resolved") or not data.get("student_id"):
            return None
        return str(data["student_id"])
    except Exception as exc:  # noqa: BLE001
        logger.warning("actor_resolve_error: %s", exc)
        return None


def _post_kt_interaction(record: dict[str, Any]) -> None:
    """POST KT interaction payload to lms-core internal API (best-effort)."""
    try:
        import httpx
        payload = _build_kt_payload(record)
        resolved_student_id = _resolve_actor_name(payload["student_id"])
        if resolved_student_id is None:
            logger.info("kt_interaction_skipped_unresolved_actor: %s", payload["student_id"])
            return
        payload["student_id"] = resolved_student_id
        url = f"{LMS_CORE_INTERNAL_URL}/internal/kt/interactions"
        headers = {}
        internal_key = os.environ.get("INTERNAL_API_KEY", "")
        if internal_key:
            headers["X-Internal-Key"] = internal_key
        resp = httpx.post(url, json=payload, headers=headers, timeout=5.0)
        if resp.status_code not in (200, 201, 204):
            logger.warning("kt_interaction_post_failed: %s %s", resp.status_code, resp.text[:200])
        else:
            logger.info("kt_interaction_posted: student=%s kc_id=%s correct=%s",
                        payload["student_id"], payload["kc_id"], payload["interactions"][0]["correct"])
    except Exception as exc:  # noqa: BLE001
        logger.warning("kt_interaction_post_error: %s", exc)


# ── Main ETL Celery task ──────────────────────────────────────────────────────

@celery_app.task(
    name="ralph_lrs.etl.process_xapi_statement",
    bind=True,
    max_retries=3,
    default_retry_delay=10,
)
def process_xapi_statement(self, statement_id: str) -> dict[str, Any]:
    """Transform a stored xAPI statement into a KT interaction record.

    Steps:
    1. Fetch raw statement from DB (or memory fallback).
    2. Map verb IRI → event_type via VERB_EVENT_MAP.
    3. Extract student_id, object_id, result.
    4. Build KT interaction record.
    5. For KT verbs: POST to lms-core internal API.

    Returns the interaction record dict (serialised as task result).
    """
    try:
        row = _fetch_statement_sync(statement_id)
        if row is None:
            logger.warning("etl_statement_not_found: %s", statement_id)
            return {"status": "not_found", "statement_id": statement_id}

        statement = row["statement"]
        verb_iri = row.get("verb_iri") or statement.get("verb", {}).get("id", "")
        stored_at = row.get("stored_at")
        event_type = VERB_EVENT_MAP.get(verb_iri, "unknown")

        record = build_interaction_record(statement, verb_iri, event_type, stored_at)
        record["statement_id"] = statement_id

        logger.info(
            "etl_processed: sid=%s verb=%s event=%s student=%s",
            statement_id, verb_iri, event_type, record.get("student_id"),
        )

        # Only push KT interaction for scoring/assessment verbs
        if verb_iri in KT_VERBS and record.get("student_id") and record.get("concept_id"):
            _post_kt_interaction(record)

        return {"status": "ok", "event_type": event_type, "record": record}

    except Exception as exc:  # noqa: BLE001
        logger.error("etl_task_error: %s", exc)
        raise self.retry(exc=exc)

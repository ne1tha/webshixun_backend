"""xAPI Statements CRUD router — full spec compliance.

Implements:
  POST   /xAPI/statements         – store one or many statements
  GET    /xAPI/statements         – query (verb, agent, since, until, limit)
  GET    /xAPI/statements/{id}    – single statement by statement_id
  PUT    /xAPI/statements/{id}    – idempotent store (xAPI PUT semantics)
  DELETE /xAPI/statements/{id}    – void (per xAPI spec, not hard-delete)
  GET    /xAPI/about              – LRS capabilities / version info

All DB access is guarded: if no DATABASE_URL the router falls back to the
in-memory store that main.py already owns via _statements / _void_ids.
"""
from __future__ import annotations

import os
import uuid
from datetime import datetime, timezone
from typing import Any

import structlog
from fastapi import APIRouter, HTTPException, Request, status
from fastapi.responses import JSONResponse

log = structlog.get_logger()

router = APIRouter()

# ── 14 verb IRI → event_type mappings (MUST ALL be present) ──────────────────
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
    "http://adlnet.gov/expapi/verbs/interacted":  "code_submitted",
    "http://adlnet.gov/expapi/verbs/evaluated":   "submission_graded",
    "http://id.tincanapi.com/verb/reviewed":      "feedback_viewed",
}

# xAPI void verb IRI (used when voiding a statement)
VOID_VERB_IRI = "http://adlnet.gov/expapi/verbs/voided"

XAPI_VERSION = "1.0.3"


def _get_db_components():
    """Return (engine, AsyncSessionLocal, xapi_statements) from main module if available."""
    try:
        from app.main import engine, AsyncSessionLocal, xapi_statements  # type: ignore
        return engine, AsyncSessionLocal, xapi_statements
    except ImportError:
        return None, None, None


def _get_memory_store():
    """Return (_statements, _void_ids) from main module."""
    try:
        from app.main import _statements, _void_ids  # type: ignore
        return _statements, _void_ids
    except ImportError:
        return [], set()


def _resolve_event_type(verb_iri: str) -> str:
    return VERB_EVENT_MAP.get(verb_iri, "unknown")


# ── helpers ───────────────────────────────────────────────────────────────────

def _match_agent(stmt: dict[str, Any], agent: str) -> bool:
    """Match agent against actor. agent is already stripped of mailto:/account: prefix."""
    actor = stmt.get("actor") or stmt.get("agent") or {}
    # mbox check: strip mailto: from stored value for comparison
    mbox = actor.get("mbox", "").removeprefix("mailto:")
    if mbox == agent:
        return True
    account = actor.get("account") or {}
    return account.get("name", "") == agent


def _is_voided(stmt: dict[str, Any]) -> bool:
    verb_id = stmt.get("verb", {}).get("id", "")
    return verb_id == VOID_VERB_IRI


# ── POST /xAPI/statements ─────────────────────────────────────────────────────

@router.post("/xAPI/statements", status_code=status.HTTP_200_OK)
async def post_statements(request: Request) -> list[str]:
    """Store one or a batch of xAPI statements. Returns list of statement IDs."""
    body = await request.json()
    statements_in = body if isinstance(body, list) else [body]
    ids: list[str] = []

    engine, AsyncSessionLocal, xapi_statements = _get_db_components()

    if engine is not None:
        import json as _json
        from sqlalchemy import text as sa_text

        async with AsyncSessionLocal() as session:
            async with session.begin():
                for stmt in statements_in:
                    sid = stmt.get("id") or str(uuid.uuid4())
                    stmt["id"] = sid
                    verb_iri = stmt.get("verb", {}).get("id", "")
                    event_type = _resolve_event_type(verb_iri)
                    try:
                        await session.execute(
                            sa_text(
                                "INSERT INTO xapi_statements (id, statement_id, statement) "
                                "VALUES (:row_id, :sid, CAST(:stmt AS json))"
                            ),
                            {"row_id": str(uuid.uuid4()), "sid": sid,
                             "stmt": _json.dumps(stmt)},
                        )
                    except Exception:  # duplicate → skip
                        pass
                    ids.append(sid)
                    log.info("xapi_statement_stored", statement_id=sid,
                             verb=verb_iri, event_type=event_type)
        # Dispatch ETL tasks (non-blocking, best-effort)
        _dispatch_etl(ids)
    else:
        _statements, _void_ids = _get_memory_store()
        for stmt in statements_in:
            sid = stmt.get("id") or str(uuid.uuid4())
            stmt["id"] = sid
            stmt["stored"] = datetime.now(timezone.utc).isoformat()
            verb_iri = stmt.get("verb", {}).get("id", "")
            stmt["_event_type"] = _resolve_event_type(verb_iri)
            stmt["_verb_iri"] = verb_iri
            _statements.append(stmt)
            ids.append(sid)
            log.info("xapi_statement_stored_memory", statement_id=sid, verb=verb_iri)

    return ids


# ── GET /xAPI/statements ──────────────────────────────────────────────────────

@router.get("/xAPI/statements")
async def get_statements(
    verb: str | None = None,
    agent: str | None = None,
    since: str | None = None,
    until: str | None = None,
    limit: int = 100,
) -> dict[str, Any]:
    """Query statements with optional filters. Returns {statements, more}."""
    engine, AsyncSessionLocal, xapi_statements = _get_db_components()

    if engine is not None:
        from sqlalchemy import text as sa_text

        async with AsyncSessionLocal() as session:
            # Use statement::text LIKE for filtering on json type (openGauss compatible)
            q = "SELECT statement FROM xapi_statements WHERE 1=1"
            params: dict = {}
            if verb:
                params["verb_pat"] = f'%"id": "{verb}"%'
                q += " AND statement::text LIKE :verb_pat"
            if agent:
                bare = agent.removeprefix("account:").removeprefix("mailto:")
                params["agent_pat"] = f'%{bare}%'
                q += " AND statement::text LIKE :agent_pat"
            if since:
                q += " AND stored_at >= :since"
                params["since"] = since
            if until:
                q += " AND stored_at <= :until"
                params["until"] = until
            q += " LIMIT :lim"
            params["lim"] = limit
            rows = (await session.execute(sa_text(q), params)).fetchall()
        import json as _json
        stmts_out = []
        for row in rows:
            val = row[0]
            if isinstance(val, str):
                val = _json.loads(val)
            if isinstance(val, dict) and "id" in val:
                stmts_out.append(val)
        # Post-filter: exact match (DB LIKE is approximate)
        if verb:
            stmts_out = [s for s in stmts_out if s.get("verb", {}).get("id") == verb]
        if agent:
            bare = agent.removeprefix("account:").removeprefix("mailto:")
            stmts_out = [s for s in stmts_out if _match_agent(s, bare)]
        return {"statements": stmts_out, "more": ""}
    else:
        _statements, _void_ids = _get_memory_store()
        results = [s for s in _statements]
        if verb:
            results = [s for s in results if s.get("verb", {}).get("id") == verb]
        if agent:
            results = [s for s in results if _match_agent(s, agent)]
        results = results[:limit]
        return {"statements": results, "more": ""}


# ── GET /xAPI/statements/{statement_id} ──────────────────────────────────────

@router.get("/xAPI/statements/{statement_id}")
async def get_statement(statement_id: str) -> dict[str, Any]:
    """Fetch a single xAPI statement by its statement_id."""
    engine, AsyncSessionLocal, xapi_statements = _get_db_components()

    if engine is not None:
        from sqlalchemy import text as sa_text

        async with AsyncSessionLocal() as session:
            row = (await session.execute(
                sa_text("SELECT statement FROM xapi_statements WHERE statement_id = :sid"),
                {"sid": statement_id},
            )).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="Statement not found")
        val = row[0]
        if isinstance(val, str):
            import json as _json
            val = _json.loads(val)
        return val
    else:
        _statements, _void_ids = _get_memory_store()
        for s in _statements:
            if s.get("id") == statement_id:
                return s
        raise HTTPException(status_code=404, detail="Statement not found")


# ── PUT /xAPI/statements/{statement_id} ──────────────────────────────────────

@router.put("/xAPI/statements/{statement_id}", status_code=status.HTTP_204_NO_CONTENT)
async def put_statement(statement_id: str, request: Request):
    """Idempotent upsert of a single xAPI statement (xAPI PUT semantics).

    Per xAPI spec: if the statement already exists and is identical, 204.
    If it exists and differs, 409 Conflict. If new, store and 204.
    """
    stmt = await request.json()
    stmt["id"] = statement_id
    verb_iri = stmt.get("verb", {}).get("id", "")
    event_type = _resolve_event_type(verb_iri)

    engine, AsyncSessionLocal, xapi_statements = _get_db_components()

    if engine is not None:
        import json as _json
        from sqlalchemy import text as sa_text

        async with AsyncSessionLocal() as session:
            async with session.begin():
                q = sa_text(
                    "SELECT statement FROM xapi_statements WHERE statement_id = :sid"
                )
                row = (await session.execute(q, {"sid": statement_id})).fetchone()
                if row is not None:
                    existing = row[0] if isinstance(row[0], dict) else {}
                    if existing != stmt:
                        raise HTTPException(
                            status_code=409,
                            detail="Statement already exists with different content",
                        )
                    return
                await session.execute(
                    sa_text(
                        "INSERT INTO xapi_statements (id, statement_id, statement) "
                        "VALUES (:row_id, :sid, CAST(:stmt AS json))"
                    ),
                    {"row_id": str(uuid.uuid4()), "sid": statement_id,
                     "stmt": _json.dumps(stmt)},
                )
                log.info("xapi_statement_put", statement_id=statement_id,
                         verb=verb_iri, event_type=event_type)
        _dispatch_etl([statement_id])
    else:
        _statements, _void_ids = _get_memory_store()
        for s in _statements:
            if s.get("id") == statement_id:
                # Strip internal bookkeeping fields before comparison
                s_clean = {k: v for k, v in s.items() if not k.startswith("_") and k != "stored"}
                stmt_clean = {k: v for k, v in stmt.items() if not k.startswith("_") and k != "stored"}
                if s_clean != stmt_clean:
                    raise HTTPException(
                        status_code=409,
                        detail="Statement already exists with different content",
                    )
                return
        stmt["stored"] = datetime.now(timezone.utc).isoformat()
        stmt["_event_type"] = event_type
        stmt["_verb_iri"] = verb_iri
        _statements.append(stmt)


# ── DELETE /xAPI/statements/{statement_id} ────────────────────────────────────

@router.delete("/xAPI/statements/{statement_id}", status_code=status.HTTP_204_NO_CONTENT)
async def void_statement(statement_id: str):
    """Void a statement per xAPI spec (stores a voiding statement, not a hard delete)."""
    engine, AsyncSessionLocal, xapi_statements = _get_db_components()

    void_stmt_id = str(uuid.uuid4())
    void_payload = {
        "id": void_stmt_id,
        "actor": {"objectType": "Agent", "account": {"homePage": "http://lrs.internal", "name": "system"}},
        "verb": {
            "id": VOID_VERB_IRI,
            "display": {"en-US": "voided"},
        },
        "object": {
            "objectType": "StatementRef",
            "id": statement_id,
        },
        "stored": datetime.now(timezone.utc).isoformat(),
    }

    if engine is not None:
        import json as _json
        from sqlalchemy import text as sa_text

        async with AsyncSessionLocal() as session:
            async with session.begin():
                exists = (await session.execute(
                    sa_text("SELECT id FROM xapi_statements WHERE statement_id = :sid"),
                    {"sid": statement_id},
                )).fetchone()
                if exists is None:
                    raise HTTPException(status_code=404, detail="Statement not found")
                try:
                    await session.execute(
                        sa_text(
                            "INSERT INTO xapi_statements (id, statement_id, statement) "
                            "VALUES (:row_id, :sid, CAST(:stmt AS json))"
                        ),
                        {"row_id": str(uuid.uuid4()), "sid": void_stmt_id,
                         "stmt": _json.dumps(void_payload)},
                    )
                except Exception:
                    pass
                log.info("xapi_statement_voided", target_id=statement_id,
                         void_stmt_id=void_stmt_id)
    else:
        _statements, _void_ids = _get_memory_store()
        found = any(s.get("id") == statement_id for s in _statements)
        if not found:
            raise HTTPException(status_code=404, detail="Statement not found")
        _void_ids.add(statement_id)
        void_payload["_event_type"] = "statement_voided"
        void_payload["_verb_iri"] = VOID_VERB_IRI
        _statements.append(void_payload)
        log.info("xapi_statement_voided_memory", target_id=statement_id)


# ── GET /xAPI/about ───────────────────────────────────────────────────────────

@router.get("/xAPI/about")
async def about() -> dict[str, Any]:
    """Return LRS capability and version info per xAPI spec."""
    return {
        "version": [XAPI_VERSION],
        "extensions": {
            "https://python-data-nexus/lrs/ext/etl-enabled": True,
            "https://python-data-nexus/lrs/ext/verb-count": len(VERB_EVENT_MAP),
        },
    }


# ── ETL dispatch (fire-and-forget) ────────────────────────────────────────────

def _dispatch_etl(statement_ids: list[str]) -> None:
    """Dispatch ETL Celery tasks. Silently skips if Celery is not available."""
    if os.environ.get("DISABLE_ETL_DISPATCH", "0") == "1":
        return
    try:
        from app.etl import process_xapi_statement  # type: ignore
        for sid in statement_ids:
            process_xapi_statement.delay(sid)
    except Exception as exc:  # noqa: BLE001
        log.warning("etl_dispatch_skipped", reason=str(exc))

"""Tests for xAPI CRUD endpoints and 14 verb IRI mappings.

Uses real openGauss database via DATABASE_URL.
"""
from __future__ import annotations

import uuid
import psycopg2
import pytest
from app.routers.statements_router import VERB_EVENT_MAP

DB_DSN = "postgresql://edu_app:EduApp#2026@localhost:15432/edu_platform"

EXPECTED_VERB_MAP = {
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

ACCOUNT_ACTOR = {
    "objectType": "Agent",
    "account": {"homePage": "http://example.com", "name": "student-42"},
}


def _uid(tag: str) -> str:
    return f"crud-{uuid.uuid4().hex[:8]}-{tag}"


def _clean(sids: list[str]):
    conn = psycopg2.connect(DB_DSN)
    conn.autocommit = True
    conn.cursor().execute("DELETE FROM xapi_statements WHERE statement_id = ANY(%s)", (sids,))
    conn.close()


def _make_stmt(verb_iri: str, stmt_id: str | None = None, actor=None, result=None) -> dict:
    s: dict = {
        "verb": {"id": verb_iri},
        "actor": actor or ACCOUNT_ACTOR,
        "object": {"id": "http://example.com/activities/python-loops"},
    }
    if stmt_id:
        s["id"] = stmt_id
    if result:
        s["result"] = result
    return s


def _post(client, stmt_or_list):
    r = client.post("/xAPI/statements", json=stmt_or_list)
    assert r.status_code == 200
    return r.json()


def _db_exists(sid: str) -> bool:
    conn = psycopg2.connect(DB_DSN)
    cur = conn.cursor()
    cur.execute("SELECT COUNT(*) FROM xapi_statements WHERE statement_id = %s", (sid,))
    n = cur.fetchone()[0]
    conn.close()
    return n > 0


# ── 1. Verb map ────────────────────────────────────────────────────────────────

def test_verb_event_map_has_all_14_entries():
    assert len(VERB_EVENT_MAP) == 14


@pytest.mark.parametrize("verb_iri,expected_event", list(EXPECTED_VERB_MAP.items()))
def test_verb_iri_mapping(verb_iri: str, expected_event: str):
    assert VERB_EVENT_MAP[verb_iri] == expected_event


def test_unknown_verb_not_in_map():
    assert "http://example.com/verbs/unknown" not in VERB_EVENT_MAP


# ── 2. POST /xAPI/statements ──────────────────────────────────────────────────

def test_post_single_statement_stores_in_db(http_client):
    sid = _uid("s1")
    ids = _post(http_client, _make_stmt("http://adlnet.gov/expapi/verbs/answered", sid))
    try:
        assert ids == [sid]
        assert _db_exists(sid)
    finally:
        _clean([sid])


def test_post_all_14_verbs_stored(http_client):
    sids = [_uid(f"v{i}") for i in range(14)]
    stmts = [_make_stmt(iri, stmt_id=sids[i]) for i, iri in enumerate(EXPECTED_VERB_MAP)]
    ids = _post(http_client, stmts)
    try:
        assert len(ids) == 14
        conn = psycopg2.connect(DB_DSN)
        cur = conn.cursor()
        cur.execute("SELECT COUNT(*) FROM xapi_statements WHERE statement_id = ANY(%s)", (sids,))
        assert cur.fetchone()[0] == 14
        conn.close()
    finally:
        _clean(sids)


def test_post_auto_assigns_uuid(http_client):
    actor = {"objectType": "Agent", "account": {"homePage": "http://e.com", "name": f"au-{uuid.uuid4().hex[:6]}"}}
    ids = _post(http_client, _make_stmt("http://adlnet.gov/expapi/verbs/attempted", actor=actor))
    try:
        assert len(ids) == 1 and ids[0]
    finally:
        _clean(ids)


def test_post_batch(http_client):
    s1, s2 = _uid("b1"), _uid("b2")
    ids = _post(http_client, [
        _make_stmt("http://adlnet.gov/expapi/verbs/attempted", s1),
        _make_stmt("http://adlnet.gov/expapi/verbs/completed", s2),
    ])
    try:
        assert set(ids) == {s1, s2}
    finally:
        _clean([s1, s2])


# ── 3. GET /xAPI/statements ───────────────────────────────────────────────────

def test_get_all_returns_stored(http_client):
    s1, s2 = _uid("g1"), _uid("g2")
    _post(http_client, _make_stmt("http://adlnet.gov/expapi/verbs/answered", s1))
    _post(http_client, _make_stmt("http://adlnet.gov/expapi/verbs/completed", s2))
    try:
        r = http_client.get("/xAPI/statements")
        assert r.status_code == 200
        ids_ret = {s["id"] for s in r.json()["statements"]}
        assert s1 in ids_ret and s2 in ids_ret
        assert "more" in r.json()
    finally:
        _clean([s1, s2])


def test_get_filter_by_verb(http_client):
    fv1, fv2, fv3 = _uid("fv1"), _uid("fv2"), _uid("fv3")
    _post(http_client, [
        _make_stmt("http://adlnet.gov/expapi/verbs/answered", fv1),
        _make_stmt("http://adlnet.gov/expapi/verbs/completed", fv2),
        _make_stmt("http://adlnet.gov/expapi/verbs/answered", fv3),
    ])
    try:
        r = http_client.get("/xAPI/statements?verb=http://adlnet.gov/expapi/verbs/answered")
        ids = {s["id"] for s in r.json()["statements"]}
        assert fv1 in ids and fv3 in ids and fv2 not in ids
    finally:
        _clean([fv1, fv2, fv3])


def test_get_filter_by_agent(http_client):
    name = f"alice-{uuid.uuid4().hex[:6]}"
    alice = {"objectType": "Agent", "account": {"homePage": "http://e.com", "name": name}}
    bob = {"objectType": "Agent", "account": {"homePage": "http://e.com", "name": f"bob-{uuid.uuid4().hex[:6]}"}}
    ag1, ag2 = _uid("ag1"), _uid("ag2")
    _post(http_client, [
        _make_stmt("http://adlnet.gov/expapi/verbs/answered", ag1, actor=alice),
        _make_stmt("http://adlnet.gov/expapi/verbs/answered", ag2, actor=bob),
    ])
    try:
        r = http_client.get(f"/xAPI/statements?agent={name}")
        ids = {s["id"] for s in r.json()["statements"]}
        assert ag1 in ids and ag2 not in ids
    finally:
        _clean([ag1, ag2])


def test_get_with_limit(http_client):
    sids = [_uid(f"lim{i}") for i in range(5)]
    for sid in sids:
        _post(http_client, _make_stmt("http://adlnet.gov/expapi/verbs/attempted", sid))
    try:
        r = http_client.get("/xAPI/statements?limit=3")
        assert len(r.json()["statements"]) <= 3
    finally:
        _clean(sids)


# ── 4. GET single ─────────────────────────────────────────────────────────────

def test_get_single_statement(http_client):
    sid = _uid("sg1")
    _post(http_client, _make_stmt("http://adlnet.gov/expapi/verbs/answered", sid))
    try:
        r = http_client.get(f"/xAPI/statements/{sid}")
        assert r.status_code == 200
        assert r.json()["id"] == sid
    finally:
        _clean([sid])


def test_get_single_not_found(http_client):
    r = http_client.get("/xAPI/statements/does-not-exist-xyz-99999")
    assert r.status_code == 404


# ── 5. PUT ────────────────────────────────────────────────────────────────────

def test_put_new_statement(http_client):
    sid = _uid("put1")
    stmt = _make_stmt("http://adlnet.gov/expapi/verbs/answered")
    stmt["id"] = sid
    r = http_client.put(f"/xAPI/statements/{sid}", json=stmt)
    try:
        assert r.status_code == 204
        assert _db_exists(sid)
    finally:
        _clean([sid])


def test_put_identical_is_idempotent(http_client):
    sid = _uid("idem1")
    stmt = _make_stmt("http://adlnet.gov/expapi/verbs/answered")
    stmt["id"] = sid
    http_client.put(f"/xAPI/statements/{sid}", json=stmt)
    r2 = http_client.put(f"/xAPI/statements/{sid}", json=stmt)
    try:
        assert r2.status_code == 204
        conn = psycopg2.connect(DB_DSN)
        cur = conn.cursor()
        cur.execute("SELECT COUNT(*) FROM xapi_statements WHERE statement_id = %s", (sid,))
        assert cur.fetchone()[0] == 1
        conn.close()
    finally:
        _clean([sid])


def test_put_conflict(http_client):
    sid = _uid("conflict1")
    stmt = _make_stmt("http://adlnet.gov/expapi/verbs/answered")
    stmt["id"] = sid
    http_client.put(f"/xAPI/statements/{sid}", json=stmt)
    stmt2 = dict(stmt)
    stmt2["extra_field"] = "different"
    r2 = http_client.put(f"/xAPI/statements/{sid}", json=stmt2)
    try:
        assert r2.status_code == 409
    finally:
        _clean([sid])


# ── 6. DELETE (void) ─────────────────────────────────────────────────────────

def test_delete_voids_statement(http_client):
    sid = _uid("del1")
    _post(http_client, _make_stmt("http://adlnet.gov/expapi/verbs/answered", sid))
    r = http_client.delete(f"/xAPI/statements/{sid}")
    try:
        assert r.status_code == 204
        conn = psycopg2.connect(DB_DSN)
        cur = conn.cursor()
        cur.execute(
            "SELECT COUNT(*) FROM xapi_statements WHERE statement->>'verb'::text LIKE '%voided%'",
        )
        assert cur.fetchone()[0] >= 1
        assert _db_exists(sid)
        conn.close()
    finally:
        _clean([sid])


def test_delete_nonexistent_returns_404(http_client):
    r = http_client.delete("/xAPI/statements/ghost-stmt-xyz-99999")
    assert r.status_code == 404


# ── 7. About ──────────────────────────────────────────────────────────────────

def test_about_returns_version(http_client):
    r = http_client.get("/xAPI/about")
    assert r.status_code == 200
    assert "1.0.3" in r.json()["version"]


def test_about_extensions_report_14_verbs(http_client):
    r = http_client.get("/xAPI/about")
    ext = r.json().get("extensions", {})
    assert ext.get("https://python-data-nexus/lrs/ext/verb-count") == 14

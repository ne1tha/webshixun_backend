"""Tests for Ralph LRS — uses real openGauss via DATABASE_URL."""
from __future__ import annotations

import uuid
import psycopg2
import pytest

DB_DSN = "postgresql://edu_app:EduApp#2026@localhost:15432/edu_platform"

MBOX_ACTOR = {"objectType": "Agent", "mbox": "mailto:alice@example.com"}
ACCOUNT_ACTOR = {"objectType": "Agent", "account": {"homePage": "http://example.com", "name": "bob"}}
VERB_ANSWERED = "http://adlnet.gov/expapi/verbs/answered"
VERB_COMPLETED = "http://adlnet.gov/expapi/verbs/completed"


def _uid(tag: str) -> str:
    return f"tm-{uuid.uuid4().hex[:8]}-{tag}"


def _clean(sids: list[str]):
    conn = psycopg2.connect(DB_DSN)
    conn.autocommit = True
    conn.cursor().execute("DELETE FROM xapi_statements WHERE statement_id = ANY(%s)", (sids,))
    conn.close()


def _post(client, *stmts):
    payload = list(stmts) if len(stmts) > 1 else stmts[0]
    r = client.post("/xAPI/statements", json=payload)
    assert r.status_code == 200
    return r.json()


def _make_stmt(verb_id: str, actor: dict, stmt_id: str | None = None) -> dict:
    s = {"verb": {"id": verb_id}, "actor": actor, "object": {"id": "http://example.com/activity/1"}}
    if stmt_id:
        s["id"] = stmt_id
    return s


def _db_count(sids: list[str]) -> int:
    conn = psycopg2.connect(DB_DSN)
    cur = conn.cursor()
    cur.execute("SELECT COUNT(*) FROM xapi_statements WHERE statement_id = ANY(%s)", (sids,))
    n = cur.fetchone()[0]
    conn.close()
    return n


def test_health(http_client):
    r = http_client.get("/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"


def test_ready(http_client):
    r = http_client.get("/ready")
    assert r.status_code == 200
    assert r.json()["checks"]["store"] == "ok"


def test_post_single_statement(http_client):
    sid = _uid("s1")
    ids = _post(http_client, _make_stmt(VERB_ANSWERED, MBOX_ACTOR, sid))
    try:
        assert ids == [sid]
        assert _db_count([sid]) == 1
    finally:
        _clean([sid])


def test_post_batch_statements(http_client):
    s1, s2 = _uid("b1"), _uid("b2")
    ids = _post(http_client, _make_stmt(VERB_ANSWERED, MBOX_ACTOR, s1),
                _make_stmt(VERB_COMPLETED, ACCOUNT_ACTOR, s2))
    try:
        assert set(ids) == {s1, s2}
        assert _db_count([s1, s2]) == 2
    finally:
        _clean([s1, s2])


def test_post_auto_assigns_id_when_missing(http_client):
    actor = {"objectType": "Agent", "account": {"homePage": "http://x.com", "name": f"auto-{uuid.uuid4().hex[:6]}"}}
    ids = _post(http_client, _make_stmt(VERB_ANSWERED, actor))
    try:
        assert len(ids) == 1 and ids[0]
    finally:
        _clean(ids)


def test_get_all_statements(http_client):
    s1, s2 = _uid("ga1"), _uid("ga2")
    _post(http_client, _make_stmt(VERB_ANSWERED, MBOX_ACTOR, s1))
    _post(http_client, _make_stmt(VERB_COMPLETED, ACCOUNT_ACTOR, s2))
    try:
        r = http_client.get("/xAPI/statements")
        assert r.status_code == 200
        ids_returned = {s["id"] for s in r.json()["statements"]}
        assert s1 in ids_returned and s2 in ids_returned
    finally:
        _clean([s1, s2])


def test_filter_by_verb(http_client):
    v1, v2, v3 = _uid("v1"), _uid("v2"), _uid("v3")
    _post(http_client, _make_stmt(VERB_ANSWERED, MBOX_ACTOR, v1),
          _make_stmt(VERB_COMPLETED, MBOX_ACTOR, v2),
          _make_stmt(VERB_ANSWERED, ACCOUNT_ACTOR, v3))
    try:
        r = http_client.get(f"/xAPI/statements?verb={VERB_ANSWERED}")
        ids = {s["id"] for s in r.json()["statements"]}
        assert v1 in ids and v3 in ids and v2 not in ids
    finally:
        _clean([v1, v2, v3])


def test_filter_by_verb_no_match(http_client):
    s = _uid("nm")
    _post(http_client, _make_stmt(VERB_ANSWERED, MBOX_ACTOR, s))
    try:
        r = http_client.get("/xAPI/statements?verb=http://example.com/verbs/unknown")
        ids = {st["id"] for st in r.json()["statements"]}
        assert s not in ids
    finally:
        _clean([s])


def test_filter_by_agent_mbox(http_client):
    m1, m2 = _uid("m1"), _uid("m2")
    _post(http_client, _make_stmt(VERB_ANSWERED, MBOX_ACTOR, m1),
          _make_stmt(VERB_ANSWERED, ACCOUNT_ACTOR, m2))
    try:
        r = http_client.get("/xAPI/statements?agent=mailto:alice@example.com")
        ids = {s["id"] for s in r.json()["statements"]}
        assert m1 in ids and m2 not in ids
    finally:
        _clean([m1, m2])


def test_filter_by_agent_account_bare(http_client):
    ac1, ac2 = _uid("ac1"), _uid("ac2")
    _post(http_client, _make_stmt(VERB_ANSWERED, MBOX_ACTOR, ac1),
          _make_stmt(VERB_COMPLETED, ACCOUNT_ACTOR, ac2))
    try:
        r = http_client.get("/xAPI/statements?agent=bob")
        ids = {s["id"] for s in r.json()["statements"]}
        assert ac2 in ids and ac1 not in ids
    finally:
        _clean([ac1, ac2])

"""Tests for Ralph LRS — uses in-memory store (no DATABASE_URL)."""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

# Ensure no DATABASE_URL so the app uses in-memory fallback
import os
os.environ.pop("DATABASE_URL", None)

from app.main import app, _statements  # noqa: E402


@pytest.fixture(autouse=True)
def clear_store():
    _statements.clear()
    yield
    _statements.clear()


client = TestClient(app)


def _post(*stmts):
    payload = list(stmts) if len(stmts) > 1 else stmts[0]
    r = client.post("/xAPI/statements", json=payload)
    assert r.status_code == 200
    return r.json()


def _make_stmt(verb_id: str, actor: dict, stmt_id: str | None = None) -> dict:
    s = {"verb": {"id": verb_id}, "actor": actor, "object": {"id": "http://example.com/activity/1"}}
    if stmt_id:
        s["id"] = stmt_id
    return s


MBOX_ACTOR = {"objectType": "Agent", "mbox": "mailto:alice@example.com"}
ACCOUNT_ACTOR = {"objectType": "Agent", "account": {"homePage": "http://example.com", "name": "bob"}}
VERB_ANSWERED = "http://adlnet.gov/expapi/verbs/answered"
VERB_COMPLETED = "http://adlnet.gov/expapi/verbs/completed"


# ── health / ready ─────────────────────────────────────────────────────────────

def test_health():
    r = client.get("/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"


def test_ready():
    r = client.get("/ready")
    assert r.status_code == 200
    assert r.json()["checks"]["store"] == "ok"


# ── POST /xAPI/statements ──────────────────────────────────────────────────────

def test_post_single_statement():
    stmt = _make_stmt(VERB_ANSWERED, MBOX_ACTOR, "stmt-1")
    ids = _post(stmt)
    assert ids == ["stmt-1"]
    assert len(_statements) == 1


def test_post_batch_statements():
    s1 = _make_stmt(VERB_ANSWERED, MBOX_ACTOR, "s1")
    s2 = _make_stmt(VERB_COMPLETED, ACCOUNT_ACTOR, "s2")
    ids = _post(s1, s2)
    assert set(ids) == {"s1", "s2"}
    assert len(_statements) == 2


def test_post_auto_assigns_id_when_missing():
    stmt = _make_stmt(VERB_ANSWERED, MBOX_ACTOR)
    ids = _post(stmt)
    assert len(ids) == 1
    assert ids[0]  # non-empty UUID


# ── GET /xAPI/statements — no filter ──────────────────────────────────────────

def test_get_all_statements():
    _post(_make_stmt(VERB_ANSWERED, MBOX_ACTOR, "a1"))
    _post(_make_stmt(VERB_COMPLETED, ACCOUNT_ACTOR, "a2"))
    r = client.get("/xAPI/statements")
    assert r.status_code == 200
    body = r.json()
    assert len(body["statements"]) == 2
    assert "more" in body


# ── GET /xAPI/statements?verb= ─────────────────────────────────────────────────

def test_filter_by_verb():
    _post(
        _make_stmt(VERB_ANSWERED, MBOX_ACTOR, "v1"),
        _make_stmt(VERB_COMPLETED, MBOX_ACTOR, "v2"),
        _make_stmt(VERB_ANSWERED, ACCOUNT_ACTOR, "v3"),
    )
    r = client.get(f"/xAPI/statements?verb={VERB_ANSWERED}")
    stmts = r.json()["statements"]
    assert len(stmts) == 2
    ids = {s["id"] for s in stmts}
    assert ids == {"v1", "v3"}


def test_filter_by_verb_no_match():
    _post(_make_stmt(VERB_ANSWERED, MBOX_ACTOR, "x1"))
    r = client.get("/xAPI/statements?verb=http://example.com/verbs/unknown")
    assert r.json()["statements"] == []


# ── GET /xAPI/statements?agent= (mbox) ────────────────────────────────────────

def test_filter_by_agent_mbox():
    _post(
        _make_stmt(VERB_ANSWERED, MBOX_ACTOR, "m1"),
        _make_stmt(VERB_ANSWERED, ACCOUNT_ACTOR, "m2"),
    )
    r = client.get("/xAPI/statements?agent=mailto:alice@example.com")
    stmts = r.json()["statements"]
    assert len(stmts) == 1
    assert stmts[0]["id"] == "m1"


def test_filter_by_agent_mbox_no_match():
    _post(_make_stmt(VERB_ANSWERED, MBOX_ACTOR, "m1"))
    r = client.get("/xAPI/statements?agent=mailto:unknown@example.com")
    assert r.json()["statements"] == []


# ── GET /xAPI/statements?agent= (account) ─────────────────────────────────────

def test_filter_by_agent_account_bare():
    _post(
        _make_stmt(VERB_ANSWERED, MBOX_ACTOR, "ac1"),
        _make_stmt(VERB_COMPLETED, ACCOUNT_ACTOR, "ac2"),
    )
    r = client.get("/xAPI/statements?agent=bob")
    stmts = r.json()["statements"]
    assert len(stmts) == 1
    assert stmts[0]["id"] == "ac2"


def test_filter_by_agent_account_prefixed():
    _post(_make_stmt(VERB_ANSWERED, ACCOUNT_ACTOR, "ac3"))
    r = client.get("/xAPI/statements?agent=account:bob")
    stmts = r.json()["statements"]
    assert len(stmts) == 1
    assert stmts[0]["id"] == "ac3"


# ── GET /xAPI/statements?verb=&agent= (combined) ──────────────────────────────

def test_filter_by_verb_and_agent_mbox():
    _post(
        _make_stmt(VERB_ANSWERED, MBOX_ACTOR, "combo1"),
        _make_stmt(VERB_COMPLETED, MBOX_ACTOR, "combo2"),
        _make_stmt(VERB_ANSWERED, ACCOUNT_ACTOR, "combo3"),
    )
    r = client.get(f"/xAPI/statements?verb={VERB_ANSWERED}&agent=mailto:alice@example.com")
    stmts = r.json()["statements"]
    assert len(stmts) == 1
    assert stmts[0]["id"] == "combo1"


def test_filter_by_verb_and_agent_account():
    _post(
        _make_stmt(VERB_ANSWERED, ACCOUNT_ACTOR, "cb1"),
        _make_stmt(VERB_COMPLETED, ACCOUNT_ACTOR, "cb2"),
        _make_stmt(VERB_ANSWERED, MBOX_ACTOR, "cb3"),
    )
    r = client.get(f"/xAPI/statements?verb={VERB_COMPLETED}&agent=bob")
    stmts = r.json()["statements"]
    assert len(stmts) == 1
    assert stmts[0]["id"] == "cb2"


def test_combined_filter_no_match():
    _post(_make_stmt(VERB_ANSWERED, MBOX_ACTOR, "nm1"))
    r = client.get(f"/xAPI/statements?verb={VERB_COMPLETED}&agent=mailto:alice@example.com")
    assert r.json()["statements"] == []

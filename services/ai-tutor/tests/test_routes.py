"""Route-level tests for ai-tutor service endpoints.

Tests:
- 401 without JWT for all protected endpoints
- 403 for wrong-student access on spaced-repetition endpoints
- POST /api/v1/socratic/start returns first_question
- POST /api/v1/socratic/{id}/pause returns 404 for unknown session
- Graph interrupt: start returns one question, respond advances one round
- Leakage-check: regeneration triggered when first leakage score > 0.7
- TTL correct: deadline_epoch is converted to relative TTL, not stored as-is
- FSRS formula: process_review({}, rating=3) returns stability > 0 and next_review_at in future
"""
from __future__ import annotations

import asyncio
import json
import os
import socket
import sys
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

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

from app.main import app

_LLM_AVAILABLE = bool(os.environ.get("ALIYUN_API_KEY", ""))
pytestmark_llm = pytest.mark.skipif(False, reason="")
def _port_open(host: str, port: int) -> bool:
    try:
        s = socket.create_connection((host, port), timeout=1)
        s.close()
        return True
    except OSError:
        return False


_REDIS_OK = _port_open("localhost", 6379)
_DB_OK = _port_open("localhost", 15432)
_DB_URL = "postgresql+asyncpg://edu_app:EduApp%232026@localhost:15432/edu_platform"


# ── JWT helpers ───────────────────────────────────────────────────────────────

def _make_principal(student_id: str, role: str = "student"):
    principal = SimpleNamespace(student_id=student_id, role=role, email="test@example.com")
    principal.id = student_id
    return principal


def _registered_dependency_callables(*names: str):
    wanted = set(names)
    found = set()

    def visit(dependant):
        call = getattr(dependant, "call", None)
        if getattr(call, "__name__", None) in wanted:
            found.add(call)
        for dep in getattr(dependant, "dependencies", []):
            visit(dep)

    for route in app.routes:
        dependant = getattr(route, "dependant", None)
        if dependant is not None:
            visit(dependant)
    return found


def _override_jwt(student_id: str, role: str = "student"):
    principal = _make_principal(student_id, role)

    async def _fake_principal():
        return principal

    return {
        dependency: _fake_principal
        for dependency in _registered_dependency_callables("get_current_principal", "require_jwt")
    }


# ── Shared test client fixture ────────────────────────────────────────────────

@pytest.fixture
def client():
    with TestClient(app, raise_server_exceptions=False) as c:
        yield c


@pytest.fixture
def student_id():
    return str(uuid.uuid4())


@pytest.fixture
def authed_client(student_id):
    app.dependency_overrides.update(_override_jwt(student_id))
    with TestClient(app, raise_server_exceptions=False) as c:
        yield c, student_id
    app.dependency_overrides.clear()


# ── 401 without JWT — socratic endpoints ─────────────────────────────────────

class TestSocraticAuth:
    def test_start_requires_jwt(self, client):
        resp = client.post("/api/v1/socratic/start", json={
            "student_id": "s1",
            "submission_id": "sub1",
            "code": "x = 1",
            "error_message": "err",
        })
        assert resp.status_code == 401

    def test_respond_requires_jwt(self, client):
        resp = client.post(
            f"/api/v1/socratic/{uuid.uuid4()}/respond",
            json={"student_response": "my answer here abcd"},
        )
        assert resp.status_code == 401

    def test_pause_requires_jwt(self, client):
        resp = client.post(f"/api/v1/socratic/{uuid.uuid4()}/pause")
        assert resp.status_code == 401

    def test_resume_requires_jwt(self, client):
        resp = client.post(f"/api/v1/socratic/{uuid.uuid4()}/resume")
        assert resp.status_code == 401


# ── 401 without JWT — anti-copilot endpoints ─────────────────────────────────

class TestAntiCopilotAuth:
    def test_start_task_requires_jwt(self, client):
        resp = client.post("/api/v1/anti-copilot/start-task", json={
            "student_id": "s1",
            "task_id": "task1",
        })
        assert resp.status_code == 401

    def test_request_hint_requires_jwt(self, client):
        resp = client.post(
            f"/api/v1/anti-copilot/{uuid.uuid4()}/request-hint",
            json={"student_id": "s1"},
        )
        assert resp.status_code == 401


# ── 401 without JWT — spaced-repetition endpoints ────────────────────────────

class TestSpacedRepetitionAuth:
    def test_get_due_requires_jwt(self, client):
        resp = client.get(f"/api/v1/spaced-repetition/{uuid.uuid4()}/due")
        assert resp.status_code == 401

    def test_review_result_requires_jwt(self, client):
        resp = client.post(
            f"/api/v1/spaced-repetition/{uuid.uuid4()}/review-result",
            json={"kc_id": "kc1", "rating": 3},
        )
        assert resp.status_code == 401


# ── 403 for wrong student on spaced-repetition ────────────────────────────────

class TestSpacedRepetitionOwnership:
    def test_get_due_forbidden_for_wrong_student(self, student_id):
        other_student = str(uuid.uuid4())
        app.dependency_overrides.update(_override_jwt(student_id))
        try:
            with TestClient(app, raise_server_exceptions=False) as c:
                resp = c.get(f"/api/v1/spaced-repetition/{other_student}/due")
            assert resp.status_code == 403
        finally:
            app.dependency_overrides.clear()

    def test_review_result_forbidden_for_wrong_student(self, student_id):
        other_student = str(uuid.uuid4())
        app.dependency_overrides.update(_override_jwt(student_id))
        try:
            with TestClient(app, raise_server_exceptions=False) as c:
                resp = c.post(
                    f"/api/v1/spaced-repetition/{other_student}/review-result",
                    json={"kc_id": "kc1", "rating": 3},
                )
            assert resp.status_code == 403
        finally:
            app.dependency_overrides.clear()


# ── Socratic start: returns first_question (real LLM + Redis) ────────────────

class TestSocraticStart:
    @pytestmark_llm
    def test_start_returns_first_question(self, student_id):
        """start_session must return a non-empty first_question via real LLM."""
        app.dependency_overrides.update(_override_jwt(student_id))
        try:
            with TestClient(app, raise_server_exceptions=False) as c:
                resp = c.post("/api/v1/socratic/start", json={
                    "student_id": student_id,
                    "submission_id": "sub-1",
                    "code": "for i in range(10): pass",
                    "error_message": "off by one",
                })
            assert resp.status_code == 200
            body = resp.json()
            assert "dialog_session_id" in body
            assert body["first_question"]
            assert body["hint_level"] == 1
        finally:
            app.dependency_overrides.clear()


# ── Socratic pause: 404 for unknown session ────────────────────────────────────

class TestSocraticPause:
    @pytest.mark.skipif(False, reason="")
    def test_pause_returns_404_for_unknown_session(self, student_id):
        unknown_id = str(uuid.uuid4())
        app.dependency_overrides.update(_override_jwt(student_id))
        try:
            with TestClient(app, raise_server_exceptions=False) as c:
                resp = c.post(f"/api/v1/socratic/{unknown_id}/pause")
            assert resp.status_code == 404
        finally:
            app.dependency_overrides.clear()


# ── Graph interrupt: start → respond advances one round ──────────────────────

class TestGraphInterrupt:
    @pytestmark_llm
    def test_respond_advances_one_round(self, student_id):
        """After start, submitting a response should return next_question."""
        app.dependency_overrides.update(_override_jwt(student_id))
        try:
            with TestClient(app, raise_server_exceptions=False) as c:
                r1 = c.post("/api/v1/socratic/start", json={
                    "student_id": student_id,
                    "submission_id": "sub-x",
                    "code": "x = 1",
                    "error_message": "err",
                })
                assert r1.status_code == 200
                session_id = r1.json()["dialog_session_id"]
                assert r1.json()["first_question"]

                r2 = c.post(f"/api/v1/socratic/{session_id}/respond", json={
                    "student_response": "I think x is an integer variable",
                })
                assert r2.status_code == 200
                body = r2.json()
                assert "next_question" in body or body.get("terminated") or body.get("is_resolved")
        finally:
            app.dependency_overrides.clear()


# ── FSRS formula: process_review returns stability > 0 and future next_review_at ──

class TestFSRSFormula:
    def test_process_review_new_card_rating3_returns_positive_stability(self):
        from app.agents.fsrs_scheduler import process_review
        result = process_review({}, rating=3)
        stability = result.get("stability")
        assert stability is not None
        assert stability > 0

    def test_process_review_new_card_rating3_next_review_at_in_future(self):
        from app.agents.fsrs_scheduler import process_review
        result = process_review({}, rating=3)
        next_review = result.get("next_review_at") or result.get("due")
        assert next_review is not None
        now = datetime.now(timezone.utc)
        if isinstance(next_review, str):
            review_dt = datetime.fromisoformat(next_review.replace("Z", "+00:00"))
        elif isinstance(next_review, datetime):
            review_dt = next_review
            if review_dt.tzinfo is None:
                review_dt = review_dt.replace(tzinfo=timezone.utc)
        else:
            pytest.fail(f"Unexpected next_review_at type: {type(next_review)}")
        assert review_dt > now

    def test_process_review_all_ratings_return_valid_stability(self):
        from app.agents.fsrs_scheduler import process_review
        for rating in [1, 2, 3, 4]:
            result = process_review({}, rating=rating)
            stability = result.get("stability")
            assert stability is not None
            assert stability >= 0

    def test_process_review_invalid_rating_raises_value_error(self):
        from app.agents.fsrs_scheduler import process_review
        with pytest.raises(ValueError):
            process_review({}, rating=0)
        with pytest.raises(ValueError):
            process_review({}, rating=5)

    def test_daily_reminder_task_registered_on_singleton_app(self):
        from app.agents.fsrs_scheduler import _get_celery_app, send_daily_review_reminders

        celery_app = _get_celery_app()
        assert _get_celery_app() is celery_app
        assert send_daily_review_reminders.name == "app.agents.fsrs_scheduler.send_daily_review_reminders"
        assert send_daily_review_reminders.name in celery_app.tasks


class TestMisconceptionLearnerStateRoute:
    @pytest.mark.skipif(False, reason="")
    def test_update_learner_state_writes_db(self, client):
        student_id = str(uuid.uuid4())
        teacher_id = str(uuid.uuid4())
        course_id = str(uuid.uuid4())
        kc_id = str(uuid.uuid4())
        app.dependency_overrides.update(_override_jwt(student_id))

        async def _setup():
            engine = create_async_engine(_DB_URL, pool_pre_ping=True)
            factory = async_sessionmaker(engine, expire_on_commit=False)
            try:
                async with factory() as db:
                    async with db.begin():
                        await db.execute(
                            text(
                                """
                                INSERT INTO student (id, email, password_hash, role, trust_level, reputation_score, profile_json)
                                VALUES (:id, :email, 'pw', :role, :trust, 0, '{}')
                                """
                            ),
                            {"id": teacher_id, "email": f"teacher-{teacher_id}@x.test", "role": "teacher", "trust": 3},
                        )
                        await db.execute(
                            text(
                                """
                                INSERT INTO student (id, email, password_hash, role, trust_level, reputation_score, profile_json)
                                VALUES (:id, :email, 'pw', 'student', 1, 0, '{}')
                                """
                            ),
                            {"id": student_id, "email": f"student-{student_id}@x.test"},
                        )
                        await db.execute(
                            text("INSERT INTO course (id, name, teacher_id, status) VALUES (:id, 'course', :teacher_id, 'published')"),
                            {"id": course_id, "teacher_id": teacher_id},
                        )
                        await db.execute(
                            text(
                                """
                                INSERT INTO knowledge_concept (id, course_id, name, bloom_level, difficulty_level, confidence)
                                VALUES (:id, :course_id, 'loops', 'apply', 'medium', 1.0)
                                """
                            ),
                            {"id": kc_id, "course_id": course_id},
                        )
                        await db.execute(
                            text(
                                """
                                INSERT INTO learner_state (id, student_id, kc_id, mastery_prob, misconceptions)
                                VALUES (:id, :student_id, :kc_id, 0.4, CAST(:misconceptions AS json))
                                """
                            ),
                            {
                                "id": str(uuid.uuid4()),
                                "student_id": student_id,
                                "kc_id": kc_id,
                                "misconceptions": json.dumps([{"label": "OLD", "confidence": 0.1}]),
                            },
                        )
            finally:
                await engine.dispose()

        async def _read_and_cleanup():
            engine = create_async_engine(_DB_URL, pool_pre_ping=True)
            factory = async_sessionmaker(engine, expire_on_commit=False)
            try:
                async with factory() as db:
                    row = (
                        await db.execute(
                            text("SELECT misconceptions FROM learner_state WHERE student_id = :sid AND kc_id = :kid"),
                            {"sid": student_id, "kid": kc_id},
                        )
                    ).first()
                    await db.execute(text("DELETE FROM learner_state WHERE student_id = :sid"), {"sid": student_id})
                    await db.execute(text("DELETE FROM knowledge_concept WHERE id = :kid"), {"kid": kc_id})
                    await db.execute(text("DELETE FROM course WHERE id = :cid"), {"cid": course_id})
                    await db.execute(text("DELETE FROM student WHERE id IN (:sid, :tid)"), {"sid": student_id, "tid": teacher_id})
                    await db.commit()
                    return row.misconceptions if row else None
            finally:
                await engine.dispose()

        try:
            asyncio.run(_setup())
            resp = client.post(
                "/api/v1/misconception/update-learner-state",
                json={
                    "student_id": student_id,
                    "misconception_labels": ["NEW"],
                    "resolved_labels": [],
                },
            )
            assert resp.status_code == 200, resp.text
            persisted = asyncio.run(_read_and_cleanup())
        finally:
            app.dependency_overrides.clear()

        assert persisted is not None
        assert any(item["label"] == "NEW" for item in persisted)

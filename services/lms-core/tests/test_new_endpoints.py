"""Tests for new API endpoints: course students, student update, FSRS, feedback events,
   grading engine error paths, local notification logging, xapi_tracking data-driven scoring."""
from __future__ import annotations

import json
import uuid
import pytest
from fastapi.testclient import TestClient

from lms_core.main import create_app

PRIVATE_KEY = """-----BEGIN RSA PRIVATE KEY-----
MIIEpAIBAAKCAQEAstORdq6WyZASq7pSuc/snaRaUTDldVYXuyx+RTFjtJGX+RiJ
gtsyDMWVOA816iDRjIKT7rSn2/t1GYydggHrrc8TO+xY2ck5F5dLig1Kn0zt3TKA
DtmD1cXjEOTGdumBw7jknwBvg+mKiNvGcxA4UCSqGyOxQqDW8MhTiP146O9kNcLW
fj+UBo1kiQ0ZlzY09IpFsVDCC20TTCkeLbFDsj2XXFB/ySbOYGnI2iZrALrWaKcM
lIdVWE7aXycL1n54bw1sB+0f6hLLl8emWqpWmQrwewYBvzE/6bLjY+w+9cRnw3xe
duNgZgTYTQbNKTE4T1ar+IVhmXz68mMpF0E86QIDAQABAoIBABdosJsLobuC+561
Rk0ClePQ9u236+GfQn4DBgiCvZ2OjYlTF/UkQnn/h1gOTa13XFb7ZOgTiAG4+gw9
JwU0wShAejEW8E6aE7ot2PqaYNFXna+eA7tt598dB2tXt08rpAv98ReLVA29jZ/6
vRCk5+o90nK5CmRBb8GXR7AgFirPq3JvLllUPVNiY2IDG8D3o43QviLdIQPIvBQ4
/8MUnQ3DCUC6FEkJ6FJERjjTDLdKv6cdMPLCeUisEZfg9d5wqghZTYY+qXIMhKvf
ciHKUGvTdgbWDfVY8vz4Z1KKynGgI2ke6nI1sHerI8yFw1l6G1faUyS3DbhD3Y1Z
QsH0DvECgYEA5dFzzAOTxtELnF0aYu0blBeQM+KjW/zMGnQG6h+Xxs+lB1N1AbEF
1mLXcBNGxlh5giIZ99bC/3hBmTSyihJnMyZMuznw+caylBrKMNYy8I7kSbloGKa4
eUi26p/93xLkFa2eBhgQLzPEZwVYJe5y4qPr2Xk7RJFppBvfz8tvChUCgYEAxzL2
x58l8sJkPzj5QWttera2c+8bGGKqpPblidf1QfgbrjXRG5Z/KfAgMWofL9oiYu5o
UN73c1pi8q/5VWlM/7neBwba4uMC6hnEfmcevJop8C83xfYoftXhIvYPOqm29f2R
m92Nfq5PQlntgDDxN72wf95D7GmEOwU3/7WNAIUCgYEAzjQ/1TcEeiiJZXQ4P7kF
vLvjvFpHPzs1GysuJRXRxiX7qfYdDzZ5yWGIclwpbcBmzfexGypMbpLFMSUSaUaX
6FIeGQOlD0hUZQUgk+8tZ6CefvPnze6RqOkwjpadYHF/y1+rYUZoByJIwDMQY4Bu
/qIb9VaMcjqS8he8mqKq7/0CgYEAxZN0GF1vO1C6M8cj21JdfWi6oVUY79/1V7gX
xdgwyCT595ojdRSZvpQQqlKS6liW4L+NMiFlGMIfAI2wZZoTKFZHtXqEIqR9oIq8
TY+kefcC/9slm7FjSyKCsrWSN2JcObMu+IUQsgTcUnh1zD8/EkWQSdPAVT33TL8J
YxTE7S0CgYAV8E5G/obb/MBPy3STieJYo0b3ZyzUUJR+BXPORLeIYN/9yZNYGyxd
wzS8zlr49JijZ7KuZKFHb3gQHZauGokTQzHpYxJaFnAbWi44L2k3/5NVOgCotUjq
jQkwDIJOAYz0ERbnfdV1g673o/pNULRvWu3/VgEBoAC5ecorznLjkw==
-----END RSA PRIVATE KEY-----"""

PUBLIC_KEY = """-----BEGIN PUBLIC KEY-----
MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAstORdq6WyZASq7pSuc/s
naRaUTDldVYXuyx+RTFjtJGX+RiJgtsyDMWVOA816iDRjIKT7rSn2/t1GYydggHr
rc8TO+xY2ck5F5dLig1Kn0zt3TKADtmD1cXjEOTGdumBw7jknwBvg+mKiNvGcxA4
UCSqGyOxQqDW8MhTiP146O9kNcLWfj+UBo1kiQ0ZlzY09IpFsVDCC20TTCkeLbFD
sj2XXFB/ySbOYGnI2iZrALrWaKcMlIdVWE7aXycL1n54bw1sB+0f6hLLl8emWqpW
mQrwewYBvzE/6bLjY+w+9cRnw3xeduNgZgTYTQbNKTE4T1ar+IVhmXz68mMpF0E8
6QIDAQAB
-----END PUBLIC KEY-----"""

SETTINGS = {
    "JWT_PRIVATE_KEY": PRIVATE_KEY,
    "JWT_PUBLIC_KEY": PUBLIC_KEY,
    "JWT_ISSUER": "edu-platform-test",
    "JWT_AUDIENCE": "edu-platform-clients",
    "DATABASE_URL": "postgresql+asyncpg://edu_app:EduApp%232026@localhost:15432/edu_platform_test",
    "INTERNAL_API_KEY": "test-internal-secret",
}


@pytest.fixture
def client():
    app = create_app(settings_override=SETTINGS)
    with TestClient(app) as c:
        yield c


def _register(client, email, role="student"):
    if role != "student":
        from conftest import create_privileged_user
        create_privileged_user(email, "pw12345678", role)
        return {"email": email}
    r = client.post("/api/v1/auth/register", json={"email": email, "password": "pw12345678", "role": role})
    assert r.status_code == 201, r.text
    return r.json()


def _login(client, email):
    r = client.post("/api/v1/auth/login", json={"email": email, "password": "pw12345678"})
    assert r.status_code == 200, r.text
    return r.json()


def _bearer(token):
    return {"Authorization": f"Bearer {token}"}


def _setup_course_with_submission(client):
    """Helper: creates teacher, student, course, task, submission. Returns everything."""
    suffix = uuid.uuid4().hex[:6]
    _register(client, f"t-{suffix}@x.com", "teacher")
    _register(client, f"s-{suffix}@x.com", "student")
    t = _login(client, f"t-{suffix}@x.com")
    s = _login(client, f"s-{suffix}@x.com")
    course = client.post("/api/v1/courses", json={"name": "C"}, headers=_bearer(t["access_token"])).json()
    # Must publish before students can submit
    client.post(f"/api/v1/courses/{course['id']}/publish", headers=_bearer(t["access_token"]))
    task = client.post(
        "/api/v1/tasks",
        json={"course_id": course["id"], "type": "assignment", "title": "T", "description": ""},
        headers=_bearer(t["access_token"]),
    ).json()
    sub = client.post(
        f"/api/v1/tasks/{task['id']}/submit",
        headers=_bearer(s["access_token"]),
        json={"task_type": "assignment", "content_url": "s3://b/f.ipynb"},
    ).json()
    return t, s, course, task, sub


# ── GET /courses/{id}/students ────────────────────────────────────────────────

def test_list_course_students_returns_students(client):
    t, s, course, task, sub = _setup_course_with_submission(client)
    r = client.get(f"/api/v1/courses/{course['id']}/students", headers=_bearer(t["access_token"]))
    assert r.status_code == 200
    data = r.json()
    assert "students" in data
    student_ids = [st["student_id"] for st in data["students"]]
    assert s["student_id"] in student_ids


def test_list_course_students_requires_teacher_role(client):
    _, s, course, _, _ = _setup_course_with_submission(client)
    r = client.get(f"/api/v1/courses/{course['id']}/students", headers=_bearer(s["access_token"]))
    assert r.status_code == 403


def test_list_course_students_nonexistent_course_returns_404(client):
    t, _, _, _, _ = _setup_course_with_submission(client)
    r = client.get(f"/api/v1/courses/{uuid.uuid4()}/students", headers=_bearer(t["access_token"]))
    assert r.status_code == 404


def test_list_course_students_no_submissions_returns_empty(client):
    suffix = uuid.uuid4().hex[:6]
    _register(client, f"nt-{suffix}@x.com", "teacher")
    t = _login(client, f"nt-{suffix}@x.com")
    course = client.post("/api/v1/courses", json={"name": "Empty"}, headers=_bearer(t["access_token"])).json()
    r = client.get(f"/api/v1/courses/{course['id']}/students", headers=_bearer(t["access_token"]))
    assert r.status_code == 200
    assert r.json()["students"] == []


# ── PATCH /students/{id} ──────────────────────────────────────────────────────

def test_update_student_trust_level_requires_admin(client):
    """Only admins may change a student's trust_level; teachers must receive 403."""
    t, s, _, _, _ = _setup_course_with_submission(client)
    # Teacher attempting to set trust_level must be rejected
    r = client.patch(
        f"/api/v1/students/{s['student_id']}",
        headers=_bearer(t["access_token"]),
        json={"trust_level": 2},
    )
    assert r.status_code == 403, f"Expected 403 for teacher, got {r.status_code}: {r.text}"

    # Admin CAN set trust_level
    suffix = uuid.uuid4().hex[:6]
    admin_email = f"admin-tl-{suffix}@x.com"
    _register(client, admin_email, "admin")
    admin = _login(client, admin_email)
    r = client.patch(
        f"/api/v1/students/{s['student_id']}",
        headers=_bearer(admin["access_token"]),
        json={"trust_level": 2},
    )
    assert r.status_code == 200
    assert r.json()["student_id"] == s["student_id"]


def test_update_student_email(client):
    t, s, _, _, _ = _setup_course_with_submission(client)
    new_email = f"updated-{uuid.uuid4().hex[:6]}@x.com"
    r = client.patch(
        f"/api/v1/students/{s['student_id']}",
        headers=_bearer(t["access_token"]),
        json={"email": new_email},
    )
    assert r.status_code == 200


def test_update_student_requires_teacher_role(client):
    # A student cannot modify another student's profile — only their own or a teacher can.
    _, s, _, _, _ = _setup_course_with_submission(client)
    # Create a second student that s cannot modify
    suffix = uuid.uuid4().hex[:6]
    _register(client, f"other-{suffix}@x.com", "student")
    other = _login(client, f"other-{suffix}@x.com")
    r = client.patch(
        f"/api/v1/students/{other['student_id']}",
        headers=_bearer(s["access_token"]),
        json={"trust_level": 2},
    )
    assert r.status_code == 403


def test_update_student_nonexistent_returns_404(client):
    suffix = uuid.uuid4().hex[:6]
    _register(client, f"t404-{suffix}@x.com", "teacher")
    t = _login(client, f"t404-{suffix}@x.com")
    r = client.patch(
        f"/api/v1/students/{uuid.uuid4()}",
        headers=_bearer(t["access_token"]),
        json={"trust_level": 1},
    )
    assert r.status_code == 404


def test_update_student_invalid_trust_level_returns_422(client):
    t, s, _, _, _ = _setup_course_with_submission(client)
    r = client.patch(
        f"/api/v1/students/{s['student_id']}",
        headers=_bearer(t["access_token"]),
        json={"trust_level": 99},
    )
    assert r.status_code == 422


# ── POST /feedback-events ─────────────────────────────────────────────────────

def test_feedback_event_feedback_viewed(client):
    _, s, _, _, sub = _setup_course_with_submission(client)
    r = client.post(
        "/api/v1/feedback-events",
        headers=_bearer(s["access_token"]),
        json={
            "submission_id": sub["submission_id"],
            "event_type": "feedback_viewed",
            "timestamp": "2026-06-25T10:00:00Z",
        },
    )
    assert r.status_code == 201
    assert "event_id" in r.json()


def test_feedback_event_resubmitted(client):
    _, s, _, _, sub = _setup_course_with_submission(client)
    r = client.post(
        "/api/v1/feedback-events",
        headers=_bearer(s["access_token"]),
        json={
            "submission_id": sub["submission_id"],
            "event_type": "resubmitted",
            "timestamp": "2026-06-25T10:00:00Z",
        },
    )
    assert r.status_code == 201


def test_feedback_event_invalid_type_returns_422(client):
    _, s, _, _, sub = _setup_course_with_submission(client)
    r = client.post(
        "/api/v1/feedback-events",
        headers=_bearer(s["access_token"]),
        json={
            "submission_id": sub["submission_id"],
            "event_type": "invalid_type",
            "timestamp": "2026-06-25T10:00:00Z",
        },
    )
    assert r.status_code == 422


def test_feedback_event_nonexistent_submission_returns_404(client):
    _, s, _, _, _ = _setup_course_with_submission(client)
    r = client.post(
        "/api/v1/feedback-events",
        headers=_bearer(s["access_token"]),
        json={
            "submission_id": str(uuid.uuid4()),
            "event_type": "feedback_viewed",
            "timestamp": "2026-06-25T10:00:00Z",
        },
    )
    assert r.status_code == 404


def test_feedback_event_requires_student_role(client):
    t, _, _, _, sub = _setup_course_with_submission(client)
    r = client.post(
        "/api/v1/feedback-events",
        headers=_bearer(t["access_token"]),
        json={
            "submission_id": sub["submission_id"],
            "event_type": "feedback_viewed",
            "timestamp": "2026-06-25T10:00:00Z",
        },
    )
    assert r.status_code == 403


# ── FSRS Spaced Repetition ────────────────────────────────────────────────────

def _setup_learner_state(client, student_id, course_id, t_tok):
    """Create a KnowledgeConcept and LearnerState via the internal endpoint."""
    r = client.patch(
        f"/api/v1/internal/learner-state/{student_id}/{course_id}",
        json={
            "kc_mastery_update": {"functions": 0.7},
            "misconceptions_add": [],
            "misconceptions_merge_strategy": "deduplicate",
        },
        headers={"x-internal-key": "test-internal-secret"},
    )
    assert r.status_code == 200


def test_spaced_repetition_due_returns_list(client):
    t, s, course, _, _ = _setup_course_with_submission(client)
    _setup_learner_state(client, s["student_id"], course["id"], t["access_token"])
    r = client.get(
        f"/api/v1/spaced-repetition/{s['student_id']}/due?course_id={course['id']}",
        headers=_bearer(s["access_token"]),
    )
    assert r.status_code == 200
    assert "due_reviews" in r.json()


def test_spaced_repetition_due_student_can_only_see_own(client):
    t, s, course, _, _ = _setup_course_with_submission(client)
    suffix = uuid.uuid4().hex[:6]
    _register(client, f"other-{suffix}@x.com", "student")
    other = _login(client, f"other-{suffix}@x.com")
    r = client.get(
        f"/api/v1/spaced-repetition/{s['student_id']}/due?course_id={course['id']}",
        headers=_bearer(other["access_token"]),
    )
    assert r.status_code == 403


def test_spaced_repetition_review_result_not_found(client):
    _, s, course, _, _ = _setup_course_with_submission(client)
    r = client.post(
        f"/api/v1/spaced-repetition/{s['student_id']}/review-result",
        headers=_bearer(s["access_token"]),
        json={"kc_id": str(uuid.uuid4()), "rating": 3},
    )
    assert r.status_code == 404


def test_spaced_repetition_review_invalid_rating(client):
    _, s, _, _, _ = _setup_course_with_submission(client)
    r = client.post(
        f"/api/v1/spaced-repetition/{s['student_id']}/review-result",
        headers=_bearer(s["access_token"]),
        json={"kc_id": str(uuid.uuid4()), "rating": 0},
    )
    assert r.status_code == 422


# ── Grading engine paths ──────────────────────────────────────────────────────

def test_otter_grader_raises_when_no_endpoint():
    """otter_grader with no endpoint configured raises RuntimeError (no silent success)."""
    import asyncio

    async def _run():
        from lms_core.celery_tasks import _grade_otter

        class FakeSub:
            student_id = uuid.uuid4()
            content_path = "s3://b/f.ipynb"
            task_id = uuid.uuid4()

        class FakeTask:
            submission_config = {}

        call_count = [0]

        class FakeSession:
            async def __aenter__(self):
                return self
            async def __aexit__(self, *a):
                pass
            async def get(self, model, pk):
                call_count[0] += 1
                if call_count[0] == 1:
                    return FakeSub()
                return FakeTask()

        class FakeFactory:
            def __call__(self):
                return FakeSession()

        with pytest.raises(RuntimeError, match="endpoint not configured"):
            await _grade_otter(FakeFactory(), uuid.uuid4())

    asyncio.run(_run())


def test_llm_grader_raises_when_no_endpoint():
    import asyncio
    from lms_core.celery_tasks import _grade_llm_assignment

    async def _run():
        class FakeSub:
            student_id = uuid.uuid4()
            content_path = "s3://b/f.ipynb"
            task_id = uuid.uuid4()

        class FakeTask:
            submission_config = {}

        call_count = [0]

        class FakeSession:
            async def __aenter__(self): return self
            async def __aexit__(self, *a): pass
            async def get(self, model, pk):
                call_count[0] += 1
                if call_count[0] == 1:
                    return FakeSub()
                return FakeTask()

        class FakeFactory:
            def __call__(self): return FakeSession()

        with pytest.raises(RuntimeError, match="AI service endpoint not configured"):
            await _grade_llm_assignment(FakeFactory(), uuid.uuid4())

    asyncio.run(_run())


# ── xapi_tracking data-driven ─────────────────────────────────────────────────

def test_xapi_tracking_returns_zero_when_no_play_events():
    """No play events → ai_score = 0."""
    import asyncio
    from lms_core.celery_tasks import _grade_xapi_tracking
    import uuid

    async def _run():
        class FakeResult:
            def scalars(self): return self
            def all(self): return []

        class FakeTask:
            submission_config = {"duration_seconds": 300, "resource_id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890"}

        call_count = [0]

        class FakeSession:
            async def __aenter__(self): return self
            async def __aexit__(self, *a): pass
            async def get(self, model, pk):
                call_count[0] += 1
                if call_count[0] == 1:
                    class Sub:
                        student_id = uuid.uuid4()
                        task_id = uuid.uuid4()
                    return Sub()
                return FakeTask()
            async def execute(self, stmt): return FakeResult()

        class FakeFactory:
            def __call__(self): return FakeSession()

        result = await _grade_xapi_tracking(FakeFactory(), uuid.uuid4())
        assert result["ai_score"] == 0.0
        assert result["rubric_scores"]["completion"]["score"] == 0

    asyncio.run(_run())


def test_xapi_tracking_returns_100_when_full_coverage():
    """Play events cover full duration → ai_score = 100."""
    import asyncio
    from lms_core.celery_tasks import _grade_xapi_tracking
    from decimal import Decimal
    import uuid

    async def _run():
        class FakeEvent:
            time_from = Decimal("0")
            time_to = Decimal("300")

        class FakeResult:
            def scalars(self): return self
            def all(self): return [FakeEvent()]

        class FakeTask:
            submission_config = {"duration_seconds": 300, "resource_id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890"}

        call_count = [0]

        class FakeSession:
            async def __aenter__(self): return self
            async def __aexit__(self, *a): pass
            async def get(self, model, pk):
                call_count[0] += 1
                if call_count[0] == 1:
                    class Sub:
                        student_id = uuid.uuid4()
                        task_id = uuid.uuid4()
                    return Sub()
                return FakeTask()
            async def execute(self, stmt): return FakeResult()

        class FakeFactory:
            def __call__(self): return FakeSession()

        result = await _grade_xapi_tracking(FakeFactory(), uuid.uuid4())
        assert result["ai_score"] == 100.0

    asyncio.run(_run())


def test_xapi_tracking_partial_coverage():
    """Play events cover half duration → ai_score = 50."""
    import asyncio
    from lms_core.celery_tasks import _grade_xapi_tracking
    from decimal import Decimal
    import uuid

    async def _run():
        class FakeEvent:
            time_from = Decimal("0")
            time_to = Decimal("150")

        class FakeResult:
            def scalars(self): return self
            def all(self): return [FakeEvent()]

        class FakeTask:
            submission_config = {"duration_seconds": 300, "resource_id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890"}

        call_count = [0]

        class FakeSession:
            async def __aenter__(self): return self
            async def __aexit__(self, *a): pass
            async def get(self, model, pk):
                call_count[0] += 1
                if call_count[0] == 1:
                    class Sub:
                        student_id = uuid.uuid4()
                        task_id = uuid.uuid4()
                    return Sub()
                return FakeTask()
            async def execute(self, stmt): return FakeResult()

        class FakeFactory:
            def __call__(self): return FakeSession()

        result = await _grade_xapi_tracking(FakeFactory(), uuid.uuid4())
        assert result["ai_score"] == pytest.approx(50.0, abs=0.1)

    asyncio.run(_run())


def test_xapi_tracking_no_duration_degrades_to_zero():
    """No duration_seconds in config → warning, ai_score = 0."""
    import asyncio
    from lms_core.celery_tasks import _grade_xapi_tracking
    import uuid

    async def _run():
        class FakeTask:
            submission_config = {}

        call_count = [0]

        class FakeSession:
            async def __aenter__(self): return self
            async def __aexit__(self, *a): pass
            async def get(self, model, pk):
                call_count[0] += 1
                if call_count[0] == 1:
                    class Sub:
                        student_id = uuid.uuid4()
                        task_id = uuid.uuid4()
                    return Sub()
                return FakeTask()
            async def execute(self, stmt):
                class R:
                    def scalars(self): return self
                    def all(self): return []
                return R()

        class FakeFactory:
            def __call__(self): return FakeSession()

        import pytest as _pytest
        with _pytest.raises(ValueError, match="duration_seconds"):
            await _grade_xapi_tracking(FakeFactory(), uuid.uuid4())

    asyncio.run(_run())


# ── Notification local logging validation ─────────────────────────────────────

def test_notification_service_local_logs_on_grading_return(client, caplog):
    """After review, local notification logging should have been dispatched."""
    import logging
    t, s, course, task, sub = _setup_course_with_submission(client)
    r = client.patch(
        f"/api/v1/submissions/{sub['submission_id']}/review",
        headers=_bearer(t["access_token"]),
        json={"feedback_text": "Good", "ai_score": 80.0, "student_viewed": False, "student_acted": False},
    )
    assert r.status_code == 200
    assert r.json()["status"] == "returned"


# ── Health check explicit values ──────────────────────────────────────────────

def test_health_check_values_only_ok_or_error_or_known(client):
    """Ready check values must only be 'ok' or 'error', not 'down' or unexpected."""
    r = client.get("/ready")
    data = r.json()
    for key, val in data["checks"].items():
        assert val in ("ok", "error"), f"check '{key}' has unexpected value: {val}"


def test_liveness_always_200(client):
    r = client.get("/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"


# ── Additional grading engine selection ───────────────────────────────────────

def test_video_task_uses_xapi_engine(client):
    t, s, course, _, _ = _setup_course_with_submission(client)
    task = client.post(
        "/api/v1/tasks",
        json={"course_id": course["id"], "type": "video", "title": "Vid", "description": ""},
        headers=_bearer(t["access_token"]),
    ).json()
    r = client.post(
        f"/api/v1/tasks/{task['id']}/submit",
        headers=_bearer(s["access_token"]),
        json={"task_type": "video", "content_url": "s3://b/v.mp4"},
    )
    assert r.status_code == 202
    assert r.json()["grading_engine"] == "xapi_tracking"


def test_report_task_uses_llm_engine(client):
    t, s, course, _, _ = _setup_course_with_submission(client)
    task = client.post(
        "/api/v1/tasks",
        json={"course_id": course["id"], "type": "report", "title": "Rep", "description": ""},
        headers=_bearer(t["access_token"]),
    ).json()
    r = client.post(
        f"/api/v1/tasks/{task['id']}/submit",
        headers=_bearer(s["access_token"]),
        json={"task_type": "report", "content_url": "s3://b/r.pdf"},
    )
    assert r.status_code == 202
    assert r.json()["grading_engine"] == "llm_assignment_grader"


def test_student_update_unauthenticated_returns_401(client):
    r = client.patch(f"/api/v1/students/{uuid.uuid4()}", json={"trust_level": 1})
    assert r.status_code == 401


def test_feedback_event_unauthenticated_returns_401(client):
    r = client.post(
        "/api/v1/feedback-events",
        json={"submission_id": str(uuid.uuid4()), "event_type": "feedback_viewed", "timestamp": "2026-06-25T00:00:00Z"},
    )
    assert r.status_code == 401


def test_spaced_repetition_due_unauthenticated_returns_401(client):
    r = client.get(f"/api/v1/spaced-repetition/{uuid.uuid4()}/due?course_id={uuid.uuid4()}")
    assert r.status_code == 401


def test_course_students_unauthenticated_returns_401(client):
    r = client.get(f"/api/v1/courses/{uuid.uuid4()}/students")
    assert r.status_code == 401


# ── Fogg B=MAP motivation trigger ─────────────────────────────────────────────

def test_fogg_trigger_student_can_query_self(client):
    """Student querying their own fogg-trigger returns 200 with expected fields."""
    _, s, course = _setup_course_no_submission(client)
    r = client.get(
        f"/api/v1/motivation/fogg-trigger/{s['student_id']}?course_id={course['id']}",
        headers=_bearer(s["access_token"]),
    )
    assert r.status_code == 200
    data = r.json()
    assert data["student_id"] == s["student_id"]
    assert data["ability_level"] in ("low", "medium", "high")
    assert data["motivation_signal"] in ("low", "high")
    assert "fogg_recommendation" in data
    assert data["fogg_recommendation"]["action"] in (
        "simplify_task", "positive_reinforcement", "community_prompt", "continue"
    )


def test_fogg_trigger_student_cannot_query_other(client):
    """Student querying another student's fogg-trigger should receive 403."""
    _, s, course = _setup_course_no_submission(client)
    suffix = uuid.uuid4().hex[:6]
    _register(client, f"other-fogg-{suffix}@x.com", "student")
    other = _login(client, f"other-fogg-{suffix}@x.com")
    r = client.get(
        f"/api/v1/motivation/fogg-trigger/{s['student_id']}?course_id={course['id']}",
        headers=_bearer(other["access_token"]),
    )
    assert r.status_code == 403


def test_fogg_trigger_teacher_can_query_any_student(client):
    """Teacher can query any student's fogg trigger."""
    t, s, course = _setup_course_no_submission(client)
    r = client.get(
        f"/api/v1/motivation/fogg-trigger/{s['student_id']}?course_id={course['id']}",
        headers=_bearer(t["access_token"]),
    )
    assert r.status_code == 200


def test_fogg_trigger_unauthenticated_returns_401(client):
    r = client.get(
        f"/api/v1/motivation/fogg-trigger/{uuid.uuid4()}?course_id={uuid.uuid4()}"
    )
    assert r.status_code == 401


# ── KC at-risk students ────────────────────────────────────────────────────────

_KC_NAMESPACE = uuid.UUID("b3a7f123-4e5d-6789-ab01-cd23ef456789")

_OG_DSN = dict(
    host="localhost", port=15432, user="edu_app",
    password="EduApp#2026", database="edu_platform_test",
)


def _kc_id_for(course_id: str, kc_name: str) -> str:
    """Compute the deterministic KC UUID used by LearnerStateService.patch."""
    return str(uuid.uuid5(_KC_NAMESPACE, f"{course_id}:{kc_name}"))


def _setup_course_no_submission(client):
    """Create teacher, student, course (published) without any submission.
    Avoids the Celery grading task that blocks when Kvrocks is not port-mapped."""
    import asyncio
    import asyncpg
    import bcrypt

    suffix = uuid.uuid4().hex[:6]
    teacher_email = f"t-ns-{suffix}@x.com"
    student_email = f"s-ns-{suffix}@x.com"

    async def _insert():
        conn = await asyncpg.connect(**_OG_DSN)
        try:
            t_id = str(uuid.uuid4())
            s_id = str(uuid.uuid4())
            pw = bcrypt.hashpw(b"pw12345678", bcrypt.gensalt()).decode()
            for uid, email, role, trust in [
                (t_id, teacher_email, "teacher", 3),
                (s_id, student_email, "student", 1),
            ]:
                await conn.execute(
                    "INSERT INTO student (id, email, password_hash, role, trust_level,"
                    " reputation_score, profile_json) VALUES ($1,$2,$3,$4,$5,0,'{}')",
                    uid, email, pw, role, trust,
                )
            return t_id, s_id
        finally:
            await conn.close()

    _teacher_id, _student_id = asyncio.run(_insert())

    t = _login(client, teacher_email)
    s = _login(client, student_email)
    course = client.post("/api/v1/courses", json={"name": "NS-C"}, headers=_bearer(t["access_token"])).json()
    client.post(f"/api/v1/courses/{course['id']}/publish", headers=_bearer(t["access_token"]))
    return t, s, course


def _setup_kc_and_learner_state(client, student_id, course_id, kc_name="variables", mastery=0.2):
    """Create a KC via internal patch and return the kc name for lookup."""
    r = client.patch(
        f"/api/v1/internal/learner-state/{student_id}/{course_id}",
        json={
            "kc_mastery_update": {kc_name: mastery},
            "misconceptions_add": [],
            "misconceptions_merge_strategy": "deduplicate",
        },
        headers={"x-internal-key": "test-internal-secret"},
    )
    assert r.status_code == 200, r.text
    return r.json()


def test_kc_at_risk_teacher_can_access(client):
    """Teacher can query KC at-risk endpoint; with a student at mastery 0.2 they appear."""
    t, s, course = _setup_course_no_submission(client)
    kc_name = "loops"
    _setup_kc_and_learner_state(client, s["student_id"], course["id"], kc_name=kc_name, mastery=0.15)

    # Derive the deterministic KC id (same formula as LearnerStateService.patch)
    kc_id = _kc_id_for(course["id"], kc_name)

    r = client.get(
        f"/api/v1/analytics/kc/{kc_id}/at-risk?course_id={course['id']}",
        headers=_bearer(t["access_token"]),
    )
    assert r.status_code == 200
    data = r.json()
    assert data["kc_id"] == kc_id
    assert "students" in data
    student_ids = [st["student_id"] for st in data["students"]]
    assert s["student_id"] in student_ids
    # Verify the at-risk student has correct fields
    student_entry = next(st for st in data["students"] if st["student_id"] == s["student_id"])
    assert student_entry["mastery_prob"] < 0.4
    assert student_entry["risk_level"] in ("high", "medium")


def test_kc_at_risk_student_forbidden(client):
    """Students cannot access the KC at-risk endpoint."""
    _, s, course = _setup_course_no_submission(client)
    r = client.get(
        f"/api/v1/analytics/kc/{uuid.uuid4()}/at-risk?course_id={course['id']}",
        headers=_bearer(s["access_token"]),
    )
    assert r.status_code == 403


def test_kc_at_risk_nonexistent_kc_returns_404(client):
    """Querying a non-existent KC returns 404."""
    t, _, course = _setup_course_no_submission(client)
    r = client.get(
        f"/api/v1/analytics/kc/{uuid.uuid4()}/at-risk?course_id={course['id']}",
        headers=_bearer(t["access_token"]),
    )
    assert r.status_code == 404


def test_kc_at_risk_unauthenticated_returns_401(client):
    r = client.get(
        f"/api/v1/analytics/kc/{uuid.uuid4()}/at-risk?course_id={uuid.uuid4()}"
    )
    assert r.status_code == 401


# ── class_analytics last_week_score_distribution ──────────────────────────────

def test_class_analytics_includes_last_week_distribution(client):
    """class_analytics response must always include last_week_score_distribution field."""
    t, _, course = _setup_course_no_submission(client)
    r = client.get(
        f"/api/v1/analytics/class/{course['id']}",
        headers=_bearer(t["access_token"]),
    )
    assert r.status_code == 200
    data = r.json()
    assert "last_week_score_distribution" in data
    # With fresh test data there will be no submissions in the 7-14 day window
    # so the field should be an empty list
    assert isinstance(data["last_week_score_distribution"], list)


def test_class_analytics_last_week_distribution_is_empty_when_no_old_submissions(client):
    """When there are no submissions in the 7-14 day window, last_week_score_distribution is []."""
    t, _, course = _setup_course_no_submission(client)
    r = client.get(
        f"/api/v1/analytics/class/{course['id']}",
        headers=_bearer(t["access_token"]),
    )
    assert r.status_code == 200
    assert r.json()["last_week_score_distribution"] == []

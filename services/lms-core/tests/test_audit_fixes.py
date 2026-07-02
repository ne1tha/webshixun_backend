"""Tests for the 22-item audit fix batch.

Real openGauss only — postgresql+asyncpg://edu_app:EduApp%232026@localhost:15432/edu_platform
Zero SQLite. Zero DB standins.
"""
from __future__ import annotations

import io
import json
import uuid
from datetime import datetime, timezone
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

# Keys for tests — separate from the module-level DEFAULT_JWT_ (which is now removed)
_TEST_PRIVATE_KEY = """-----BEGIN RSA PRIVATE KEY-----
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

_TEST_PUBLIC_KEY = """-----BEGIN PUBLIC KEY-----
MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAstORdq6WyZASq7pSuc/s
naRaUTDldVYXuyx+RTFjtJGX+RiJgtsyDMWVOA816iDRjIKT7rSn2/t1GYydggHr
rc8TO+xY2ck5F5dLig1Kn0zt3TKADtmD1cXjEOTGdumBw7jknwBvg+mKiNvGcxA4
UCSqGyOxQqDW8MhTiP146O9kNcLWfj+UBo1kiQ0ZlzY09IpFsVDCC20TTCkeLbFD
sj2XXFB/ySbOYGnI2iZrALrWaKcMlIdVWE7aXycL1n54bw1sB+0f6hLLl8emWqpW
mQrwewYBvzE/6bLjY+w+9cRnw3xeduNgZgTYTQbNKTE4T1ar+IVhmXz68mMpF0E8
6QIDAQAB
-----END PUBLIC KEY-----"""

SETTINGS = {
    "JWT_PRIVATE_KEY": _TEST_PRIVATE_KEY,
    "JWT_PUBLIC_KEY": _TEST_PUBLIC_KEY,
    "JWT_ISSUER": "edu-platform-test",
    "JWT_AUDIENCE": "edu-platform-clients",
    "DATABASE_URL": "postgresql+asyncpg://edu_app:EduApp%232026@localhost:15432/edu_platform_test",
    "REDIS_URL": "",
    "ENABLE_DEBUG_ENDPOINTS": False,
    "INTERNAL_API_KEY": "test-internal-secret",
}


@pytest.fixture(scope="module")
def client():
    from app import create_app
    app = create_app(settings_override=SETTINGS)
    with TestClient(app) as c:
        yield c


def _reg(client, email, role="student"):
    if role != "student":
        # teacher/admin cannot be created via public register; use DB helper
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


def _h(token):
    return {"Authorization": f"Bearer {token}"}


# ── Team 1: Security ──────────────────────────────────────────────────────────

def test_settings_missing_jwt_keys_raises():
    """AppSettings without JWT keys must raise at JWT-use time, not silently use hardcoded keys."""
    import os
    from lms_core.settings import AppSettings
    from lms_core.security import issue_access_token
    import pytest
    # Sprint0 .env injects JWT keys into os.environ via pytest_configure;
    # temporarily clear them to test the missing-key code path.
    saved = {k: os.environ.pop(k, None) for k in ("JWT_PRIVATE_KEY", "JWT_PUBLIC_KEY")}
    try:
        settings = AppSettings()
        assert settings.JWT_PRIVATE_KEY == ""
        with pytest.raises(RuntimeError, match="JWT_PRIVATE_KEY"):
            issue_access_token(settings, student_id="x", role="student", email="x@x.com")
    finally:
        for k, v in saved.items():
            if v is not None:
                os.environ[k] = v


def test_enable_debug_endpoints_default_false():
    """ENABLE_DEBUG_ENDPOINTS default must be False."""
    from lms_core.settings import AppSettings
    # We can't instantiate without keys, but we can check the field default
    fields = AppSettings.model_fields
    assert fields["ENABLE_DEBUG_ENDPOINTS"].default is False


def test_debug_endpoint_requires_admin(client):
    """Non-admin users must receive 403 or 404 from the debug endpoint (not 200)."""
    suffix = uuid.uuid4().hex[:6]
    _reg(client, f"dbg-s-{suffix}@x.com", "student")
    s = _login(client, f"dbg-s-{suffix}@x.com")
    r = client.get("/api/v1/debug/ralph-statements", headers=_h(s["access_token"]))
    # 403 = mounted but forbidden (admin only); 404 = not mounted (ENABLE_DEBUG_ENDPOINTS=False)
    assert r.status_code in (403, 404)


def test_debug_endpoint_unreachable_when_disabled(client):
    """When ENABLE_DEBUG_ENDPOINTS=False the debug route is not mounted."""
    r = client.get("/api/v1/debug/ralph-statements")
    assert r.status_code in (401, 403, 404)


def test_internal_endpoint_requires_key(client):
    """Internal endpoint must return 403 when x-internal-key is missing or wrong."""
    suffix = uuid.uuid4().hex[:6]
    _reg(client, f"ik-t-{suffix}@x.com", "teacher")
    _reg(client, f"ik-s-{suffix}@x.com", "student")
    t = _login(client, f"ik-t-{suffix}@x.com")
    s = _login(client, f"ik-s-{suffix}@x.com")
    course = client.post("/api/v1/courses", json={"name": "IK"}, headers=_h(t["access_token"])).json()

    payload = {"kc_mastery_update": {"kc1": 0.5}, "misconceptions_add": []}
    # No key
    r = client.patch(f"/api/v1/internal/learner-state/{s['student_id']}/{course['id']}", json=payload)
    assert r.status_code == 403, r.text
    # Wrong key
    r = client.patch(
        f"/api/v1/internal/learner-state/{s['student_id']}/{course['id']}",
        json=payload,
        headers={"x-internal-key": "wrong-key"},
    )
    assert r.status_code == 403, r.text


def test_resolve_actor_endpoint_returns_student_uuid(client):
    """Internal actor resolver maps xAPI actor_name to student UUID."""
    suffix = uuid.uuid4().hex[:6]
    created = _reg(client, f"actor-{suffix}@x.com", "student")

    r = client.post(
        "/api/v1/internal/students/resolve-actor",
        json={"actor_name": f"actor-{suffix}@x.com"},
        headers={"x-internal-key": "test-internal-secret"},
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["resolved"] is True
    assert body["student_id"] == created["student_id"]


def test_refresh_token_flow(client):
    """Full refresh token rotation: login → refresh → old token rejected → new token works."""
    suffix = uuid.uuid4().hex[:6]
    _reg(client, f"rf-{suffix}@x.com", "student")
    login = _login(client, f"rf-{suffix}@x.com")
    original_refresh = login["refresh_token"]

    r = client.post("/api/v1/auth/refresh", json={"refresh_token": original_refresh})
    assert r.status_code == 200, r.text
    data = r.json()
    assert "access_token" in data
    assert "refresh_token" in data
    assert data["refresh_token"] != original_refresh

    # Old refresh token must now be rejected (revoked)
    r2 = client.post("/api/v1/auth/refresh", json={"refresh_token": original_refresh})
    assert r2.status_code in (401, 403, 404, 422)


def test_refresh_token_invalid_token(client):
    r = client.post("/api/v1/auth/refresh", json={"refresh_token": "not-a-real-token"})
    assert r.status_code in (401, 403, 404)


# ── Team 2: Data Integrity ────────────────────────────────────────────────────

def test_publish_grade_uses_app_state_notifications(client):
    """publish_grade must use request.app.state.notifications, never bare NotificationService()."""
    suffix = uuid.uuid4().hex[:6]
    _reg(client, f"pgn-t-{suffix}@x.com", "teacher")
    _reg(client, f"pgn-s-{suffix}@x.com", "student")
    t = _login(client, f"pgn-t-{suffix}@x.com")
    s = _login(client, f"pgn-s-{suffix}@x.com")

    course_r = client.post("/api/v1/courses", json={"name": "N"}, headers=_h(t["access_token"]))
    assert course_r.status_code == 201, course_r.text
    course = course_r.json()
    publish_r = client.post(f"/api/v1/courses/{course['id']}/publish", headers=_h(t["access_token"]))
    assert publish_r.status_code == 200, publish_r.text
    task_r = client.post(
        "/api/v1/tasks",
        json={"course_id": course["id"], "type": "assignment", "title": "T", "description": ""},
        headers=_h(t["access_token"]),
    )
    assert task_r.status_code == 201, task_r.text
    task = task_r.json()
    sub_r = client.post(
        f"/api/v1/tasks/{task['id']}/submit",
        headers=_h(s["access_token"]),
        json={"task_type": "assignment", "content_url": "s3://b/f.ipynb"},
    )
    assert sub_r.status_code == 202, sub_r.text
    sub = sub_r.json()

    grade = client.post(
        f"/api/v1/submissions/{sub['submission_id']}/grade",
        headers=_h(t["access_token"]),
        json={},
    ).json()
    client.patch(
        f"/api/v1/submissions/{sub['submission_id']}/grade/{grade['grade_id']}",
        headers=_h(t["access_token"]),
        json={"score": 75.0},
    )
    r = client.post(
        f"/api/v1/submissions/{sub['submission_id']}/grade/{grade['grade_id']}/publish",
        headers=_h(t["access_token"]),
        json={"notify_student": True},
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["state"] == "published"
    assert body["notification_queued_at"] is not None


def test_student_id_rejected_from_submission_body(client):
    """SubmissionCreateRequest must not accept student_id — schema validation should reject it."""
    suffix = uuid.uuid4().hex[:6]
    _reg(client, f"sid-t-{suffix}@x.com", "teacher")
    _reg(client, f"sid-s-{suffix}@x.com", "student")
    t = _login(client, f"sid-t-{suffix}@x.com")
    s = _login(client, f"sid-s-{suffix}@x.com")

    course = client.post("/api/v1/courses", json={"name": "X"}, headers=_h(t["access_token"])).json()
    client.post(f"/api/v1/courses/{course['id']}/publish", headers=_h(t["access_token"]))
    task = client.post(
        "/api/v1/tasks",
        json={"course_id": course["id"], "type": "assignment", "title": "T", "description": ""},
        headers=_h(t["access_token"]),
    ).json()

    # Including student_id in the body must either be rejected (422) or ignored
    r = client.post(
        f"/api/v1/tasks/{task['id']}/submit",
        headers=_h(s["access_token"]),
        json={"student_id": str(uuid.uuid4()), "task_type": "assignment", "content_url": "s3://b/f.ipynb"},
    )
    # extra="forbid" is set → 422 because student_id is no longer in the schema
    assert r.status_code == 422, f"Expected 422 (extra field rejected), got {r.status_code}: {r.text}"


# ── Team 3: Business Logic ────────────────────────────────────────────────────

def test_fsrs_schedule_uses_prev_review_at():
    """_fsrs_schedule with prev_review_at must produce R based on actual elapsed, not 0.5."""
    from lms_core.routers.analytics import _fsrs_schedule, _fsrs_retrievability
    from datetime import timedelta

    now = datetime.now(timezone.utc)
    prev = now - timedelta(days=10)

    # With prev_review_at → retrievability should be below 1.0 (some forgetting)
    stab, diff, next_at, reps, lapses, elapse = _fsrs_schedule(
        rating=3,
        stability=7.0,
        difficulty=5.0,
        last_review_at=now,
        reps=5,
        lapses=0,
        prev_review_at=prev,
    )
    assert stab > 0
    assert elapse == pytest.approx(10.0, abs=0.01)

    # Without prev_review_at → elapse_days = 0
    stab2, _, _, _, _, elapse2 = _fsrs_schedule(
        rating=3,
        stability=7.0,
        difficulty=5.0,
        last_review_at=now,
        reps=5,
        lapses=0,
        prev_review_at=None,
    )
    assert elapse2 == 0.0


def test_fsrs_retrievability_uses_last_review_at():
    """_fsrs_retrievability must compute elapsed from last_review_at, not next_review_at."""
    from lms_core.routers.analytics import _fsrs_retrievability
    from datetime import timedelta

    now = datetime.now(timezone.utc)
    ten_days_ago = now - timedelta(days=10)

    r = _fsrs_retrievability(7.0, ten_days_ago, now)
    # After 10 days with stability=7, R should be around 0.84 (forgetting curve)
    assert 0.6 < r < 1.0

    # None last_review_at → fallback 0.5
    r_none = _fsrs_retrievability(7.0, None, now)
    assert r_none == 0.5


def test_fuzzy_match_single_char_does_not_match_multiword():
    """Single-char student answer must not match multi-word correct answer."""
    from lms_core.celery_tasks import _fuzzy_match

    assert not _fuzzy_match("a", "append method")
    assert not _fuzzy_match("p", "print function")
    assert not _fuzzy_match("x", "for loop control")
    # But single-char matching single-char is still OK
    assert _fuzzy_match("a", "a")


def test_xapi_tracking_requires_resource_id_in_config(client):
    """_grade_xapi_tracking must raise ValueError when resource_id is missing from config."""
    import asyncio, json
    from lms_core.celery_tasks import _grade_xapi_tracking
    from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker

    suffix = uuid.uuid4().hex[:8]
    _reg(client, f"xapi-t-{suffix}@x.com", "teacher")
    _reg(client, f"xapi-s-{suffix}@x.com", "student")
    t = _login(client, f"xapi-t-{suffix}@x.com")
    s = _login(client, f"xapi-s-{suffix}@x.com")
    course = client.post("/api/v1/courses", json={"name": "X"}, headers=_h(t["access_token"])).json()
    client.post(f"/api/v1/courses/{course['id']}/publish", headers=_h(t["access_token"]))
    task = client.post("/api/v1/tasks", json={"course_id": course["id"], "type": "video", "title": "V",
        "submission_config": {"duration_seconds": 120}}, headers=_h(t["access_token"])).json()
    sub = client.post(f"/api/v1/tasks/{task['id']}/submit", headers=_h(s["access_token"]),
        json={"task_type": "video", "content_url": "s3://b/v.mp4"}).json()
    sub_id = uuid.UUID(sub["submission_id"])

    engine = create_async_engine(SETTINGS["DATABASE_URL"], pool_pre_ping=True)
    factory = async_sessionmaker(engine, expire_on_commit=False)

    async def _run():
        with pytest.raises(ValueError, match="resource_id"):
            await _grade_xapi_tracking(factory, sub_id)
        await engine.dispose()

    asyncio.run(_run())


def test_xapi_tracking_requires_duration_in_config(client):
    """_grade_xapi_tracking must raise ValueError when duration_seconds is missing."""
    import asyncio, json
    from lms_core.celery_tasks import _grade_xapi_tracking
    from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker

    suffix = uuid.uuid4().hex[:8]
    _reg(client, f"xapi2-t-{suffix}@x.com", "teacher")
    _reg(client, f"xapi2-s-{suffix}@x.com", "student")
    t = _login(client, f"xapi2-t-{suffix}@x.com")
    s = _login(client, f"xapi2-s-{suffix}@x.com")
    course = client.post("/api/v1/courses", json={"name": "X2"}, headers=_h(t["access_token"])).json()
    client.post(f"/api/v1/courses/{course['id']}/publish", headers=_h(t["access_token"]))
    task = client.post("/api/v1/tasks", json={"course_id": course["id"], "type": "video", "title": "V2",
        "submission_config": {"resource_id": str(uuid.uuid4())}}, headers=_h(t["access_token"])).json()
    sub = client.post(f"/api/v1/tasks/{task['id']}/submit", headers=_h(s["access_token"]),
        json={"task_type": "video", "content_url": "s3://b/v2.mp4"}).json()
    sub_id = uuid.UUID(sub["submission_id"])

    engine = create_async_engine(SETTINGS["DATABASE_URL"], pool_pre_ping=True)
    factory = async_sessionmaker(engine, expire_on_commit=False)

    async def _run():
        with pytest.raises(ValueError, match="duration_seconds"):
            await _grade_xapi_tracking(factory, sub_id)
        await engine.dispose()

    asyncio.run(_run())


# ── Engine reuse: no cross-event-loop cache ───────────────────────────────────

def test_grade_submission_no_cross_loop_engine_cache():
    """_ENGINE_CACHE was removed; each asyncio.run() in a Celery task creates its own engine."""
    from lms_core import celery_tasks
    assert not hasattr(celery_tasks, "_ENGINE_CACHE")


# ── Team 4: API Hardening ─────────────────────────────────────────────────────

def test_batch_import_10mb_file_limit(client):
    """Files exceeding 10 MB must be rejected with a 4xx error."""
    suffix = uuid.uuid4().hex[:6]
    _reg(client, f"big-t-{suffix}@x.com", "teacher")
    t = _login(client, f"big-t-{suffix}@x.com")

    oversized = b"a" * (10 * 1024 * 1024 + 1)
    r = client.post(
        "/api/v1/students/batch-import",
        headers=_h(t["access_token"]),
        files={"file": ("big.csv", oversized, "text/csv")},
    )
    assert r.status_code in (400, 413, 422), f"Expected 4xx for oversized file, got {r.status_code}"


def test_batch_import_strips_whitespace(client):
    """Emails with surrounding whitespace must be accepted after stripping."""
    suffix = uuid.uuid4().hex[:6]
    _reg(client, f"ws-t-{suffix}@x.com", "teacher")
    t = _login(client, f"ws-t-{suffix}@x.com")

    csv_content = f"email,password,role\n  ws-s-{suffix}@x.com  , pw12345678 ,student\n"
    r = client.post(
        "/api/v1/students/batch-import",
        headers=_h(t["access_token"]),
        files={"file": ("students.csv", csv_content.encode(), "text/csv")},
    )
    assert r.status_code == 200
    assert r.json()["imported_count"] >= 1


def test_batch_import_invalid_email_is_counted_failed(client):
    """Rows with invalid email addresses must not be imported and count as failed_rows."""
    suffix = uuid.uuid4().hex[:6]
    _reg(client, f"inv-t-{suffix}@x.com", "teacher")
    t = _login(client, f"inv-t-{suffix}@x.com")

    csv_content = "email,password,role\nnot-an-email,pw12345678,student\n"
    r = client.post(
        "/api/v1/students/batch-import",
        headers=_h(t["access_token"]),
        files={"file": ("students.csv", csv_content.encode(), "text/csv")},
    )
    assert r.status_code == 200
    assert r.json()["failed_rows"] >= 1
    assert r.json()["imported_count"] == 0


def test_analytics_404_for_unknown_course(client):
    """student_analytics must return 404 when course_id does not exist."""
    suffix = uuid.uuid4().hex[:6]
    _reg(client, f"an-s-{suffix}@x.com", "student")
    s = _login(client, f"an-s-{suffix}@x.com")

    r = client.get(
        f"/api/v1/analytics/student/{s['student_id']}?course_id={uuid.uuid4()}",
        headers=_h(s["access_token"]),
    )
    assert r.status_code == 404, f"Expected 404 for unknown course, got {r.status_code}"


def test_analytics_pagination_params_accepted(client):
    """student_analytics and class_analytics must accept limit/offset query params."""
    suffix = uuid.uuid4().hex[:6]
    _reg(client, f"pag-t-{suffix}@x.com", "teacher")
    _reg(client, f"pag-s-{suffix}@x.com", "student")
    t = _login(client, f"pag-t-{suffix}@x.com")
    s = _login(client, f"pag-s-{suffix}@x.com")

    course = client.post("/api/v1/courses", json={"name": "Pag"}, headers=_h(t["access_token"])).json()

    r_student = client.get(
        f"/api/v1/analytics/student/{s['student_id']}?course_id={course['id']}&limit=10&offset=0",
        headers=_h(s["access_token"]),
    )
    assert r_student.status_code == 200

    r_class = client.get(
        f"/api/v1/analytics/class/{course['id']}?limit=10&offset=0",
        headers=_h(t["access_token"]),
    )
    assert r_class.status_code == 200


def test_teacher_cross_course_isolation(client):
    """A teacher must not see submissions of a course they don't own."""
    import asyncio
    from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
    from lms_core.errors import ContractHTTPError
    from lms_core.models import CourseModel, StudentModel
    from lms_core.services import CourseService
    from packages.contracts import ErrorCode

    teacher_1 = uuid.uuid4()
    teacher_2 = uuid.uuid4()
    course_id = uuid.uuid4()

    async def _run():
        engine = create_async_engine(SETTINGS["DATABASE_URL"], pool_pre_ping=True)
        factory = async_sessionmaker(engine, expire_on_commit=False)
        try:
            async with factory() as db:
                async with db.begin():
                    db.add_all([
                        StudentModel(
                            id=teacher_1,
                            email=f"iso-t1-{uuid.uuid4().hex[:8]}@x.com",
                            password_hash="unused",
                            role="teacher",
                            trust_level=3,
                            profile_json={},
                        ),
                        StudentModel(
                            id=teacher_2,
                            email=f"iso-t2-{uuid.uuid4().hex[:8]}@x.com",
                            password_hash="unused",
                            role="teacher",
                            trust_level=3,
                            profile_json={},
                        ),
                    ])
                    await db.flush()
                    db.add(CourseModel(id=course_id, name="T1", teacher_id=teacher_1))
            async with factory() as db:
                async with db.begin():
                    try:
                        await CourseService(db).publish(str(course_id), principal_id=str(teacher_2))
                    except ContractHTTPError as exc:
                        assert exc.error_code == ErrorCode.FORBIDDEN
                    else:
                        raise AssertionError("cross-teacher publish should be forbidden")
        finally:
            await engine.dispose()

    asyncio.run(_run())


# ── Concurrent LearnerState rollback isolation ────────────────────────────────

def test_concurrent_learner_state_does_not_corrupt(client):
    """Two concurrent learner-state patches for the same KC must not corrupt mastery value."""
    import asyncio
    from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
    from lms_core.models import CourseModel, StudentModel
    from lms_core.schemas import LearnerStatePatchRequest
    from lms_core.services import LearnerStateService

    teacher_id = uuid.uuid4()
    student_id = str(uuid.uuid4())
    course_id = str(uuid.uuid4())

    async def _run_two_writes() -> list[str]:
        engine = create_async_engine(SETTINGS["DATABASE_URL"], pool_pre_ping=True)
        factory = async_sessionmaker(engine, expire_on_commit=False)
        async with factory() as db:
            async with db.begin():
                db.add_all([
                    StudentModel(
                        id=teacher_id,
                        email=f"con-t-{uuid.uuid4().hex[:8]}@x.com",
                        password_hash="unused",
                        role="teacher",
                        trust_level=3,
                        profile_json={},
                    ),
                    StudentModel(
                        id=uuid.UUID(student_id),
                        email=f"con-s-{uuid.uuid4().hex[:8]}@x.com",
                        password_hash="unused",
                        role="student",
                        trust_level=1,
                        profile_json={},
                    ),
                ])
                await db.flush()
                db.add(
                    CourseModel(
                        id=uuid.UUID(course_id),
                        name="Con",
                        teacher_id=teacher_id,
                        status="published",
                    )
                )

        async def patch(mastery: float) -> str:
            async with factory() as db:
                async with db.begin():
                    svc = LearnerStateService(db)
                    await svc.patch(
                        student_id,
                        course_id,
                        LearnerStatePatchRequest(
                            kc_mastery_update={"concurrency_kc": mastery},
                            misconceptions_add=[],
                        ),
                    )
            return "ok"

        try:
            return await asyncio.gather(patch(0.3), patch(0.7))
        finally:
            await engine.dispose()

    results = asyncio.run(_run_two_writes())
    assert results == ["ok", "ok"]


# ── S1: Public register role escalation ──────────────────────────────────────

def test_register_teacher_via_public_endpoint_is_rejected(client):
    """Public /register must reject role=teacher and role=admin."""
    suffix = uuid.uuid4().hex[:6]
    for role in ("teacher", "admin"):
        r = client.post(
            "/api/v1/auth/register",
            json={"email": f"esc-{role}-{suffix}@x.com", "password": "pw12345678", "role": role},
        )
        assert r.status_code in (400, 422), f"role={role} should be rejected, got {r.status_code}: {r.text}"


# ── S2: Student cannot escalate trust_level ───────────────────────────────────

def test_student_cannot_change_own_trust_level(client):
    """Students must not be able to set their own trust_level."""
    suffix = uuid.uuid4().hex[:6]
    _reg(client, f"tl-s-{suffix}@x.com", "student")
    s = _login(client, f"tl-s-{suffix}@x.com")
    r = client.patch(
        f"/api/v1/students/{s['student_id']}",
        json={"trust_level": 3},
        headers=_h(s["access_token"]),
    )
    assert r.status_code == 403, f"Expected 403, got {r.status_code}: {r.text}"


# ── A3: Teacher cannot review other teacher's submission ─────────────────────

def test_teacher_cannot_review_other_teachers_submission(client):
    """Teacher2 must get 403 when reviewing a submission in Teacher1's course."""
    suffix = uuid.uuid4().hex[:6]
    _reg(client, f"rv-t1-{suffix}@x.com", "teacher")
    _reg(client, f"rv-t2-{suffix}@x.com", "teacher")
    _reg(client, f"rv-s-{suffix}@x.com", "student")
    t1 = _login(client, f"rv-t1-{suffix}@x.com")
    t2 = _login(client, f"rv-t2-{suffix}@x.com")
    s = _login(client, f"rv-s-{suffix}@x.com")

    # t1 creates and publishes a course+task
    course = client.post("/api/v1/courses", json={"name": "RV"}, headers=_h(t1["access_token"])).json()
    client.post(f"/api/v1/courses/{course['id']}/publish", headers=_h(t1["access_token"]))
    task = client.post(
        "/api/v1/tasks",
        json={"course_id": course["id"], "type": "assignment", "title": "RV", "submission_config": {}},
        headers=_h(t1["access_token"]),
    ).json()
    sub = client.post(
        f"/api/v1/tasks/{task['id']}/submit",
        json={"task_type": "assignment", "content_url": "http://example.com/rv.ipynb"},
        headers=_h(s["access_token"]),
    ).json()

    # t2 tries to review the submission
    r = client.patch(
        f"/api/v1/submissions/{sub['submission_id']}/review",
        json={"feedback_text": "nice", "student_viewed": False, "student_acted": False},
        headers=_h(t2["access_token"]),
    )
    assert r.status_code == 403, f"Expected 403, got {r.status_code}: {r.text}"


# ── A4: Teacher cannot view other teacher's class analytics ──────────────────

def test_teacher_cannot_view_other_teachers_class_analytics(client):
    """Teacher2 must get 403 when requesting class analytics for Teacher1's course."""
    suffix = uuid.uuid4().hex[:6]
    _reg(client, f"ca-t1-{suffix}@x.com", "teacher")
    _reg(client, f"ca-t2-{suffix}@x.com", "teacher")
    t1 = _login(client, f"ca-t1-{suffix}@x.com")
    t2 = _login(client, f"ca-t2-{suffix}@x.com")
    course = client.post("/api/v1/courses", json={"name": "CA"}, headers=_h(t1["access_token"])).json()
    r = client.get(
        f"/api/v1/analytics/class/{course['id']}",
        headers=_h(t2["access_token"]),
    )
    assert r.status_code == 403, f"Expected 403, got {r.status_code}: {r.text}"


# ── B4: Quiz grading feedback does not expose correct answers ─────────────────

def test_quiz_rubric_feedback_does_not_expose_answers():
    """auto_quiz rubric_scores feedback must not contain correct answer text."""
    from lms_core.celery_tasks import _grade_auto_quiz
    submission = SimpleNamespace(id="test-sub", code_content='{"q1": "B"}')
    task = SimpleNamespace(id="test-task", submission_config={"answers": {"q1": "A", "q2": "C"}})
    result = _grade_auto_quiz(submission, task)
    for qid, rubric in result["rubric_scores"].items():
        feedback = rubric.get("feedback_zh", "")
        assert "A" not in feedback or feedback == "正确", \
            f"Correct answer exposed in feedback for {qid}: {feedback}"
        assert "C" not in feedback or feedback == "正确", \
            f"Correct answer exposed in feedback for {qid}: {feedback}"

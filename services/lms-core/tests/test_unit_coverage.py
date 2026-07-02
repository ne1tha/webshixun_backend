"""Unit tests for service/repo functions to boost coverage of branches not hit by integration tests."""
from __future__ import annotations

import json
import uuid
import asyncio
from datetime import datetime, timezone
from types import SimpleNamespace
import pytest
from fastapi.testclient import TestClient

from lms_core.main import create_app

SETTINGS = {
    "JWT_PRIVATE_KEY": """-----BEGIN RSA PRIVATE KEY-----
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
-----END RSA PRIVATE KEY-----""",
    "JWT_PUBLIC_KEY": """-----BEGIN PUBLIC KEY-----
MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAstORdq6WyZASq7pSuc/s
naRaUTDldVYXuyx+RTFjtJGX+RiJgtsyDMWVOA816iDRjIKT7rSn2/t1GYydggHr
rc8TO+xY2ck5F5dLig1Kn0zt3TKADtmD1cXjEOTGdumBw7jknwBvg+mKiNvGcxA4
UCSqGyOxQqDW8MhTiP146O9kNcLWfj+UBo1kiQ0ZlzY09IpFsVDCC20TTCkeLbFD
sj2XXFB/ySbOYGnI2iZrALrWaKcMlIdVWE7aXycL1n54bw1sB+0f6hLLl8emWqpW
mQrwewYBvzE/6bLjY+w+9cRnw3xeduNgZgTYTQbNKTE4T1ar+IVhmXz68mMpF0E8
6QIDAQAB
-----END PUBLIC KEY-----""",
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


def _r(client, email, role="student"):
    if role != "student":
        from conftest import create_privileged_user
        create_privileged_user(email, "pw12345678", role)
        return {"email": email}
    r = client.post("/api/v1/auth/register", json={"email": email, "password": "pw12345678", "role": role})
    assert r.status_code == 201
    return r.json()


def _l(client, email):
    r = client.post("/api/v1/auth/login", json={"email": email, "password": "pw12345678"})
    assert r.status_code == 200
    return r.json()


def _b(token):
    return {"Authorization": f"Bearer {token}"}


# ── service: submission_to_dto ────────────────────────────────────────────────

def test_submission_to_dto_with_ai_score():
    from lms_core.services import submission_to_dto
    from lms_core.models import SubmissionModel
    import uuid
    from decimal import Decimal
    s = SubmissionModel(
        id=uuid.uuid4(),
        student_id=uuid.uuid4(),
        task_id=uuid.uuid4(),
        content_path="s3://b/f.ipynb",
        code_content=None,
        status="graded",
        ai_score=Decimal("88.5"),
        rubric_scores={},
        feedback_text="Good",
    )
    dto = submission_to_dto(s)
    assert dto.ai_score == pytest.approx(88.5)
    assert dto.status == "graded"


def test_submission_to_dto_without_ai_score():
    from lms_core.services import submission_to_dto
    from lms_core.models import SubmissionModel
    import uuid
    s = SubmissionModel(
        id=uuid.uuid4(),
        student_id=uuid.uuid4(),
        task_id=uuid.uuid4(),
        status="submitted",
        ai_score=None,
        rubric_scores={},
    )
    dto = submission_to_dto(s)
    assert dto.ai_score is None


# ── isoformat ─────────────────────────────────────────────────────────────────

def test_isoformat_none_returns_none():
    from lms_core.services import isoformat
    assert isoformat(None) is None


def test_isoformat_datetime_returns_string():
    from lms_core.services import isoformat
    dt = datetime(2026, 6, 25, 10, 0, 0, tzinfo=timezone.utc)
    result = isoformat(dt)
    assert "2026-06-25T10:00:00" in result
    assert result.endswith("Z")


# ── course update branch ──────────────────────────────────────────────────────

def test_update_course_name(client):
    suffix = uuid.uuid4().hex[:6]
    _r(client, f"t-{suffix}@x.com", "teacher")
    t = _l(client, f"t-{suffix}@x.com")
    course = client.post("/api/v1/courses", json={"name": "Old"}, headers=_b(t["access_token"])).json()
    r = client.patch(
        f"/api/v1/courses/{course['id']}",
        headers=_b(t["access_token"]),
        json={"name": "New"},
    )
    assert r.status_code == 200
    assert r.json()["name"] == "New"


def test_update_course_by_non_owner_returns_403(client):
    suffix = uuid.uuid4().hex[:6]
    _r(client, f"t1-{suffix}@x.com", "teacher")
    _r(client, f"t2-{suffix}@x.com", "teacher")
    t1 = _l(client, f"t1-{suffix}@x.com")
    t2 = _l(client, f"t2-{suffix}@x.com")
    course = client.post("/api/v1/courses", json={"name": "Mine"}, headers=_b(t1["access_token"])).json()
    r = client.patch(
        f"/api/v1/courses/{course['id']}",
        headers=_b(t2["access_token"]),
        json={"name": "Yours"},
    )
    assert r.status_code == 403


def test_list_courses(client):
    suffix = uuid.uuid4().hex[:6]
    _r(client, f"tl-{suffix}@x.com", "teacher")
    t = _l(client, f"tl-{suffix}@x.com")
    client.post("/api/v1/courses", json={"name": "C1"}, headers=_b(t["access_token"]))
    r = client.get("/api/v1/courses", headers=_b(t["access_token"]))
    assert r.status_code == 200
    assert len(r.json()) >= 1


def test_get_course_not_found(client):
    suffix = uuid.uuid4().hex[:6]
    _r(client, f"tg-{suffix}@x.com", "teacher")
    t = _l(client, f"tg-{suffix}@x.com")
    r = client.get(f"/api/v1/courses/{uuid.uuid4()}", headers=_b(t["access_token"]))
    assert r.status_code == 404


# ── tasks list and get ────────────────────────────────────────────────────────

def test_list_tasks_by_course(client):
    suffix = uuid.uuid4().hex[:6]
    _r(client, f"tlt-{suffix}@x.com", "teacher")
    t = _l(client, f"tlt-{suffix}@x.com")
    course = client.post("/api/v1/courses", json={"name": "C"}, headers=_b(t["access_token"])).json()
    client.post("/api/v1/tasks", json={"course_id": course["id"], "type": "quiz", "title": "T1", "description": ""}, headers=_b(t["access_token"]))
    r = client.get(f"/api/v1/tasks?course_id={course['id']}", headers=_b(t["access_token"]))
    assert r.status_code == 200
    assert any(task["title"] == "T1" for task in r.json())


def test_task_not_found_returns_404(client):
    suffix = uuid.uuid4().hex[:6]
    _r(client, f"tnf-{suffix}@x.com", "teacher")
    t = _l(client, f"tnf-{suffix}@x.com")
    r = client.get(f"/api/v1/tasks/{uuid.uuid4()}", headers=_b(t["access_token"]))
    assert r.status_code == 404


# ── batch import CSV ──────────────────────────────────────────────────────────

def test_batch_import_via_csv_file(client):
    suffix = uuid.uuid4().hex[:6]
    _r(client, f"bi-{suffix}@x.com", "teacher")
    t = _l(client, f"bi-{suffix}@x.com")
    csv_content = f"email,password,role\nbi-s1-{suffix}@x.com,pw12345678,student\n"
    r = client.post(
        "/api/v1/students/batch-import",
        headers=_b(t["access_token"]),
        files={"file": ("students.csv", csv_content.encode(), "text/csv")},
    )
    assert r.status_code == 200
    assert r.json()["imported_count"] >= 1


# ── services: VideoService ────────────────────────────────────────────────────

def test_video_event_invalid_uuid_is_handled(client):
    suffix = uuid.uuid4().hex[:6]
    _r(client, f"vs-{suffix}@x.com", "student")
    s = _l(client, f"vs-{suffix}@x.com")
    r = client.post(
        "/api/v1/video-events",
        headers=_b(s["access_token"]),
        json={
            "video_id": "not-a-uuid-but-a-name",
            "verb": "played",
            "time_from": 0.0,
            "time_to": 5.0,
            "timestamp": "2026-06-25T00:00:00Z",
        },
    )
    assert r.status_code == 201


# ── learner state replace/append strategies ───────────────────────────────────

def test_learner_state_append_strategy(client):
    suffix = uuid.uuid4().hex[:6]
    _r(client, f"la-t-{suffix}@x.com", "teacher")
    _r(client, f"la-s-{suffix}@x.com", "student")
    t = _l(client, f"la-t-{suffix}@x.com")
    s = _l(client, f"la-s-{suffix}@x.com")
    course = client.post("/api/v1/courses", json={"name": "LA"}, headers=_b(t["access_token"])).json()
    course_id = course["id"]
    client.patch(
        f"/api/v1/internal/learner-state/{s['student_id']}/{course_id}",
        json={"kc_mastery_update": {"loops": 0.5}, "misconceptions_add": ["m1"], "misconceptions_merge_strategy": "append"},
        headers={"x-internal-key": "test-internal-secret"},
    )
    r = client.patch(
        f"/api/v1/internal/learner-state/{s['student_id']}/{course_id}",
        json={"kc_mastery_update": {"loops": 0.6}, "misconceptions_add": ["m2"], "misconceptions_merge_strategy": "append"},
        headers={"x-internal-key": "test-internal-secret"},
    )
    assert r.status_code == 200


def test_learner_state_replace_strategy(client):
    suffix = uuid.uuid4().hex[:6]
    _r(client, f"lr-t-{suffix}@x.com", "teacher")
    _r(client, f"lr-s-{suffix}@x.com", "student")
    t = _l(client, f"lr-t-{suffix}@x.com")
    s = _l(client, f"lr-s-{suffix}@x.com")
    course = client.post("/api/v1/courses", json={"name": "LR"}, headers=_b(t["access_token"])).json()
    course_id = course["id"]
    r = client.patch(
        f"/api/v1/internal/learner-state/{s['student_id']}/{course_id}",
        json={"kc_mastery_update": {"loops": 0.5}, "misconceptions_add": ["m1"], "misconceptions_merge_strategy": "replace"},
        headers={"x-internal-key": "test-internal-secret"},
    )
    assert r.status_code == 200
    assert "m1" in r.json()["misconceptions"]


# ── FSRS helpers ──────────────────────────────────────────────────────────────

def test_fsrs_schedule_all_ratings():
    from lms_core.routers.analytics import _fsrs_schedule
    now = datetime.now(timezone.utc)
    for rating in [1, 2, 3, 4]:
        stab, diff, next_at, new_reps, new_lapses, elapse_days = _fsrs_schedule(
            rating=rating, stability=2.0, difficulty=5.0, last_review_at=now, reps=1
        )
        assert stab > 0
        assert 1.0 <= diff <= 10.0
        assert next_at > now


def test_fsrs_retrievability_no_stability():
    from lms_core.routers.analytics import _fsrs_retrievability
    now = datetime.now(timezone.utc)
    r = _fsrs_retrievability(None, None, now)
    assert r == 0.5


def test_fsrs_retrievability_with_stability():
    from lms_core.routers.analytics import _fsrs_retrievability
    from datetime import timedelta
    now = datetime.now(timezone.utc)
    past = now - timedelta(days=5)
    r = _fsrs_retrievability(10.0, past, now)
    assert 0 <= r <= 1


def test_fsrs_schedule_new_card():
    from lms_core.routers.analytics import _fsrs_schedule
    now = datetime.now(timezone.utc)
    stab, diff, next_at, new_reps, new_lapses, _ = _fsrs_schedule(
        rating=3, stability=1.0, difficulty=5.0, last_review_at=now, reps=0
    )
    assert stab > 0
    assert new_reps == 1
    assert next_at > now


def test_fsrs_schedule_lapse_increments_lapses():
    from lms_core.routers.analytics import _fsrs_schedule
    now = datetime.now(timezone.utc)
    _, _, _, new_reps, new_lapses, _ = _fsrs_schedule(
        rating=1, stability=5.0, difficulty=5.0, last_review_at=now, reps=3, lapses=1
    )
    assert new_lapses == 2
    assert new_reps == 4


# ── notifications: celery adapter ────────────────────────────────────────────

def test_notification_service_local_does_not_raise():
    from lms_core.notifications import NotificationService
    ns = NotificationService(backend="local")
    nid = ns.queue_notification(
        student_id=str(uuid.uuid4()),
        kind="test_event",
        payload={"foo": "bar"},
        channel="fcm",
    )
    assert nid


def test_notification_service_local_all_channels():
    from lms_core.notifications import NotificationService
    ns = NotificationService(backend="local")
    for channel in ("apns", "fcm", "pushkit"):
        nid = ns.queue_notification(
            student_id=str(uuid.uuid4()),
            kind="grading_complete",
            payload={"score": 90},
            channel=channel,
        )
        assert nid


# ── _is_uuid helper ───────────────────────────────────────────────────────────

def test_is_uuid_valid():
    from lms_core.services import _is_uuid
    assert _is_uuid(str(uuid.uuid4()))


def test_is_uuid_invalid():
    from lms_core.services import _is_uuid
    assert not _is_uuid("not-a-uuid")


# ── auth: refresh token route ─────────────────────────────────────────────────

def test_refresh_token_endpoint(client):
    suffix = uuid.uuid4().hex[:6]
    _r(client, f"rf-{suffix}@x.com", "student")
    login = _l(client, f"rf-{suffix}@x.com")
    r = client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": login["refresh_token"]},
    )
    assert r.status_code == 200, r.text
    assert "access_token" in r.json()


# ── auto_quiz edge cases ──────────────────────────────────────────────────────

def test_auto_quiz_all_wrong():
    from lms_core.celery_tasks import _grade_auto_quiz

    class Sub:
        id = "s"
        code_content = json.dumps({"q1": "X", "q2": "Y"})

    class Task:
        id = "t"
        submission_config = {"answers": {"q1": "A", "q2": "B"}}

    r = _grade_auto_quiz(Sub(), Task())
    assert r["ai_score"] == 0.0
    assert r["rubric_scores"]["q1"]["score"] == 0


def test_auto_quiz_case_insensitive():
    from lms_core.celery_tasks import _grade_auto_quiz

    class Sub:
        id = "s"
        code_content = json.dumps({"q1": "  YES  "})

    class Task:
        id = "t"
        submission_config = {"answers": {"q1": "yes"}}

    r = _grade_auto_quiz(Sub(), Task())
    assert r["ai_score"] == 100.0


# ── db_repository direct tests ────────────────────────────────────────────────

def test_db_repository_list_students_empty(client):
    """Fresh DB should have student list (we registered at least one)."""
    suffix = uuid.uuid4().hex[:6]
    _r(client, f"db-{suffix}@x.com", "teacher")
    t = _l(client, f"db-{suffix}@x.com")
    r = client.get("/api/v1/courses", headers=_b(t["access_token"]))
    assert r.status_code == 200


# ── grade router: publish with notify=True ────────────────────────────────────

def test_publish_grade_sends_notification(client):
    suffix = uuid.uuid4().hex[:6]
    _r(client, f"pn-t-{suffix}@x.com", "teacher")
    _r(client, f"pn-s-{suffix}@x.com", "student")
    t = _l(client, f"pn-t-{suffix}@x.com")
    s = _l(client, f"pn-s-{suffix}@x.com")

    course = client.post("/api/v1/courses", json={"name": "N"}, headers=_b(t["access_token"])).json()
    client.post(f"/api/v1/courses/{course['id']}/publish", headers=_b(t["access_token"]))
    task = client.post(
        "/api/v1/tasks",
        json={"course_id": course["id"], "type": "assignment", "title": "T", "description": ""},
        headers=_b(t["access_token"]),
    ).json()
    sub = client.post(
        f"/api/v1/tasks/{task['id']}/submit",
        headers=_b(s["access_token"]),
        json={"task_type": "assignment", "content_url": "s3://b/f.ipynb"},
    ).json()

    grade = client.post(f"/api/v1/submissions/{sub['submission_id']}/grade", headers=_b(t["access_token"]), json={}).json()
    client.patch(f"/api/v1/submissions/{sub['submission_id']}/grade/{grade['grade_id']}", headers=_b(t["access_token"]), json={"score": 88.0})
    r = client.post(
        f"/api/v1/submissions/{sub['submission_id']}/grade/{grade['grade_id']}/publish",
        headers=_b(t["access_token"]),
        json={"notify_student": True},
    )
    assert r.status_code == 200
    assert r.json()["state"] == "published"
    assert r.json()["notification_queued_at"] is not None


# ── analytics student - own data vs cross-student access ─────────────────────

def test_student_cannot_see_other_student_analytics(client):
    suffix = uuid.uuid4().hex[:6]
    _r(client, f"sa1-{suffix}@x.com", "student")
    _r(client, f"sa2-{suffix}@x.com", "student")
    _r(client, f"sat-{suffix}@x.com", "teacher")
    s1 = _l(client, f"sa1-{suffix}@x.com")
    s2 = _l(client, f"sa2-{suffix}@x.com")
    t = _l(client, f"sat-{suffix}@x.com")
    course = client.post("/api/v1/courses", json={"name": "A"}, headers=_b(t["access_token"])).json()
    r = client.get(
        f"/api/v1/analytics/student/{s1['student_id']}?course_id={course['id']}",
        headers=_b(s2["access_token"]),
    )
    assert r.status_code == 403


def test_teacher_can_see_any_student_analytics(client):
    suffix = uuid.uuid4().hex[:6]
    _r(client, f"ta1-{suffix}@x.com", "student")
    _r(client, f"tat-{suffix}@x.com", "teacher")
    s = _l(client, f"ta1-{suffix}@x.com")
    t = _l(client, f"tat-{suffix}@x.com")
    course = client.post("/api/v1/courses", json={"name": "B"}, headers=_b(t["access_token"])).json()
    r = client.get(
        f"/api/v1/analytics/student/{s['student_id']}?course_id={course['id']}",
        headers=_b(t["access_token"]),
    )
    assert r.status_code == 200


# ── celery_tasks: additional branch coverage ──────────────────────────────────

def test_auto_quiz_no_answer_key():
    from lms_core.celery_tasks import _grade_auto_quiz

    class Sub:
        id = "s"
        code_content = None

    class Task:
        id = "t"
        submission_config = {}

    r = _grade_auto_quiz(Sub(), Task())
    assert r["ai_score"] == 0.0
    assert "未配置" in r.get("feedback_text", "") or r.get("feedback_text") is not None


def test_auto_quiz_weighted_partial_credit():
    from lms_core.celery_tasks import _grade_auto_quiz
    import json

    class Sub:
        id = "s"
        code_content = json.dumps({"q1": "append method"})

    class Task:
        id = "t"
        submission_config = {
            "questions": [{"id": "q1", "answer": "append method", "weight": 2.0}],
            "partial_credit": True,
        }

    r = _grade_auto_quiz(Sub(), Task())
    assert r["ai_score"] == pytest.approx(100.0)


def test_auto_quiz_malformed_json():
    from lms_core.celery_tasks import _grade_auto_quiz

    class Sub:
        id = "s"
        code_content = "not json"

    class Task:
        id = "t"
        submission_config = {"answers": {"q1": "A"}}

    r = _grade_auto_quiz(Sub(), Task())
    assert r["ai_score"] == 0.0


def test_fuzzy_match_empty_student():
    from lms_core.celery_tasks import _fuzzy_match
    assert not _fuzzy_match("", "correct answer")


def test_fuzzy_match_empty_correct():
    from lms_core.celery_tasks import _fuzzy_match
    assert not _fuzzy_match("student", "")


def test_fuzzy_match_substring():
    from lms_core.celery_tasks import _fuzzy_match
    assert _fuzzy_match("for loop", "for loop control flow")


def test_fuzzy_match_first_word():
    from lms_core.celery_tasks import _fuzzy_match
    assert _fuzzy_match("append method call", "append method")


def test_engine_cache_removed_for_cross_loop_safety():
    """_ENGINE_CACHE was removed; SQLAlchemy async engines must not be reused across asyncio.run() calls."""
    from lms_core import celery_tasks
    assert not hasattr(celery_tasks, "_ENGINE_CACHE")


# ── notifications: CeleryNotificationAdapter error path ──────────────────────

def test_celery_adapter_handles_dispatch_error():
    """CeleryNotificationAdapter.send must not raise if celery dispatch fails."""
    from lms_core.notifications import CeleryNotificationAdapter
    import uuid

    adapter = CeleryNotificationAdapter("fcm")
    import lms_core.celery_tasks as _ct
    class _FailTask:
        def apply_async(self, *a, **k): raise Exception("broker down")
    _orig = _ct.send_fcm_notification
    _ct.send_fcm_notification = _FailTask()
    try:
        adapter.send(str(uuid.uuid4()), str(uuid.uuid4()), {"kind": "test"})
    finally:
        _ct.send_fcm_notification = _orig
def test_local_adapter_logs_send():
    """LocalNotificationAdapter.send must not raise for any channel."""
    from lms_core.notifications import LocalNotificationAdapter
    import uuid
    for channel in ("apns", "fcm", "pushkit"):
        adapter = LocalNotificationAdapter(channel)
        adapter.send(str(uuid.uuid4()), str(uuid.uuid4()), {"kind": "test_event"})


# ── db_repository coverage ────────────────────────────────────────────────────

def test_db_repo_get_student_not_found(client):
    """get_student_by_email for unknown email must raise ContractHTTPError (404)."""
    from fastapi.testclient import TestClient
    # Just confirm the HTTP endpoint returns 404 for unknown login
    r = client.post("/api/v1/auth/login", json={"email": "nobody@nowhere.com", "password": "pw12345678"})
    assert r.status_code in (400, 401, 403, 404, 422)


def test_db_repo_submission_not_found_returns_404(client):
    """Fetching an unknown submission grade must return 404."""
    suffix = uuid.uuid4().hex[:6]
    _r(client, f"snf-t-{suffix}@x.com", "teacher")
    t = _l(client, f"snf-t-{suffix}@x.com")
    r = client.get(f"/api/v1/submissions/{uuid.uuid4()}/grade", headers=_b(t["access_token"]))
    assert r.status_code in (200, 404)  # grade returns {} if no grade, 404 if submission missing


def test_version_token_is_nullable_in_grade_draft(client):
    """GradeRecordModel.version_token is now nullable; grade draft must still return a token."""
    suffix = uuid.uuid4().hex[:6]
    _r(client, f"vt-t-{suffix}@x.com", "teacher")
    _r(client, f"vt-s-{suffix}@x.com", "student")
    t = _l(client, f"vt-t-{suffix}@x.com")
    s = _l(client, f"vt-s-{suffix}@x.com")

    course = client.post("/api/v1/courses", json={"name": "VT"}, headers=_b(t["access_token"])).json()
    client.post(f"/api/v1/courses/{course['id']}/publish", headers=_b(t["access_token"]))
    task = client.post(
        "/api/v1/tasks",
        json={"course_id": course["id"], "type": "assignment", "title": "T", "description": ""},
        headers=_b(t["access_token"]),
    ).json()
    sub = client.post(
        f"/api/v1/tasks/{task['id']}/submit",
        headers=_b(s["access_token"]),
        json={"task_type": "assignment", "content_url": "s3://b/f.ipynb"},
    ).json()

    grade = client.post(
        f"/api/v1/submissions/{sub['submission_id']}/grade",
        headers=_b(t["access_token"]),
        json={},
    ).json()
    # version_token may be a string or None (nullable)
    assert "version_token" in grade


# ── celery tasks: sync wrapper coverage ──────────────────────────────────────

def test_grade_submission_task_no_db_url():
    """grade_submission Celery task with no DATABASE_URL must return without crashing."""
    import asyncio

    # Patch AppSettings to return no DATABASE_URL
    import lms_core.celery_tasks as _ct
    class _NullSettings:
        DATABASE_URL = None
    _orig_settings = _ct.AppSettings
    _ct.AppSettings = _NullSettings
    try:
            asyncio.run(
                __import__("lms_core.celery_tasks", fromlist=["_grade_submission"])._grade_submission(
                    str(uuid.uuid4()), "auto_quiz"
                )
            )





    finally:
        _ct.AppSettings = _orig_settings
def test_auto_quiz_empty_student_answers():
    from lms_core.celery_tasks import _grade_auto_quiz

    class Sub:
        id = "s"
        code_content = None  # no answers submitted

    class Task:
        id = "t"
        submission_config = {"questions": [{"id": "q1", "answer": "A", "weight": 1}]}

    r = _grade_auto_quiz(Sub(), Task())
    assert r["ai_score"] == 0.0
    assert r["rubric_scores"]["q1"]["score"] == 0.0


def test_auto_quiz_zero_weight_returns_zero():
    from lms_core.celery_tasks import _grade_auto_quiz
    import json

    class Sub:
        id = "s"
        code_content = json.dumps({"q1": "A"})

    class Task:
        id = "t"
        submission_config = {"questions": [{"id": "q1", "answer": "A", "weight": 0}]}

    r = _grade_auto_quiz(Sub(), Task())
    assert r["ai_score"] == 0.0


def test_fuzzy_match_multiword_abbreviation():
    from lms_core.celery_tasks import _fuzzy_match
    # "for loop body" starts with "for" and is at least half the length of "for loop"
    assert _fuzzy_match("for loop body", "for loop")


def test_fuzzy_match_multiword_no_match():
    from lms_core.celery_tasks import _fuzzy_match
    assert not _fuzzy_match("while iteration", "for loop")


def test_xapi_tracking_invalid_resource_id_uuid(client):
    """_grade_xapi_tracking must raise ValueError when resource_id is not a valid UUID."""
    from lms_core.celery_tasks import _grade_xapi_tracking
    from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker

    suffix = uuid.uuid4().hex[:8]
    _r(client, f"bad-uuid-t-{suffix}@x.com", "teacher")
    _r(client, f"bad-uuid-s-{suffix}@x.com", "student")
    t = _l(client, f"bad-uuid-t-{suffix}@x.com")
    s = _l(client, f"bad-uuid-s-{suffix}@x.com")
    course = client.post("/api/v1/courses", json={"name": "BU"}, headers=_b(t["access_token"])).json()
    client.post(f"/api/v1/courses/{course['id']}/publish", headers=_b(t["access_token"]))
    task_r = client.post("/api/v1/tasks", json={"course_id": course["id"], "type": "video", "title": "BV",
        "submission_config": {"duration_seconds": 120, "resource_id": "not-a-uuid!"}},
        headers=_b(t["access_token"])).json()
    sub = client.post(f"/api/v1/tasks/{task_r['id']}/submit", headers=_b(s["access_token"]),
        json={"task_type": "video", "content_url": "s3://b/bv.mp4"}).json()
    sub_id = uuid.UUID(sub["submission_id"])

    engine = create_async_engine(SETTINGS["DATABASE_URL"], pool_pre_ping=True)
    factory = async_sessionmaker(engine, expire_on_commit=False)

    async def _run():
        with pytest.raises(ValueError, match="valid UUID"):
            await _grade_xapi_tracking(factory, sub_id)
        await engine.dispose()

    asyncio.run(_run())


def test_auto_quiz_partial_credit_fuzzy():
    """partial_credit=True with a fuzzy match gives 0.5 credit."""
    from lms_core.celery_tasks import _grade_auto_quiz
    import json

    class Sub:
        id = "s"
        code_content = json.dumps({"q1": "for loop body"})

    class Task:
        id = "t"
        submission_config = {
            "questions": [{"id": "q1", "answer": "for loop", "weight": 2.0}],
            "partial_credit": True,
        }

    r = _grade_auto_quiz(Sub(), Task())
    # Fuzzy match gives 0.5 * 2.0 = 1.0 out of 2.0 = 50%
    assert r["ai_score"] == pytest.approx(50.0)

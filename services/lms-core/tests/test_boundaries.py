"""Tests for auth boundaries, error branches, quiz grading, and grade lifecycle."""
from __future__ import annotations

import json
import uuid
import pytest
from fastapi.testclient import TestClient

from app import create_app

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
    "RalphStatementsEndpoint": "http://ralph-lrs:8100/xAPI/statements",
    "DATABASE_URL": "postgresql+asyncpg://edu_app:EduApp%232026@localhost:15432/edu_platform_test",
    "REDIS_URL": "",
    "INTERNAL_API_KEY": "test-internal-secret",
}


@pytest.fixture(scope="module")
def client():
    app = create_app(settings_override=SETTINGS)
    with TestClient(app) as c:
        yield c


def _register(client, email, role):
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


# ── Auth boundary tests ────────────────────────────────────────────────────────

def test_unauthenticated_request_returns_401(client):
    r = client.get("/api/v1/courses")
    assert r.status_code == 401


def test_invalid_token_returns_401(client):
    r = client.get("/api/v1/courses", headers={"Authorization": "Bearer garbage"})
    assert r.status_code == 401


def test_student_cannot_create_course_returns_403(client):
    _register(client, "403-student@test.com", "student")
    token = _login(client, "403-student@test.com")["access_token"]
    r = client.post("/api/v1/courses", json={"name": "X"}, headers=_bearer(token))
    assert r.status_code == 403


def test_student_cannot_create_task_returns_403(client):
    _register(client, "403-task-student@test.com", "student")
    token = _login(client, "403-task-student@test.com")["access_token"]
    r = client.post(
        "/api/v1/tasks",
        json={"course_id": "00000000-0000-0000-0000-000000000000", "type": "quiz", "title": "X", "description": ""},
        headers=_bearer(token),
    )
    assert r.status_code == 403


def test_duplicate_email_registration_returns_409(client):
    unique = uuid.uuid4().hex[:8]
    email = f"dup-{unique}@test.com"
    _register(client, email, "student")
    r = client.post("/api/v1/auth/register", json={"email": email, "password": "pw12345678", "role": "student"})
    assert r.status_code == 409


def test_wrong_password_returns_401(client):
    _register(client, "wrongpw@test.com", "student")
    r = client.post("/api/v1/auth/login", json={"email": "wrongpw@test.com", "password": "WRONG"})
    assert r.status_code == 401


# ── Course / task creation tests ───────────────────────────────────────────────

def test_teacher_can_create_and_get_task(client):
    _register(client, "task-t@test.com", "teacher")
    tok = _login(client, "task-t@test.com")["access_token"]
    course = client.post("/api/v1/courses", json={"name": "C1"}, headers=_bearer(tok)).json()
    r = client.post(
        "/api/v1/tasks",
        json={"course_id": course["id"], "type": "quiz", "title": "Q1", "description": ""},
        headers=_bearer(tok),
    )
    assert r.status_code == 201
    task_id = r.json()["id"]
    get_r = client.get(f"/api/v1/tasks/{task_id}", headers=_bearer(tok))
    assert get_r.status_code == 200
    assert get_r.json()["title"] == "Q1"


# ── max_attempts boundary ──────────────────────────────────────────────────────

def test_submit_beyond_max_attempts_returns_409(client):
    _register(client, "max-t@test.com", "teacher")
    _register(client, "max-s@test.com", "student")
    t_tok = _login(client, "max-t@test.com")["access_token"]
    s_login = _login(client, "max-s@test.com")
    s_tok = s_login["access_token"]
    s_id = s_login["student_id"]

    course = client.post("/api/v1/courses", json={"name": "MaxAttempts"}, headers=_bearer(t_tok)).json()
    client.post(f"/api/v1/courses/{course['id']}/publish", headers=_bearer(t_tok))
    task = client.post(
        "/api/v1/tasks",
        json={"course_id": course["id"], "type": "assignment", "title": "T", "description": "", "submission_config": {"max_attempts": 1}},
        headers=_bearer(t_tok),
    ).json()

    payload = {"task_type": "assignment", "content_url": "s3://bucket/a.ipynb"}
    r1 = client.post(f"/api/v1/tasks/{task['id']}/submit", headers=_bearer(s_tok), json=payload)
    assert r1.status_code == 202

    r2 = client.post(f"/api/v1/tasks/{task['id']}/submit", headers=_bearer(s_tok), json=payload)
    assert r2.status_code == 409


# ── Quiz auto-grading flow ─────────────────────────────────────────────────────

def test_quiz_auto_grading_computes_score(client):
    """Submit a quiz task with inline answers and verify ai_score is computed."""
    from lms_core.celery_tasks import _grade_auto_quiz

    class FakeSubmission:
        id = "test-submission"
        code_content = json.dumps({"q1": "A", "q2": "B", "q3": "wrong"})

    class FakeTask:
        id = "test-task"
        submission_config = {"answers": {"q1": "A", "q2": "B", "q3": "C"}}

    result = _grade_auto_quiz(FakeSubmission(), FakeTask())
    assert result["ai_score"] == pytest.approx(66.67, abs=0.1)
    assert result["rubric_scores"]["q1"]["score"] == 1
    assert result["rubric_scores"]["q3"]["score"] == 0


def test_quiz_auto_grading_all_correct(client):
    from lms_core.celery_tasks import _grade_auto_quiz

    class Sub:
        id = "s"
        code_content = json.dumps({"q1": "yes"})

    class Task:
        id = "t"
        submission_config = {"answers": {"q1": "yes"}}

    result = _grade_auto_quiz(Sub(), Task())
    assert result["ai_score"] == 100.0


def test_quiz_auto_grading_no_answers_returns_zero(client):
    from lms_core.celery_tasks import _grade_auto_quiz

    class Sub:
        id = "s"
        code_content = "{}"

    class Task:
        id = "t"
        submission_config = {}

    result = _grade_auto_quiz(Sub(), Task())
    assert result["ai_score"] == 0.0


def test_quiz_auto_grading_malformed_json(client):
    from lms_core.celery_tasks import _grade_auto_quiz

    class Sub:
        id = "s"
        code_content = "NOT JSON"

    class Task:
        id = "t"
        submission_config = {"answers": {"q1": "A"}}

    result = _grade_auto_quiz(Sub(), Task())
    assert result["ai_score"] == 0.0


# ── Submit quiz via API and verify grading engine selected ─────────────────────

def test_quiz_submission_selects_auto_quiz_engine(client):
    _register(client, "quiz-t@test.com", "teacher")
    _register(client, "quiz-s@test.com", "student")
    t_tok = _login(client, "quiz-t@test.com")["access_token"]
    s_login = _login(client, "quiz-s@test.com")
    s_tok = s_login["access_token"]
    s_id = s_login["student_id"]

    course = client.post("/api/v1/courses", json={"name": "Quiz Course"}, headers=_bearer(t_tok)).json()
    client.post(f"/api/v1/courses/{course['id']}/publish", headers=_bearer(t_tok))
    task = client.post(
        "/api/v1/tasks",
        json={"course_id": course["id"], "type": "quiz", "title": "Q", "description": "", "submission_config": {"answers": {"q1": "A"}}},
        headers=_bearer(t_tok),
    ).json()

    r = client.post(
        f"/api/v1/tasks/{task['id']}/submit",
        headers=_bearer(s_tok),
        json={"task_type": "quiz", "content_url": "s3://bucket/quiz.json"},
    )
    assert r.status_code == 202
    assert r.json()["grading_engine"] == "auto_quiz"


# ── Grade lifecycle tests ──────────────────────────────────────────────────────

def _setup_submission(client):
    """Helper: create teacher, student, course, task, submission. Returns (t_tok, submission_id)."""
    suffix = uuid.uuid4().hex[:8]
    _register(client, f"gl-t-{suffix}@test.com", "teacher")
    _register(client, f"gl-s-{suffix}@test.com", "student")
    t_tok = _login(client, f"gl-t-{suffix}@test.com")["access_token"]
    s_login = _login(client, f"gl-s-{suffix}@test.com")
    s_tok = s_login["access_token"]
    s_id = s_login["student_id"]

    course_r = client.post("/api/v1/courses", json={"name": "GL"}, headers=_bearer(t_tok))
    assert course_r.status_code == 201, course_r.text
    course = course_r.json()
    # Must publish before students can submit
    client.post(f"/api/v1/courses/{course['id']}/publish", headers=_bearer(t_tok))
    task = client.post(
        "/api/v1/tasks",
        json={"course_id": course["id"], "type": "assignment", "title": "T", "description": ""},
        headers=_bearer(t_tok),
    ).json()
    sub = client.post(
        f"/api/v1/tasks/{task['id']}/submit",
        headers=_bearer(s_tok),
        json={"task_type": "assignment", "content_url": "s3://b/f.ipynb"},
    ).json()
    return t_tok, sub["submission_id"]


def test_create_grade_draft_returns_201(client):
    t_tok, sub_id = _setup_submission(client)
    r = client.post(
        f"/api/v1/submissions/{sub_id}/grade",
        headers=_bearer(t_tok),
        json={},
    )
    assert r.status_code == 201
    assert r.json()["state"] == "draft"


def test_get_grade_returns_existing_record(client):
    t_tok, sub_id = _setup_submission(client)
    client.post(f"/api/v1/submissions/{sub_id}/grade", headers=_bearer(t_tok), json={})
    r = client.get(f"/api/v1/submissions/{sub_id}/grade", headers=_bearer(t_tok))
    assert r.status_code == 200
    assert r.json()["state"] == "draft"


def test_create_grade_draft_is_idempotent(client):
    t_tok, sub_id = _setup_submission(client)
    r1 = client.post(f"/api/v1/submissions/{sub_id}/grade", headers=_bearer(t_tok), json={})
    r2 = client.post(f"/api/v1/submissions/{sub_id}/grade", headers=_bearer(t_tok), json={})
    assert r1.json()["grade_id"] == r2.json()["grade_id"]


def test_update_grade_draft(client):
    t_tok, sub_id = _setup_submission(client)
    grade = client.post(f"/api/v1/submissions/{sub_id}/grade", headers=_bearer(t_tok), json={}).json()
    grade_id = grade["grade_id"]
    r = client.patch(
        f"/api/v1/submissions/{sub_id}/grade/{grade_id}",
        headers=_bearer(t_tok),
        json={"score": 85.0, "feedback_md": "Good work"},
    )
    assert r.status_code == 200
    assert r.json()["state"] == "draft"


def test_publish_grade_without_score_returns_400(client):
    t_tok, sub_id = _setup_submission(client)
    grade = client.post(f"/api/v1/submissions/{sub_id}/grade", headers=_bearer(t_tok), json={}).json()
    grade_id = grade["grade_id"]
    r = client.post(f"/api/v1/submissions/{sub_id}/grade/{grade_id}/publish", headers=_bearer(t_tok), json={"notify_student": False})
    assert r.status_code == 400


def test_publish_grade_with_score_succeeds(client):
    t_tok, sub_id = _setup_submission(client)
    grade = client.post(f"/api/v1/submissions/{sub_id}/grade", headers=_bearer(t_tok), json={}).json()
    grade_id = grade["grade_id"]
    client.patch(f"/api/v1/submissions/{sub_id}/grade/{grade_id}", headers=_bearer(t_tok), json={"score": 90.0})
    r = client.post(f"/api/v1/submissions/{sub_id}/grade/{grade_id}/publish", headers=_bearer(t_tok), json={"notify_student": False})
    assert r.status_code == 200
    assert r.json()["state"] == "published"


def test_undo_publish_reverts_to_draft(client):
    t_tok, sub_id = _setup_submission(client)
    grade = client.post(f"/api/v1/submissions/{sub_id}/grade", headers=_bearer(t_tok), json={}).json()
    grade_id = grade["grade_id"]
    client.patch(f"/api/v1/submissions/{sub_id}/grade/{grade_id}", headers=_bearer(t_tok), json={"score": 75.0})
    client.post(f"/api/v1/submissions/{sub_id}/grade/{grade_id}/publish", headers=_bearer(t_tok), json={"notify_student": False})
    r = client.post(f"/api/v1/submissions/{sub_id}/grade/{grade_id}/undo-publish", headers=_bearer(t_tok))
    assert r.status_code == 200
    assert r.json()["state"] == "draft"


def test_undo_publish_on_draft_returns_422(client):
    t_tok, sub_id = _setup_submission(client)
    grade = client.post(f"/api/v1/submissions/{sub_id}/grade", headers=_bearer(t_tok), json={}).json()
    grade_id = grade["grade_id"]
    r = client.post(f"/api/v1/submissions/{sub_id}/grade/{grade_id}/undo-publish", headers=_bearer(t_tok))
    assert r.status_code == 422


# ── Health check Redis tests ───────────────────────────────────────────────────

def test_ready_with_no_redis_returns_503(client):
    """No REDIS_URL configured → redis=error → returns 503."""
    r = client.get("/ready")
    assert r.status_code == 503
    assert r.json()["checks"]["redis"] == "error"


# ── Student analytics ──────────────────────────────────────────────────────────

def test_student_analytics_returns_own_data(client):
    _register(client, "ana-t@test.com", "teacher")
    _register(client, "ana-s@test.com", "student")
    t_tok = _login(client, "ana-t@test.com")["access_token"]
    s_login = _login(client, "ana-s@test.com")
    s_tok = s_login["access_token"]
    s_id = s_login["student_id"]
    course_r = client.post("/api/v1/courses", json={"name": "Ana"}, headers=_bearer(t_tok))
    assert course_r.status_code == 201, course_r.text
    course = course_r.json()
    r = client.get(f"/api/v1/analytics/student/{s_id}?course_id={course['id']}", headers=_bearer(s_tok))
    assert r.status_code == 200
    assert r.json()["student_id"] == s_id


def test_class_analytics_requires_teacher_role(client):
    _register(client, "ca-s@test.com", "student")
    s_tok = _login(client, "ca-s@test.com")["access_token"]
    r = client.get("/api/v1/analytics/class/00000000-0000-0000-0000-000000000000", headers=_bearer(s_tok))
    assert r.status_code == 403


# ── Review submission ──────────────────────────────────────────────────────────

def test_review_submission_updates_feedback(client):
    _register(client, "rev-t@test.com", "teacher")
    _register(client, "rev-s@test.com", "student")
    t_tok = _login(client, "rev-t@test.com")["access_token"]
    s_login = _login(client, "rev-s@test.com")
    s_tok = s_login["access_token"]
    s_id = s_login["student_id"]

    course = client.post("/api/v1/courses", json={"name": "Rev"}, headers=_bearer(t_tok)).json()
    client.post(f"/api/v1/courses/{course['id']}/publish", headers=_bearer(t_tok))
    task = client.post(
        "/api/v1/tasks",
        json={"course_id": course["id"], "type": "assignment", "title": "T", "description": ""},
        headers=_bearer(t_tok),
    ).json()
    sub = client.post(
        f"/api/v1/tasks/{task['id']}/submit",
        headers=_bearer(s_tok),
        json={"task_type": "assignment", "content_url": "s3://b/a.ipynb"},
    ).json()

    r = client.patch(
        f"/api/v1/submissions/{sub['submission_id']}/review",
        headers=_bearer(t_tok),
        json={"feedback_text": "Good job", "ai_score": 88.0, "student_viewed": False, "student_acted": False},
    )
    assert r.status_code == 200
    assert r.json()["status"] == "returned"

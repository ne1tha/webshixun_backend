from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone
import sys
from pathlib import Path

import jwt
import pytest
from fastapi.testclient import TestClient

sys.path.append(str(Path(__file__).parent))

from app import create_app
from lms_core.dependencies import get_db_session
from test_app import PRIVATE_KEY, PUBLIC_KEY, auth_headers


@pytest.fixture(scope="module", autouse=True)
def clean_db_between_modules():
    """Shadow the integration DB truncation fixture for these dependency-overridden tests."""
    yield


class FakeStudent:
    def __init__(self, *, student_id: uuid.UUID, email: str, role: str = "student"):
        self.id = student_id
        self.email = email
        self.password_hash = "unused"
        self.role = role
        self.profile_json: dict[str, object] = {}
        self.created_at = datetime.now(timezone.utc)
        self.name = None
        self.email_verified = False
        self.totp_enabled = False
        self.account_status = "active"
        self.trust_level = 1
        self.deleted_at = None


class FakeDb:
    def __init__(self, student: FakeStudent):
        self.student = student

    async def get(self, model, row_id):  # noqa: ANN001
        return self.student if row_id == self.student.id else None

    async def flush(self) -> None:
        return None


def _access_token(*, student_id: str, role: str, email: str) -> str:
    now = datetime.now(timezone.utc)
    return jwt.encode(
        {
            "sub": student_id,
            "role": role,
            "email": email,
            "iat": int(now.timestamp()),
            "exp": int((now + timedelta(minutes=30)).timestamp()),
            "iss": "edu-platform-test",
            "aud": "edu-platform-clients",
        },
        PRIVATE_KEY,
        algorithm="RS256",
    )


@pytest.fixture(scope="module")
def client():
    fake_student = FakeStudent(
        student_id=uuid.UUID("00000000-0000-0000-0000-000000000111"),
        email="facade-student@example.com",
    )
    app = create_app(
        settings_override={
            "JWT_PRIVATE_KEY": PRIVATE_KEY,
            "JWT_PUBLIC_KEY": PUBLIC_KEY,
            "JWT_ISSUER": "edu-platform-test",
            "JWT_AUDIENCE": "edu-platform-clients",
            "DATABASE_URL": None,
            "ENABLE_DEBUG_ENDPOINTS": True,
            "INTERNAL_API_KEY": "test-internal-secret",
            "EXECUTION_RUNNER_URL": "http://execution-runner.test",
        }
    )

    async def fake_get_db_session():
        yield FakeDb(fake_student)

    app.dependency_overrides[get_db_session] = fake_get_db_session
    app.state.fake_student = fake_student

    with TestClient(app) as c:
        yield c


def test_onboarding_profile_alias_persists_token_scoped_payload(client: TestClient) -> None:
    fake_student = client.app.state.fake_student
    token = _access_token(
        student_id=str(fake_student.id),
        role="student",
        email=fake_student.email,
    )

    response = client.patch(
        "/api/v1/students/me/profile",
        headers=auth_headers(token),
        json={
            "prior_knowledge_level": "beginner",
            "learning_goals": ["python", "math"],
            "daily_minutes": 25,
            "help_seeking_style": "examples",
            "free_text_note": "local test",
        },
    )

    assert response.status_code == 200
    data = response.json()
    assert data["student_id"] == str(fake_student.id)
    assert data["profile"]["prior_knowledge_level"] == "beginner"
    assert data["profile"]["learning_goals"] == ["python", "math"]
    assert data["profile"]["daily_minutes"] == 25
    assert data["updated_at"]
    assert fake_student.profile_json["onboarding"]["help_seeking_style"] == "examples"


def test_passkey_login_facade_is_explicitly_unavailable_not_404(client: TestClient) -> None:
    response = client.post("/api/v1/auth/passkey/login-options", json={})

    assert response.status_code == 503
    data = response.json()
    assert data["error_code"] == "SERVICE_UNAVAILABLE"
    assert data["details"]["capability"] == "passkey_login"
    assert data["details"]["safe_fallback"] == "password_login"


def test_judge_execute_facade_forwards_to_execution_runner(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fake_student = client.app.state.fake_student
    token = _access_token(
        student_id=str(fake_student.id),
        role="student",
        email=fake_student.email,
    )
    observed: dict[str, object] = {}

    class FakeRunnerResponse:
        status_code = 200

        def json(self) -> dict[str, object]:
            return {
                "stdout": "ok\n",
                "stderr": None,
                "compile_output": None,
                "status": {"id": 3, "description": "Accepted"},
                "time": "0.01",
                "memory": 1024,
            }

    class FakeAsyncClient:
        def __init__(self, *, timeout: float):
            observed["timeout"] = timeout

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb):
            return False

        async def post(self, url: str, json: dict[str, object]):
            observed["url"] = url
            observed["json"] = json
            return FakeRunnerResponse()

    import lms_core.routers.exam as exam_router_module

    monkeypatch.setattr(exam_router_module.httpx, "AsyncClient", FakeAsyncClient)

    response = client.post(
        "/api/v1/judge/execute",
        headers=auth_headers(token),
        json={"source_code": "print('ok')", "language": "python", "stdin": ""},
    )

    assert response.status_code == 200
    assert observed["url"] == "http://execution-runner.test/submissions?wait=true"
    assert observed["json"] == {
        "source_code": "print('ok')",
        "language_id": 71,
        "stdin": "",
    }
    assert response.json()["stdout"] == "ok\n"


def test_exam_grading_facade_is_explicitly_unavailable_not_404(client: TestClient) -> None:
    fake_student = client.app.state.fake_student
    token = _access_token(
        student_id=str(fake_student.id),
        role="teacher",
        email=fake_student.email,
    )

    response = client.get(
        "/api/v1/exam/00000000-0000-0000-0000-000000000001/grading/overview",
        headers=auth_headers(token),
    )

    assert response.status_code == 503
    data = response.json()
    assert data["error_code"] == "SERVICE_UNAVAILABLE"
    assert data["details"]["capability"] == "exam_grading_dashboard"


def test_admin_user_detail_alias(client: TestClient) -> None:
    fake_student = client.app.state.fake_student
    token = _access_token(
        student_id="00000000-0000-0000-0000-000000000222",
        role="admin",
        email="facade-admin@example.com",
    )

    response = client.get(
        f"/api/v1/admin/users/{fake_student.id}",
        headers=auth_headers(token),
    )

    assert response.status_code == 200
    data = response.json()
    assert data["id"] == str(fake_student.id)
    assert data["email"] == fake_student.email
    assert data["role"] == "student"

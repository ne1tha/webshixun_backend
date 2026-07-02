from __future__ import annotations

from pathlib import Path

import jwt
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


@pytest.fixture(scope="module")
def client():
    app = create_app(
        settings_override={
            "JWT_PRIVATE_KEY": PRIVATE_KEY,
            "JWT_PUBLIC_KEY": PUBLIC_KEY,
            "JWT_ISSUER": "edu-platform-test",
            "JWT_AUDIENCE": "edu-platform-clients",
            "RalphStatementsEndpoint": "http://ralph-lrs:8100/xAPI/statements",
            "DATABASE_URL": "postgresql+asyncpg://edu_app:EduApp%232026@localhost:15432/edu_platform_test",
            "ENABLE_DEBUG_ENDPOINTS": True,
            "INTERNAL_API_KEY": "test-internal-secret",
        }
    )
    with TestClient(app) as c:
        yield c


def register_user(
    client: TestClient,
    *,
    email: str,
    password: str,
    role: str,
) -> dict[str, str]:
    if role != "student":
        from conftest import create_privileged_user
        student_id = create_privileged_user(email, password, role)
        return {"email": email, "role": role, "student_id": student_id}
    response = client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": password, "role": role},
    )
    assert response.status_code == 201
    return response.json()


def login_user(client: TestClient, *, email: str, password: str) -> dict[str, str]:
    response = client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": password},
    )
    assert response.status_code == 200
    return response.json()


def auth_headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def test_health_endpoints_return_liveness_payload(client: TestClient) -> None:
    for path in ("/health", "/healthz"):
        response = client.get(path)

        assert response.status_code == 200
        assert response.json() == {
            "status": "ok",
            "service": "lms-core",
            "environment": "development",
        }


def test_ready_endpoints_return_readiness_payload(client: TestClient) -> None:
    for path in ("/ready", "/readyz"):
        response = client.get(path)

        # No REDIS_URL in test config → redis=error → 503 is correct behaviour
        data = response.json()
        assert data["service"] == "lms-core"
        assert data["environment"] == "development"
        assert "checks" in data
        assert data["checks"]["database"] == "ok"


def test_metrics_endpoint_is_exposed(client: TestClient) -> None:
    response = client.get("/metrics")

    assert response.status_code == 200
    assert "http_requests_total" in response.text


def test_register_and_login_issue_valid_rs256_jwt(client: TestClient) -> None:
    register_payload = register_user(
        client,
        email="teacher@example.com",
        password="s3cretpass",
        role="teacher",
    )

    assert register_payload["role"] == "teacher"
    assert register_payload["student_id"]

    login_payload = login_user(
        client,
        email="teacher@example.com",
        password="s3cretpass",
    )

    decoded = jwt.decode(
        login_payload["access_token"],
        PUBLIC_KEY,
        algorithms=["RS256"],
        audience="edu-platform-clients",
        issuer="edu-platform-test",
    )

    assert decoded["role"] == "teacher"
    assert decoded["sub"] == login_payload["student_id"]
    assert login_payload["refresh_token"]


def test_course_lifecycle_create_get_publish(client: TestClient) -> None:
    register_user(
        client,
        email="course-teacher@example.com",
        password="s3cretpass",
        role="teacher",
    )
    login_payload = login_user(
        client,
        email="course-teacher@example.com",
        password="s3cretpass",
    )

    create_response = client.post(
        "/api/v1/courses",
        headers=auth_headers(login_payload["access_token"]),
        json={"name": "Python 101"},
    )
    assert create_response.status_code == 201
    course = create_response.json()
    assert course["status"] == "draft"

    get_response = client.get(
        f"/api/v1/courses/{course['id']}",
        headers=auth_headers(login_payload["access_token"]),
    )
    assert get_response.status_code == 200
    assert get_response.json()["name"] == "Python 101"

    publish_response = client.post(
        f"/api/v1/courses/{course['id']}/publish",
        headers=auth_headers(login_payload["access_token"]),
    )
    assert publish_response.status_code == 200
    assert publish_response.json()["status"] == "published"


def test_task_submission_routes_assignment_handler_and_lists_submissions(
    client: TestClient,
) -> None:
    register_user(
        client,
        email="task-teacher@example.com",
        password="s3cretpass",
        role="teacher",
    )
    register_user(
        client,
        email="student@example.com",
        password="s3cretpass",
        role="student",
    )
    teacher_login = login_user(
        client,
        email="task-teacher@example.com",
        password="s3cretpass",
    )
    student_login = login_user(
        client,
        email="student@example.com",
        password="s3cretpass",
    )

    course = client.post(
        "/api/v1/courses",
        headers=auth_headers(teacher_login["access_token"]),
        json={"name": "Assignments"},
    ).json()

    client.post(
        f"/api/v1/courses/{course['id']}/publish",
        headers=auth_headers(teacher_login["access_token"]),
    )

    task_response = client.post(
        "/api/v1/tasks",
        headers=auth_headers(teacher_login["access_token"]),
        json={
            "course_id": course["id"],
            "type": "assignment",
            "title": "FizzBuzz",
            "description": "",
            "submission_config": {"max_attempts": 3},
        },
    )
    assert task_response.status_code == 201
    task = task_response.json()

    submit_response = client.post(
        f"/api/v1/tasks/{task['id']}/submit",
        headers=auth_headers(student_login["access_token"]),
        json={
            "task_type": "assignment",
            "content_url": "s3://bucket/fizzbuzz.ipynb",
        },
    )
    assert submit_response.status_code == 202
    assert submit_response.json()["status"] == "submitted"
    assert submit_response.json()["grading_engine"] == "otter_grader"

    list_response = client.get(
        f"/api/v1/tasks/{task['id']}/submissions",
        headers=auth_headers(teacher_login["access_token"]),
    )
    assert list_response.status_code == 200
    payload = list_response.json()
    assert len(payload["submissions"]) == 1
    assert payload["submissions"][0]["student_id"] == student_login["student_id"]


def test_video_event_dual_route_records_and_forwards_statement(client: TestClient) -> None:
    register_user(
        client,
        email="video-student@example.com",
        password="s3cretpass",
        role="student",
    )
    login_payload = login_user(
        client,
        email="video-student@example.com",
        password="s3cretpass",
    )

    payload = {
        "video_id": "video-resource-1",
        "verb": "played",
        "time_from": 0.0,
        "time_to": 12.5,
        "timestamp": "2026-06-25T00:00:00Z",
    }

    first = client.post(
        "/api/v1/video-events",
        headers=auth_headers(login_payload["access_token"]),
        json=payload,
    )
    assert first.status_code == 201
    assert first.json()["status"] == "recorded"

    second = client.post(
        "/api/v1/video/event",
        headers=auth_headers(login_payload["access_token"]),
        json=payload,
    )
    assert second.status_code == 201

    # Debug endpoint now requires admin role
    register_user(client, email="video-admin@example.com", password="s3cretpass", role="admin")
    admin_login = login_user(client, email="video-admin@example.com", password="s3cretpass")
    statements = client.get(
        "/api/v1/debug/ralph-statements",
        headers=auth_headers(admin_login["access_token"]),
    )
    assert statements.status_code == 200
    assert len(statements.json()["statements"]) >= 2


def test_class_analytics_returns_at_risk_students(client: TestClient) -> None:
    register_user(
        client,
        email="analytics-teacher@example.com",
        password="s3cretpass",
        role="teacher",
    )
    register_user(
        client,
        email="analytics-student@example.com",
        password="s3cretpass",
        role="student",
    )
    teacher_login = login_user(
        client,
        email="analytics-teacher@example.com",
        password="s3cretpass",
    )
    student_login = login_user(
        client,
        email="analytics-student@example.com",
        password="s3cretpass",
    )

    course = client.post(
        "/api/v1/courses",
        headers=auth_headers(teacher_login["access_token"]),
        json={"name": "Analytics"},
    ).json()

    client.post(
        f"/api/v1/courses/{course['id']}/publish",
        headers=auth_headers(teacher_login["access_token"]),
    )

    learner_state_response = client.patch(
        f"/api/v1/internal/learner-state/{student_login['student_id']}/{course['id']}",
        json={
            "kc_mastery_update": {"loops": 0.3, "conditions": 0.35},
            "misconceptions_add": ["loop variable overwrite"],
            "misconceptions_merge_strategy": "deduplicate",
        },
        headers={"x-internal-key": "test-internal-secret"},
    )
    assert learner_state_response.status_code == 200

    task = client.post(
        "/api/v1/tasks",
        headers=auth_headers(teacher_login["access_token"]),
        json={
            "course_id": course["id"],
            "type": "assignment",
            "title": "Nested loops",
            "description": "",
            "submission_config": {"max_attempts": 3},
        },
    ).json()

    client.post(
        f"/api/v1/tasks/{task['id']}/submit",
        headers=auth_headers(student_login["access_token"]),
        json={
            "task_type": "assignment",
            "content_url": "s3://bucket/nested-loops.ipynb",
        },
    )

    analytics = client.get(
        f"/api/v1/analytics/class/{course['id']}",
        headers=auth_headers(teacher_login["access_token"]),
    )
    assert analytics.status_code == 200
    body = analytics.json()
    assert "at_risk_students" in body
    assert body["at_risk_students"][0]["risk_level"] in {"high", "medium"}
    assert body["at_risk_students"][0]["student_id"] == student_login["student_id"]


def test_gateway_scaffolding_files_exist() -> None:
    root = Path(__file__).resolve().parents[3]
    kong_file = root / "services" / "gateway" / "kong.yml"
    dockerfile = root / "services" / "gateway" / "Dockerfile"
    # docker-compose.yml lives in sprint0 infra dir, not in the source repo root
    sprint0_compose = Path("/home/johnsmithlyi/edu-platform-sprint0/docker-compose.yml")

    assert kong_file.exists()
    assert dockerfile.exists()
    assert sprint0_compose.exists(), "Sprint0 infra docker-compose.yml must exist"

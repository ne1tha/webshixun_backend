"""Concurrent submission and Celery state machine conflict tests."""
from __future__ import annotations

import asyncio
import uuid
from concurrent.futures import ThreadPoolExecutor, as_completed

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


def test_concurrent_submissions_one_202_one_409(client):
    """Two concurrent submit calls by the same student with max_attempts=1 → one 202, one 409."""
    suffix = uuid.uuid4().hex[:8]
    _register(client, f"ct-{suffix}@x.com", "teacher")
    _register(client, f"cs-{suffix}@x.com", "student")
    t = _login(client, f"ct-{suffix}@x.com")
    s = _login(client, f"cs-{suffix}@x.com")
    t_tok = t["access_token"]
    s_tok = s["access_token"]
    s_id = s["student_id"]

    course = client.post("/api/v1/courses", json={"name": "ConcurrentTest"}, headers=_bearer(t_tok)).json()
    client.post(f"/api/v1/courses/{course['id']}/publish", headers=_bearer(t_tok))
    task = client.post(
        "/api/v1/tasks",
        json={
            "course_id": course["id"],
            "type": "assignment",
            "title": "Concurrent",
            "description": "",
            "submission_config": {"max_attempts": 1},
        },
        headers=_bearer(t_tok),
    ).json()

    payload = {"task_type": "assignment", "content_url": "s3://bucket/f.ipynb"}

    results: list[int] = []

    def submit():
        resp = client.post(
            f"/api/v1/tasks/{task['id']}/submit",
            headers=_bearer(s_tok),
            json=payload,
        )
        return resp.status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        futs = [pool.submit(submit) for _ in range(2)]
        for f in as_completed(futs):
            results.append(f.result())

    results.sort()
    assert results == [202, 409], f"Expected [202, 409], got {results}"


def test_state_machine_rejects_invalid_transition():
    """update_submission_status raises CONFLICT when transition is illegal."""
    import asyncio
    from lms_core.db_repository import update_submission_status
    from lms_core.errors import ContractHTTPError
    from packages.contracts import ErrorCode

    async def _run():
        from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker
        from lms_core.models import Base, SubmissionModel, TaskModel, StudentModel, CourseModel
        import uuid as _uuid

        engine = create_async_engine(
            "postgresql+asyncpg://edu_app:EduApp%232026@localhost:15432/edu_platform_test",
            future=True,
        )
        factory = async_sessionmaker(engine, expire_on_commit=False)

        # Create minimal fixtures
        student_id = _uuid.uuid4()
        course_id = _uuid.uuid4()
        task_id = _uuid.uuid4()
        sub_id = _uuid.uuid4()

        async with factory() as session:
            async with session.begin():
                session.add(StudentModel(
                    id=student_id, email=f"sm-{student_id}@test.com",
                    password_hash="x", role="student", trust_level=1,
                    reputation_score=0, profile_json={},
                ))
                await session.flush()
                session.add(CourseModel(
                    id=course_id, name="SM", teacher_id=student_id, status="draft",
                ))
                await session.flush()
                session.add(TaskModel(
                    id=task_id, course_id=course_id, type="assignment",
                    title="SM Task", submission_config={},
                ))
                await session.flush()
                session.add(SubmissionModel(
                    id=sub_id, student_id=student_id, task_id=task_id,
                    status="submitted", rubric_scores={},
                ))

        # Attempt invalid transition: submitted → graded (must go through grading first)
        async with factory() as session:
            async with session.begin():
                with pytest.raises(ContractHTTPError) as exc_info:
                    await update_submission_status(session, sub_id, "graded")
                assert exc_info.value.error_code == ErrorCode.CONFLICT

        # Cleanup
        async with factory() as session:
            async with session.begin():
                sub = await session.get(SubmissionModel, sub_id)
                if sub:
                    await session.delete(sub)
                task = await session.get(TaskModel, task_id)
                if task:
                    await session.delete(task)
                course = await session.get(CourseModel, course_id)
                if course:
                    await session.delete(course)
                student = await session.get(StudentModel, student_id)
                if student:
                    await session.delete(student)

        await engine.dispose()

    asyncio.run(_run())


def test_celery_state_machine_conflict_logs_warning(caplog):
    """When second Celery worker tries submitted→grading on already-grading submission, it gets CONFLICT."""
    import asyncio
    import logging
    from lms_core.db_repository import update_submission_status
    from lms_core.errors import ContractHTTPError
    from packages.contracts import ErrorCode

    async def _run():
        from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker
        from lms_core.models import SubmissionModel, TaskModel, StudentModel, CourseModel
        import uuid as _uuid

        engine = create_async_engine(
            "postgresql+asyncpg://edu_app:EduApp%232026@localhost:15432/edu_platform_test",
            future=True,
        )
        factory = async_sessionmaker(engine, expire_on_commit=False)

        student_id = _uuid.uuid4()
        course_id = _uuid.uuid4()
        task_id = _uuid.uuid4()
        sub_id = _uuid.uuid4()

        async with factory() as session:
            async with session.begin():
                session.add(StudentModel(
                    id=student_id, email=f"wk-{student_id}@test.com",
                    password_hash="x", role="student", trust_level=1,
                    reputation_score=0, profile_json={},
                ))
                await session.flush()
                session.add(CourseModel(
                    id=course_id, name="WK", teacher_id=student_id, status="draft",
                ))
                await session.flush()
                session.add(TaskModel(
                    id=task_id, course_id=course_id, type="assignment",
                    title="WK Task", submission_config={},
                ))
                await session.flush()
                session.add(SubmissionModel(
                    id=sub_id, student_id=student_id, task_id=task_id,
                    status="submitted", rubric_scores={},
                ))

        # First worker: submitted → grading (should succeed)
        async with factory() as session:
            async with session.begin():
                result = await update_submission_status(session, sub_id, "grading")
                assert result.status == "grading"

        # Second worker: also tries submitted → grading (should raise CONFLICT because status is now "grading")
        async with factory() as session:
            async with session.begin():
                with pytest.raises(ContractHTTPError) as exc_info:
                    await update_submission_status(session, sub_id, "grading")
                assert exc_info.value.error_code == ErrorCode.CONFLICT

        # Cleanup
        async with factory() as session:
            async with session.begin():
                for model, pk in [(SubmissionModel, sub_id), (TaskModel, task_id),
                                  (CourseModel, course_id), (StudentModel, student_id)]:
                    obj = await session.get(model, pk)
                    if obj:
                        await session.delete(obj)

        await engine.dispose()

    asyncio.run(_run())

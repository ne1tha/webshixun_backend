"""Integration tests for discussion-service — 0 mock, real openGauss."""
from __future__ import annotations

import asyncio
import uuid

import asyncpg
import pytest
from httpx import AsyncClient

from discussion_service.security import issue_access_token
from discussion_service.settings import AppSettings

# Mirror of conftest._TEST_SETTINGS — kept here to avoid cross-conftest imports
_PRIVATE_KEY = """-----BEGIN RSA PRIVATE KEY-----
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

_SETTINGS = AppSettings(
    JWT_PRIVATE_KEY=_PRIVATE_KEY,
    JWT_ISSUER="edu-platform-test",
    JWT_AUDIENCE="edu-platform-clients",
    DATABASE_URL="postgresql+asyncpg://edu_app:EduApp%232026@localhost:15432/edu_platform",
    INTERNAL_API_KEY="test-internal-secret",
)


async def _insert_user(email: str, password: str, role: str) -> str:
    import asyncpg, bcrypt as _bcrypt
    conn = await asyncpg.connect(
        host="localhost", port=15432, user="edu_app",
        password="EduApp#2026", database="edu_platform",
    )
    try:
        row = await conn.fetchrow("SELECT id FROM student WHERE email=$1", email)
        if row:
            return str(row["id"])
        uid = str(uuid.uuid4())
        pw_hash = _bcrypt.hashpw(password.encode(), _bcrypt.gensalt()).decode()
        trust = 3 if role in ("teacher", "admin") else 1
        await conn.execute(
            "INSERT INTO student (id, email, password_hash, role, trust_level, reputation_score, profile_json) "
            "VALUES ($1,$2,$3,$4,$5,0,'{}')",
            uid, email, pw_hash, role, trust,
        )
        return uid
    finally:
        await conn.close()


def _insert_user_sync(email: str, password: str, role: str) -> str:
    return asyncio.run(_insert_user(email, password, role))


def _token(student_id: str, role: str, email: str) -> str:
    return issue_access_token(_SETTINGS, student_id=student_id, role=role, email=email)


def _auth(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


# ── shared state across tests in this module ──────────────────────────────────
_student_id: str = ""
_teacher_id: str = ""
_course_id: str = str(uuid.uuid4())
_thread_id: str = ""
_reply_id: str = ""
_annotation_id: str = ""
_anchor_id: str = str(uuid.uuid4())
_submission_id: str = str(uuid.uuid4())


async def _insert_course(course_id: str, teacher_id: str) -> None:
    conn = await asyncpg.connect(
        host="localhost", port=15432, user="edu_app",
        password="EduApp#2026", database="edu_platform",
    )
    try:
        existing = await conn.fetchrow("SELECT id FROM course WHERE id=$1", course_id)
        if not existing:
            await conn.execute(
                "INSERT INTO course (id, name, teacher_id, status) VALUES ($1,$2,$3,'active')",
                course_id, "Discussion Test Course", teacher_id,
            )
    finally:
        await conn.close()


def _insert_course_sync(course_id: str, teacher_id: str) -> None:
    asyncio.run(_insert_course(course_id, teacher_id))


@pytest.fixture(scope="module", autouse=True)
def setup_users():
    global _student_id, _teacher_id
    _student_id = _insert_user_sync("disc_student@test.local", "pass1234", "student")
    _teacher_id = _insert_user_sync("disc_teacher@test.local", "pass1234", "teacher")
    _insert_course_sync(_course_id, _teacher_id)


@pytest.mark.asyncio
async def test_health(client: AsyncClient):
    r = await client.get("/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"


@pytest.mark.asyncio
async def test_create_thread(client: AsyncClient):
    global _thread_id
    token = _token(_student_id, "student", "disc_student@test.local")
    r = await client.post(
        "/api/v1/forums/threads",
        json={"course_id": _course_id, "title": "Test thread", "body_md": "hello"},
        headers=_auth(token),
    )
    assert r.status_code == 201, r.text
    data = r.json()
    assert "thread_id" in data
    _thread_id = data["thread_id"]


@pytest.mark.asyncio
async def test_list_threads(client: AsyncClient):
    token = _token(_student_id, "student", "disc_student@test.local")
    r = await client.get(
        "/api/v1/forums/threads",
        params={"course_id": _course_id},
        headers=_auth(token),
    )
    assert r.status_code == 200, r.text
    data = r.json()
    assert isinstance(data["items"], list)
    assert data["total"] >= 1


@pytest.mark.asyncio
async def test_post_reply(client: AsyncClient):
    global _reply_id
    token = _token(_student_id, "student", "disc_student@test.local")
    r = await client.post(
        f"/api/v1/forums/threads/{_thread_id}/replies",
        json={"body_md": "my reply"},
        headers=_auth(token),
    )
    assert r.status_code == 201, r.text
    data = r.json()
    assert "reply_id" in data
    _reply_id = data["reply_id"]


@pytest.mark.asyncio
async def test_thread_status_update(client: AsyncClient):
    token = _token(_teacher_id, "teacher", "disc_teacher@test.local")
    r = await client.patch(
        f"/api/v1/forums/threads/{_thread_id}/status",
        json={"status": "resolved"},
        headers=_auth(token),
    )
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "resolved"


@pytest.mark.asyncio
async def test_create_annotation(client: AsyncClient):
    global _annotation_id
    token = _token(_student_id, "student", "disc_student@test.local")
    r = await client.post(
        "/api/v1/annotations",
        json={
            "course_id": _course_id,
            "anchor_type": "resource",
            "anchor_id": _anchor_id,
            "body_md": "interesting point",
            "position_json": {"page": 1, "offset": 42},
        },
        headers=_auth(token),
    )
    assert r.status_code == 201, r.text
    data = r.json()
    assert "annotation_id" in data
    _annotation_id = data["annotation_id"]


@pytest.mark.asyncio
async def test_list_annotations(client: AsyncClient):
    token = _token(_student_id, "student", "disc_student@test.local")
    r = await client.get(
        "/api/v1/annotations",
        params={"anchor_type": "resource", "anchor_id": _anchor_id},
        headers=_auth(token),
    )
    assert r.status_code == 200, r.text
    data = r.json()
    assert len(data["items"]) >= 1


@pytest.mark.asyncio
async def test_mark_annotation_stale(client: AsyncClient):
    r = await client.patch(
        f"/api/v1/annotations/{_annotation_id}/stale",
        json={"is_stale": True},
        headers={"X-Internal-Key": "test-internal-secret"},
    )
    assert r.status_code == 200, r.text
    assert r.json()["is_stale"] is True


@pytest.mark.asyncio
async def test_endorse_post(client: AsyncClient):
    token = _token(_teacher_id, "teacher", "disc_teacher@test.local")
    r = await client.post(
        f"/api/v1/forums/posts/{_reply_id}/endorse",
        headers=_auth(token),
    )
    assert r.status_code == 200, r.text
    assert "post_id" in r.json()


@pytest.mark.asyncio
async def test_peer_reviews_received(client: AsyncClient):
    token = _token(_teacher_id, "teacher", "disc_teacher@test.local")
    r = await client.get(
        f"/api/v1/peer-reviews/received/{_submission_id}",
        headers=_auth(token),
    )
    assert r.status_code == 200, r.text
    data = r.json()
    assert "reviews" in data
    assert isinstance(data["reviews"], list)


async def _ensure_course_and_teacher() -> None:
    """Re-create teacher + course if truncated by another module's fixture."""
    conn = await asyncpg.connect(
        host="localhost", port=15432, user="edu_app",
        password="EduApp#2026", database="edu_platform",
    )
    try:
        import bcrypt as _bcrypt
        if not await conn.fetchrow("SELECT id FROM student WHERE id=$1", _teacher_id):
            pw_hash = _bcrypt.hashpw(b"pass1234", _bcrypt.gensalt()).decode()
            await conn.execute(
                "INSERT INTO student (id, email, password_hash, role, trust_level, reputation_score, profile_json) "
                "VALUES ($1,'disc_teacher@test.local',$2,'teacher',3,0,'{}')",
                _teacher_id, pw_hash,
            )
        if not await conn.fetchrow("SELECT id FROM course WHERE id=$1", _course_id):
            await conn.execute(
                "INSERT INTO course (id, name, teacher_id, status) VALUES ($1,'Discussion Test Course',$2,'active')",
                _course_id, _teacher_id,
            )
    finally:
        await conn.close()


@pytest.mark.asyncio
async def test_create_thread_and_reply(client: AsyncClient):
    await _ensure_course_and_teacher()
    sid = await _insert_user("disc_thread2@test.local", "pass1234", "student")
    token = _token(sid, "student", "disc_thread2@test.local")
    r = await client.post(
        "/api/v1/forums/threads",
        json={"course_id": _course_id, "title": "New thread", "body_md": "hello world"},
        headers=_auth(token),
    )
    assert r.status_code == 201, r.text
    data = r.json()
    assert "thread_id" in data
    tid = data["thread_id"]

    r2 = await client.post(
        f"/api/v1/forums/threads/{tid}/replies",
        json={"body_md": "a reply"},
        headers=_auth(token),
    )
    assert r2.status_code == 201, r2.text
    assert "reply_id" in r2.json()


async def _insert_peer_review(reviewer_id: str, status: str, submission_id: str, task_id: str) -> str:
    """Insert peer_review with all required FK records (course → task → submission)."""
    await _ensure_course_and_teacher()
    conn = await asyncpg.connect(
        host="localhost", port=15432, user="edu_app",
        password="EduApp#2026", database="edu_platform",
    )
    try:
        # Ensure task exists
        if not await conn.fetchrow("SELECT id FROM task WHERE id=$1", task_id):
            await conn.execute(
                "INSERT INTO task (id, course_id, type, title, submission_config) VALUES ($1,$2,'peer_review',$3,'{}')",
                task_id, _course_id, f"Task {task_id[:8]}",
            )
        # Ensure submission exists
        if not await conn.fetchrow("SELECT id FROM submission WHERE id=$1", submission_id):
            await conn.execute(
                "INSERT INTO submission (id, student_id, task_id, status) VALUES ($1,$2,$3,'submitted')",
                submission_id, reviewer_id, task_id,
            )
        rid = str(uuid.uuid4())
        await conn.execute(
            "INSERT INTO peer_review (id, submission_id, reviewer_id, task_id, review_type, status, is_anonymous, ai_assist_used) "
            "VALUES ($1,$2,$3,$4,'rubric',$5,true,false)",
            rid, submission_id, reviewer_id, task_id, status,
        )
        return rid
    finally:
        await conn.close()


def _insert_peer_review_sync(reviewer_id: str, status: str, submission_id: str, task_id: str) -> str:
    return asyncio.run(_insert_peer_review(reviewer_id, status, submission_id, task_id))


@pytest.mark.asyncio
async def test_submit_review_ownership_check(client: AsyncClient):
    sid_a = await _insert_user("disc_reviewer_a@test.local", "pass1234", "student")
    sid_b = await _insert_user("disc_reviewer_b@test.local", "pass1234", "student")
    sub_id = str(uuid.uuid4())
    task_id = str(uuid.uuid4())
    review_id = await _insert_peer_review(sid_a, "assigned", sub_id, task_id)

    token_b = _token(sid_b, "student", "disc_reviewer_b@test.local")
    r = await client.post(
        f"/api/v1/peer-reviews/{review_id}/submit",
        json={},
        headers=_auth(token_b),
    )
    assert r.status_code == 403, r.text


@pytest.mark.asyncio
async def test_submit_review_wrong_status(client: AsyncClient):
    sid_a = await _insert_user("disc_reviewer_c@test.local", "pass1234", "student")
    sub_id = str(uuid.uuid4())
    task_id = str(uuid.uuid4())
    review_id = await _insert_peer_review(sid_a, "submitted", sub_id, task_id)

    token_a = _token(sid_a, "student", "disc_reviewer_c@test.local")
    r = await client.post(
        f"/api/v1/peer-reviews/{review_id}/submit",
        json={},
        headers=_auth(token_a),
    )
    assert r.status_code == 409, r.text


@pytest.mark.asyncio
async def test_create_annotation_without_course_id_201(client: AsyncClient):
    """Contract does not require course_id — omitting it should succeed (201)."""
    token = _token(_student_id, "student", "disc_student@test.local")
    r = await client.post(
        "/api/v1/annotations",
        json={
            "anchor_type": "resource",
            "anchor_id": str(uuid.uuid4()),
            "body_md": "no course_id",
        },
        headers=_auth(token),
    )
    assert r.status_code == 201, r.text


@pytest.mark.asyncio
async def test_thread_author_can_update_own_thread_status(client: AsyncClient):
    token = _token(_student_id, "student", "disc_student@test.local")
    r = await client.post(
        "/api/v1/forums/threads",
        json={"course_id": _course_id, "title": "Author update test", "body_md": "body"},
        headers=_auth(token),
    )
    assert r.status_code == 201, r.text
    tid = r.json()["thread_id"]

    r2 = await client.patch(
        f"/api/v1/forums/threads/{tid}/status",
        json={"status": "resolved"},
        headers=_auth(token),
    )
    assert r2.status_code == 200, r2.text
    assert r2.json()["status"] == "resolved"


@pytest.mark.asyncio
async def test_non_author_student_cannot_update_thread_status_403(client: AsyncClient):
    author_id = await _insert_user("disc_author_x@test.local", "pass1234", "student")
    other_id = await _insert_user("disc_other_x@test.local", "pass1234", "student")
    author_token = _token(author_id, "student", "disc_author_x@test.local")
    other_token = _token(other_id, "student", "disc_other_x@test.local")

    r = await client.post(
        "/api/v1/forums/threads",
        json={"course_id": _course_id, "title": "Owner test thread", "body_md": "body"},
        headers=_auth(author_token),
    )
    assert r.status_code == 201, r.text
    tid = r.json()["thread_id"]

    r2 = await client.patch(
        f"/api/v1/forums/threads/{tid}/status",
        json={"status": "resolved"},
        headers=_auth(other_token),
    )
    assert r2.status_code == 403, r2.text


@pytest.mark.asyncio
async def test_peer_review_assignment_self_review_prevention(client: AsyncClient):
    teacher_token = _token(_teacher_id, "teacher", "disc_teacher@test.local")
    task_id = str(uuid.uuid4())
    sub_id = str(uuid.uuid4())
    submitter_id = await _insert_user("disc_submitter_sr@test.local", "pass1234", "student")
    reviewer_id = await _insert_user("disc_reviewer_sr@test.local", "pass1234", "student")

    # Insert required FK records
    conn = await asyncpg.connect(
        host="localhost", port=15432, user="edu_app",
        password="EduApp#2026", database="edu_platform",
    )
    try:
        if not await conn.fetchrow("SELECT id FROM task WHERE id=$1", task_id):
            await conn.execute(
                "INSERT INTO task (id, course_id, type, title, submission_config) VALUES ($1,$2,'peer_review',$3,'{}')",
                task_id, _course_id, f"Task {task_id[:8]}",
            )
        if not await conn.fetchrow("SELECT id FROM submission WHERE id=$1", sub_id):
            await conn.execute(
                "INSERT INTO submission (id, student_id, task_id, status) VALUES ($1,$2,$3,'submitted')",
                sub_id, submitter_id, task_id,
            )
    finally:
        await conn.close()

    r = await client.post(
        "/api/v1/peer-reviews/assignments",
        json={
            "task_id": task_id,
            "submission_ids": [sub_id],
            "reviewer_ids": [submitter_id, reviewer_id],
            "reviews_per_submission": 1,
            "submitter_map": {sub_id: submitter_id},
        },
        headers=_auth(teacher_token),
    )
    assert r.status_code == 201, r.text
    data = r.json()
    for assignment in data["assignments"]:
        assert assignment["reviewer_id"] != submitter_id


@pytest.mark.asyncio
async def test_submit_peer_review_wrong_reviewer_403(client: AsyncClient):
    sid_owner = await _insert_user("disc_pr_owner@test.local", "pass1234", "student")
    sid_wrong = await _insert_user("disc_pr_wrong@test.local", "pass1234", "student")
    sub_id = str(uuid.uuid4())
    task_id = str(uuid.uuid4())
    review_id = await _insert_peer_review(sid_owner, "assigned", sub_id, task_id)

    wrong_token = _token(sid_wrong, "student", "disc_pr_wrong@test.local")
    r = await client.post(
        f"/api/v1/peer-reviews/{review_id}/submit",
        json={},
        headers=_auth(wrong_token),
    )
    assert r.status_code == 403, r.text


@pytest.mark.asyncio
async def test_endorse_post_sets_endorsed_by_id(client: AsyncClient):
    await _ensure_course_and_teacher()
    sid = await _insert_user("disc_endorse_student@test.local", "pass1234", "student")
    student_token = _token(sid, "student", "disc_endorse_student@test.local")
    teacher_token = _token(_teacher_id, "teacher", "disc_teacher@test.local")

    r = await client.post(
        "/api/v1/forums/threads",
        json={"course_id": _course_id, "title": "Endorse test thread", "body_md": "body"},
        headers=_auth(student_token),
    )
    assert r.status_code == 201, r.text
    tid = r.json()["thread_id"]

    r2 = await client.post(
        f"/api/v1/forums/threads/{tid}/replies",
        json={"body_md": "reply to endorse"},
        headers=_auth(student_token),
    )
    assert r2.status_code == 201, r2.text
    post_id = r2.json()["reply_id"]

    r3 = await client.post(
        f"/api/v1/forums/posts/{post_id}/endorse",
        headers=_auth(teacher_token),
    )
    assert r3.status_code == 200, r3.text
    data = r3.json()
    assert data["post_id"] == post_id
    assert data["endorsed_by_id"] == _teacher_id


@pytest.mark.asyncio
async def test_annotation_create_and_list(client: AsyncClient):
    await _ensure_course_and_teacher()
    sid = await _insert_user("disc_anno2@test.local", "pass1234", "student")
    token = _token(sid, "student", "disc_anno2@test.local")
    anchor_id = str(uuid.uuid4())
    r = await client.post(
        "/api/v1/annotations",
        json={
            "course_id": _course_id,
            "anchor_type": "submission",
            "anchor_id": anchor_id,
            "body_md": "test",
        },
        headers=_auth(token),
    )
    assert r.status_code == 201, r.text
    assert "annotation_id" in r.json()

    r2 = await client.get(
        "/api/v1/annotations",
        params={"anchor_type": "submission", "anchor_id": anchor_id},
        headers=_auth(token),
    )
    assert r2.status_code == 200, r2.text
    items = r2.json()["items"]
    assert any(item["anchor_id"] == anchor_id for item in items)

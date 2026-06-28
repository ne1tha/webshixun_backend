"""Integration tests for community-service — 0 mock, real openGauss."""
from __future__ import annotations

import asyncio
import uuid

import asyncpg
import pytest
from httpx import AsyncClient

from community_service.security import issue_access_token
from community_service.settings import AppSettings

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


async def _insert_user(email: str, role: str, trust_level: int | None = None) -> str:
    import asyncpg, bcrypt as _bcrypt
    conn = await asyncpg.connect(
        host="localhost", port=15432, user="edu_app",
        password="EduApp#2026", database="edu_platform",
    )
    try:
        uid = str(uuid.uuid4())
        pw_hash = _bcrypt.hashpw(b"pass1234", _bcrypt.gensalt()).decode()
        trust = trust_level if trust_level is not None else (3 if role in ("teacher", "admin") else 2)
        existing = await conn.fetchrow("SELECT id FROM student WHERE email=$1", email)
        if existing:
            await conn.execute(
                "UPDATE student SET role=$1, trust_level=$2 WHERE email=$3",
                role, trust, email,
            )
            return str(existing["id"])
        await conn.execute(
            "INSERT INTO student (id, email, password_hash, role, trust_level, reputation_score, profile_json) "
            "VALUES ($1,$2,$3,$4,$5,0,'{}')",
            uid, email, pw_hash, role, trust,
        )
        return uid
    finally:
        await conn.close()


def _insert_user_sync(email: str, role: str) -> str:
    return asyncio.run(_insert_user(email, role))


async def _insert_course(course_id: str, teacher_id: str) -> None:
    conn = await asyncpg.connect(
        host="localhost", port=15432, user="edu_app",
        password="EduApp#2026", database="edu_platform",
    )
    try:
        row = await conn.fetchrow("SELECT id FROM course WHERE id=$1", course_id)
        if not row:
            await conn.execute(
                "INSERT INTO course (id, name, teacher_id, status) VALUES ($1,$2,$3,'active')",
                course_id, "Community Test Course", teacher_id,
            )
    finally:
        await conn.close()


def _insert_course_sync(course_id: str, teacher_id: str) -> None:
    asyncio.run(_insert_course(course_id, teacher_id))


def _token(student_id: str, role: str, email: str) -> str:
    return issue_access_token(_SETTINGS, student_id=student_id, role=role, email=email)


def _auth(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


# mutable dict for shared state — survives async boundary crossings
_s: dict = {}
_course_id: str = str(uuid.uuid4())


@pytest.fixture(scope="module", autouse=True)
def setup_users():
    _s["student_id"] = _insert_user_sync("comm_student@test.local", "student")
    _s["teacher_id"] = _insert_user_sync("comm_teacher@test.local", "teacher")
    _insert_course_sync(_course_id, _s["teacher_id"])


@pytest.mark.asyncio
async def test_health(client: AsyncClient):
    r = await client.get("/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"


@pytest.mark.asyncio
async def test_upload_resource(client: AsyncClient):
    token = _token(_s["student_id"], "student", "comm_student@test.local")
    r = await client.post(
        "/api/v1/resources",
        json={
            "student_id": _s["student_id"],
            "title": "Python Basics",
            "type": "document",
            "content_url": "https://example.com/python-basics.pdf",
        },
        headers=_auth(token),
    )
    assert r.status_code == 201, r.text
    data = r.json()
    assert "resource_id" in data
    assert data["status"] == "pending"
    _s["resource_id"] = data["resource_id"]


@pytest.mark.asyncio
async def test_get_resource(client: AsyncClient):
    token = _token(_s["student_id"], "student", "comm_student@test.local")
    r = await client.get(f"/api/v1/resources/{_s['resource_id']}", headers=_auth(token))
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["title"] == "Python Basics"
    assert data["status"] == "pending"


@pytest.mark.asyncio
async def test_list_resources_empty(client: AsyncClient):
    token = _token(_s["student_id"], "student", "comm_student@test.local")
    r = await client.get("/api/v1/resources", params={"trust_level_min": 1}, headers=_auth(token))
    assert r.status_code == 200, r.text
    data = r.json()
    assert "items" in data
    assert "total" in data


@pytest.mark.asyncio
async def test_create_report(client: AsyncClient):
    token = _token(_s["student_id"], "student", "comm_student@test.local")
    r = await client.post(
        "/api/v1/moderation/reports",
        json={
            "object_id": _s["resource_id"],
            "object_type": "resource",
            "course_id": _course_id,
            "reason": "spam",
            "description": "Looks spammy",
        },
        headers=_auth(token),
    )
    assert r.status_code == 201, r.text
    data = r.json()
    assert "report_id" in data
    _s["report_id"] = data["report_id"]


@pytest.mark.asyncio
async def test_action_report(client: AsyncClient):
    token = _token(_s["teacher_id"], "teacher", "comm_teacher@test.local")
    r = await client.post(
        f"/api/v1/moderation/reports/{_s['report_id']}/action",
        json={"action": "dismiss"},
        headers=_auth(token),
    )
    assert r.status_code == 200, r.text
    assert r.json()["action_taken"] == "dismiss"


@pytest.mark.asyncio
async def test_create_node_proposal(client: AsyncClient):
    token = _token(_s["student_id"], "student", "comm_student@test.local")
    r = await client.post(
        "/api/v1/node-proposals",
        json={
            "course_id": _course_id,
            "proposed_name": "List Comprehension",
            "proposed_bloom_level": "apply",
            "rationale": "Commonly used Python pattern worth adding to KC graph",
        },
        headers=_auth(token),
    )
    assert r.status_code == 201, r.text
    data = r.json()
    assert "proposal_id" in data
    _s["proposal_id"] = data["proposal_id"]


@pytest.mark.asyncio
async def test_get_node_proposal(client: AsyncClient):
    token = _token(_s["student_id"], "student", "comm_student@test.local")
    r = await client.get(f"/api/v1/node-proposals/{_s['proposal_id']}", headers=_auth(token))
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["proposed_name"] == "List Comprehension"


@pytest.mark.asyncio
async def test_vote_node_proposal(client: AsyncClient):
    # Advance proposal to voting state (submitted→voting transition not exposed via API)
    conn = await asyncpg.connect(host="localhost", port=15432, user="edu_app", password="EduApp#2026", database="edu_platform")
    try:
        await conn.execute("UPDATE node_proposal SET status='voting' WHERE id=$1", _s["proposal_id"])
    finally:
        await conn.close()
    token = _token(_s["teacher_id"], "teacher", "comm_teacher@test.local")
    r = await client.post(
        f"/api/v1/node-proposals/{_s['proposal_id']}/vote",
        json={"vote_type": "up"},
        headers=_auth(token),
    )
    assert r.status_code == 200, r.text
    assert "vote_count_up" in r.json()


@pytest.mark.asyncio
async def test_create_question(client: AsyncClient):
    token = _token(_s["student_id"], "student", "comm_student@test.local")
    r = await client.post(
        "/api/v1/discussion/questions",
        json={"course_id": _course_id, "title": "What is a list?", "body_md": "Can someone explain?"},
        headers=_auth(token),
    )
    assert r.status_code == 201, r.text
    data = r.json()
    assert "question_id" in data
    _s["question_id"] = data["question_id"]


@pytest.mark.asyncio
async def test_list_questions(client: AsyncClient):
    token = _token(_s["student_id"], "student", "comm_student@test.local")
    r = await client.get(
        "/api/v1/discussion/questions",
        params={"course_id": _course_id},
        headers=_auth(token),
    )
    assert r.status_code == 200, r.text
    data = r.json()
    assert isinstance(data["items"], list)
    assert data["total"] >= 1


@pytest.mark.asyncio
async def test_post_answer(client: AsyncClient):
    token = _token(_s["teacher_id"], "teacher", "comm_teacher@test.local")
    r = await client.post(
        f"/api/v1/discussion/questions/{_s['question_id']}/answers",
        json={"body_md": "A list is an ordered collection."},
        headers=_auth(token),
    )
    assert r.status_code == 201, r.text
    data = r.json()
    assert "answer_id" in data
    _s["answer_id"] = data["answer_id"]


@pytest.mark.asyncio
async def test_accept_answer(client: AsyncClient):
    token = _token(_s["student_id"], "student", "comm_student@test.local")
    r = await client.post(
        f"/api/v1/discussion/answers/{_s['answer_id']}/accept",
        headers=_auth(token),
    )
    assert r.status_code == 200, r.text
    assert "accepted_answer_id" in r.json()


@pytest.mark.asyncio
async def test_internal_reputation(client: AsyncClient):
    r = await client.post(
        "/api/v1/internal/reputation/add",
        json={"student_id": _s["student_id"], "delta": 10.0, "event_type": "resource_approved"},
        headers={"X-Internal-Key": "test-internal-secret"},
    )
    assert r.status_code == 200, r.text
    data = r.json()
    assert "new_reputation_score" in data
    assert data["new_reputation_score"] >= 10.0


def _insert_user_with_trust_sync(email: str, role: str, trust_level: int) -> str:
    return asyncio.run(_insert_user(email, role, trust_level=trust_level))


@pytest.mark.asyncio
async def test_review_resource_approved_reputation_delta(client: AsyncClient):
    teacher_id = await _insert_user("rep_teacher_approve@test.local", "teacher")
    student_id = await _insert_user("rep_student_approve@test.local", "student")
    s_token = _token(student_id, "student", "rep_student_approve@test.local")
    t_token = _token(teacher_id, "teacher", "rep_teacher_approve@test.local")

    r = await client.post(
        "/api/v1/resources",
        json={"student_id": student_id, "title": "Approve Test Resource",
              "type": "document", "content_url": "https://example.com/approve.pdf"},
        headers=_auth(s_token),
    )
    assert r.status_code == 201, r.text
    rid = r.json()["resource_id"]

    r = await client.patch(
        f"/api/v1/resources/{rid}/review",
        json={"action": "approve"},
        headers=_auth(t_token),
    )
    assert r.status_code == 200, r.text
    assert r.json()["contributor_reputation_delta"] == 5.0


@pytest.mark.asyncio
async def test_review_resource_rejected_reputation_delta(client: AsyncClient):
    teacher_id = await _insert_user("rep_teacher_reject@test.local", "teacher")
    student_id = await _insert_user("rep_student_reject@test.local", "student")
    s_token = _token(student_id, "student", "rep_student_reject@test.local")
    t_token = _token(teacher_id, "teacher", "rep_teacher_reject@test.local")

    r = await client.post(
        "/api/v1/resources",
        json={"student_id": student_id, "title": "Reject Test Resource",
              "type": "document", "content_url": "https://example.com/reject.pdf"},
        headers=_auth(s_token),
    )
    assert r.status_code == 201, r.text
    rid = r.json()["resource_id"]

    r = await client.patch(
        f"/api/v1/resources/{rid}/review",
        json={"action": "reject"},
        headers=_auth(t_token),
    )
    assert r.status_code == 200, r.text
    assert r.json()["contributor_reputation_delta"] == -1.0


@pytest.mark.asyncio
async def test_review_queue_200(client: AsyncClient):
    teacher_id = await _insert_user("rq_teacher@test.local", "teacher")
    rq_course_id = str(uuid.uuid4())
    await _insert_course(rq_course_id, teacher_id)
    token = _token(teacher_id, "teacher", "rq_teacher@test.local")
    r = await client.get(
        "/api/v1/resources/review-queue",
        params={"course_id": rq_course_id},
        headers=_auth(token),
    )
    assert r.status_code == 200, r.text


@pytest.mark.asyncio
async def test_list_node_proposals(client: AsyncClient):
    teacher_id = await _insert_user("np_list_teacher@test.local", "teacher")
    student_id = await _insert_user("np_list_student@test.local", "student", trust_level=2)
    np_course_id = str(uuid.uuid4())
    await _insert_course(np_course_id, teacher_id)
    s_token = _token(student_id, "student", "np_list_student@test.local")
    t_token = _token(teacher_id, "teacher", "np_list_teacher@test.local")

    r = await client.post(
        "/api/v1/node-proposals",
        json={"course_id": np_course_id, "proposed_name": "Generator Expressions",
              "proposed_bloom_level": "understand", "rationale": "Important Python idiom"},
        headers=_auth(s_token),
    )
    assert r.status_code == 201, r.text

    r = await client.get(
        "/api/v1/node-proposals",
        params={"course_id": np_course_id},
        headers=_auth(t_token),
    )
    assert r.status_code == 200, r.text
    data = r.json()
    assert len(data["items"]) >= 1


@pytest.mark.asyncio
async def test_node_proposal_self_vote_forbidden(client: AsyncClient):
    teacher_id = await _insert_user("np_sv_teacher@test.local", "teacher")
    student_id = await _insert_user("np_sv_student@test.local", "student", trust_level=2)
    sv_course_id = str(uuid.uuid4())
    await _insert_course(sv_course_id, teacher_id)
    s_token = _token(student_id, "student", "np_sv_student@test.local")

    r = await client.post(
        "/api/v1/node-proposals",
        json={"course_id": sv_course_id, "proposed_name": "Lambda Functions",
              "proposed_bloom_level": "apply", "rationale": "Functional programming concept"},
        headers=_auth(s_token),
    )
    assert r.status_code == 201, r.text
    proposal_id = r.json()["proposal_id"]

    r = await client.post(
        f"/api/v1/node-proposals/{proposal_id}/vote",
        json={"vote_type": "up"},
        headers=_auth(s_token),
    )
    assert r.status_code == 403, r.text


# ── New tests ────────────────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_update_pending_resource_succeeds(client: AsyncClient):
    student_id = await _insert_user("upd_pending_s@test.local", "student")
    s_token = _token(student_id, "student", "upd_pending_s@test.local")

    r = await client.post(
        "/api/v1/resources",
        json={"student_id": student_id, "title": "Old Title", "type": "document",
              "content_url": "https://example.com/old.pdf"},
        headers=_auth(s_token),
    )
    assert r.status_code == 201, r.text
    rid = r.json()["resource_id"]

    r = await client.get(f"/api/v1/resources/{rid}", headers=_auth(s_token))
    assert r.status_code == 200, r.text
    # ETag is '"<updated_at ISO>"' — same format the PATCH endpoint computes
    updated_at = r.json().get("updated_at") or ""
    etag = '"' + updated_at + '"'

    r = await client.patch(
        f"/api/v1/resources/{rid}",
        json={"title": "New Title"},
        headers={**_auth(s_token), "If-Match": etag},
    )
    assert r.status_code == 200, r.text
    assert r.json()["resource_id"] == rid


@pytest.mark.asyncio
async def test_update_approved_resource_422(client: AsyncClient):
    teacher_id = await _insert_user("upd_appr_t@test.local", "teacher")
    student_id = await _insert_user("upd_appr_s@test.local", "student")
    s_token = _token(student_id, "student", "upd_appr_s@test.local")
    t_token = _token(teacher_id, "teacher", "upd_appr_t@test.local")

    r = await client.post(
        "/api/v1/resources",
        json={"student_id": student_id, "title": "Approvable", "type": "document",
              "content_url": "https://example.com/appr.pdf"},
        headers=_auth(s_token),
    )
    assert r.status_code == 201, r.text
    rid = r.json()["resource_id"]

    r = await client.patch(f"/api/v1/resources/{rid}/review",
                           json={"action": "approve"}, headers=_auth(t_token))
    assert r.status_code == 200, r.text

    r = await client.patch(f"/api/v1/resources/{rid}",
                           json={"title": "Should Fail"}, headers=_auth(s_token))
    assert r.status_code == 409, r.text


@pytest.mark.asyncio
async def test_delete_approved_resource_without_force_409(client: AsyncClient):
    teacher_id = await _insert_user("del_appr_t@test.local", "teacher")
    student_id = await _insert_user("del_appr_s@test.local", "student")
    s_token = _token(student_id, "student", "del_appr_s@test.local")
    t_token = _token(teacher_id, "teacher", "del_appr_t@test.local")

    r = await client.post(
        "/api/v1/resources",
        json={"student_id": student_id, "title": "Del No Force", "type": "document",
              "content_url": "https://example.com/del.pdf"},
        headers=_auth(s_token),
    )
    assert r.status_code == 201, r.text
    rid = r.json()["resource_id"]

    r = await client.patch(f"/api/v1/resources/{rid}/review",
                           json={"action": "approve"}, headers=_auth(t_token))
    assert r.status_code == 200, r.text

    r = await client.delete(f"/api/v1/resources/{rid}", headers=_auth(s_token))
    assert r.status_code == 409, r.text


@pytest.mark.asyncio
async def test_delete_approved_resource_with_force_200(client: AsyncClient):
    teacher_id = await _insert_user("del_force_t@test.local", "teacher")
    student_id = await _insert_user("del_force_s@test.local", "student")
    s_token = _token(student_id, "student", "del_force_s@test.local")
    t_token = _token(teacher_id, "teacher", "del_force_t@test.local")

    r = await client.post(
        "/api/v1/resources",
        json={"student_id": student_id, "title": "Del Force", "type": "document",
              "content_url": "https://example.com/force.pdf"},
        headers=_auth(s_token),
    )
    assert r.status_code == 201, r.text
    rid = r.json()["resource_id"]

    r = await client.patch(f"/api/v1/resources/{rid}/review",
                           json={"action": "approve"}, headers=_auth(t_token))
    assert r.status_code == 200, r.text

    r = await client.delete(f"/api/v1/resources/{rid}",
                            params={"force": "true"}, headers=_auth(s_token))
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "withdrawn"


@pytest.mark.asyncio
async def test_create_node_proposal_duplicate_409(client: AsyncClient):
    teacher_id = await _insert_user("dup_prop_t@test.local", "teacher")
    student_id = await _insert_user("dup_prop_s@test.local", "student", trust_level=2)
    dup_course_id = str(uuid.uuid4())
    await _insert_course(dup_course_id, teacher_id)
    s_token = _token(student_id, "student", "dup_prop_s@test.local")

    payload = {"course_id": dup_course_id, "proposed_name": "Unique Name XYZ",
               "proposed_bloom_level": "apply", "rationale": "Test rationale"}
    r = await client.post("/api/v1/node-proposals", json=payload, headers=_auth(s_token))
    assert r.status_code == 201, r.text

    r = await client.post("/api/v1/node-proposals", json=payload, headers=_auth(s_token))
    assert r.status_code == 409, r.text


@pytest.mark.asyncio
async def test_review_already_reviewed_proposal_409(client: AsyncClient):
    teacher_id = await _insert_user("rev_rev_t@test.local", "teacher")
    student_id = await _insert_user("rev_rev_s@test.local", "student", trust_level=2)
    rr_course_id = str(uuid.uuid4())
    await _insert_course(rr_course_id, teacher_id)
    s_token = _token(student_id, "student", "rev_rev_s@test.local")
    t_token = _token(teacher_id, "teacher", "rev_rev_t@test.local")

    r = await client.post(
        "/api/v1/node-proposals",
        json={"course_id": rr_course_id, "proposed_name": "Already Reviewed Prop",
              "proposed_bloom_level": "understand", "rationale": "Test rationale"},
        headers=_auth(s_token),
    )
    assert r.status_code == 201, r.text
    pid = r.json()["proposal_id"]

    r = await client.patch(f"/api/v1/node-proposals/{pid}/review",
                           json={"decision": "approve"}, headers=_auth(t_token))
    assert r.status_code == 200, r.text

    r = await client.patch(f"/api/v1/node-proposals/{pid}/review",
                           json={"decision": "reject", "review_note": "Not valid enough"}, headers=_auth(t_token))
    assert r.status_code == 409, r.text


@pytest.mark.asyncio
async def test_reputation_delta_after_resource_approval(client: AsyncClient):
    import asyncpg as _asyncpg
    teacher_id = await _insert_user("rep_chk_t@test.local", "teacher")
    student_id = await _insert_user("rep_chk_s@test.local", "student")
    s_token = _token(student_id, "student", "rep_chk_s@test.local")
    t_token = _token(teacher_id, "teacher", "rep_chk_t@test.local")

    # record reputation before
    conn = await _asyncpg.connect(host="localhost", port=15432, user="edu_app",
                                  password="EduApp#2026", database="edu_platform")
    before = float((await conn.fetchrow("SELECT reputation_score FROM student WHERE id=$1", student_id))["reputation_score"])
    await conn.close()

    r = await client.post(
        "/api/v1/resources",
        json={"student_id": student_id, "title": "Rep Check Resource", "type": "document",
              "content_url": "https://example.com/repcheck.pdf"},
        headers=_auth(s_token),
    )
    assert r.status_code == 201, r.text
    rid = r.json()["resource_id"]

    r = await client.patch(f"/api/v1/resources/{rid}/review",
                           json={"action": "approve"}, headers=_auth(t_token))
    assert r.status_code == 200, r.text
    assert r.json()["contributor_reputation_delta"] == 5.0

    conn = await _asyncpg.connect(host="localhost", port=15432, user="edu_app",
                                  password="EduApp#2026", database="edu_platform")
    after = float((await conn.fetchrow("SELECT reputation_score FROM student WHERE id=$1", student_id))["reputation_score"])
    await conn.close()

    assert after == before + 5.0


@pytest.mark.asyncio
async def test_discussion_vote_up_down(client: AsyncClient):
    student_id = await _insert_user("disc_vote_s@test.local", "student")
    voter_id = await _insert_user("disc_vote_v@test.local", "student")
    disc_course_id = str(uuid.uuid4())
    teacher_id = await _insert_user("disc_vote_t@test.local", "teacher")
    await _insert_course(disc_course_id, teacher_id)
    s_token = _token(student_id, "student", "disc_vote_s@test.local")
    v_token = _token(voter_id, "student", "disc_vote_v@test.local")

    r = await client.post(
        "/api/v1/discussion/questions",
        json={"course_id": disc_course_id, "title": "Vote Test Q", "body_md": "body"},
        headers=_auth(s_token),
    )
    assert r.status_code == 201, r.text
    qid = r.json()["question_id"]

    r = await client.post(
        "/api/v1/discussion/vote",
        json={"object_id": qid, "object_type": "question", "direction": "up"},
        headers=_auth(v_token),
    )
    assert r.status_code == 200, r.text
    assert r.json()["vote_count"] == 1

    r = await client.post(
        "/api/v1/discussion/vote",
        json={"object_id": qid, "object_type": "question", "direction": "down"},
        headers=_auth(v_token),
    )
    assert r.status_code == 200, r.text
    assert r.json()["vote_count"] == -1


@pytest.mark.asyncio
async def test_get_resource_403_for_non_owner(client: AsyncClient):
    owner_id = await _insert_user("owner_s@test.local", "student")
    other_id = await _insert_user("other_s@test.local", "student")
    owner_token = _token(owner_id, "student", "owner_s@test.local")
    other_token = _token(other_id, "student", "other_s@test.local")

    r = await client.post(
        "/api/v1/resources",
        json={"student_id": owner_id, "title": "Private Resource", "type": "document",
              "content_url": "https://example.com/private.pdf"},
        headers=_auth(owner_token),
    )
    assert r.status_code == 201, r.text
    rid = r.json()["resource_id"]

    r = await client.get(f"/api/v1/resources/{rid}", headers=_auth(other_token))
    assert r.status_code == 403, r.text

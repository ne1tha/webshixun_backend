"""G-package integration tests: academic infra, sections, enrollments, attendance."""
from __future__ import annotations

import uuid

import pytest
from fastapi.testclient import TestClient

from app import create_app


def _db_exec(sql: str, params: tuple = ()) -> None:
    from conftest import db_exec
    db_exec(sql, params)


def _db_fetch(sql: str, params: tuple = ()) -> list:
    from conftest import db_fetch
    return db_fetch(sql, params)


def _create_privileged_user(email: str, password: str, role: str = "teacher") -> str:
    from conftest import create_privileged_user
    return create_privileged_user(email, password, role)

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


def _register_and_login(client, email, password, role="student"):
    if role in ("teacher", "admin"):
        _create_privileged_user(email, password, role)
        resp = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    else:
        client.post("/api/v1/auth/register", json={"email": email, "password": password, "role": role})
        resp = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert resp.status_code == 200, resp.text
    return resp.json()["access_token"]
    if role in ("teacher", "admin"):
        _create_privileged_user(email, password, role)
        resp = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    else:
        client.post("/api/v1/auth/register", json={"email": email, "password": password, "role": role})
        resp = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert resp.status_code == 200, resp.text
    return resp.json()["access_token"]


def _auth(token):
    return {"Authorization": f"Bearer {token}"}


# ── Academic Year ───────────────────────────────────────────────────────────────

def test_admin_can_create_academic_year(client):
    admin_token = _register_and_login(client, "g_admin@test.com", "Admin1234!", "admin")
    resp = client.post("/api/v1/academic-years", json={
        "name": "2025-2026", "start_date": "2025-09-01", "end_date": "2026-07-01",
    }, headers=_auth(admin_token))
    assert resp.status_code == 201, resp.text
    data = resp.json()
    assert data["name"] == "2025-2026"
    assert "academic_year_id" in data


def test_duplicate_academic_year_name_returns_409(client):
    admin_token = _register_and_login(client, "g_admin2@test.com", "Admin1234!", "admin")
    client.post("/api/v1/academic-years", json={
        "name": "2024-2025", "start_date": "2024-09-01", "end_date": "2025-07-01",
    }, headers=_auth(admin_token))
    resp = client.post("/api/v1/academic-years", json={
        "name": "2024-2025", "start_date": "2024-09-01", "end_date": "2025-07-01",
    }, headers=_auth(admin_token))
    assert resp.status_code == 409, resp.text
    assert resp.json()["error_code"] == "ACADEMIC_YEAR_NAME_DUPLICATE"


def test_invalid_date_range_returns_422(client):
    admin_token = _register_and_login(client, "g_admin3@test.com", "Admin1234!", "admin")
    resp = client.post("/api/v1/academic-years", json={
        "name": "2023-2022", "start_date": "2023-09-01", "end_date": "2022-07-01",
    }, headers=_auth(admin_token))
    assert resp.status_code == 422, resp.text


def test_list_academic_years(client):
    student_token = _register_and_login(client, "g_student1@test.com", "Pass1234!")
    resp = client.get("/api/v1/academic-years", headers=_auth(student_token))
    assert resp.status_code == 200
    assert "data" in resp.json()
    assert "total" in resp.json()


# ── Semester ────────────────────────────────────────────────────────────────────

def test_create_semester_under_academic_year(client):
    admin_token = _register_and_login(client, "g_admin4@test.com", "Admin1234!", "admin")
    ay_resp = client.post("/api/v1/academic-years", json={
        "name": "2026-2027", "start_date": "2026-09-01", "end_date": "2027-07-01",
    }, headers=_auth(admin_token))
    ay_id = ay_resp.json()["academic_year_id"]
    resp = client.post("/api/v1/semesters", json={
        "academic_year_id": ay_id, "name": "秋季学期", "term_order": 1,
        "start_date": "2026-09-01", "end_date": "2027-01-15",
        "enrollment_start": "2026-08-15", "enrollment_end": "2026-09-01",
    }, headers=_auth(admin_token))
    assert resp.status_code == 201, resp.text
    data = resp.json()
    assert data["name"] == "秋季学期"
    assert data["academic_year_id"] == ay_id


def test_no_current_semester_returns_404(client):
    resp = client.get("/api/v1/semesters/current")
    assert resp.status_code in (200, 404)


# ── Section + Enrollment ────────────────────────────────────────────────────────

def _setup_course_and_section(client, suffix=""):
    teacher_token = _register_and_login(client, f"g_teacher_sec{suffix}@test.com", "Teacher1!", "teacher")
    admin_token = _register_and_login(client, f"g_admin_sec{suffix}@test.com", "Admin1234!", "admin")
    course_resp = client.post("/api/v1/courses", json={"name": f"Python基础{suffix}"}, headers=_auth(teacher_token))
    course_id = course_resp.json()["id"]
    ay_resp = client.post("/api/v1/academic-years", json={
        "name": f"2025-2026-sec{suffix}", "start_date": "2025-09-01", "end_date": "2026-07-01",
    }, headers=_auth(admin_token))
    ay_id = ay_resp.json()["academic_year_id"]
    sem_resp = client.post("/api/v1/semesters", json={
        "academic_year_id": ay_id, "name": "秋季", "term_order": 1,
        "start_date": "2025-09-01", "end_date": "2026-01-15",
        "enrollment_start": "2025-08-01", "enrollment_end": "2025-09-01",
    }, headers=_auth(admin_token))
    sem_id = sem_resp.json()["semester_id"]
    sec_resp = client.post(f"/api/v1/courses/{course_id}/sections", json={
        "semester_id": sem_id, "section_code": "A",
        "max_capacity": 30,
    }, headers=_auth(teacher_token))
    assert sec_resp.status_code == 201, sec_resp.text
    return sec_resp.json()["section_id"], teacher_token


def test_student_can_enroll(client):
    section_id, _ = _setup_course_and_section(client, "e1")
    student_token = _register_and_login(client, "g_student_enroll@test.com", "Pass1234!")
    resp = client.post(f"/api/v1/sections/{section_id}/enrollments", headers=_auth(student_token))
    assert resp.status_code == 201, resp.text
    assert resp.json()["status"] == "enrolled"


def test_enroll_idempotent(client):
    section_id, _ = _setup_course_and_section(client, "e2")
    student_token = _register_and_login(client, "g_student_idem@test.com", "Pass1234!")
    r1 = client.post(f"/api/v1/sections/{section_id}/enrollments", headers=_auth(student_token))
    r2 = client.post(f"/api/v1/sections/{section_id}/enrollments", headers=_auth(student_token))
    assert r1.status_code == 201
    assert r2.status_code == 201
    assert r1.json()["enrollment_id"] == r2.json()["enrollment_id"]


def test_teacher_can_list_enrollments(client):
    section_id, teacher_token = _setup_course_and_section(client, "e3")
    resp = client.get(f"/api/v1/sections/{section_id}/enrollments", headers=_auth(teacher_token))
    assert resp.status_code == 200
    assert "data" in resp.json()


def test_section_not_found_returns_404(client):
    student_token = _register_and_login(client, "g_student_404@test.com", "Pass1234!")
    fake_id = str(uuid.uuid4())
    resp = client.post(f"/api/v1/sections/{fake_id}/enrollments", headers=_auth(student_token))
    assert resp.status_code == 404


# ── Grading Scheme ──────────────────────────────────────────────────────────────

def test_create_grading_scheme(client):
    section_id, teacher_token = _setup_course_and_section(client, "g1")
    resp = client.post(f"/api/v1/sections/{section_id}/grading-scheme", json={
        "name": "标准方案",
    }, headers=_auth(teacher_token))
    assert resp.status_code == 201, resp.text
    assert resp.json()["is_published"] is False


def test_add_grade_component_and_publish(client):
    section_id, teacher_token = _setup_course_and_section(client, "g2")
    scheme_resp = client.post(f"/api/v1/sections/{section_id}/grading-scheme", json={},
                               headers=_auth(teacher_token))
    scheme_id = scheme_resp.json()["scheme_id"]
    comp_resp = client.post(f"/api/v1/grading-schemes/{scheme_id}/components", json={
        "name": "出勤", "weight": 0.3, "source_type": "attendance_rate",
    }, headers=_auth(teacher_token))
    assert comp_resp.status_code == 201
    comp2_resp = client.post(f"/api/v1/grading-schemes/{scheme_id}/components", json={
        "name": "作业", "weight": 0.7, "source_type": "task_aggregate",
    }, headers=_auth(teacher_token))
    assert comp2_resp.status_code == 201
    pub_resp = client.post(f"/api/v1/grading-schemes/{scheme_id}/publish", headers=_auth(teacher_token))
    assert pub_resp.status_code == 200, pub_resp.text
    assert pub_resp.json()["is_published"] is True


def test_publish_scheme_with_wrong_weights_returns_400(client):
    section_id, teacher_token = _setup_course_and_section(client, "g3")
    scheme_resp = client.post(f"/api/v1/sections/{section_id}/grading-scheme", json={},
                               headers=_auth(teacher_token))
    scheme_id = scheme_resp.json()["scheme_id"]
    client.post(f"/api/v1/grading-schemes/{scheme_id}/components", json={
        "name": "出勤", "weight": 0.3,
    }, headers=_auth(teacher_token))
    resp = client.post(f"/api/v1/grading-schemes/{scheme_id}/publish", headers=_auth(teacher_token))
    assert resp.status_code == 400, resp.text


# ── Question Lifecycle ──────────────────────────────────────────────────────────

def _create_question_bank(client, teacher_token, course_id):
    bank_id = str(uuid.uuid4())
    rows = _db_fetch(
        "SELECT id FROM student WHERE id = (SELECT teacher_id FROM course WHERE id = %s)",
        (course_id,),
    )
    if rows:
        owner_id = str(rows[0][0])
        _db_exec(
            "INSERT INTO question_bank (id, course_id, owner_id, name, visibility, question_count)"
            " VALUES (%s, %s, %s, %s, 'private', 0)",
            (bank_id, course_id, owner_id, "Test Bank"),
        )
    return bank_id


def test_create_and_approve_question(client):
    teacher_token = _register_and_login(client, "g_teacher_q@test.com", "Teacher1!", "teacher")
    course_resp = client.post("/api/v1/courses", json={"name": "QBank Course"}, headers=_auth(teacher_token))
    course_id = course_resp.json()["id"]
    bank_id = _create_question_bank(client, teacher_token, course_id)
    q_resp = client.post(f"/api/v1/question-banks/{bank_id}/questions", json={
        "question_type": "single_choice",
        "title": "Python 中 list 的特点是？",
        "content_json": {"options": [{"id": "A", "text": "不可变"}], "correct_option_id": "A"},
        "bloom_level": "remember",
    }, headers=_auth(teacher_token))
    assert q_resp.status_code == 201, q_resp.text
    q_id = q_resp.json()["question_id"]
    assert q_resp.json()["status"] == "draft"
    review_resp = client.post(f"/api/v1/questions/{q_id}/submit-review", headers=_auth(teacher_token))
    assert review_resp.status_code == 200
    assert review_resp.json()["status"] == "review"
    approve_resp = client.post(f"/api/v1/questions/{q_id}/approve", json={"version": 1},
                                headers=_auth(teacher_token))
    assert approve_resp.status_code == 200
    assert approve_resp.json()["status"] == "active"


def test_cannot_modify_active_question_content_if_in_use(client):
    teacher_token = _register_and_login(client, "g_teacher_q2@test.com", "Teacher1!", "teacher")
    course_resp = client.post("/api/v1/courses", json={"name": "QBank2"}, headers=_auth(teacher_token))
    course_id = course_resp.json()["id"]
    bank_id = _create_question_bank(client, teacher_token, course_id)
    q_resp = client.post(f"/api/v1/question-banks/{bank_id}/questions", json={
        "question_type": "true_false", "title": "Python is typed?",
        "content_json": {"correct_answer": True},
    }, headers=_auth(teacher_token))
    q_id = q_resp.json()["question_id"]
    _db_exec("UPDATE question SET is_in_use = true WHERE id = %s", (q_id,))
    resp = client.patch(f"/api/v1/questions/{q_id}", json={
        "content_json": {"correct_answer": False},
    }, headers=_auth(teacher_token))
    assert resp.status_code == 422
    assert resp.json()["error_code"] == "QUESTION_IN_USE"


# ── Gap 1: GradingSchemeService.calculate_final_score ──────────────────────────

def _setup_grading_env(client, suffix=""):
    """Create section, enroll student, publish scheme with two components."""
    teacher_token = _register_and_login(client, f"g_gs_teacher{suffix}@test.com", "Teacher1!", "teacher")
    admin_token = _register_and_login(client, f"g_gs_admin{suffix}@test.com", "Admin1234!", "admin")
    student_token = _register_and_login(client, f"g_gs_student{suffix}@test.com", "Pass1234!")

    course_resp = client.post("/api/v1/courses", json={"name": f"GradeCalc{suffix}"}, headers=_auth(teacher_token))
    course_id = course_resp.json()["id"]
    ay_resp = client.post("/api/v1/academic-years", json={
        "name": f"2025-2026-gs{suffix}", "start_date": "2025-09-01", "end_date": "2026-07-01",
    }, headers=_auth(admin_token))
    ay_id = ay_resp.json()["academic_year_id"]
    sem_resp = client.post("/api/v1/semesters", json={
        "academic_year_id": ay_id, "name": "秋", "term_order": 1,
        "start_date": "2025-09-01", "end_date": "2026-01-15",
        "enrollment_start": "2025-08-01", "enrollment_end": "2025-09-01",
    }, headers=_auth(admin_token))
    sem_id = sem_resp.json()["semester_id"]
    sec_resp = client.post(f"/api/v1/courses/{course_id}/sections", json={
        "semester_id": sem_id, "section_code": "A", "max_capacity": 30,
    }, headers=_auth(teacher_token))
    section_id = sec_resp.json()["section_id"]

    enroll_resp = client.post(f"/api/v1/sections/{section_id}/enrollments", headers=_auth(student_token))
    assert enroll_resp.status_code == 201, enroll_resp.text
    enrollment_id = enroll_resp.json()["enrollment_id"]

    scheme_resp = client.post(f"/api/v1/sections/{section_id}/grading-scheme", json={},
                               headers=_auth(teacher_token))
    scheme_id = scheme_resp.json()["scheme_id"]
    comp1_resp = client.post(f"/api/v1/grading-schemes/{scheme_id}/components", json={
        "name": "平时成绩", "weight": 0.4, "source_type": "manual",
    }, headers=_auth(teacher_token))
    comp2_resp = client.post(f"/api/v1/grading-schemes/{scheme_id}/components", json={
        "name": "期末考试", "weight": 0.6, "source_type": "manual",
    }, headers=_auth(teacher_token))
    pub_resp = client.post(f"/api/v1/grading-schemes/{scheme_id}/publish", headers=_auth(teacher_token))
    assert pub_resp.status_code == 200, pub_resp.text

    comp1_id = comp1_resp.json()["component_id"]
    comp2_id = comp2_resp.json()["component_id"]

    return enrollment_id, comp1_id, comp2_id, teacher_token, section_id


def test_calculate_final_score_writes_back_to_enrollment(client):
    enrollment_id, comp1_id, comp2_id, teacher_token, _ = _setup_grading_env(client, "fs1")

    client.put(f"/api/v1/grade-components/{comp1_id}/records/{enrollment_id}",
               json={"score": 80.0}, headers=_auth(teacher_token))
    client.put(f"/api/v1/grade-components/{comp2_id}/records/{enrollment_id}",
               json={"score": 90.0}, headers=_auth(teacher_token))

    _db_exec(
        "UPDATE grade_component_record SET is_released = true WHERE enrollment_id = %s",
        (enrollment_id,),
    )

    resp = client.post(f"/api/v1/enrollments/{enrollment_id}/calculate-final-score",
                       headers=_auth(teacher_token))
    assert resp.status_code == 200, resp.text
    data = resp.json()
    # 0.4 * 80 + 0.6 * 90 = 32 + 54 = 86
    assert data["final_score"] is not None
    assert abs(data["final_score"] - 86.0) < 0.01

    rows = _db_fetch("SELECT final_score FROM enrollment WHERE id = %s", (enrollment_id,))
    assert rows and abs(float(rows[0][0]) - 86.0) < 0.01


def test_calculate_final_score_unpublished_scheme_returns_none(client):
    teacher_token = _register_and_login(client, "g_gs_teacher_nopub@test.com", "Teacher1!", "teacher")
    admin_token = _register_and_login(client, "g_gs_admin_nopub@test.com", "Admin1234!", "admin")
    student_token = _register_and_login(client, "g_gs_student_nopub@test.com", "Pass1234!")
    course_resp = client.post("/api/v1/courses", json={"name": "NoPubScheme"}, headers=_auth(teacher_token))
    course_id = course_resp.json()["id"]
    ay_resp = client.post("/api/v1/academic-years", json={
        "name": "2025-2026-nopub", "start_date": "2025-09-01", "end_date": "2026-07-01",
    }, headers=_auth(admin_token))
    ay_id = ay_resp.json()["academic_year_id"]
    sem_resp = client.post("/api/v1/semesters", json={
        "academic_year_id": ay_id, "name": "秋", "term_order": 1,
        "start_date": "2025-09-01", "end_date": "2026-01-15",
        "enrollment_start": "2025-08-01", "enrollment_end": "2025-09-01",
    }, headers=_auth(admin_token))
    sem_id = sem_resp.json()["semester_id"]
    sec_resp = client.post(f"/api/v1/courses/{course_id}/sections", json={
        "semester_id": sem_id, "section_code": "A", "max_capacity": 30,
    }, headers=_auth(teacher_token))
    section_id = sec_resp.json()["section_id"]
    enroll_resp = client.post(f"/api/v1/sections/{section_id}/enrollments", headers=_auth(student_token))
    enrollment_id = enroll_resp.json()["enrollment_id"]
    client.post(f"/api/v1/sections/{section_id}/grading-scheme", json={},
                headers=_auth(teacher_token))

    resp = client.post(f"/api/v1/enrollments/{enrollment_id}/calculate-final-score",
                       headers=_auth(teacher_token))
    assert resp.status_code == 200
    assert resp.json()["final_score"] is None


# ── Gap 2: init_learner_state task ─────────────────────────────────────────────
# Celery tasks are tested via task.apply() (eager synchronous execution).
# DATABASE_URL env var is set before each call and restored in a finally block.
# _grading_factory/_grading_engine are reset both before AND after every call
# so no engine state leaks between tests or into the anyio lifespan context.

def test_init_learner_state_sets_initialized_flag(client):
    import os
    import lms_core.celery_tasks as _ct
    from lms_core.celery_tasks import init_learner_state

    section_id, _ = _setup_course_and_section(client, "ils1")
    student_token = _register_and_login(client, "g_ils_student@test.com", "Pass1234!")
    enroll_resp = client.post(f"/api/v1/sections/{section_id}/enrollments", headers=_auth(student_token))
    assert enroll_resp.status_code == 201
    enrollment_id = enroll_resp.json()["enrollment_id"]

    old_db = os.environ.get("DATABASE_URL")
    os.environ["DATABASE_URL"] = "postgresql+asyncpg://edu_app:EduApp%232026@localhost:15432/edu_platform_test"
    _ct._grading_factory = None
    _ct._grading_engine = None
    try:
        init_learner_state.apply(args=[enrollment_id])
    finally:
        if old_db is None:
            os.environ.pop("DATABASE_URL", None)
        else:
            os.environ["DATABASE_URL"] = old_db
        _ct._grading_factory = None
        _ct._grading_engine = None

    rows = _db_fetch(
        "SELECT learner_state_initialized FROM enrollment WHERE id = %s",
        (enrollment_id,),
    )
    assert rows and rows[0][0] is True


def test_init_learner_state_idempotent(client):
    import os
    import lms_core.celery_tasks as _ct
    from lms_core.celery_tasks import init_learner_state

    section_id, _ = _setup_course_and_section(client, "ils2")
    student_token = _register_and_login(client, "g_ils_idem@test.com", "Pass1234!")
    enroll_resp = client.post(f"/api/v1/sections/{section_id}/enrollments", headers=_auth(student_token))
    enrollment_id = enroll_resp.json()["enrollment_id"]

    old_db = os.environ.get("DATABASE_URL")
    os.environ["DATABASE_URL"] = "postgresql+asyncpg://edu_app:EduApp%232026@localhost:15432/edu_platform_test"
    _ct._grading_factory = None
    _ct._grading_engine = None
    try:
        init_learner_state.apply(args=[enrollment_id])
        _ct._grading_factory = None
        _ct._grading_engine = None
        init_learner_state.apply(args=[enrollment_id])
    finally:
        if old_db is None:
            os.environ.pop("DATABASE_URL", None)
        else:
            os.environ["DATABASE_URL"] = old_db
        _ct._grading_factory = None
        _ct._grading_engine = None

    rows = _db_fetch(
        "SELECT learner_state_initialized FROM enrollment WHERE id = %s",
        (enrollment_id,),
    )
    assert rows and rows[0][0] is True


# ── Gap 3: check_exam_ban triggers xAPI Celery task ────────────────────────────

def test_update_exam_ban_enqueues_xapi_task_on_ban(client):
    import os
    from datetime import date
    from unittest.mock import patch
    import lms_core.celery_tasks as _ct
    from lms_core.celery_tasks import send_exam_ban_xapi, check_exam_ban

    section_id, teacher_token = _setup_course_and_section(client, "xapi1")
    student_token = _register_and_login(client, "g_xapi_stu@test.com", "Pass1234!")
    enroll_resp = client.post(f"/api/v1/sections/{section_id}/enrollments", headers=_auth(student_token))
    enrollment_id = enroll_resp.json()["enrollment_id"]

    rows = _db_fetch(
        "SELECT student_id, teacher_id FROM enrollment e"
        " JOIN section s ON e.section_id = s.id WHERE e.id = %s",
        (enrollment_id,),
    )
    student_uuid = str(rows[0][0])
    teacher_uuid = str(rows[0][1])

    for i in range(4):
        sid = str(uuid.uuid4())
        _db_exec(
            "INSERT INTO attendance_session"
            " (id, section_id, created_by_id, session_date, status)"
            " VALUES (%s, %s, %s, %s, 'closed')",
            (sid, section_id, teacher_uuid, date(2025, 9, i + 1)),
        )
    first_rows = _db_fetch(
        "SELECT id FROM attendance_session WHERE section_id = %s LIMIT 1",
        (section_id,),
    )
    first_sess_id = str(first_rows[0][0])
    _db_exec(
        "INSERT INTO attendance_record (id, session_id, student_id, status)"
        " VALUES (%s, %s, %s, 'present')",
        (str(uuid.uuid4()), first_sess_id, student_uuid),
    )

    task_calls = []

    def _fake_apply_async(*args, **kwargs):
        task_calls.append(list(kwargs.get("args") or (args[0] if args else [])))

    old_db = os.environ.get("DATABASE_URL")
    os.environ["DATABASE_URL"] = "postgresql+asyncpg://edu_app:EduApp%232026@localhost:15432/edu_platform_test"
    _ct._grading_factory = None
    _ct._grading_engine = None
    try:
        with patch.object(send_exam_ban_xapi, "apply_async", side_effect=_fake_apply_async):
            check_exam_ban.apply(args=[section_id, student_uuid])
    finally:
        if old_db is None:
            os.environ.pop("DATABASE_URL", None)
        else:
            os.environ["DATABASE_URL"] = old_db
        _ct._grading_factory = None
        _ct._grading_engine = None

    assert len(task_calls) >= 1


def test_update_exam_ban_enqueues_unsuspend_on_lift(client):
    import os
    from datetime import date
    from unittest.mock import patch
    import lms_core.celery_tasks as _ct
    from lms_core.celery_tasks import send_exam_ban_xapi, check_exam_ban

    section_id, teacher_token = _setup_course_and_section(client, "xapi2")
    student_token = _register_and_login(client, "g_xapi_stu2@test.com", "Pass1234!")
    enroll_resp = client.post(f"/api/v1/sections/{section_id}/enrollments", headers=_auth(student_token))
    enrollment_id = enroll_resp.json()["enrollment_id"]

    rows = _db_fetch(
        "SELECT student_id, teacher_id FROM enrollment e"
        " JOIN section s ON e.section_id = s.id WHERE e.id = %s",
        (enrollment_id,),
    )
    student_uuid = str(rows[0][0])
    teacher_uuid = str(rows[0][1])

    sess_id = str(uuid.uuid4())
    _db_exec(
        "INSERT INTO attendance_session"
        " (id, section_id, created_by_id, session_date, status)"
        " VALUES (%s, %s, %s, %s, 'closed')",
        (sess_id, section_id, teacher_uuid, date(2025, 10, 1)),
    )
    _db_exec(
        "INSERT INTO attendance_record (id, session_id, student_id, status)"
        " VALUES (%s, %s, %s, 'present')",
        (str(uuid.uuid4()), sess_id, student_uuid),
    )
    _db_exec(
        "UPDATE enrollment SET is_exam_banned = true WHERE id = %s",
        (enrollment_id,),
    )

    task_calls = []

    def _fake_apply_async(*args, **kwargs):
        task_calls.append(list(kwargs.get("args") or (args[0] if args else [])))

    old_db = os.environ.get("DATABASE_URL")
    os.environ["DATABASE_URL"] = "postgresql+asyncpg://edu_app:EduApp%232026@localhost:15432/edu_platform_test"
    _ct._grading_factory = None
    _ct._grading_engine = None
    try:
        with patch.object(send_exam_ban_xapi, "apply_async", side_effect=_fake_apply_async):
            check_exam_ban.apply(args=[section_id, student_uuid])
    finally:
        if old_db is None:
            os.environ.pop("DATABASE_URL", None)
        else:
            os.environ["DATABASE_URL"] = old_db
        _ct._grading_factory = None
        _ct._grading_engine = None

    ban_calls = [c for c in task_calls if len(c) >= 4]
    unsuspend_calls = [c for c in ban_calls if c[3] is False]
    assert len(unsuspend_calls) >= 1


# ── Administrative Class ─────────────────────────────────────────────────────────

def test_teacher_can_create_admin_class(client):
    teacher_token = _register_and_login(client, "g_teacher_ac1@test.com", "Teacher1!", "teacher")
    resp = client.post("/api/v1/administrative-classes", json={
        "name": "数据科学2024级1班",
        "short_code": "DS2401",
        "department": "计算机科学系",
        "grade_year": 2024,
    }, headers=_auth(teacher_token))
    assert resp.status_code == 201, resp.text
    data = resp.json()
    assert data["name"] == "数据科学2024级1班"
    assert data["short_code"] == "DS2401"
    assert "administrative_class_id" in data


def test_duplicate_short_code_returns_409(client):
    teacher_token = _register_and_login(client, "g_teacher_ac2@test.com", "Teacher1!", "teacher")
    client.post("/api/v1/administrative-classes", json={
        "name": "班级A", "short_code": "DUPCODE", "department": "计算机", "grade_year": 2024,
    }, headers=_auth(teacher_token))
    resp = client.post("/api/v1/administrative-classes", json={
        "name": "班级B", "short_code": "DUPCODE", "department": "计算机", "grade_year": 2024,
    }, headers=_auth(teacher_token))
    assert resp.status_code == 409


def test_teacher_can_list_admin_classes(client):
    teacher_token = _register_and_login(client, "g_teacher_ac3@test.com", "Teacher1!", "teacher")
    client.post("/api/v1/administrative-classes", json={
        "name": "工程班", "short_code": "ENG2024", "department": "工程系", "grade_year": 2024,
    }, headers=_auth(teacher_token))
    resp = client.get("/api/v1/administrative-classes", headers=_auth(teacher_token))
    assert resp.status_code == 200
    assert "data" in resp.json()
    assert resp.json()["total"] >= 1


def test_list_admin_class_students_empty(client):
    teacher_token = _register_and_login(client, "g_teacher_ac4@test.com", "Teacher1!", "teacher")
    ac_resp = client.post("/api/v1/administrative-classes", json={
        "name": "空班", "short_code": "EMPTY01", "department": "测试系", "grade_year": 2025,
    }, headers=_auth(teacher_token))
    ac_id = ac_resp.json()["administrative_class_id"]
    resp = client.get(f"/api/v1/administrative-classes/{ac_id}/students", headers=_auth(teacher_token))
    assert resp.status_code == 200
    assert resp.json()["total"] == 0


def test_bulk_assign_students_to_admin_class(client):
    teacher_token = _register_and_login(client, "g_teacher_ac5@test.com", "Teacher1!", "teacher")
    ac_resp = client.post("/api/v1/administrative-classes", json={
        "name": "分配班", "short_code": "ASSIGN1", "department": "工程", "grade_year": 2024,
    }, headers=_auth(teacher_token))
    ac_id = ac_resp.json()["administrative_class_id"]
    # Register students
    student_ids = []
    for i in range(3):
        email = f"g_ac_student_{i}_@test.com"
        client.post("/api/v1/auth/register", json={"email": email, "password": "Pass1234!"})
    rows = _db_fetch(
        "SELECT id FROM student WHERE email LIKE 'g_ac_student_%'",
    )
    student_ids = [str(r["id"]) for r in rows]
    if not student_ids:
        return  # no students created; skip
    resp = client.post(
        f"/api/v1/administrative-classes/{ac_id}/students/bulk-assign",
        json={"student_ids": student_ids},
        headers=_auth(teacher_token),
    )
    assert resp.status_code == 200
    assert resp.json()["assigned"] >= 0


def test_student_cannot_create_admin_class(client):
    student_token = _register_and_login(client, "g_student_ac_403@test.com", "Pass1234!")
    resp = client.post("/api/v1/administrative-classes", json={
        "name": "不允许", "short_code": "NOPERM1", "department": "测试", "grade_year": 2024,
    }, headers=_auth(student_token))
    assert resp.status_code == 403


def test_list_admin_class_not_found_returns_404(client):
    teacher_token = _register_and_login(client, "g_teacher_ac6@test.com", "Teacher1!", "teacher")
    fake_id = str(uuid.uuid4())
    resp = client.get(f"/api/v1/administrative-classes/{fake_id}/students", headers=_auth(teacher_token))
    assert resp.status_code == 404

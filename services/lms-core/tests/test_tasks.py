"""Celery task logic tests — no HTTP client, no anyio lifespan.

Each test calls task.apply(args=[...]) for synchronous in-process execution.
DB setup and assertions use db_exec / db_fetch from conftest (psycopg2, sync).

Design constraints:
- No TestClient, no asyncio.run() in test bodies.
- task_db_url fixture sets DATABASE_URL env var and resets the module-level
  engine/factory cache so no engine state bleeds between tests.
- conftest autouse clean_db_per_test truncates all tables after each test.
"""
from __future__ import annotations

import os
import uuid
from datetime import date
from unittest.mock import patch

import bcrypt
import pytest

from conftest import db_exec, db_fetch

# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------

_TEST_DB_URL = "postgresql+asyncpg://edu_app:EduApp%232026@localhost:15432/edu_platform_test"

# Default attendance_threshold on SectionModel is 0.75 (75%).
# Tests that need ban-triggering use 1-in-4 attendance (25%) which is below threshold.
# Tests that need ban-clearing use 1-in-1 attendance (100%) which is above threshold.


# ---------------------------------------------------------------------------
# Helpers — synchronous psycopg2 DB fixtures
# ---------------------------------------------------------------------------

def _new_id() -> str:
    return str(uuid.uuid4())


def _insert_student(email: str, password: str = "Test1234!", role: str = "student") -> str:
    """Insert a student row and return its UUID string."""
    uid = _new_id()
    pw_hash = bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()
    trust = 3 if role in ("teacher", "admin") else 1
    db_exec(
        "INSERT INTO student (id, email, password_hash, role, trust_level,"
        " reputation_score, profile_json)"
        " VALUES (%s, %s, %s, %s, %s, 0, '{}')",
        (uid, email, pw_hash, role, trust),
    )
    return uid


def _insert_course(teacher_id: str, name: str = "Test Course") -> str:
    cid = _new_id()
    db_exec(
        "INSERT INTO course (id, name, teacher_id) VALUES (%s, %s, %s)",
        (cid, name, teacher_id),
    )
    return cid


def _insert_academic_year(admin_id: str, name: str = "2025-2026") -> str:
    # academic_year has no created_by_id column in the current schema
    ay_id = _new_id()
    db_exec(
        "INSERT INTO academic_year (id, name, start_date, end_date)"
        " VALUES (%s, %s, %s, %s)",
        (ay_id, name, date(2025, 9, 1), date(2026, 7, 1)),
    )
    return ay_id


def _insert_semester(ay_id: str, created_by_id: str, name: str = "秋季") -> str:
    # semester has no created_by_id column in the current schema
    sem_id = _new_id()
    db_exec(
        "INSERT INTO semester (id, academic_year_id, name, term_order,"
        " start_date, end_date, enrollment_start, enrollment_end)"
        " VALUES (%s, %s, %s, 1, %s, %s, %s, %s)",
        (sem_id, ay_id, name,
         date(2025, 9, 1), date(2026, 1, 15),
         date(2025, 8, 1), date(2025, 9, 1)),
    )
    return sem_id


def _insert_section(course_id: str, semester_id: str, teacher_id: str,
                    section_code: str = "A") -> str:
    sec_id = _new_id()
    db_exec(
        "INSERT INTO section (id, course_id, semester_id, section_code,"
        " max_capacity, current_enrollment, teacher_id, attendance_threshold)"
        " VALUES (%s, %s, %s, %s, 30, 0, %s, 0.75)",
        (sec_id, course_id, semester_id, section_code, teacher_id),
    )
    return sec_id


def _insert_enrollment(student_id: str, section_id: str) -> str:
    enr_id = _new_id()
    db_exec(
        "INSERT INTO enrollment (id, student_id, section_id, status,"
        " is_exam_banned, exam_ban_override, learner_state_initialized)"
        " VALUES (%s, %s, %s, 'enrolled', false, false, false)",
        (enr_id, student_id, section_id),
    )
    db_exec(
        "UPDATE section SET current_enrollment = current_enrollment + 1 WHERE id = %s",
        (section_id,),
    )
    return enr_id


def _insert_grading_scheme(section_id: str) -> str:
    scheme_id = _new_id()
    db_exec(
        "INSERT INTO grading_scheme (id, section_id, name, is_published)"
        " VALUES (%s, %s, %s, false)",
        (scheme_id, section_id, "标准方案"),
    )
    return scheme_id


def _insert_grade_component(scheme_id: str, name: str, weight: float,
                             source_type: str = "manual") -> str:
    comp_id = _new_id()
    db_exec(
        "INSERT INTO grade_component (id, scheme_id, name, weight, source_type, is_leaf)"
        " VALUES (%s, %s, %s, %s, %s, true)",
        (comp_id, scheme_id, name, weight, source_type),
    )
    return comp_id


def _publish_scheme(scheme_id: str) -> None:
    db_exec(
        "UPDATE grading_scheme SET is_published = true, total_weight_check = 1.0"
        " WHERE id = %s",
        (scheme_id,),
    )


def _insert_grade_component_record(component_id: str, enrollment_id: str,
                                    score: float, is_released: bool = True) -> str:
    rec_id = _new_id()
    db_exec(
        "INSERT INTO grade_component_record"
        " (id, component_id, enrollment_id, score, is_released)"
        " VALUES (%s, %s, %s, %s, %s)",
        (rec_id, component_id, enrollment_id, score, is_released),
    )
    return rec_id


def _insert_attendance_session(section_id: str, teacher_id: str,
                                session_date: date, status: str = "closed") -> str:
    sess_id = _new_id()
    db_exec(
        "INSERT INTO attendance_session"
        " (id, section_id, created_by_id, session_date, status)"
        " VALUES (%s, %s, %s, %s, %s)",
        (sess_id, section_id, teacher_id, session_date, status),
    )
    return sess_id


def _insert_attendance_record(session_id: str, student_id: str,
                               status: str = "present") -> str:
    rec_id = _new_id()
    db_exec(
        "INSERT INTO attendance_record (id, session_id, student_id, status)"
        " VALUES (%s, %s, %s, %s)",
        (rec_id, session_id, student_id, status),
    )
    return rec_id


def _build_minimal_section(suffix: str = "") -> tuple[str, str, str]:
    """Return (section_id, teacher_id, student_id) with all scaffolding in place."""
    teacher_id = _insert_student(f"task_teacher_{suffix}@test.com", role="teacher")
    admin_id = _insert_student(f"task_admin_{suffix}@test.com", role="admin")
    student_id = _insert_student(f"task_student_{suffix}@test.com")
    course_id = _insert_course(teacher_id, name=f"Task Course {suffix}")
    ay_id = _insert_academic_year(admin_id, name=f"AY-tasks-{suffix}")
    sem_id = _insert_semester(ay_id, admin_id, name=f"Sem-{suffix}")
    section_id = _insert_section(course_id, sem_id, teacher_id)
    return section_id, teacher_id, student_id


# ---------------------------------------------------------------------------
# task_db_url fixture
# ---------------------------------------------------------------------------

@pytest.fixture
def task_db_url():
    """Set DATABASE_URL env var and reset celery_tasks engine cache before/after each test.

    This prevents any async engine created by a previous task.apply() call from
    leaking into the next test or into the anyio TestClient lifespan context.
    """
    import lms_core.celery_tasks as _ct

    old_db = os.environ.get("DATABASE_URL")
    os.environ["DATABASE_URL"] = _TEST_DB_URL
    _ct._grading_factory = None
    _ct._grading_engine = None

    yield

    if old_db is None:
        os.environ.pop("DATABASE_URL", None)
    else:
        os.environ["DATABASE_URL"] = old_db
    _ct._grading_factory = None
    _ct._grading_engine = None


# ---------------------------------------------------------------------------
# Tests: init_learner_state
# ---------------------------------------------------------------------------

def test_init_learner_state_sets_initialized_flag(task_db_url):
    """init_learner_state sets learner_state_initialized=True on the enrollment."""
    from lms_core.celery_tasks import init_learner_state

    section_id, _, student_id = _build_minimal_section("ils1")
    enrollment_id = _insert_enrollment(student_id, section_id)

    init_learner_state.apply(args=[enrollment_id])

    rows = db_fetch(
        "SELECT learner_state_initialized FROM enrollment WHERE id = %s",
        (enrollment_id,),
    )
    assert rows, "Enrollment row not found"
    assert rows[0][0] is True


def test_init_learner_state_idempotent(task_db_url):
    """Calling init_learner_state twice does not raise and leaves the flag True."""
    import lms_core.celery_tasks as _ct
    from lms_core.celery_tasks import init_learner_state

    section_id, _, student_id = _build_minimal_section("ils2")
    enrollment_id = _insert_enrollment(student_id, section_id)

    init_learner_state.apply(args=[enrollment_id])

    # Reset factory between calls to simulate a second worker invocation.
    _ct._grading_factory = None
    _ct._grading_engine = None

    init_learner_state.apply(args=[enrollment_id])

    rows = db_fetch(
        "SELECT learner_state_initialized FROM enrollment WHERE id = %s",
        (enrollment_id,),
    )
    assert rows and rows[0][0] is True


# ---------------------------------------------------------------------------
# Tests: check_exam_ban
# ---------------------------------------------------------------------------

def test_check_exam_ban_triggers_ban_when_attendance_below_threshold(task_db_url):
    """check_exam_ban sets is_exam_banned=True and enqueues send_exam_ban_xapi
    when a student's attendance rate falls below the section threshold.

    Setup: 4 sessions total, student present at only 1 (rate=0.25 < 0.75).
    """
    from lms_core.celery_tasks import send_exam_ban_xapi, check_exam_ban

    section_id, teacher_id, student_id = _build_minimal_section("ban1")
    enrollment_id = _insert_enrollment(student_id, section_id)

    # Insert 4 closed sessions; student attends only the first.
    sess_ids = [
        _insert_attendance_session(section_id, teacher_id, date(2025, 9, i + 1))
        for i in range(4)
    ]
    _insert_attendance_record(sess_ids[0], student_id, status="present")

    xapi_calls = []

    def _capture_apply_async(*args, **kwargs):
        xapi_calls.append(kwargs.get("args") or (args[0] if args else []))

    with patch.object(send_exam_ban_xapi, "apply_async", side_effect=_capture_apply_async):
        check_exam_ban.apply(args=[section_id, student_id])

    # Verify DB state.
    rows = db_fetch(
        "SELECT is_exam_banned FROM enrollment WHERE id = %s",
        (enrollment_id,),
    )
    assert rows and rows[0][0] is True, "Expected is_exam_banned=True"

    # Verify xAPI task was enqueued with is_banned=True.
    assert len(xapi_calls) >= 1
    # args: [student_id, section_id, course_id, is_banned, rate, threshold]
    assert xapi_calls[0][3] is True


def test_check_exam_ban_sends_unsuspend_xapi_when_ban_cleared(task_db_url):
    """check_exam_ban clears is_exam_banned and enqueues send_exam_ban_xapi with
    is_banned=False when attendance recovers above the threshold.

    Setup: 1 session total, student present (rate=1.0 >= 0.75), but enrollment
    starts with is_exam_banned=True to simulate a previously banned student.
    """
    from lms_core.celery_tasks import send_exam_ban_xapi, check_exam_ban

    section_id, teacher_id, student_id = _build_minimal_section("ban2")
    enrollment_id = _insert_enrollment(student_id, section_id)

    # Pre-set the ban flag to simulate a previously banned student.
    db_exec(
        "UPDATE enrollment SET is_exam_banned = true WHERE id = %s",
        (enrollment_id,),
    )

    # Insert 1 closed session; student is present (attendance rate = 100%).
    sess_id = _insert_attendance_session(section_id, teacher_id, date(2025, 10, 1))
    _insert_attendance_record(sess_id, student_id, status="present")

    xapi_calls = []

    def _capture_apply_async(*args, **kwargs):
        xapi_calls.append(kwargs.get("args") or (args[0] if args else []))

    with patch.object(send_exam_ban_xapi, "apply_async", side_effect=_capture_apply_async):
        check_exam_ban.apply(args=[section_id, student_id])

    # Verify DB: ban cleared.
    rows = db_fetch(
        "SELECT is_exam_banned FROM enrollment WHERE id = %s",
        (enrollment_id,),
    )
    assert rows and rows[0][0] is False, "Expected is_exam_banned=False after ban cleared"

    # Verify xAPI task was enqueued with is_banned=False (unsuspend).
    assert len(xapi_calls) >= 1
    unsuspend_calls = [c for c in xapi_calls if len(c) >= 4 and c[3] is False]
    assert len(unsuspend_calls) >= 1, "Expected at least one unsuspend xAPI call"


# ---------------------------------------------------------------------------
# Tests: calculate_final_score
# ---------------------------------------------------------------------------

def test_calculate_final_score_writes_weighted_sum_to_enrollment(task_db_url):
    """calculate_final_score task writes the correct weighted sum back to enrollment.

    Two components: weight=0.4 score=80, weight=0.6 score=90.
    Expected: 0.4*80 + 0.6*90 = 32 + 54 = 86.0
    """
    from lms_core.celery_tasks import calculate_final_score

    section_id, _, student_id = _build_minimal_section("cfs1")
    enrollment_id = _insert_enrollment(student_id, section_id)

    scheme_id = _insert_grading_scheme(section_id)
    comp1_id = _insert_grade_component(scheme_id, "平时成绩", 0.4)
    comp2_id = _insert_grade_component(scheme_id, "期末考试", 0.6)
    _publish_scheme(scheme_id)

    _insert_grade_component_record(comp1_id, enrollment_id, score=80.0, is_released=True)
    _insert_grade_component_record(comp2_id, enrollment_id, score=90.0, is_released=True)

    calculate_final_score.apply(args=[enrollment_id])

    rows = db_fetch(
        "SELECT final_score FROM enrollment WHERE id = %s",
        (enrollment_id,),
    )
    assert rows, "Enrollment row not found after calculate_final_score"
    assert rows[0][0] is not None, "final_score should not be NULL"
    assert abs(float(rows[0][0]) - 86.0) < 0.01, (
        f"Expected 86.0, got {rows[0][0]}"
    )


def test_calculate_final_score_skips_unreleased_records(task_db_url):
    """calculate_final_score only includes released grade_component_records.

    If both records are unreleased, the weighted sum should be 0.0 (no released
    scores contribute).
    """
    from lms_core.celery_tasks import calculate_final_score

    section_id, _, student_id = _build_minimal_section("cfs2")
    enrollment_id = _insert_enrollment(student_id, section_id)

    scheme_id = _insert_grading_scheme(section_id)
    comp1_id = _insert_grade_component(scheme_id, "平时成绩", 0.4)
    comp2_id = _insert_grade_component(scheme_id, "期末考试", 0.6)
    _publish_scheme(scheme_id)

    # Insert records with is_released=False.
    _insert_grade_component_record(comp1_id, enrollment_id, score=80.0, is_released=False)
    _insert_grade_component_record(comp2_id, enrollment_id, score=90.0, is_released=False)

    calculate_final_score.apply(args=[enrollment_id])

    rows = db_fetch(
        "SELECT final_score FROM enrollment WHERE id = %s",
        (enrollment_id,),
    )
    assert rows
    # No released records: final_score should be 0.0 (sum of zero contributions).
    assert abs(float(rows[0][0]) - 0.0) < 0.01, (
        f"Expected 0.0 with no released records, got {rows[0][0]}"
    )

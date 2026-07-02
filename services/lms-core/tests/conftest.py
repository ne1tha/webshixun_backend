"""Session-level conftest: openGauss patch + per-module DB cleanup."""
from __future__ import annotations

import asyncio
import uuid
import bcrypt
import pytest
import asyncpg


_OG_HOST = "localhost"
_OG_PORT = 15432
_OG_USER = "edu_app"
_OG_PASS = "EduApp#2026"
_OG_DB = "edu_platform_test"

# Tables to truncate between test modules (in dependency-safe order)
_TRUNCATE_TABLES = [
    "node_proposal_vote", "node_proposal", "peer_review_answer", "peer_review",
    "content_report", "annotation", "discussion_post", "discussion_thread",
    "resource_similarity", "video_event", "feedback_interaction", "grade_record",
    "submission", "task", "review_item", "resource", "learner_state",
    "knowledge_prerequisite", "knowledge_concept", "notification_log",
    "xapi_statements", "refresh_token",
    # G-package tables
    "lesson_unlock_state", "section_profile_snapshot",
    "grade_component_record", "grade_component", "grading_scheme",
    "attendance_amendment_request", "attendance_record", "attendance_session",
    "group_membership", "group", "enrollment_ban_log", "learner_course_state",
    "enrollment", "student_profile", "question", "question_bank",
    "section",
    "administrative_class", "semester", "academic_year",
    "course", "student",
]


async def _truncate_all() -> None:
    conn = await asyncpg.connect(
        host=_OG_HOST, port=_OG_PORT, user=_OG_USER,
        password=_OG_PASS, database=_OG_DB,
    )
    try:
        tables = ", ".join(f'"{t}"' for t in _TRUNCATE_TABLES)
        await conn.execute(f"TRUNCATE {tables} CASCADE")
    finally:
        await conn.close()


async def _insert_privileged_user(email: str, password: str, role: str) -> str:
    """Insert a teacher/admin account directly via asyncpg, bypassing the public register endpoint."""
    conn = await asyncpg.connect(
        host=_OG_HOST, port=_OG_PORT, user=_OG_USER,
        password=_OG_PASS, database=_OG_DB,
    )
    try:
        # Check if already exists
        existing = await conn.fetchrow("SELECT id FROM student WHERE email=$1", email)
        if existing:
            return str(existing["id"])
        uid = str(uuid.uuid4())
        pw_hash = bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()
        trust = 3 if role in ("teacher", "admin") else 1
        await conn.execute(
            """INSERT INTO student (id, email, password_hash, role, trust_level, reputation_score, profile_json)
               VALUES ($1, $2, $3, $4, $5, 0, '{}')""",
            uid, email, pw_hash, role, trust,
        )
        return uid
    finally:
        await conn.close()


def create_privileged_user(email: str, password: str, role: str = "teacher") -> str:
    """Synchronous wrapper — use in test setup to create teacher/admin accounts."""
    return asyncio.run(_insert_privileged_user(email, password, role))


@pytest.fixture(scope="module", autouse=True)
def clean_db_between_modules():
    """Truncate all business tables before each test module runs."""
    asyncio.run(_truncate_all())
    yield


async def _db_exec_async(sql: str, params: tuple = ()) -> None:
    conn = await asyncpg.connect(
        host=_OG_HOST, port=_OG_PORT, user=_OG_USER,
        password=_OG_PASS, database=_OG_DB,
    )
    try:
        # asyncpg uses $1/$2 placeholders; convert %s if needed
        pg_sql = sql.replace("%s", "$1") if params and sql.count("%s") == 1 else sql
        if params and sql.count("%s") > 1:
            for i, _ in enumerate(params, start=1):
                pg_sql = pg_sql.replace("%s", f"${i}", 1)
        await conn.execute(pg_sql, *params)
    finally:
        await conn.close()


async def _db_fetch_async(sql: str, params: tuple = ()) -> list[dict]:
    conn = await asyncpg.connect(
        host=_OG_HOST, port=_OG_PORT, user=_OG_USER,
        password=_OG_PASS, database=_OG_DB,
    )
    try:
        pg_sql = sql.replace("%s", "$1") if params and sql.count("%s") == 1 else sql
        if params and sql.count("%s") > 1:
            for i, _ in enumerate(params, start=1):
                pg_sql = pg_sql.replace("%s", f"${i}", 1)
        rows = await conn.fetch(pg_sql, *params)
        return rows  # Return asyncpg.Record objects (support both dict and index access)
    finally:
        await conn.close()


def db_exec(sql: str, params: tuple = ()) -> None:
    """Synchronous helper: execute a DML statement against the test database."""
    asyncio.run(_db_exec_async(sql, params))


def db_fetch(sql: str, params: tuple = ()) -> list[dict]:
    """Synchronous helper: fetch rows from the test database."""
    return asyncio.run(_db_fetch_async(sql, params))

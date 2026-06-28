"""Session-level conftest: openGauss cleanup + per-test app/client with JWT."""
from __future__ import annotations

import asyncio
import os
import sys
import uuid
from pathlib import Path

import asyncpg
import bcrypt
import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient

# ── sys.path ─────────────────────────────────────────────────────────────────
_SERVICE_ROOT = Path(__file__).resolve().parents[1]
_SERVICE_ROOT_S = os.fspath(_SERVICE_ROOT)
if _SERVICE_ROOT_S in sys.path:
    sys.path.remove(_SERVICE_ROOT_S)
sys.path.insert(0, _SERVICE_ROOT_S)

# ── DB constants ──────────────────────────────────────────────────────────────
_OG_HOST = "localhost"
_OG_PORT = 15432
_OG_USER = "edu_app"
_OG_PASS = "EduApp#2026"
_OG_DB = "edu_platform"

_TRUNCATE_TABLES = [
    "peer_review_answer", "peer_review",
    "content_report", "annotation", "discussion_post", "discussion_thread",
    "resource_similarity", "video_event", "feedback_interaction", "grade_record",
    "submission", "task", "review_item", "resource", "learner_state",
    "knowledge_prerequisite", "knowledge_concept", "notification_log",
    "xapi_statements", "refresh_token", "course", "student",
]

# ── RSA key pair (test-only) ──────────────────────────────────────────────────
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

_TEST_SETTINGS = {
    "JWT_PRIVATE_KEY": PRIVATE_KEY,
    "JWT_PUBLIC_KEY": PUBLIC_KEY,
    "JWT_ISSUER": "edu-platform-test",
    "JWT_AUDIENCE": "edu-platform-clients",
    "DATABASE_URL": "postgresql+asyncpg://edu_app:EduApp%232026@localhost:15432/edu_platform",
    "CELERY_BROKER_URL": "redis://localhost:16379/0",
    "REDIS_URL": "redis://localhost:16379/0",
    "INTERNAL_API_KEY": "test-internal-secret",
}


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
    conn = await asyncpg.connect(
        host=_OG_HOST, port=_OG_PORT, user=_OG_USER,
        password=_OG_PASS, database=_OG_DB,
    )
    try:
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
    return asyncio.run(_insert_privileged_user(email, password, role))


@pytest.fixture(scope="module", autouse=True)
def clean_db_between_modules():
    asyncio.run(_truncate_all())
    yield


@pytest_asyncio.fixture
async def client():
    from discussion_service.main import create_app
    app = create_app(settings_override=_TEST_SETTINGS)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as c:
        yield c

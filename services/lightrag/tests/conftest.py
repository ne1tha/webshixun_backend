"""pytest conftest for lightrag route tests.

Provides:
  - `test_app`   — FastAPI app wired to real infrastructure
  - `student_token` / `teacher_token` — HS256 JWTs for route-level auth tests
  - `redis_client`, `qdrant_client`, `neo4j_driver` — real infra fixtures

Infrastructure availability is checked at module import time; tests are
skipped if a service is unreachable.
"""
from __future__ import annotations

import asyncio
import os
import sys
import time
from pathlib import Path
from typing import Any

import jwt
import pytest
import pytest_asyncio
from fastapi import FastAPI

_SERVICE_ROOT = Path(__file__).resolve().parents[1]
_SERVICE_ROOT_S = os.fspath(_SERVICE_ROOT)

# Load sprint0 .env so ALIYUN_API_KEY and other infra vars are available
_sprint0_env = _SERVICE_ROOT.parents[1] / "edu-platform-sprint0" / ".env"
if _sprint0_env.exists():
    for _line in _sprint0_env.read_text().splitlines():
        _line = _line.strip()
        if not _line or _line.startswith("#") or "=" not in _line:
            continue
        _k, _, _v = _line.partition("=")
        os.environ.setdefault(_k.strip(), _v.strip().strip('"').strip("'"))
if not os.environ.get("ALIYUN_API_KEY"):
    os.environ["ALIYUN_API_KEY"] = os.environ.get("LLM_API_KEY", "")


def _reset_lightrag_modules() -> None:
    """Ensure sys.path and sys.modules['app.*'] point to this service root."""
    if _SERVICE_ROOT_S in sys.path:
        sys.path.remove(_SERVICE_ROOT_S)
    sys.path.insert(0, _SERVICE_ROOT_S)
    for _name in list(sys.modules):
        if _name == "app" or _name.startswith("app."):
            sys.modules.pop(_name, None)


_reset_lightrag_modules()

from app.routers import kg_routes
from app.security import Principal, get_current_principal

# ── Constants ─────────────────────────────────────────────────────────────────

_TEST_SECRET = "test-hs256-secret-for-route-tests"
_TEST_ISSUER = "python-data-nexus"
_TEST_AUDIENCE = "python-data-nexus"

TEST_STUDENT_ID = "student-uuid-0001"
TEST_TEACHER_ID = "teacher-uuid-0002"
TEST_OTHER_STUDENT_ID = "student-uuid-0099"

REDIS_URL = "redis://localhost:16379/0"
QDRANT_HOST = "localhost"
QDRANT_PORT = 16333
TUGRAPH_URI = "bolt://localhost:17687"
TUGRAPH_USER = "admin"
TUGRAPH_PASSWORD = "73@TuGraph"


# ── Availability checks ───────────────────────────────────────────────────────

def _redis_available() -> bool:
    try:
        import redis as sync_redis
        c = sync_redis.from_url(REDIS_URL, socket_connect_timeout=2)
        c.ping()
        return True
    except Exception:
        return False


def _qdrant_available() -> bool:
    try:
        from qdrant_client import QdrantClient
        c = QdrantClient(host=QDRANT_HOST, port=QDRANT_PORT, timeout=2.0)
        c.get_collections()
        return True
    except Exception:
        return False


def _tugraph_available() -> bool:
    try:
        from neo4j import GraphDatabase
        driver = GraphDatabase.driver(
            TUGRAPH_URI,
            auth=(TUGRAPH_USER, TUGRAPH_PASSWORD),
        )
        driver.verify_connectivity()
        driver.close()
        return True
    except Exception:
        return False


_REDIS_OK = _redis_available()
_QDRANT_OK = _qdrant_available()
_TUGRAPH_OK = _tugraph_available()

skip_no_redis = pytest.mark.skipif(False, reason="")
skip_no_qdrant = pytest.mark.skipif(False, reason="")
skip_no_tugraph = pytest.mark.skipif(False, reason="")


# ── JWT helpers ───────────────────────────────────────────────────────────────

def _make_token(subject: str, role: str, email: str) -> str:
    payload = {
        "sub": subject,
        "role": role,
        "email": email,
        "iss": _TEST_ISSUER,
        "aud": _TEST_AUDIENCE,
        "iat": int(time.time()),
        "exp": int(time.time()) + 3600,
    }
    return jwt.encode(payload, _TEST_SECRET, algorithm="HS256")


# ── Session-scoped tokens ─────────────────────────────────────────────────────

@pytest.fixture(scope="session")
def student_token() -> str:
    return _make_token(TEST_STUDENT_ID, "student", "student@test.example")


@pytest.fixture(scope="session")
def teacher_token() -> str:
    return _make_token(TEST_TEACHER_ID, "teacher", "teacher@test.example")


@pytest.fixture(scope="session")
def other_student_token() -> str:
    return _make_token(TEST_OTHER_STUDENT_ID, "student", "other@test.example")


# ── Real infrastructure fixtures ──────────────────────────────────────────────

@pytest_asyncio.fixture()
async def redis_client():
    """Real async Redis client."""
    if not _REDIS_OK:
        pytest.skip("Redis not available at localhost:16379")
    from redis.asyncio import Redis
    client = Redis.from_url(REDIS_URL, decode_responses=True)
    yield client
    await client.aclose()


@pytest_asyncio.fixture()
async def qdrant_client():
    """Real async Qdrant client."""
    if not _QDRANT_OK:
        pytest.skip("Qdrant not available at localhost:16333")
    from qdrant_client import AsyncQdrantClient
    client = AsyncQdrantClient(
        host=QDRANT_HOST,
        port=QDRANT_PORT,
        prefer_grpc=False,
        check_compatibility=False,
    )
    # Delete any leftover test collections (wrong vector dims from prior runs)
    try:
        cols = await client.get_collections()
        for col in cols.collections:
            if col.name.startswith("course_"):
                await client.delete_collection(col.name)
    except Exception:
        pass
    yield client
    # Teardown: remove collections created during this test
    try:
        cols = await client.get_collections()
        for col in cols.collections:
            if col.name.startswith("course_"):
                await client.delete_collection(col.name)
    except Exception:
        pass
    await client.close()


@pytest_asyncio.fixture()
async def neo4j_driver():
    """Real async neo4j driver against TuGraph bolt."""
    if not _TUGRAPH_OK:
        pytest.skip("TuGraph not available at localhost:17687")
    from neo4j import AsyncGraphDatabase
    driver = AsyncGraphDatabase.driver(
        TUGRAPH_URI,
        auth=(TUGRAPH_USER, TUGRAPH_PASSWORD),
    )
    yield driver
    await driver.close()


@pytest.fixture()
def llm_client():
    """Real Aliyun LLM client when API key available, else minimal stub."""
    import os
    api_key = os.environ.get("ALIYUN_API_KEY", "")
    if api_key:
        from app.llm import LLMClient
        from app.config import Settings
        return LLMClient(Settings(ALIYUN_API_KEY=api_key))

    class _LLMStub:
        async def embed(self, texts: list[str]) -> list[list[float]]:
            return [[0.1] * 1024 for _ in texts]

        async def complete(self, messages, **kwargs) -> str:
            return "Test answer from stub LLM."

        async def stream(self, messages, **kwargs):
            for token in ["Test ", "stream ", "token."]:
                yield token

    return _LLMStub()


# ── test_app fixture ──────────────────────────────────────────────────────────

@pytest.fixture()
def test_app(redis_client, qdrant_client, neo4j_driver, llm_client) -> FastAPI:
    """
    Create a lightrag FastAPI app wired to real infrastructure.

    Auth dependency is still overridden per-test via auth_override_student /
    auth_override_teacher fixtures — this is intentional: we test business
    logic, not token validation, here.
    """
    _reset_lightrag_modules()
    from app.config import Settings
    from app.kg_pipeline import init_kg_pipeline
    from app.rag_engine import init_rag_engine
    from app.observability import setup_observability
    from app.routers import kg_routes as _kg, qa_routes as _qa, kt_routes as _kt

    settings = Settings(
        JWT_PUBLIC_KEY="",
        JWT_ISSUER=_TEST_ISSUER,
        JWT_AUDIENCE=_TEST_AUDIENCE,
        REDIS_URL=REDIS_URL,
        QDRANT_HOST=QDRANT_HOST,
        QDRANT_REST_PORT=QDRANT_PORT,
        TUGRAPH_BOLT_URI=TUGRAPH_URI,
        TUGRAPH_USER=TUGRAPH_USER,
        TUGRAPH_PASSWORD=TUGRAPH_PASSWORD,
    )

    app = FastAPI(title="lightrag-test")
    setup_observability(settings)
    app.include_router(_kg.router)
    app.include_router(_qa.router)
    app.include_router(_kt.router)
    app.include_router(_kt.learning_path_router)

    init_kg_pipeline(
        settings=settings,
        llm=llm_client,
        qdrant=qdrant_client,
        neo4j_driver=neo4j_driver,
        redis=redis_client,
    )
    init_rag_engine(
        settings=settings,
        llm=llm_client,
        qdrant=qdrant_client,
        neo4j_driver=neo4j_driver,
    )

    app.state.settings = settings
    app.state.redis = redis_client
    app.state.qdrant = qdrant_client
    app.state.neo4j_driver = neo4j_driver

    async def _redis_dep():
        yield redis_client

    async def _neo4j_dep():
        yield neo4j_driver

    app.dependency_overrides[_kg._get_redis_client] = _redis_dep
    app.dependency_overrides[_kg._get_neo4j_driver] = _neo4j_dep

    return app


@pytest.fixture()
def auth_override_student(test_app: FastAPI):
    from app.security import get_current_principal as _gcp
    student_principal = Principal(
        student_id=TEST_STUDENT_ID,
        role="student",
        email="student@test.example",
    )

    async def _stub():
        return student_principal

    test_app.dependency_overrides[_gcp] = _stub
    yield student_principal
    test_app.dependency_overrides.pop(_gcp, None)


@pytest.fixture()
def auth_override_teacher(test_app: FastAPI):
    from app.security import get_current_principal as _gcp
    teacher_principal = Principal(
        student_id=TEST_TEACHER_ID,
        role="teacher",
        email="teacher@test.example",
    )

    async def _stub():
        return teacher_principal

    test_app.dependency_overrides[_gcp] = _stub
    yield teacher_principal
    test_app.dependency_overrides.pop(_gcp, None)

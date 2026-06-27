"""Shared test fixtures for ai-tutor service tests."""
from __future__ import annotations

import asyncio
import os
import re
import sys
import uuid
from pathlib import Path

import pytest
import pytest_asyncio

# ── Environment must be set before any app.* import ──────────────────────────
# Kvrocks is exposed on port 6379 in this environment.
_REPO_ROOT = Path(__file__).resolve().parents[3]
_sprint0_env = _REPO_ROOT / "edu-platform-sprint0" / ".env"
if _sprint0_env.exists():
    for _line in _sprint0_env.read_text().splitlines():
        _line = _line.strip()
        if not _line or _line.startswith("#") or "=" not in _line:
            continue
        _k, _, _v = _line.partition("=")
        os.environ.setdefault(_k.strip(), _v.strip().strip('"').strip("'"))
if not os.environ.get("ALIYUN_API_KEY"):
    os.environ["ALIYUN_API_KEY"] = os.environ.get("LLM_API_KEY", "")

os.environ["REDIS_URL"] = "redis://localhost:6379/0"
os.environ.setdefault("CELERY_BROKER_URL", "redis://localhost:6379/0")
os.environ.setdefault("CELERY_RESULT_BACKEND", "redis://localhost:6379/1")

# ── openGauss version-string monkey-patch ─────────────────────────────────────
# openGauss returns a non-PG version string; patch PGDialect before any engine
# is created so SQLAlchemy doesn't raise AssertionError on initialize().
from sqlalchemy.dialects.postgresql.base import PGDialect  # noqa: E402

_orig_get_server_version = PGDialect._get_server_version_info


def _patched_get_server_version(self, connection):
    try:
        return _orig_get_server_version(self, connection)
    except AssertionError:
        v = connection.exec_driver_sql("SELECT version()").scalar()
        m = re.search(r"openGauss\s+(\d+)\.(\d+)", v or "")
        return (int(m.group(1)), int(m.group(2))) if m else (14, 0)


PGDialect._get_server_version_info = _patched_get_server_version

# ── Ensure ai-tutor's app.* picks up the env vars above ──────────────────────
_SERVICE_ROOT = Path(__file__).resolve().parents[1]
_SERVICE_ROOT_S = os.fspath(_SERVICE_ROOT)
if _SERVICE_ROOT_S in sys.path:
    sys.path.remove(_SERVICE_ROOT_S)
sys.path.insert(0, _SERVICE_ROOT_S)
# Only clear non-ai-tutor app.* so lightrag modules are not disturbed.
for _name, _module in list(sys.modules.items()):
    if _name == "app" or _name.startswith("app."):
        _file = getattr(_module, "__file__", "")
        _paths = getattr(_module, "__path__", [])
        _from_here = (bool(_file) and Path(_file).resolve().is_relative_to(_SERVICE_ROOT)) or \
                     any(Path(p).resolve().is_relative_to(_SERVICE_ROOT) for p in _paths)
        if not _from_here:
            sys.modules.pop(_name, None)


# ── Fixtures ──────────────────────────────────────────────────────────────────

@pytest.fixture(scope="function")
def event_loop():
    loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)
    yield loop
    loop.close()
    asyncio.set_event_loop(None)


@pytest_asyncio.fixture(autouse=True)
async def reset_redis_pools():
    """Close and reset module-level Redis/graph singletons before and after each test."""
    async def _clear():
        for mod_name, attr in [
            ("app.agents.anti_copilot", "_redis_pool"),
            ("app.agents.socratic_engine", "_redis_pool"),
            ("app.agents.misconception_module", "_redis_pool"),
        ]:
            try:
                import importlib
                mod = importlib.import_module(mod_name)
                pool = getattr(mod, attr, None)
                if pool is not None:
                    await pool.aclose()
                    setattr(mod, attr, None)
            except Exception:
                pass
        try:
            import app.agents.socratic_engine as _se
            if _se._compiled_graph is not None:
                cp = getattr(_se._compiled_graph, "checkpointer", None)
                if cp is not None and hasattr(cp, "aclose"):
                    try:
                        await cp.aclose()
                    except Exception:
                        pass
                _se._compiled_graph = None
        except Exception:
            pass
        try:
            import app.agents.cap_router as _cr
            _cr._compiled_cap_graph = None
        except Exception:
            pass

    await _clear()
    yield
    await _clear()


@pytest.fixture
def sample_student_id() -> str:
    return str(uuid.uuid4())


@pytest.fixture
def sample_kc_id() -> str:
    return str(uuid.uuid4())


@pytest.fixture
def sample_submission_id() -> str:
    return str(uuid.uuid4())

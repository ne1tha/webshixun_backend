import os
import sys
from pathlib import Path

# Must be set before any app.* import so engine is initialised with DB mode.
os.environ.setdefault(
    "DATABASE_URL",
    "postgresql+asyncpg://edu_app:EduApp%232026@localhost:15432/edu_platform",
)
# Disable ETL dispatch in tests — avoids needing a running Celery broker.
os.environ.setdefault("DISABLE_ETL_DISPATCH", "1")

_SERVICE_ROOT = Path(__file__).resolve().parents[1]
_SERVICE_ROOT_S = os.fspath(_SERVICE_ROOT)
if _SERVICE_ROOT_S in sys.path:
    sys.path.remove(_SERVICE_ROOT_S)
sys.path.insert(0, _SERVICE_ROOT_S)
for _name, _module in list(sys.modules.items()):
    if _name == "app" or _name.startswith("app."):
        _file = getattr(_module, "__file__", "")
        _paths = getattr(_module, "__path__", [])
        _file_matches = bool(_file) and Path(_file).resolve().is_relative_to(_SERVICE_ROOT)
        _path_matches = any(Path(p).resolve().is_relative_to(_SERVICE_ROOT) for p in _paths)
        if not (_file_matches or _path_matches):
            sys.modules.pop(_name, None)

import pytest
from fastapi.testclient import TestClient


@pytest.fixture(scope="session")
def http_client():
    """Single TestClient for the session — keeps the async engine in one event loop."""
    from app.main import app
    with TestClient(app, raise_server_exceptions=True) as client:
        yield client

"""Conftest for pykt service tests.

Applies the openGauss compatibility monkey-patch so SQLAlchemy can
connect to the openGauss instance (version string differs from PostgreSQL).
"""
from __future__ import annotations

import os
import re
import sys
from pathlib import Path

_SERVICE_ROOT = Path(__file__).resolve().parents[1]
_REPO_ROOT = _SERVICE_ROOT.parents[1]

# Load sprint0 .env before any module-level env reads
_sprint0_env = _REPO_ROOT.parent / "edu-platform-sprint0" / ".env"
if _sprint0_env.exists():
    for _line in _sprint0_env.read_text().splitlines():
        _line = _line.strip()
        if not _line or _line.startswith("#") or "=" not in _line:
            continue
        _k, _, _v = _line.partition("=")
        os.environ.setdefault(_k.strip(), _v.strip().strip('"').strip("'"))
if not os.environ.get("ALIYUN_API_KEY"):
    os.environ["ALIYUN_API_KEY"] = os.environ.get("LLM_API_KEY", "")

_SERVICE_DIRS = {
    (_REPO_ROOT / "services" / name).resolve()
    for name in ("ai-tutor", "lightrag", "lms-core", "pykt", "ralph-lrs")
}
_SERVICE_ROOT_S = os.fspath(_SERVICE_ROOT)
_REPO_ROOT_S = os.fspath(_REPO_ROOT)
_OTHER_ROOTS = {os.fspath(root) for root in _SERVICE_DIRS if root != _SERVICE_ROOT}

sys.path[:] = [
    entry
    for entry in sys.path
    if os.path.abspath(entry or ".") not in _OTHER_ROOTS
]
if _REPO_ROOT_S not in sys.path:
    sys.path.insert(0, _REPO_ROOT_S)
if _SERVICE_ROOT_S in sys.path:
    sys.path.remove(_SERVICE_ROOT_S)
sys.path.insert(0, _SERVICE_ROOT_S)

for name, module in list(sys.modules.items()):
    if name == "app" or name.startswith("app."):
        loaded = getattr(module, "__file__", "")
        if loaded and not Path(loaded).resolve().is_relative_to(_SERVICE_ROOT):
            sys.modules.pop(name, None)

try:
    from sqlalchemy.dialects.postgresql.base import PGDialect

    _orig_get_server_version_info = PGDialect._get_server_version_info

    def _patched_get_server_version_info(self, connection):  # type: ignore[override]
        try:
            return _orig_get_server_version_info(self, connection)
        except AssertionError:
            v = connection.exec_driver_sql("SELECT version()").scalar()
            m = re.search(r"openGauss\s+(\d+)\.(\d+)", v or "")
            if m:
                return (int(m.group(1)), int(m.group(2)))
            return (14, 0)

    PGDialect._get_server_version_info = _patched_get_server_version_info
except ImportError:
    pass

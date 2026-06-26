from __future__ import annotations

import os
import re
import sys
from logging.config import fileConfig

from sqlalchemy import engine_from_config, pool
from sqlalchemy.dialects.postgresql.base import PGDialect

from alembic import context

# ── openGauss compatibility patch ────────────────────────────────────────────
# openGauss returns "openGauss X.Y.Z ..." instead of "PostgreSQL X.Y.Z ...",
# which SQLAlchemy's PGDialect._get_server_version_info cannot parse.
# Patch it to fall back to (14, 0) when the standard pattern is absent.
_orig_get_server_version_info = PGDialect._get_server_version_info


def _patched_get_server_version_info(self, connection):  # type: ignore[override]
    try:
        return _orig_get_server_version_info(self, connection)
    except AssertionError:
        v = connection.exec_driver_sql("SELECT version()").scalar()
        # Try extracting digits from "openGauss X.Y.Z ..."
        m = re.search(r"openGauss\s+(\d+)\.(\d+)", v or "")
        if m:
            return (int(m.group(1)), int(m.group(2)))
        return (14, 0)  # safe PostgreSQL-compatible fallback


PGDialect._get_server_version_info = _patched_get_server_version_info
# ─────────────────────────────────────────────────────────────────────────────

# Make packages/ and services/lms-core/ importable from this file's location.
_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "../../.."))
if _ROOT not in sys.path:
    sys.path.insert(0, _ROOT)

from lms_core.models import Base  # noqa: E402 — must come after sys.path fix

config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = Base.metadata


def _db_url() -> str:
    return os.environ.get("DATABASE_URL", config.get_main_option("sqlalchemy.url") or "")


def run_migrations_offline() -> None:
    context.configure(
        url=_db_url(),
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
    )
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    cfg = config.get_section(config.config_ini_section, {})
    cfg.setdefault("sqlalchemy.url", _db_url())
    connectable = engine_from_config(cfg, prefix="sqlalchemy.", poolclass=pool.NullPool)
    with connectable.connect() as connection:
        context.configure(connection=connection, target_metadata=target_metadata)
        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()

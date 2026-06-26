from __future__ import annotations

import re

from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker, create_async_engine


def _patch_opengauss_dialect() -> None:
    """Monkey-patch SQLAlchemy to handle openGauss version strings.

    openGauss returns 'openGauss X.Y.Z ...' instead of 'PostgreSQL X.Y.Z ...',
    which breaks SQLAlchemy's version detection. Patch once at import time.
    """
    try:
        from sqlalchemy.dialects.postgresql.base import PGDialect
        _orig = PGDialect._get_server_version_info

        def _patched(self, connection):  # type: ignore[override]
            try:
                return _orig(self, connection)
            except AssertionError:
                v = connection.exec_driver_sql("SELECT version()").scalar() or ""
                m = re.search(r"openGauss\s+(\d+)\.(\d+)", v)
                return (int(m.group(1)), int(m.group(2))) if m else (14, 0)

        PGDialect._get_server_version_info = _patched
    except Exception:
        pass  # non-critical: only needed for openGauss


_patch_opengauss_dialect()


def create_engine(database_url: str | None) -> AsyncEngine | None:
    if not database_url:
        return None
    return create_async_engine(
        database_url,
        future=True,
        pool_size=10,
        max_overflow=20,
        pool_recycle=3600,
        pool_pre_ping=True,
    )


def create_session_factory(
    engine: AsyncEngine | None,
) -> async_sessionmaker | None:
    if engine is None:
        return None
    return async_sessionmaker(engine, expire_on_commit=False)

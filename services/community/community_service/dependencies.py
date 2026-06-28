from __future__ import annotations

from collections.abc import AsyncIterator

from fastapi import Request
from sqlalchemy.ext.asyncio import AsyncSession

from .security import Principal, get_current_principal  # noqa: F401
from .settings import AppSettings


async def get_db_session(request: Request) -> AsyncIterator[AsyncSession]:
    factory = request.app.state.database_session_factory
    if factory is None:
        raise RuntimeError("No database configured")
    async with factory() as session:
        async with session.begin():
            yield session


def get_settings(request: Request) -> AppSettings:
    return request.app.state.settings

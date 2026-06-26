from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Request
from sqlalchemy import select

from ..dependencies import get_db_session
from ..models import XAPIStatementModel
from ..security import CurrentPrincipal, require_roles

debug_router = APIRouter(tags=["debug"])


@debug_router.get("/debug/ralph-statements")
async def list_ralph_statements(
    request: Request,
    principal: Annotated[CurrentPrincipal, Depends(require_roles("admin"))],
) -> dict[str, list[dict[str, object]]]:
    async for session in get_db_session(request):
        result = await session.execute(select(XAPIStatementModel).limit(100))
        rows = list(result.scalars().all())
        return {
            "statements": [
                {
                    "id": str(row.id),
                    "statement_id": row.statement_id,
                    "statement": row.statement,
                    "stored_at": row.stored_at.isoformat() if row.stored_at else None,
                }
                for row in rows
            ]
        }
    return {"statements": []}

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from ..dependencies import get_db_session
from ..security import require_role

router = APIRouter(prefix="/api/v1", tags=["social"])

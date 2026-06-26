from __future__ import annotations

from datetime import datetime, timezone
from typing import Annotated

from fastapi import APIRouter, Depends, status
from pydantic import BaseModel

from ..dependencies import get_auth_service, get_db_session
from ..errors import ContractHTTPError
from ..schemas import LoginRequest, RegisterRequest
from ..security import (
    AppSettings,
    get_settings,
    issue_access_token,
    issue_refresh_token,
)
from ..services import AuthService
from packages.contracts import ErrorCode

auth_router = APIRouter(tags=["auth"])


@auth_router.post("/register", status_code=status.HTTP_201_CREATED)
async def register(
    request: RegisterRequest,
    service: Annotated[AuthService, Depends(get_auth_service)],
) -> dict[str, str]:
    student = await service.register(
        email=request.email,
        password=request.password,
        role=request.role,
    )
    return {
        "student_id": student.id,
        "email": student.email,
        "role": student.role,
    }


@auth_router.post("/login")
async def login(
    request: LoginRequest,
    service: Annotated[AuthService, Depends(get_auth_service)],
) -> dict[str, str]:
    return await service.login(email=request.email, password=request.password)


class RefreshRequest(BaseModel):
    refresh_token: str


@auth_router.post("/refresh")
async def refresh_token(
    body: RefreshRequest,
    db=Depends(get_db_session),
    settings: AppSettings = Depends(get_settings),
) -> dict[str, str]:
    from .. import db_repository as repo
    from ..models import StudentModel

    try:
        token_row = await repo.get_refresh_token(db, body.refresh_token)
    except ContractHTTPError:
        raise ContractHTTPError(ErrorCode.AUTH_EXPIRED, "无效的 refresh_token")

    now = datetime.now(timezone.utc)
    if token_row.revoked:
        raise ContractHTTPError(ErrorCode.AUTH_EXPIRED, "refresh_token 已吊销")
    # Ensure expires_at is timezone-aware before comparison (openGauss may return naive datetime).
    expires_at = token_row.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if expires_at < now:
        raise ContractHTTPError(ErrorCode.AUTH_EXPIRED, "refresh_token 已过期")

    student = await db.get(StudentModel, token_row.student_id)
    if student is None:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, "用户不存在")

    # Revoke old token
    token_row.revoked = True
    await db.flush()

    student_id = str(student.id)
    access_token = issue_access_token(
        settings, student_id=student_id, role=student.role, email=student.email
    )
    new_refresh = await issue_refresh_token(
        settings, db, student_id=student_id, role=student.role, email=student.email
    )

    return {
        "access_token": access_token,
        "refresh_token": new_refresh,
        "role": student.role,
        "student_id": student_id,
    }

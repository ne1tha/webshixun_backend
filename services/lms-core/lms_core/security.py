from __future__ import annotations

import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Annotated, Callable

import bcrypt
import jwt
from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession

from packages.contracts import ErrorCode, StudentRole

from .errors import ContractHTTPError
from .settings import AppSettings

bearer = HTTPBearer(auto_error=False)


@dataclass
class Principal:
    student_id: str
    role: StudentRole
    email: str


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(password: str, password_hash: str) -> bool:
    return bcrypt.checkpw(password.encode("utf-8"), password_hash.encode("utf-8"))


def issue_access_token(
    settings: AppSettings,
    *,
    student_id: str,
    role: StudentRole,
    email: str,
) -> str:
    if not settings.JWT_PRIVATE_KEY:
        raise RuntimeError("JWT_PRIVATE_KEY is not configured")
    now = datetime.now(timezone.utc)
    payload = {
        "sub": student_id,
        "role": role,
        "email": email,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(seconds=settings.JWT_ACCESS_TTL_SECONDS)).timestamp()),
        "iss": settings.JWT_ISSUER,
        "aud": settings.JWT_AUDIENCE,
    }
    return jwt.encode(payload, settings.JWT_PRIVATE_KEY, algorithm="RS256")


async def issue_refresh_token(
    settings: AppSettings,
    db: AsyncSession,
    *,
    student_id: str,
    role: StudentRole,
    email: str,
) -> str:
    import uuid
    from . import db_repository
    token = secrets.token_urlsafe(32)
    expires_at = datetime.now(timezone.utc) + timedelta(seconds=settings.JWT_REFRESH_TTL_SECONDS)
    await db_repository.store_refresh_token(
        db,
        token_id=token,
        student_id=uuid.UUID(student_id),
        expires_at=expires_at,
    )
    return token


def decode_access_token(settings: AppSettings, token: str) -> dict[str, str]:
    if not settings.JWT_PUBLIC_KEY:
        raise RuntimeError("JWT_PUBLIC_KEY is not configured")
    try:
        return jwt.decode(
            token,
            settings.JWT_PUBLIC_KEY,
            algorithms=["RS256"],
            audience=settings.JWT_AUDIENCE,
            issuer=settings.JWT_ISSUER,
        )
    except jwt.PyJWTError as exc:
        raise ContractHTTPError(
            ErrorCode.AUTH_EXPIRED,
            "JWT 未携带或已过期",
        ) from exc


def get_settings(request: Request) -> AppSettings:
    return request.app.state.settings


async def get_current_principal(
    request: Request,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
) -> Principal:
    if credentials is None:
        raise ContractHTTPError(ErrorCode.AUTH_REQUIRED, "需要 Bearer JWT")
    settings = get_settings(request)
    payload = decode_access_token(settings, credentials.credentials)
    try:
        role: StudentRole = payload["role"]
        if role not in ("student", "teacher", "admin"):
            raise ValueError(role)
    except (KeyError, ValueError) as exc:
        raise ContractHTTPError(ErrorCode.AUTH_REQUIRED, "JWT role 无效") from exc
    return Principal(student_id=payload["sub"], role=role, email=payload["email"])


CurrentPrincipal = Annotated[Principal, Depends(get_current_principal)]


def require_roles(*roles: StudentRole) -> Callable[[Principal], Principal]:
    def dependency(principal: CurrentPrincipal) -> Principal:
        if principal.role not in roles:
            raise ContractHTTPError(ErrorCode.FORBIDDEN, "无权访问该资源")
        return principal

    return dependency

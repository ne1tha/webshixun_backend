"""JWT authentication for the lightrag service.

Mirrors the pattern from lms-core security.py — RS256, same claim structure,
same Principal dataclass, same require_roles factory.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Annotated, Callable

import jwt
from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from .config import Settings, get_settings

bearer = HTTPBearer(auto_error=False)

# StudentRole literal — mirrors packages.contracts without importing the package
StudentRole = str  # "student" | "teacher" | "admin"

_VALID_ROLES = frozenset({"student", "teacher", "admin"})

# HTTP 401 / 403 are raised as plain HTTPException to avoid a circular import
# with any errors module; callers can catch fastapi.HTTPException.
from fastapi import HTTPException, status


@dataclass
class Principal:
    student_id: str
    role: StudentRole
    email: str


def decode_access_token(settings: Settings, token: str) -> dict:
    """Decode and verify an RS256 JWT.  Raises HTTP 401 on any failure."""
    if not settings.JWT_PUBLIC_KEY:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="JWT_PUBLIC_KEY is not configured on this service",
        )
    try:
        return jwt.decode(
            token,
            settings.JWT_PUBLIC_KEY,
            algorithms=["RS256"],
            audience=settings.JWT_AUDIENCE,
            issuer=settings.JWT_ISSUER,
        )
    except jwt.PyJWTError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="JWT 未携带或已过期",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc


async def get_current_principal(
    request: Request,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
) -> Principal:
    settings: Settings = request.app.state.settings
    internal_key = request.headers.get("x-internal-key")
    if (
        internal_key
        and settings.INTERNAL_API_KEY
        and internal_key == settings.INTERNAL_API_KEY
    ):
        return Principal(
            student_id="internal-service",
            role="admin",
            email="internal@python-data-nexus.local",
        )

    if credentials is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="需要 Bearer JWT",
            headers={"WWW-Authenticate": "Bearer"},
        )
    payload = decode_access_token(settings, credentials.credentials)
    try:
        role: StudentRole = payload["role"]
        if role not in _VALID_ROLES:
            raise ValueError(role)
    except (KeyError, ValueError) as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="JWT role 无效",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc
    return Principal(
        student_id=payload["sub"],
        role=role,
        email=payload["email"],
    )


# Typed annotation shorthand for route parameters
CurrentPrincipal = Annotated[Principal, Depends(get_current_principal)]


def require_roles(*roles: StudentRole) -> Callable[[Principal], Principal]:
    """Return a FastAPI dependency that enforces role membership."""
    def dependency(principal: CurrentPrincipal) -> Principal:
        if principal.role not in roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="无权访问该资源",
            )
        return principal

    return dependency


# Convenience alias used as a bare Depends() guard on endpoints
async def require_jwt(principal: CurrentPrincipal) -> Principal:
    """Require any valid JWT — role is not checked beyond being valid."""
    return principal

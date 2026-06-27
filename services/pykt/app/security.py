"""JWT authentication for the pykt service.

Mirrors the pattern used in lms-core/security.py:
  - RS256 tokens verified with JWT_PUBLIC_KEY
  - Bearer token extracted via HTTPBearer
  - require_jwt dependency guards protected endpoints
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Annotated

import jwt
from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.config import Settings

bearer = HTTPBearer(auto_error=False)

# Valid roles accepted by this service (internal callers only)
_VALID_ROLES = frozenset({"student", "teacher", "admin"})


@dataclass
class Principal:
    student_id: str
    role: str
    email: str


class AuthError(Exception):
    """Raised when JWT is missing or invalid."""

    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.message = message


def _get_settings(request: Request) -> Settings:
    return request.app.state.settings  # type: ignore[attr-defined]


def decode_access_token(settings: Settings, token: str) -> dict:
    """Decode and validate an RS256 JWT.  Raises AuthError on any failure."""
    if not settings.jwt_public_key:
        raise AuthError("JWT_PUBLIC_KEY is not configured")
    try:
        return jwt.decode(
            token,
            settings.jwt_public_key,
            algorithms=["RS256"],
            audience=settings.jwt_audience,
            issuer=settings.jwt_issuer,
        )
    except jwt.ExpiredSignatureError as exc:
        raise AuthError("JWT 已过期") from exc
    except jwt.PyJWTError as exc:
        raise AuthError(f"JWT 无效: {exc}") from exc


async def get_current_principal(
    request: Request,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
) -> Principal:
    """FastAPI dependency — resolves the authenticated caller or raises HTTP 401."""
    from fastapi import HTTPException, status

    settings = _get_settings(request)
    internal_key = request.headers.get("x-internal-key", "")
    if settings.internal_api_key and internal_key == settings.internal_api_key:
        return Principal(student_id="internal-service", role="admin", email="internal@service")

    if credentials is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="需要 Bearer JWT",
            headers={"WWW-Authenticate": "Bearer"},
        )

    try:
        payload = decode_access_token(settings, credentials.credentials)
    except AuthError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=exc.message,
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc

    role: str = payload.get("role", "")
    if role not in _VALID_ROLES:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=f"JWT role 无效: {role!r}",
            headers={"WWW-Authenticate": "Bearer"},
        )

    return Principal(
        student_id=payload["sub"],
        role=role,
        email=payload.get("email", ""),
    )


# Convenience alias — use as a dependency type annotation in route functions
CurrentPrincipal = Annotated[Principal, Depends(get_current_principal)]


def require_jwt(principal: CurrentPrincipal) -> Principal:
    """Explicit named dependency — use Depends(require_jwt) on route handlers."""
    return principal

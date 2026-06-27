"""JWT authentication for the AI Tutor service.

Mirrors the pattern from lms-core security.py — RS256 asymmetric tokens,
same claim structure (sub, role, email), same require_roles helper.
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

# ── Error helpers ─────────────────────────────────────────────────────────────

_AUTH_REQUIRED_CODE = "AUTH_REQUIRED"
_FORBIDDEN_CODE = "FORBIDDEN"
_AUTH_EXPIRED_CODE = "AUTH_EXPIRED"


def _auth_error(status_code: int, code: str, detail: str):
    from fastapi import HTTPException

    raise HTTPException(
        status_code=status_code,
        detail={"code": code, "message": detail},
    )


# ── Principal ─────────────────────────────────────────────────────────────────


@dataclass
class Principal:
    student_id: str
    role: str          # "student" | "teacher" | "admin"
    email: str

    @property
    def id(self) -> str:  # convenience alias used in ownership checks
        return self.student_id


# ── Token decode ──────────────────────────────────────────────────────────────


def decode_access_token(settings: Settings, token: str) -> dict:
    """Decode and validate an RS256 JWT issued by lms-core."""
    if not settings.jwt_public_key:
        raise RuntimeError("JWT_PUBLIC_KEY is not configured")
    try:
        return jwt.decode(
            token,
            settings.jwt_public_key,
            algorithms=["RS256"],
            audience=settings.jwt_audience,
            issuer=settings.jwt_issuer,
        )
    except jwt.ExpiredSignatureError as exc:
        _auth_error(401, _AUTH_EXPIRED_CODE, "JWT 已过期")
    except jwt.PyJWTError as exc:
        _auth_error(401, _AUTH_EXPIRED_CODE, "JWT 无效或已过期")


# ── FastAPI dependencies ──────────────────────────────────────────────────────


async def get_current_principal(
    request: Request,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
) -> Principal:
    if credentials is None:
        _auth_error(401, _AUTH_REQUIRED_CODE, "需要 Bearer JWT")

    settings: Settings = request.app.state.settings
    payload = decode_access_token(settings, credentials.credentials)

    role: str = payload.get("role", "")
    if role not in ("student", "teacher", "admin"):
        _auth_error(401, _AUTH_REQUIRED_CODE, "JWT role 无效")

    return Principal(
        student_id=payload["sub"],
        role=role,
        email=payload.get("email", ""),
    )


CurrentPrincipal = Annotated[Principal, Depends(get_current_principal)]


def require_roles(*roles: str) -> Callable[[Principal], Principal]:
    """Return a FastAPI dependency that enforces role membership."""

    def dependency(principal: CurrentPrincipal) -> Principal:
        if principal.role not in roles:
            _auth_error(403, _FORBIDDEN_CODE, "无权访问该资源")
        return principal

    return dependency


def require_jwt(principal: CurrentPrincipal) -> Principal:
    """Bare dependency — accepts any authenticated user (any role)."""
    return principal


# ── Ownership guard ───────────────────────────────────────────────────────────


def check_student_ownership(principal: Principal, student_id: str) -> None:
    """Raise 403 if a student is accessing another student's resource.

    Teachers and admins are always allowed through.
    """
    if principal.role == "student" and principal.student_id != student_id:
        _auth_error(403, _FORBIDDEN_CODE, "无权访问其他学生的资源")

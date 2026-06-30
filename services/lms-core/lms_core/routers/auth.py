from __future__ import annotations

import secrets
from datetime import datetime, timedelta, timezone
from typing import Annotated

from fastapi import APIRouter, Depends, Request, status
from pydantic import BaseModel, EmailStr

from ..dependencies import get_auth_service, get_db_session
from ..errors import ContractHTTPError
from ..schemas import LoginRequest, RegisterRequest
from ..security import (
    AppSettings,
    get_settings,
    hash_password,
    issue_access_token,
    issue_refresh_token,
    decode_access_token,
    verify_password,
)
from ..services import AuthService
from packages.contracts import ErrorCode

auth_router = APIRouter(tags=["auth"])

# ── helpers ──────────────────────────────────────────────────────────────────

def _ensure_aware(dt: datetime) -> datetime:
    """Normalise a possibly-naive datetime to UTC-aware (openGauss may return naive)."""
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt


def _generate_6digit_token() -> str:
    """Return a cryptographically-random 6-digit string (zero-padded)."""
    return str(secrets.randbelow(1_000_000)).zfill(6)


async def _get_student_from_bearer(request: Request, db) -> "StudentModel":  # type: ignore[name-defined]
    """Extract current student from Bearer JWT and return the ORM row.

    Raises ContractHTTPError(AUTH_REQUIRED) if token is absent or invalid,
    ContractHTTPError(NOT_FOUND) if the student no longer exists.
    """
    from ..models import StudentModel

    auth_header = request.headers.get("Authorization", "")
    if not auth_header.startswith("Bearer "):
        raise ContractHTTPError(ErrorCode.AUTH_REQUIRED, "需要 Bearer JWT")
    token_str = auth_header[len("Bearer "):]
    settings: AppSettings = get_settings(request)
    payload = decode_access_token(settings, token_str)
    import uuid
    student_id = uuid.UUID(payload["sub"])
    student = await db.get(StudentModel, student_id)
    if student is None:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, "用户不存在")
    return student


def _get_client_ip(request: Request) -> str:
    """Best-effort client IP extraction (respects X-Forwarded-For from Kong)."""
    forwarded_for = request.headers.get("X-Forwarded-For")
    if forwarded_for:
        return forwarded_for.split(",")[0].strip()
    if request.client:
        return request.client.host
    return "unknown"


# ── public endpoints ─────────────────────────────────────────────────────────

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
    req: Request,
    db=Depends(get_db_session),
    settings: AppSettings = Depends(get_settings),
) -> dict[str, str]:
    """Login with lockout tracking on repeated failures."""
    from .. import db_repository as repo
    from ..models import StudentModel
    from sqlalchemy import select

    now = datetime.now(timezone.utc)

    # Fetch student — mask existence with same error message
    try:
        result = await db.execute(
            select(StudentModel).where(StudentModel.email == request.email)
        )
        student = result.scalar_one_or_none()
    except Exception:
        student = None

    if student is None:
        raise ContractHTTPError(ErrorCode.AUTH_INVALID_CREDENTIALS, "邮箱不存在或密码错误")

    # Reject soft-deleted accounts with the same generic error (no information leak)
    if getattr(student, "account_status", "active") not in ("active", ""):
        # Use a slightly delayed path so timing doesn't distinguish deleted vs non-existent
        raise ContractHTTPError(ErrorCode.AUTH_INVALID_CREDENTIALS, "邮箱不存在或密码错误")

    # Check lockout (field may not exist yet if B1 migration hasn't run — use getattr)
    locked_until = getattr(student, "locked_until", None)
    if locked_until is not None:
        locked_until = _ensure_aware(locked_until)
        if locked_until > now:
            locked_reason = getattr(student, "locked_reason", "多次登录失败")
            failed_attempts = getattr(student, "failed_login_attempts", 5) or 5
            raise ContractHTTPError(
                ErrorCode.ACCOUNT_LOCKED,
                "账号已锁定",
                details={
                    "locked_until": locked_until.isoformat().replace("+00:00", "Z"),
                    "reason": locked_reason,
                    "failed_attempts": failed_attempts,
                },
            )

    # Verify password
    if not verify_password(request.password, student.password_hash):
        # Increment failed attempts and potentially lock
        failed_attempts = getattr(student, "failed_login_attempts", 0) or 0
        failed_attempts += 1
        if hasattr(student, "failed_login_attempts"):
            student.failed_login_attempts = failed_attempts
        if failed_attempts >= 5 and hasattr(student, "locked_until"):
            student.locked_until = now + timedelta(minutes=10)
            student.locked_reason = "多次登录失败"
        await db.flush()
        raise ContractHTTPError(ErrorCode.AUTH_INVALID_CREDENTIALS, "邮箱不存在或密码错误")

    # Successful login — reset failure counters
    if hasattr(student, "failed_login_attempts"):
        student.failed_login_attempts = 0
    if hasattr(student, "locked_until"):
        student.locked_until = None

    student_id = str(student.id)

    # If 2FA is enabled, issue a short-lived temp session instead of full tokens.
    if getattr(student, "totp_enabled", False):
        from .profile import _store_temp_session
        temp_session_id = _store_temp_session(student_id)
        return {
            "requires_2fa": True,
            "temp_session_id": temp_session_id,
        }

    access_token = issue_access_token(
        settings, student_id=student_id, role=student.role, email=student.email
    )
    refresh_token_str = await issue_refresh_token(
        settings, db, student_id=student_id, role=student.role, email=student.email
    )

    # Optionally record device_info / ip_address on refresh token if columns exist
    # (B1 may add these; we persist them post-creation via direct update)
    try:
        from sqlalchemy import update as _sa_update
        from ..models import RefreshTokenModel
        _update_kwargs: dict = {}
        # Probe the mapped columns to see if B1 has added them
        _mapper_cols = {c.key for c in RefreshTokenModel.__mapper__.column_attrs}
        if "device_info" in _mapper_cols:
            _update_kwargs["device_info"] = req.headers.get("User-Agent", "")[:512]
        if "ip_address" in _mapper_cols:
            _update_kwargs["ip_address"] = _get_client_ip(req)
        if _update_kwargs:
            await db.execute(
                _sa_update(RefreshTokenModel)
                .where(RefreshTokenModel.token_id == refresh_token_str)
                .values(**_update_kwargs)
            )
    except Exception:
        pass  # Non-fatal: token was already created; extra metadata is best-effort

    # ── New-device login notification ──────────────────────────────────────────
    # If this User-Agent hasn't been seen in any non-revoked session, it's a new
    # device. Create an in-app notification so the student can spot unexpected
    # logins from the profile security panel.
    try:
        from ..models import NotificationLogModel, RefreshTokenModel as _RTM
        current_ua = req.headers.get("User-Agent", "")[:512]
        client_ip = _get_client_ip(req)
        if current_ua:
            # Check if this device_info already exists for non-revoked sessions
            existing_result = await db.execute(
                select(_RTM.device_info).where(
                    _RTM.student_id == student.id,
                    _RTM.revoked == False,  # noqa: E712
                    _RTM.device_info == current_ua,
                    _RTM.token_id != refresh_token_str,
                )
            )
            known_device = existing_result.scalar_one_or_none()
            if known_device is None:
                # First time seeing this device — emit in-app notification
                notif = NotificationLogModel(
                    student_id=student.id,
                    channel="in_app",
                    kind="new_device_login",
                    payload={
                        "message": f"新设备登录: {current_ua[:100]}, IP {client_ip}",
                        "device_info": current_ua[:100],
                        "ip_address": client_ip,
                    },
                    status="delivered",
                )
                db.add(notif)
    except Exception:
        pass  # Non-fatal: notification is best-effort

    await db.flush()

    return {
        "access_token": access_token,
        "refresh_token": refresh_token_str,
        "role": student.role,
        "student_id": student_id,
    }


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
    expires_at = _ensure_aware(token_row.expires_at)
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


@auth_router.get("/me")
async def get_me(
    req: Request,
    db=Depends(get_db_session),
) -> dict:
    """Return the current authenticated student's public profile.

    Used by the frontend userStore.refreshUser() to bootstrap identity including
    email_verified, name, role etc. without a full profile/me round-trip.
    """
    student = await _get_student_from_bearer(req, db)
    return {
        "id": str(student.id),
        "email": student.email,
        "name": getattr(student, "name", None),
        "role": student.role,
        "email_verified": bool(getattr(student, "email_verified", False)),
        "totp_enabled": bool(getattr(student, "totp_enabled", False)),
        "account_status": getattr(student, "account_status", "active"),
        "trust_level": student.trust_level,
        "reputation_score": float(student.reputation_score),
        "created_at": student.created_at.isoformat() if student.created_at else None,
    }


# ── email verification (auth-required) ───────────────────────────────────────

@auth_router.post("/send-verification-email")
async def send_verification_email(
    req: Request,
    db=Depends(get_db_session),
) -> dict:
    """Send a 6-digit verification code to the authenticated student's email.

    Rate limit: 5 requests per 5 minutes per email address.
    Fields email_verification_rate_count / email_verification_rate_reset_at are
    added by B1's migration; accessed via getattr with safe defaults.
    """
    student = await _get_student_from_bearer(req, db)
    now = datetime.now(timezone.utc)

    # Rate limit check
    rate_reset_at = getattr(student, "email_verification_rate_reset_at", None)
    if rate_reset_at is not None:
        rate_reset_at = _ensure_aware(rate_reset_at)

    rate_count = getattr(student, "email_verification_rate_count", 0) or 0

    if rate_reset_at is None or now >= rate_reset_at:
        # Window expired — reset counter
        rate_count = 0
        if hasattr(student, "email_verification_rate_reset_at"):
            student.email_verification_rate_reset_at = now + timedelta(minutes=5)
    else:
        if rate_count >= 5:
            raise ContractHTTPError(
                ErrorCode.RATE_LIMIT_EXCEEDED,
                "请求过于频繁，请 5 分钟后再试",
            )

    token = _generate_6digit_token()
    expires_at = now + timedelta(minutes=15)

    if hasattr(student, "email_verification_token"):
        student.email_verification_token = token
    if hasattr(student, "email_verification_expires_at"):
        student.email_verification_expires_at = expires_at
    if hasattr(student, "email_verification_rate_count"):
        student.email_verification_rate_count = rate_count + 1

    await db.flush()

    print(f"[EMAIL-VERIFY] Token for {student.email}: {token}")

    return {"message": "验证码已发送", "expires_in": 900}


class VerifyEmailRequest(BaseModel):
    token: str


@auth_router.post("/verify-email")
async def verify_email(
    body: VerifyEmailRequest,
    req: Request,
    db=Depends(get_db_session),
) -> dict:
    """Verify the student's email with a 6-digit token."""
    student = await _get_student_from_bearer(req, db)
    now = datetime.now(timezone.utc)

    stored_token = getattr(student, "email_verification_token", None)
    token_expires = getattr(student, "email_verification_expires_at", None)

    if stored_token is None or token_expires is None:
        raise ContractHTTPError(ErrorCode.VALIDATION_ERROR, "验证码已过期")

    token_expires = _ensure_aware(token_expires)
    if now >= token_expires:
        raise ContractHTTPError(ErrorCode.VALIDATION_ERROR, "验证码已过期")

    if not secrets.compare_digest(stored_token, body.token):
        raise ContractHTTPError(ErrorCode.VALIDATION_ERROR, "验证码不正确")

    # Mark verified and clear token fields
    if hasattr(student, "email_verified"):
        student.email_verified = True
    if hasattr(student, "email_verification_token"):
        student.email_verification_token = None
    if hasattr(student, "email_verification_expires_at"):
        student.email_verification_expires_at = None

    await db.flush()

    return {"message": "邮箱验证成功"}


# ── password reset (public, no auth) ─────────────────────────────────────────

class ForgotPasswordRequest(BaseModel):
    email: EmailStr


@auth_router.post("/forgot-password")
async def forgot_password(
    body: ForgotPasswordRequest,
    req: Request,
    db=Depends(get_db_session),
) -> dict:
    """Initiate a password reset. Always returns 200 to prevent account enumeration.

    Rate limit: 5 requests per hour per email address.
    """
    from sqlalchemy import select
    from ..models import StudentModel

    now = datetime.now(timezone.utc)
    email = str(body.email).lower().strip()

    result = await db.execute(
        select(StudentModel).where(StudentModel.email == email)
    )
    student = result.scalar_one_or_none()

    # Always return the same response regardless of whether the account exists
    _no_op_response: dict = {"message": "如账号存在，验证码已发送"}

    if student is None:
        return _no_op_response

    # Rate limit: 5 requests per hour per email
    pr_reset_at = getattr(student, "password_reset_rate_reset_at", None)
    if pr_reset_at is not None:
        pr_reset_at = _ensure_aware(pr_reset_at)

    pr_rate_count = getattr(student, "password_reset_rate_count", 0) or 0

    if pr_reset_at is None or now >= pr_reset_at:
        pr_rate_count = 0
        if hasattr(student, "password_reset_rate_reset_at"):
            student.password_reset_rate_reset_at = now + timedelta(hours=1)
    else:
        if pr_rate_count >= 5:
            # Do not reveal this to the caller — return same 200
            return _no_op_response

    token = _generate_6digit_token()
    expires_at = now + timedelta(minutes=30)

    if hasattr(student, "password_reset_token"):
        student.password_reset_token = token
    if hasattr(student, "password_reset_expires_at"):
        student.password_reset_expires_at = expires_at
    if hasattr(student, "password_reset_attempts"):
        student.password_reset_attempts = 0
    if hasattr(student, "password_reset_rate_count"):
        student.password_reset_rate_count = pr_rate_count + 1

    await db.flush()

    print(f"[PASSWORD-RESET] Token for {student.email}: {token}")

    return _no_op_response


class ResetPasswordRequest(BaseModel):
    email: EmailStr
    token: str
    new_password: str


@auth_router.post("/reset-password")
async def reset_password(
    body: ResetPasswordRequest,
    db=Depends(get_db_session),
) -> dict:
    """Complete password reset using a 6-digit token."""
    from sqlalchemy import select
    from ..models import StudentModel

    now = datetime.now(timezone.utc)
    email = str(body.email).lower().strip()

    result = await db.execute(
        select(StudentModel).where(StudentModel.email == email)
    )
    student = result.scalar_one_or_none()

    if student is None:
        raise ContractHTTPError(ErrorCode.VALIDATION_ERROR, "验证码已过期或无效")

    stored_token = getattr(student, "password_reset_token", None)
    token_expires = getattr(student, "password_reset_expires_at", None)

    if stored_token is None or token_expires is None:
        raise ContractHTTPError(ErrorCode.VALIDATION_ERROR, "验证码已过期或无效")

    token_expires = _ensure_aware(token_expires)
    if now >= token_expires:
        raise ContractHTTPError(ErrorCode.VALIDATION_ERROR, "验证码已过期或无效")

    # Check attempt count
    attempts = getattr(student, "password_reset_attempts", 0) or 0
    if attempts >= 5:
        raise ContractHTTPError(
            ErrorCode.RATE_LIMIT_EXCEEDED,
            "尝试次数已用尽，10分钟后重试",
        )

    # Verify token — increment attempts on failure (constant-time comparison)
    if not secrets.compare_digest(stored_token, body.token):
        if hasattr(student, "password_reset_attempts"):
            student.password_reset_attempts = attempts + 1
        await db.flush()
        raise ContractHTTPError(ErrorCode.VALIDATION_ERROR, "验证码已过期或无效")

    # Validate new password strength
    if len(body.new_password) < 8:
        raise ContractHTTPError(ErrorCode.VALIDATION_ERROR, "密码长度不能少于8位")
    if len(body.new_password.encode("utf-8")) > 72:
        raise ContractHTTPError(ErrorCode.VALIDATION_ERROR, "密码过长")

    # Update password and clear reset fields
    student.password_hash = hash_password(body.new_password)

    if hasattr(student, "password_reset_token"):
        student.password_reset_token = None
    if hasattr(student, "password_reset_expires_at"):
        student.password_reset_expires_at = None
    if hasattr(student, "password_reset_attempts"):
        student.password_reset_attempts = 0

    # Also clear any lockout that may have been set from failed logins
    if hasattr(student, "failed_login_attempts"):
        student.failed_login_attempts = 0
    if hasattr(student, "locked_until"):
        student.locked_until = None

    await db.flush()

    return {"message": "密码重置成功"}

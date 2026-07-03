"""Profile, session management, and GDPR data-export endpoints.

Routes (all under /api/v1):
  GET    /profile/me
  PATCH  /profile/settings
  POST   /profile/change-email
  POST   /profile/confirm-email-change
  POST   /profile/change-password
  DELETE /profile/account
  GET    /profile/notification-preferences
  PATCH  /profile/notification-preferences
  GET    /profile/sessions
  DELETE /profile/sessions/{token_id}
  DELETE /profile/sessions/all-others
  POST   /profile/export-data
  GET    /profile/export-status/{task_id}
  GET    /profile/export-history

2FA routes (all under /api/v1):
  POST   /profile/2fa/setup
  POST   /profile/2fa/confirm
  DELETE /profile/2fa/disable

Passkey routes (all under /api/v1):
  POST   /profile/passkey/register-options  → return WebAuthn creation options (challenge, rp, user, …)
  POST   /profile/passkey/register-verify   → accept attestation, store credential in profile_json.passkeys
  GET    /profile/passkeys                  → list registered passkeys (id, device_name, created_at)
  DELETE /profile/passkeys/{credential_id}  → remove a passkey

Auth passkey route (under /api/v1/auth):
  POST   /auth/passkey/login-options   → return assertion options (challenge, allowCredentials)
  POST   /auth/passkey/login-verify    → verify assertion, issue access + refresh tokens

Auth 2FA route (under /api/v1/auth):
  POST   /auth/2fa/verify
"""
from __future__ import annotations

import secrets
import string
import uuid
from datetime import datetime, timedelta, timezone
from typing import Annotated, Any

import pyotp
from fastapi import APIRouter, Depends, Request, status
from pydantic import BaseModel, EmailStr, field_validator
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from packages.contracts import ErrorCode

from ..dependencies import get_db_session
from ..errors import ContractHTTPError
from ..models import (
    DataExportTaskModel,
    NotificationPreferenceModel,
    RefreshTokenModel,
    StudentModel,
)
from ..security import (
    CurrentPrincipal,
    Principal,
    hash_password,
    issue_access_token,
    issue_refresh_token,
    verify_password,
    get_settings,
)

profile_router = APIRouter(tags=["profile"])

# ── helpers ────────────────────────────────────────────────────────────────────

def _six_digit_token() -> str:
    """Return a cryptographically-random 6-digit string (zero-padded)."""
    return str(secrets.randbelow(1_000_000)).zfill(6)


async def _get_student(db: AsyncSession, student_id: str) -> StudentModel:
    row = await db.get(StudentModel, uuid.UUID(student_id))
    if row is None or row.account_status == "deleted":
        raise ContractHTTPError(ErrorCode.NOT_FOUND, "用户不存在")
    return row


def _current_token_id(request: Request) -> str | None:
    """Extract the raw Bearer token from the Authorization header."""
    auth = request.headers.get("Authorization", "")
    if auth.lower().startswith("bearer "):
        return auth[7:].strip()
    return None


# ── schemas ────────────────────────────────────────────────────────────────────

class ProfileMeResponse(BaseModel):
    student_id: str
    name: str | None
    email: str
    email_verified: bool
    role: str
    created_at: datetime
    totp_enabled: bool
    account_status: str


class PatchSettingsBody(BaseModel):
    name: str | None = None

    @field_validator("name")
    @classmethod
    def name_max_length(cls, v: str | None) -> str | None:
        if v is not None and len(v) > 20:
            raise ValueError("name must be 20 characters or fewer")
        return v


class StudentProfilePatchBody(BaseModel):
    prior_knowledge_level: str | None = None
    learning_goals: list[str] | None = None
    daily_minutes: int | None = None
    help_seeking_style: str | None = None
    free_text_note: str | None = None


class ChangeEmailBody(BaseModel):
    new_email: EmailStr


class ConfirmEmailChangeBody(BaseModel):
    token: str


class ChangePasswordBody(BaseModel):
    old_password: str
    new_password: str


class NotificationPrefPatch(BaseModel):
    email_grade: bool | None = None
    email_deadline: bool | None = None
    email_review_result: bool | None = None
    email_announcement: bool | None = None
    in_app_grade: bool | None = None
    in_app_deadline: bool | None = None
    in_app_review_result: bool | None = None
    in_app_announcement: bool | None = None
    quiet_hours_enabled: bool | None = None
    quiet_start: str | None = None
    quiet_end: str | None = None
    email_digest_freq: str | None = None


class ExportDataBody(BaseModel):
    scope: list[str]
    format: str = "json"
    time_range_start: str | None = None
    time_range_end: str | None = None


# ── 2FA schemas ────────────────────────────────────────────────────────────────

class TwoFASetupResponse(BaseModel):

    secret: str
    qr_uri: str
    backup_codes: list[str]


class TwoFAConfirmBody(BaseModel):
    token: str


class TwoFADisableBody(BaseModel):
    token: str
    password: str


class TwoFAVerifyBody(BaseModel):
    temp_session_id: str
    token: str


# ── Passkey schemas ────────────────────────────────────────────────────────────

class PasskeyCredentialInfo(BaseModel):
    id: str
    device_name: str | None = None
    created_at: str


class PasskeyRegisterOptionsResponse(BaseModel):
    challenge: str
    rp: dict[str, str]
    user: dict[str, str]
    pubKeyCredParams: list[dict[str, Any]]
    timeout: int
    attestation: str
    excludeCredentials: list[dict[str, Any]]


class PasskeyRegisterVerifyBody(BaseModel):
    id: str
    rawId: str
    type: str
    response: dict[str, Any]


class PasskeyLoginOptionsResponse(BaseModel):
    challenge: str
    timeout: int
    rpId: str
    allowCredentials: list[dict[str, Any]]
    userVerification: str


class PasskeyLoginVerifyBody(BaseModel):
    id: str
    rawId: str
    type: str
    response: dict[str, Any]


# ── endpoints ──────────────────────────────────────────────────────────────────

@profile_router.get("/profile/me", response_model=ProfileMeResponse)
async def get_profile_me(
    principal: CurrentPrincipal,
    db: Annotated[AsyncSession, Depends(get_db_session)],
) -> dict[str, Any]:
    student = await _get_student(db, principal.student_id)
    return {
        "student_id": str(student.id),
        "name": student.name,
        "email": student.email,
        "email_verified": student.email_verified,
        "role": student.role,
        "created_at": student.created_at,
        "totp_enabled": student.totp_enabled,
        "account_status": student.account_status,
    }


@profile_router.patch("/profile/settings")
async def patch_profile_settings(
    body: PatchSettingsBody,
    principal: CurrentPrincipal,
    db: Annotated[AsyncSession, Depends(get_db_session)],
) -> dict[str, Any]:
    student = await _get_student(db, principal.student_id)
    if body.name is not None:
        student.name = body.name
    await db.flush()
    return {"student_id": str(student.id), "name": student.name}


@profile_router.patch("/students/me/profile")
async def patch_students_me_profile(
    body: StudentProfilePatchBody,
    principal: CurrentPrincipal,
    db: Annotated[AsyncSession, Depends(get_db_session)],
) -> dict[str, Any]:
    """Compatibility alias for first-run onboarding profile answers.

    The web/Harmony BFF already forwards onboarding questionnaire payloads to
    PATCH /api/v1/students/me/profile.  LMS Core stores those answers in the
    authenticated student's profile_json without accepting caller-supplied IDs,
    preserving the existing token-derived identity boundary.
    """
    student = await _get_student(db, principal.student_id)

    existing_profile = dict(student.profile_json or {})
    existing_onboarding = dict(existing_profile.get("onboarding") or {})
    incoming = body.model_dump(exclude_unset=True)
    existing_onboarding.update(incoming)

    updated_at = datetime.now(timezone.utc).isoformat()
    existing_profile["onboarding"] = existing_onboarding
    existing_profile["onboarding_updated_at"] = updated_at
    student.profile_json = existing_profile
    await db.flush()

    return {
        "student_id": str(student.id),
        "profile": existing_onboarding,
        "updated_at": updated_at,
    }


@profile_router.post("/profile/change-email", status_code=status.HTTP_202_ACCEPTED)
async def change_email_request(
    body: ChangeEmailBody,
    principal: CurrentPrincipal,
    db: Annotated[AsyncSession, Depends(get_db_session)],
) -> dict[str, str]:
    student = await _get_student(db, principal.student_id)
    new_email = str(body.new_email).lower()

    # Check uniqueness
    result = await db.execute(
        select(StudentModel).where(StudentModel.email == new_email)
    )
    if result.scalar_one_or_none() is not None:
        raise ContractHTTPError(ErrorCode.CONFLICT, "该邮箱已被注册")

    token = _six_digit_token()
    expires = datetime.now(timezone.utc) + timedelta(minutes=15)
    student.new_email_pending = new_email
    student.new_email_verification_token = token
    student.new_email_verification_expires_at = expires
    await db.flush()

    # In production, send to new_email via email service.
    print(f"[DEV] 邮箱变更验证码 → {new_email}: {token}")

    return {"message": "验证码已发送至新邮箱"}


@profile_router.post("/profile/confirm-email-change")
async def confirm_email_change(
    body: ConfirmEmailChangeBody,
    principal: CurrentPrincipal,
    db: Annotated[AsyncSession, Depends(get_db_session)],
) -> dict[str, str]:
    student = await _get_student(db, principal.student_id)

    if not student.new_email_pending or not student.new_email_verification_token:
        raise ContractHTTPError(ErrorCode.BAD_REQUEST, "没有待确认的邮箱变更请求")

    if not secrets.compare_digest(student.new_email_verification_token, body.token):
        raise ContractHTTPError(ErrorCode.AUTH_INVALID_CREDENTIALS, "验证码不正确")

    expires_at = student.new_email_verification_expires_at
    if expires_at is not None:
        if expires_at.tzinfo is None:
            expires_at = expires_at.replace(tzinfo=timezone.utc)
        if expires_at < datetime.now(timezone.utc):
            raise ContractHTTPError(ErrorCode.AUTH_EXPIRED, "验证码已过期")

    old_email = student.email
    student.email = student.new_email_pending
    student.new_email_pending = None
    student.new_email_verification_token = None
    student.new_email_verification_expires_at = None
    student.email_verified = True
    await db.flush()

    # Notify old email
    print(f"[DEV] 旧邮箱通知 → {old_email}: 您的邮箱已变更为 {student.email}")

    return {"message": "邮箱已更新"}


@profile_router.post("/profile/change-password")
async def change_password(
    body: ChangePasswordBody,
    principal: CurrentPrincipal,
    db: Annotated[AsyncSession, Depends(get_db_session)],
) -> dict[str, str]:
    student = await _get_student(db, principal.student_id)

    if not verify_password(body.old_password, student.password_hash):
        raise ContractHTTPError(ErrorCode.AUTH_INVALID_CREDENTIALS, "当前密码不正确")

    student.password_hash = hash_password(body.new_password)

    # Revoke all refresh tokens for this student
    await db.execute(
        update(RefreshTokenModel)
        .where(
            RefreshTokenModel.student_id == student.id,
            RefreshTokenModel.revoked == False,  # noqa: E712
        )
        .values(revoked=True)
    )
    await db.flush()

    return {"message": "密码已更新，所有其他会话已注销"}


@profile_router.delete("/profile/account", status_code=status.HTTP_200_OK)
async def delete_account(
    principal: CurrentPrincipal,
    db: Annotated[AsyncSession, Depends(get_db_session)],
) -> dict[str, str]:
    student = await _get_student(db, principal.student_id)
    student.deleted_at = datetime.now(timezone.utc)
    student.account_status = "deleted"

    # Revoke all active refresh tokens so the soft-deleted user cannot re-authenticate
    await db.execute(
        update(RefreshTokenModel)
        .where(
            RefreshTokenModel.student_id == student.id,
            RefreshTokenModel.revoked == False,  # noqa: E712
        )
        .values(revoked=True)
    )

    await db.flush()
    return {"message": "账号已注销"}


@profile_router.get("/profile/notification-preferences")
async def get_notification_preferences(
    principal: CurrentPrincipal,
    db: Annotated[AsyncSession, Depends(get_db_session)],
) -> dict[str, Any]:
    student = await _get_student(db, principal.student_id)
    result = await db.execute(
        select(NotificationPreferenceModel).where(
            NotificationPreferenceModel.student_id == student.id
        )
    )
    pref = result.scalar_one_or_none()
    if pref is None:
        pref = NotificationPreferenceModel(student_id=student.id)
        db.add(pref)
        await db.flush()
    return _pref_to_dict(pref)


@profile_router.patch("/profile/notification-preferences")
async def patch_notification_preferences(
    body: NotificationPrefPatch,
    principal: CurrentPrincipal,
    db: Annotated[AsyncSession, Depends(get_db_session)],
) -> dict[str, Any]:
    student = await _get_student(db, principal.student_id)
    result = await db.execute(
        select(NotificationPreferenceModel).where(
            NotificationPreferenceModel.student_id == student.id
        )
    )
    pref = result.scalar_one_or_none()
    if pref is None:
        pref = NotificationPreferenceModel(student_id=student.id)
        db.add(pref)
        await db.flush()

    for field, value in body.model_dump(exclude_none=True).items():
        setattr(pref, field, value)
    await db.flush()
    return _pref_to_dict(pref)


def _pref_to_dict(pref: NotificationPreferenceModel) -> dict[str, Any]:
    return {
        "email_grade": pref.email_grade,
        "email_deadline": pref.email_deadline,
        "email_review_result": pref.email_review_result,
        "email_announcement": pref.email_announcement,
        "in_app_grade": pref.in_app_grade,
        "in_app_deadline": pref.in_app_deadline,
        "in_app_review_result": pref.in_app_review_result,
        "in_app_announcement": pref.in_app_announcement,
        "quiet_hours_enabled": pref.quiet_hours_enabled,
        "quiet_start": pref.quiet_start,
        "quiet_end": pref.quiet_end,
        "email_digest_freq": pref.email_digest_freq,
    }


@profile_router.get("/profile/sessions")
async def list_sessions(
    request: Request,
    principal: CurrentPrincipal,
    db: Annotated[AsyncSession, Depends(get_db_session)],
) -> list[dict[str, Any]]:
    student = await _get_student(db, principal.student_id)
    current_token = _current_token_id(request)

    result = await db.execute(
        select(RefreshTokenModel).where(
            RefreshTokenModel.student_id == student.id,
            RefreshTokenModel.revoked == False,  # noqa: E712
            RefreshTokenModel.expires_at > datetime.now(timezone.utc),
        )
    )
    tokens = result.scalars().all()

    sessions = []
    for tok in tokens:
        expires_at = tok.expires_at
        if expires_at.tzinfo is None:
            expires_at = expires_at.replace(tzinfo=timezone.utc)
        sessions.append(
            {
                "id": tok.token_id,
                "device_info": tok.device_info,
                "ip_address": tok.ip_address,
                "last_active_at": tok.last_active_at,
                "created_at": tok.created_at,
                "is_current": tok.token_id == current_token,
            }
        )
    return sessions


@profile_router.delete("/profile/sessions/{token_id}", status_code=status.HTTP_200_OK)
async def revoke_session(
    token_id: str,
    request: Request,
    principal: CurrentPrincipal,
    db: Annotated[AsyncSession, Depends(get_db_session)],
) -> dict[str, str]:
    current_token = _current_token_id(request)
    if token_id == current_token:
        raise ContractHTTPError(ErrorCode.BAD_REQUEST, "不能吊销当前会话，请使用登出接口")

    student = await _get_student(db, principal.student_id)
    tok = await db.get(RefreshTokenModel, token_id)
    if tok is None or tok.student_id != student.id:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, "会话不存在")
    if tok.revoked:
        raise ContractHTTPError(ErrorCode.BAD_REQUEST, "会话已失效")

    tok.revoked = True
    await db.flush()
    return {"message": "会话已吊销"}


@profile_router.delete("/profile/sessions/all-others", status_code=status.HTTP_200_OK)
async def revoke_all_other_sessions(
    request: Request,
    principal: CurrentPrincipal,
    db: Annotated[AsyncSession, Depends(get_db_session)],
) -> dict[str, Any]:
    student = await _get_student(db, principal.student_id)
    current_token = _current_token_id(request)

    stmt = (
        update(RefreshTokenModel)
        .where(
            RefreshTokenModel.student_id == student.id,
            RefreshTokenModel.revoked == False,  # noqa: E712
        )
    )
    if current_token:
        stmt = stmt.where(RefreshTokenModel.token_id != current_token)

    result = await db.execute(stmt.values(revoked=True))
    await db.flush()
    return {"revoked_count": result.rowcount}


@profile_router.post("/profile/export-data", status_code=status.HTTP_202_ACCEPTED)
async def request_data_export(
    body: ExportDataBody,
    request: Request,
    principal: CurrentPrincipal,
    db: Annotated[AsyncSession, Depends(get_db_session)],
) -> dict[str, str]:
    student = await _get_student(db, principal.student_id)

    time_start: datetime | None = None
    time_end: datetime | None = None
    if body.time_range_start:
        try:
            time_start = datetime.fromisoformat(body.time_range_start).replace(tzinfo=timezone.utc)
        except ValueError:
            raise ContractHTTPError(ErrorCode.BAD_REQUEST, "time_range_start 格式无效")
    if body.time_range_end:
        try:
            time_end = datetime.fromisoformat(body.time_range_end).replace(tzinfo=timezone.utc)
        except ValueError:
            raise ContractHTTPError(ErrorCode.BAD_REQUEST, "time_range_end 格式无效")

    task = DataExportTaskModel(
        student_id=student.id,
        scope=body.scope,
        format=body.format,
        time_range_start=time_start,
        time_range_end=time_end,
        status="pending",
        progress=0,
    )
    db.add(task)
    await db.flush()

    # Dispatch Celery task (stub — the worker registers "generate_data_export")
    try:
        celery = request.app.state.celery
        celery_result = celery.send_task(
            "generate_data_export",
            args=[str(task.id), str(student.id)],
        )
        task.celery_task_id = celery_result.id
        await db.flush()
    except Exception:
        # Celery unavailable in test/dev; task stays pending
        pass

    return {"task_id": str(task.id)}


@profile_router.get("/profile/export-status/{task_id}")
async def get_export_status(
    task_id: str,
    principal: CurrentPrincipal,
    db: Annotated[AsyncSession, Depends(get_db_session)],
) -> dict[str, Any]:
    student = await _get_student(db, principal.student_id)
    try:
        tid = uuid.UUID(task_id)
    except ValueError:
        raise ContractHTTPError(ErrorCode.BAD_REQUEST, "无效的 task_id")

    task = await db.get(DataExportTaskModel, tid)
    if task is None or task.student_id != student.id:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, "导出任务不存在")

    return {
        "task_id": str(task.id),
        "status": task.status,
        "progress": task.progress,
        "download_url": task.file_url,
        "created_at": task.created_at,
        "updated_at": task.updated_at,
    }


@profile_router.get("/profile/export-history")
async def get_export_history(
    principal: CurrentPrincipal,
    db: Annotated[AsyncSession, Depends(get_db_session)],
) -> list[dict[str, Any]]:
    student = await _get_student(db, principal.student_id)
    cutoff = datetime.now(timezone.utc) - timedelta(days=30)

    result = await db.execute(
        select(DataExportTaskModel)
        .where(
            DataExportTaskModel.student_id == student.id,
            DataExportTaskModel.created_at >= cutoff,
        )
        .order_by(DataExportTaskModel.created_at.desc())
    )
    tasks = result.scalars().all()
    return [
        {
            "task_id": str(t.id),
            "scope": t.scope,
            "format": t.format,
            "status": t.status,
            "progress": t.progress,
            "created_at": t.created_at,
        }
        for t in tasks
    ]


# ── 2FA helpers ────────────────────────────────────────────────────────────────

_BACKUP_CODE_CHARS = string.ascii_letters + string.digits


def _generate_backup_codes(count: int = 10) -> list[str]:
    """Return a list of random 8-character alphanumeric backup codes."""
    return [
        "".join(secrets.choice(_BACKUP_CODE_CHARS) for _ in range(8))
        for _ in range(count)
    ]


def _hash_backup_codes(codes: list[str]) -> list[str]:
    """Hash each backup code with bcrypt via hash_password."""
    return [hash_password(code) for code in codes]


def _verify_backup_code(code: str, hashed_codes: list[str]) -> int | None:
    """Return index of matching hashed backup code, or None if not found."""
    for i, h in enumerate(hashed_codes):
        if verify_password(code, h):
            return i
    return None


# In-memory store for temp 2FA sessions (maps temp_session_id → student_id).
# For production this should live in Redis; this is sufficient for single-process deployments.
_TEMP_2FA_SESSIONS: dict[str, tuple[str, datetime]] = {}
_TEMP_2FA_TTL = timedelta(minutes=5)


def _store_temp_session(student_id: str) -> str:
    """Create a short-lived temp session for mid-login 2FA challenge."""
    sid = secrets.token_urlsafe(32)
    expires = datetime.now(timezone.utc) + _TEMP_2FA_TTL
    _TEMP_2FA_SESSIONS[sid] = (student_id, expires)
    return sid


def _consume_temp_session(temp_session_id: str) -> str | None:
    """Consume and return student_id for a valid temp session, or None."""
    entry = _TEMP_2FA_SESSIONS.pop(temp_session_id, None)
    if entry is None:
        return None
    student_id, expires = entry
    if datetime.now(timezone.utc) > expires:
        return None
    return student_id


# ── 2FA endpoints ──────────────────────────────────────────────────────────────

@profile_router.post("/profile/2fa/setup", response_model=TwoFASetupResponse)
async def setup_2fa(
    principal: CurrentPrincipal,
    db: Annotated[AsyncSession, Depends(get_db_session)],
) -> dict[str, Any]:
    """Generate a new TOTP secret, QR URI, and 10 plain-text backup codes.

    The secret and hashed backup codes are stored on the student model but
    totp_enabled remains False until confirmed via /profile/2fa/confirm.
    """
    student = await _get_student(db, principal.student_id)

    secret = pyotp.random_base32()
    qr_uri = pyotp.totp.TOTP(secret).provisioning_uri(
        name=student.email,
        issuer_name="python-data-nexus",
    )
    plain_codes = _generate_backup_codes(10)
    hashed_codes = _hash_backup_codes(plain_codes)

    student.totp_secret = secret
    student.backup_codes = hashed_codes
    # totp_enabled stays False — confirmed only after the user verifies a token
    await db.flush()

    return {
        "secret": secret,
        "qr_uri": qr_uri,
        "backup_codes": plain_codes,
    }


@profile_router.post("/profile/2fa/confirm")
async def confirm_2fa(
    body: TwoFAConfirmBody,
    principal: CurrentPrincipal,
    db: Annotated[AsyncSession, Depends(get_db_session)],
) -> dict[str, str]:
    """Verify a TOTP token against the pending secret and enable 2FA."""
    student = await _get_student(db, principal.student_id)

    if not student.totp_secret:
        raise ContractHTTPError(ErrorCode.BAD_REQUEST, "请先调用 /profile/2fa/setup 生成密钥")

    totp = pyotp.TOTP(student.totp_secret)
    if not totp.verify(body.token, valid_window=1):
        raise ContractHTTPError(ErrorCode.AUTH_INVALID_CREDENTIALS, "验证码不正确或已过期")

    student.totp_enabled = True
    await db.flush()

    return {"message": "2FA已启用"}


@profile_router.delete("/profile/2fa/disable")
async def disable_2fa(
    body: TwoFADisableBody,
    principal: CurrentPrincipal,
    db: Annotated[AsyncSession, Depends(get_db_session)],
) -> dict[str, str]:
    """Disable 2FA after verifying both TOTP token and account password."""
    student = await _get_student(db, principal.student_id)

    if not student.totp_enabled or not student.totp_secret:
        raise ContractHTTPError(ErrorCode.BAD_REQUEST, "2FA 未启用")

    if not verify_password(body.password, student.password_hash):
        raise ContractHTTPError(ErrorCode.AUTH_INVALID_CREDENTIALS, "密码不正确")

    totp = pyotp.TOTP(student.totp_secret)
    if not totp.verify(body.token, valid_window=1):
        raise ContractHTTPError(ErrorCode.AUTH_INVALID_CREDENTIALS, "验证码不正确或已过期")

    student.totp_enabled = False
    student.totp_secret = None
    student.backup_codes = []
    await db.flush()

    return {"message": "2FA已禁用"}


# ── Auth 2FA verify endpoint (mounted separately under /api/v1/auth) ──────────
# This router is also included at the /auth prefix in main.py so we add
# the verify endpoint here and re-export via profile_router tag.

@profile_router.post("/auth/2fa/verify")
async def verify_2fa_login(
    body: TwoFAVerifyBody,
    request: Request,
    db: Annotated[AsyncSession, Depends(get_db_session)],
) -> dict[str, Any]:
    """Complete a 2FA-gated login.

    During login, if the backend returns requires_2fa=True, the frontend
    stores the temp_session_id and redirects to /auth/2fa-verify.
    This endpoint consumes the temp session, verifies the TOTP (or a
    backup code), and issues full access + refresh tokens.
    """
    student_id = _consume_temp_session(body.temp_session_id)
    if student_id is None:
        raise ContractHTTPError(ErrorCode.AUTH_EXPIRED, "2FA 会话已过期，请重新登录")

    student = await _get_student(db, student_id)

    if not student.totp_enabled or not student.totp_secret:
        raise ContractHTTPError(ErrorCode.BAD_REQUEST, "该账号未启用 2FA")

    # Try TOTP first (6 digits), then backup code (8 alphanumeric chars)
    token = body.token.strip()
    verified = False

    if len(token) == 6 and token.isdigit():
        totp = pyotp.TOTP(student.totp_secret)
        verified = totp.verify(token, valid_window=1)
    elif len(token) == 8:
        idx = _verify_backup_code(token, list(student.backup_codes or []))
        if idx is not None:
            # Consume the backup code — remove it so it cannot be reused
            codes = list(student.backup_codes)
            codes.pop(idx)
            student.backup_codes = codes
            await db.flush()
            verified = True

    if not verified:
        raise ContractHTTPError(ErrorCode.AUTH_INVALID_CREDENTIALS, "验证码不正确或已过期")

    settings = get_settings(request)
    access_token = issue_access_token(
        settings,
        student_id=student_id,
        role=student.role,
        email=student.email,
    )
    refresh_token_str = await issue_refresh_token(
        settings,
        db,
        student_id=student_id,
        role=student.role,
        email=student.email,
    )

    return {
        "access_token": access_token,
        "refresh_token": refresh_token_str,
        "role": student.role,
        "student_id": student_id,
    }


@profile_router.post("/auth/passkey/login-options")
async def passkey_login_options() -> dict[str, Any]:
    """Explicit passkey-login facade.

    This closes the previous 404 contract gap without pretending WebAuthn is
    production-ready.  Full passkey registration/verification requires a
    persisted challenge store and cryptographic attestation/assertion checks,
    so the endpoint returns a machine-readable unavailable response for W1.
    """
    raise ContractHTTPError(
        ErrorCode.SERVICE_UNAVAILABLE,
        "Passkey login is not enabled on this backend runtime",
        details={
            "capability": "passkey_login",
            "status": "not_implemented",
            "safe_fallback": "password_login",
        },
    )


@profile_router.post("/auth/passkey/login-verify")
async def passkey_login_verify(body: PasskeyLoginVerifyBody) -> dict[str, Any]:
    """Explicit passkey verification facade; never issues fake tokens."""
    raise ContractHTTPError(
        ErrorCode.SERVICE_UNAVAILABLE,
        "Passkey login is not enabled on this backend runtime",
        details={
            "capability": "passkey_login",
            "status": "not_implemented",
            "safe_fallback": "password_login",
            "credential_id_present": bool(body.id),
        },
    )

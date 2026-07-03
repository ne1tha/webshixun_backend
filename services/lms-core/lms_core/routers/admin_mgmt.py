"""Admin user management and audit-log endpoints.

Routes (all under /api/v1, require role==admin):
  GET    /admin/users
  POST   /admin/users
  PATCH  /admin/users/{id}/role
  PATCH  /admin/users/{id}/status
  POST   /admin/users/{id}/reset-password
  DELETE /admin/users/{id}
  GET    /admin/audit-log
  POST   /admin/audit-log  (internal use)
"""
from __future__ import annotations

import random
import string
import uuid
from datetime import datetime, timezone
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query, status
from pydantic import BaseModel, EmailStr
from sqlalchemy import or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from packages.contracts import ErrorCode

from ..dependencies import get_db_session
from ..errors import ContractHTTPError
from ..models import AdminAuditLogModel, RefreshTokenModel, StudentModel
from ..security import (
    CurrentPrincipal,
    Principal,
    hash_password,
    require_roles,
)

admin_mgmt_router = APIRouter(tags=["admin"])

AdminPrincipal = Annotated[Principal, Depends(require_roles("admin"))]

# ── helpers ────────────────────────────────────────────────────────────────────

def _rand_temp_password(length: int = 6) -> str:
    alphabet = string.ascii_letters + string.digits
    return "".join(random.choices(alphabet, k=length))


async def _record_audit(
    db: AsyncSession,
    *,
    admin_id: uuid.UUID,
    target_id: uuid.UUID | None,
    action: str,
    detail: dict[str, Any],
) -> AdminAuditLogModel:
    entry = AdminAuditLogModel(
        admin_id=admin_id,
        target_id=target_id,
        action=action,
        detail=detail,
    )
    db.add(entry)
    await db.flush()
    return entry


# ── request/response schemas ───────────────────────────────────────────────────

class CreateUserBody(BaseModel):
    email: EmailStr
    name: str
    role: str = "student"
    password: str


class PatchRoleBody(BaseModel):
    role: str


class PatchStatusBody(BaseModel):
    status: str  # "active" | "locked"
    reason: str | None = None


class AuditLogBody(BaseModel):
    admin_id: str
    target_id: str | None = None
    action: str
    detail: dict[str, Any] = {}


# ── endpoints ──────────────────────────────────────────────────────────────────

@admin_mgmt_router.get("/admin/users")
async def list_users(
    principal: AdminPrincipal,
    db: Annotated[AsyncSession, Depends(get_db_session)],
    q: str | None = Query(default=None),
    role: str | None = Query(default=None),
    account_status: str | None = Query(default=None, alias="status"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
) -> dict[str, Any]:
    stmt = select(StudentModel)

    if q:
        like = f"%{q}%"
        stmt = stmt.where(
            or_(
                StudentModel.email.ilike(like),
                StudentModel.name.ilike(like),
            )
        )
    if role:
        stmt = stmt.where(StudentModel.role == role)
    if account_status:
        stmt = stmt.where(StudentModel.account_status == account_status)

    # Total count (subquery approach to avoid two round-trips)
    from sqlalchemy import func as sqlfunc
    count_result = await db.execute(
        select(sqlfunc.count()).select_from(stmt.subquery())
    )
    total = count_result.scalar_one()

    stmt = (
        stmt.order_by(StudentModel.created_at.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    result = await db.execute(stmt)
    rows = result.scalars().all()

    return {
        "total": total,
        "page": page,
        "page_size": page_size,
        "items": [_user_row(r) for r in rows],
    }


def _user_row(s: StudentModel) -> dict[str, Any]:
    return {
        "id": str(s.id),
        "email": s.email,
        "name": s.name,
        "role": s.role,
        "account_status": s.account_status,
        "email_verified": s.email_verified,
        "trust_level": s.trust_level,
        "created_at": s.created_at,
        "deleted_at": s.deleted_at,
    }


@admin_mgmt_router.get("/admin/users/{user_id}")
async def get_user_detail(
    user_id: str,
    principal: AdminPrincipal,
    db: Annotated[AsyncSession, Depends(get_db_session)],
) -> dict[str, Any]:
    try:
        uid = uuid.UUID(user_id)
    except ValueError:
        raise ContractHTTPError(ErrorCode.BAD_REQUEST, "无效的 user_id")

    student = await db.get(StudentModel, uid)
    if student is None:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, "用户不存在")

    return _user_row(student)


@admin_mgmt_router.post("/admin/users", status_code=status.HTTP_201_CREATED)
async def create_user(
    body: CreateUserBody,
    principal: AdminPrincipal,
    db: Annotated[AsyncSession, Depends(get_db_session)],
) -> dict[str, Any]:
    if body.role not in ("student", "teacher", "admin"):
        raise ContractHTTPError(ErrorCode.BAD_REQUEST, f"无效的角色: {body.role}")

    new_student = StudentModel(
        email=str(body.email).lower(),
        name=body.name,
        password_hash=hash_password(body.password),
        role=body.role,
        account_status="active",
    )
    db.add(new_student)
    try:
        await db.flush()
    except IntegrityError:
        raise ContractHTTPError(ErrorCode.CONFLICT, "该邮箱已存在")

    await _record_audit(
        db,
        admin_id=uuid.UUID(principal.student_id),
        target_id=new_student.id,
        action="create_user",
        detail={"email": new_student.email, "role": new_student.role},
    )
    return _user_row(new_student)


@admin_mgmt_router.patch("/admin/users/{user_id}/role")
async def patch_user_role(
    user_id: str,
    body: PatchRoleBody,
    principal: AdminPrincipal,
    db: Annotated[AsyncSession, Depends(get_db_session)],
) -> dict[str, Any]:
    if body.role not in ("student", "teacher", "admin"):
        raise ContractHTTPError(ErrorCode.BAD_REQUEST, f"无效的角色: {body.role}")

    try:
        uid = uuid.UUID(user_id)
    except ValueError:
        raise ContractHTTPError(ErrorCode.BAD_REQUEST, "无效的 user_id")

    student = await db.get(StudentModel, uid)
    if student is None:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, "用户不存在")

    old_role = student.role
    student.role = body.role
    await db.flush()

    await _record_audit(
        db,
        admin_id=uuid.UUID(principal.student_id),
        target_id=uid,
        action="change_role",
        detail={"from": old_role, "to": body.role},
    )
    return _user_row(student)


@admin_mgmt_router.patch("/admin/users/{user_id}/status")
async def patch_user_status(
    user_id: str,
    body: PatchStatusBody,
    principal: AdminPrincipal,
    db: Annotated[AsyncSession, Depends(get_db_session)],
) -> dict[str, Any]:
    if body.status not in ("active", "locked"):
        raise ContractHTTPError(ErrorCode.BAD_REQUEST, "status 必须是 active 或 locked")

    try:
        uid = uuid.UUID(user_id)
    except ValueError:
        raise ContractHTTPError(ErrorCode.BAD_REQUEST, "无效的 user_id")

    student = await db.get(StudentModel, uid)
    if student is None:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, "用户不存在")

    old_status = student.account_status
    student.account_status = body.status
    if body.status == "locked":
        student.locked_at = datetime.now(timezone.utc)
        student.locked_reason = body.reason
    else:
        student.locked_at = None
        student.locked_reason = None
    await db.flush()

    await _record_audit(
        db,
        admin_id=uuid.UUID(principal.student_id),
        target_id=uid,
        action="change_status",
        detail={"from": old_status, "to": body.status, "reason": body.reason},
    )
    return _user_row(student)


@admin_mgmt_router.post("/admin/users/{user_id}/reset-password")
async def reset_user_password(
    user_id: str,
    principal: AdminPrincipal,
    db: Annotated[AsyncSession, Depends(get_db_session)],
) -> dict[str, str]:
    try:
        uid = uuid.UUID(user_id)
    except ValueError:
        raise ContractHTTPError(ErrorCode.BAD_REQUEST, "无效的 user_id")

    student = await db.get(StudentModel, uid)
    if student is None:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, "用户不存在")

    temp_pw = _rand_temp_password(6)
    student.password_hash = hash_password(temp_pw)
    # Signal that the user must set a new password on next login
    profile = dict(student.profile_json or {})
    profile["must_change_password"] = True
    student.profile_json = profile
    await db.flush()

    # In production, send via email service.
    print(f"[DEV] 临时密码 → {student.email}: {temp_pw}")

    await _record_audit(
        db,
        admin_id=uuid.UUID(principal.student_id),
        target_id=uid,
        action="reset_password",
        detail={"email": student.email},
    )
    return {"message": "密码已重置，临时密码已发送至用户邮箱"}


@admin_mgmt_router.delete("/admin/users/{user_id}", status_code=status.HTTP_200_OK)
async def delete_user(
    user_id: str,
    principal: AdminPrincipal,
    db: Annotated[AsyncSession, Depends(get_db_session)],
) -> dict[str, str]:
    try:
        uid = uuid.UUID(user_id)
    except ValueError:
        raise ContractHTTPError(ErrorCode.BAD_REQUEST, "无效的 user_id")

    # Prevent admins from self-deleting
    if user_id == principal.student_id:
        raise ContractHTTPError(ErrorCode.BAD_REQUEST, "不能删除自己的账号")

    student = await db.get(StudentModel, uid)
    if student is None:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, "用户不存在")

    student.account_status = "deleted"
    student.deleted_at = datetime.now(timezone.utc)

    # Revoke all active refresh tokens so deleted user cannot obtain new access tokens
    await db.execute(
        update(RefreshTokenModel)
        .where(
            RefreshTokenModel.student_id == uid,
            RefreshTokenModel.revoked == False,  # noqa: E712
        )
        .values(revoked=True)
    )

    await db.flush()

    await _record_audit(
        db,
        admin_id=uuid.UUID(principal.student_id),
        target_id=uid,
        action="delete_user",
        detail={"email": student.email},
    )
    return {"message": "用户已注销"}


@admin_mgmt_router.get("/admin/audit-log")
async def get_audit_log(
    principal: AdminPrincipal,
    db: Annotated[AsyncSession, Depends(get_db_session)],
    user_id: str | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
) -> dict[str, Any]:
    stmt = select(AdminAuditLogModel)

    if user_id:
        try:
            uid = uuid.UUID(user_id)
        except ValueError:
            raise ContractHTTPError(ErrorCode.BAD_REQUEST, "无效的 user_id")
        stmt = stmt.where(
            or_(
                AdminAuditLogModel.admin_id == uid,
                AdminAuditLogModel.target_id == uid,
            )
        )

    from sqlalchemy import func as sqlfunc
    count_result = await db.execute(
        select(sqlfunc.count()).select_from(stmt.subquery())
    )
    total = count_result.scalar_one()

    stmt = (
        stmt.order_by(AdminAuditLogModel.created_at.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    result = await db.execute(stmt)
    rows = result.scalars().all()

    return {
        "total": total,
        "page": page,
        "page_size": page_size,
        "items": [
            {
                "id": str(r.id),
                "admin_id": str(r.admin_id),
                "target_id": str(r.target_id) if r.target_id else None,
                "action": r.action,
                "detail": r.detail,
                "created_at": r.created_at,
            }
            for r in rows
        ],
    }


@admin_mgmt_router.get("/admin/stats")
async def get_admin_stats(
    principal: AdminPrincipal,
    db: Annotated[AsyncSession, Depends(get_db_session)],
) -> dict[str, Any]:
    """Return platform-wide aggregate statistics for the admin overview panel."""
    from sqlalchemy import func as sqlfunc
    from ..models import CourseModel

    # User counts
    total_users_result = await db.execute(select(sqlfunc.count()).select_from(StudentModel))
    total_users = total_users_result.scalar_one()

    # Course count — gracefully handle case where CourseModel is not yet migrated
    try:
        total_courses_result = await db.execute(select(sqlfunc.count()).select_from(CourseModel))
        total_courses = total_courses_result.scalar_one()
    except Exception:
        total_courses = 0

    # Weekly active users (logged in within last 7 days via refresh token activity)
    try:
        from ..models import RefreshTokenModel
        from datetime import timedelta
        week_ago = datetime.now(timezone.utc) - timedelta(days=7)
        weekly_active_result = await db.execute(
            select(sqlfunc.count(sqlfunc.distinct(RefreshTokenModel.student_id))).where(
                RefreshTokenModel.created_at >= week_ago,
                RefreshTokenModel.revoked == False,  # noqa: E712
            )
        )
        weekly_active = weekly_active_result.scalar_one()
    except Exception:
        weekly_active = 0

    return {
        "user_count": total_users,
        "course_count": total_courses,
        "resource_count": 0,  # Resource count served by community service
        "weekly_active": weekly_active,
        "weekly_xapi_events": None,
    }



async def record_audit_log(
    body: AuditLogBody,
    principal: AdminPrincipal,
    db: Annotated[AsyncSession, Depends(get_db_session)],
) -> dict[str, Any]:
    """Internal endpoint for recording admin actions from other services."""
    try:
        admin_uuid = uuid.UUID(body.admin_id)
    except ValueError:
        raise ContractHTTPError(ErrorCode.BAD_REQUEST, "无效的 admin_id")

    target_uuid: uuid.UUID | None = None
    if body.target_id:
        try:
            target_uuid = uuid.UUID(body.target_id)
        except ValueError:
            raise ContractHTTPError(ErrorCode.BAD_REQUEST, "无效的 target_id")

    entry = await _record_audit(
        db,
        admin_id=admin_uuid,
        target_id=target_uuid,
        action=body.action,
        detail=body.detail,
    )
    return {
        "id": str(entry.id),
        "admin_id": str(entry.admin_id),
        "target_id": str(entry.target_id) if entry.target_id else None,
        "action": entry.action,
        "detail": entry.detail,
        "created_at": entry.created_at,
    }

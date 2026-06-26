from __future__ import annotations

import secrets
import uuid
from datetime import datetime, timezone
from typing import Annotated, Any

from fastapi import APIRouter, Depends, status

from ..dependencies import get_db_session, get_notifications
from ..errors import ContractHTTPError
from ..notifications import NotificationService
from ..security import CurrentPrincipal, require_roles
from .. import db_repository as repo
from packages.contracts import ErrorCode

grade_router = APIRouter(tags=["grades"], prefix="/submissions/{submission_id}/grade")


def _grade_to_dict(gr) -> dict[str, Any]:
    from ..services import isoformat
    return {
        "grade_id": str(gr.id),
        "state": gr.state,
        "score": float(gr.score) if gr.score is not None else None,
        "rubric_items": gr.rubric_items,
        "feedback_md": gr.feedback_md,
        "ai_confidence_score": float(gr.ai_confidence_score) if gr.ai_confidence_score is not None else None,
        "integrity_flag": gr.integrity_flag,
        "version_token": gr.version_token,
        "published_at": isoformat(gr.published_at),
    }


@grade_router.post("", status_code=status.HTTP_201_CREATED)
async def create_grade_draft(
    submission_id: str,
    body: dict[str, Any],
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    db=Depends(get_db_session),
) -> dict[str, Any]:
    """POST /submissions/{id}/grade — create or return existing draft."""
    sid = uuid.UUID(submission_id)
    existing = await repo.get_grade_record_by_submission(db, sid)
    if existing is not None:
        return {**_grade_to_dict(existing), "_idempotent": True}

    # grader_id is always the authenticated principal — never accepted from the request body.
    grader_id = principal.student_id
    version_token = secrets.token_hex(16)
    gr = await repo.create_grade_record(
        db,
        id=uuid.uuid4(),
        submission_id=sid,
        grader_id=uuid.UUID(grader_id),
        state="draft",
        score=body.get("score"),
        ai_confidence_score=body.get("ai_confidence_score"),
        version_token=version_token,
        rubric_items=[],
        feedback_md="",
        integrity_flag=False,
    )
    return _grade_to_dict(gr)


@grade_router.get("")
async def get_grade(
    submission_id: str,
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    db=Depends(get_db_session),
) -> dict[str, Any]:
    """GET /submissions/{id}/grade — fetch current grade record."""
    sid = uuid.UUID(submission_id)
    gr = await repo.get_grade_record_by_submission(db, sid)
    if gr is None:
        return {"grade_id": None, "state": None}
    return _grade_to_dict(gr)


@grade_router.patch("/{grade_id}")
async def update_grade_draft(
    submission_id: str,
    grade_id: str,
    body: dict[str, Any],
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    db=Depends(get_db_session),
) -> dict[str, Any]:
    """PATCH /submissions/{id}/grade/{grade_id} — autosave draft changes."""
    gr = await repo.get_grade_record(db, uuid.UUID(grade_id))
    if gr.state != "draft":
        raise ContractHTTPError(ErrorCode.CONFLICT, "只能修改 draft 状态的批改记录")

    incoming_token = body.get("version_token", "")
    if incoming_token and incoming_token != gr.version_token:
        raise ContractHTTPError(ErrorCode.CONFLICT, "version_token 冲突，另一批改者已修改该记录")

    new_token = secrets.token_hex(16)
    updates: dict[str, Any] = {"version_token": new_token}
    if "score" in body:
        updates["score"] = body["score"]
    if "rubric_items" in body:
        updates["rubric_items"] = body["rubric_items"]
    if "feedback_md" in body:
        updates["feedback_md"] = body["feedback_md"]
    if "integrity_flag" in body:
        updates["integrity_flag"] = body["integrity_flag"]

    gr = await repo.update_grade_record(db, uuid.UUID(grade_id), **updates)
    return _grade_to_dict(gr)


@grade_router.post("/{grade_id}/publish")
async def publish_grade(
    submission_id: str,
    grade_id: str,
    body: dict[str, Any],
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    db=Depends(get_db_session),
    notifications: NotificationService = Depends(get_notifications),
) -> dict[str, Any]:
    """POST /submissions/{id}/grade/{grade_id}/publish — publish grade to student."""
    from ..services import isoformat
    gr = await repo.get_grade_record(db, uuid.UUID(grade_id))

    if gr.state == "published":
        return {**_grade_to_dict(gr), "undo_window_ms": 0}

    if gr.score is None:
        raise ContractHTTPError(ErrorCode.BAD_REQUEST, "发布前必须填写评分")

    now = datetime.now(timezone.utc)
    async with db.begin_nested():
        gr = await repo.update_grade_record(
            db,
            uuid.UUID(grade_id),
            state="published",
            published_at=now,
        )
        await repo.update_submission_status(db, uuid.UUID(submission_id), "returned")

    notify = body.get("notify_student", True)
    if notify:
        submission = await repo.get_submission(db, uuid.UUID(submission_id))
        ns = notifications
        ns.queue_notification(
            student_id=str(submission.student_id),
            kind="grade_published",
            payload={"submission_id": submission_id, "grade_id": grade_id, "score": float(gr.score)},
        )

    return {
        **_grade_to_dict(gr),
        "published_at": isoformat(gr.published_at),
        "notification_queued_at": isoformat(now) if notify else None,
        "undo_window_ms": 5000,
    }


@grade_router.post("/{grade_id}/undo-publish")
async def undo_publish_grade(
    submission_id: str,
    grade_id: str,
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    db=Depends(get_db_session),
) -> dict[str, Any]:
    """POST /submissions/{id}/grade/{grade_id}/undo-publish — revert to draft."""
    gr = await repo.get_grade_record(db, uuid.UUID(grade_id))
    if gr.state != "published":
        raise ContractHTTPError(ErrorCode.VALIDATION_ERROR, "只能撤销 published 状态的批改记录")

    async with db.begin_nested():
        gr = await repo.update_grade_record(
            db,
            uuid.UUID(grade_id),
            state="draft",
            published_at=None,
        )
        await repo.update_submission_status(db, uuid.UUID(submission_id), "graded")

    return {
        "grade_id": str(gr.id),
        "state": "draft",
        "notification_cancelled": False,
    }

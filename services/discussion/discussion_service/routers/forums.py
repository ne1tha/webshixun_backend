from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import and_, func as sa_func, select
from sqlalchemy.ext.asyncio import AsyncSession

from packages.contracts import ErrorCode

from ..dependencies import get_current_principal, get_db_session, get_settings
from ..errors import ContractHTTPError
from ..models import DiscussionPostModel, DiscussionThreadModel
from ..reputation_client import award_reputation
from ..security import require_role

router = APIRouter(prefix="/api/v1/forums", tags=["forums"])


class CreateThreadRequest(BaseModel):
    course_id: uuid.UUID
    title: str
    body_md: str | None = None
    category_ids: list[uuid.UUID] | None = None
    anchor_type: str | None = None
    anchor_id: uuid.UUID | None = None
    is_anonymous: bool = False


class PostReplyRequest(BaseModel):
    body_md: str | None = None
    is_anonymous: bool = False


class UpdateThreadStatusRequest(BaseModel):
    status: Literal["open", "resolved"] | None = None
    is_pinned: bool | None = None


@router.post("/threads", status_code=201)
async def create_thread(
    body: CreateThreadRequest,
    db: AsyncSession = Depends(get_db_session),
    principal=Depends(require_role("student", "teacher", "admin")),
):
    thread = DiscussionThreadModel(
        id=uuid.uuid4(),
        course_id=body.course_id,
        author_id=uuid.UUID(principal.student_id),
        thread_type="discussion",
        title=body.title,
        body_md=body.body_md,
        is_anonymous=body.is_anonymous,
        status="open",
        kc_ids=[str(k) for k in (body.category_ids or [])],
        anchor_type=body.anchor_type,
        anchor_id=body.anchor_id,
    )
    db.add(thread)
    await db.flush()
    return {"thread_id": str(thread.id)}


@router.get("/threads")
async def list_threads(
    course_id: uuid.UUID = Query(...),
    status: str = Query(None),
    order: str = Query("newest"),
    page: int = Query(1, ge=1),
    db: AsyncSession = Depends(get_db_session),
    principal=Depends(get_current_principal),
):
    conditions = [
        DiscussionThreadModel.course_id == course_id,
        DiscussionThreadModel.thread_type == "discussion",
    ]
    if status:
        conditions.append(DiscussionThreadModel.status == status)
    q = select(DiscussionThreadModel).where(and_(*conditions))
    total = (await db.execute(select(sa_func.count()).select_from(q.subquery()))).scalar_one()
    if order == "newest":
        q = q.order_by(DiscussionThreadModel.created_at.desc())
    rows = (await db.execute(q.offset((page - 1) * 20).limit(20))).scalars().all()
    return {
        "total": total,
        "items": [
            {
                "thread_id": str(r.id),
                "title": r.title,
                "status": r.status,
                "reply_count": r.reply_count,
                "vote_count": r.vote_count,
                "is_pinned": r.is_pinned,
                "created_at": r.created_at.isoformat() if r.created_at else None,
            }
            for r in rows
        ],
    }


@router.post("/threads/{thread_id}/replies", status_code=201)
async def post_reply(
    thread_id: uuid.UUID,
    body: PostReplyRequest,
    db: AsyncSession = Depends(get_db_session),
    principal=Depends(require_role("student", "teacher", "admin")),
):
    thread = (
        await db.execute(select(DiscussionThreadModel).where(DiscussionThreadModel.id == thread_id).with_for_update())
    ).scalar_one_or_none()
    if not thread:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, "Thread not found")
    if thread.locked_at is not None:
        raise ContractHTTPError(ErrorCode.VALIDATION_ERROR, "Thread is locked")
    post = DiscussionPostModel(
        id=uuid.uuid4(),
        thread_id=thread_id,
        author_id=uuid.UUID(principal.student_id),
        body_md=body.body_md,
        is_anonymous=body.is_anonymous,
    )
    db.add(post)
    thread.reply_count = (thread.reply_count or 0) + 1
    await db.flush()
    return {"reply_id": str(post.id)}


@router.patch("/threads/{thread_id}/status")
async def update_thread_status(
    thread_id: uuid.UUID,
    body: UpdateThreadStatusRequest,
    db: AsyncSession = Depends(get_db_session),
    principal=Depends(get_current_principal),
):
    thread = (
        await db.execute(
            select(DiscussionThreadModel)
            .where(DiscussionThreadModel.id == thread_id)
            .with_for_update()
        )
    ).scalar_one_or_none()
    if not thread:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, "Thread not found")
    if principal.role not in ("teacher", "admin") and str(thread.author_id) != principal.student_id:
        raise ContractHTTPError(ErrorCode.FORBIDDEN, "Only thread author or moderator can update status")
    if body.status is not None:
        thread.status = body.status
    if body.is_pinned is not None:
        if principal.role not in ("teacher", "admin"):
            raise ContractHTTPError(ErrorCode.FORBIDDEN, "Only teacher/admin can pin threads")
        thread.is_pinned = body.is_pinned
    await db.flush()
    return {"thread_id": str(thread_id), "status": thread.status}


@router.post("/posts/{post_id}/endorse")
async def endorse_post(
    post_id: uuid.UUID,
    db: AsyncSession = Depends(get_db_session),
    principal=Depends(require_role("teacher", "admin")),
    settings=Depends(get_settings),
):
    post = (
        await db.execute(
            select(DiscussionPostModel).where(DiscussionPostModel.id == post_id).with_for_update()
        )
    ).scalar_one_or_none()
    if not post:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, "Post not found")
    post.endorsed_by_id = uuid.UUID(principal.student_id)
    endorsed_at = datetime.now(timezone.utc)
    post.endorsed_at = endorsed_at
    await db.flush()
    await award_reputation(str(post.author_id), "post_endorsed", 2.0, settings)
    return {"post_id": str(post_id), "endorsed_by_id": principal.student_id, "endorsed_at": datetime.now(timezone.utc).isoformat()}

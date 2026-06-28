from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from packages.contracts import ErrorCode

from ..dependencies import get_db_session, get_current_principal
from ..errors import ContractHTTPError
from ..models import DiscussionPostModel, DiscussionThreadModel
from ..security import require_role

router = APIRouter(prefix="/api/v1/forums", tags=["forums"])


class CreateThreadRequest(BaseModel):
    course_id: uuid.UUID
    title: str
    body_md: str
    category_ids: list[uuid.UUID] = []
    anchor_type: str | None = None
    anchor_id: uuid.UUID | None = None
    is_anonymous: bool = False


class UpdateThreadStatusRequest(BaseModel):
    status: str  # open | resolved


class EndorsePostRequest(BaseModel):
    pass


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
        status="open",
        is_anonymous=body.is_anonymous,
        anchor_type=body.anchor_type,
        anchor_id=body.anchor_id,
        kc_ids=[],
    )
    db.add(thread)
    await db.flush()
    return {"thread_id": str(thread.id)}


@router.get("/threads")
async def list_threads(
    course_id: uuid.UUID = Query(...),
    status: str | None = Query(None),
    order: str = Query("newest"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    db: AsyncSession = Depends(get_db_session),
    principal=Depends(get_current_principal),
):
    q = select(DiscussionThreadModel).where(
        DiscussionThreadModel.course_id == course_id,
        DiscussionThreadModel.thread_type == "discussion",
    )
    if status:
        q = q.where(DiscussionThreadModel.status == status)
    total = (await db.execute(select(func.count()).select_from(q.subquery()))).scalar_one()
    if order == "hot":
        q = q.order_by(DiscussionThreadModel.vote_count.desc(), DiscussionThreadModel.created_at.desc())
    elif order == "unresolved_first":
        q = q.order_by(DiscussionThreadModel.status.asc(), DiscussionThreadModel.created_at.desc())
    else:
        q = q.order_by(DiscussionThreadModel.created_at.desc())
    rows = (await db.execute(q.offset((page - 1) * page_size).limit(page_size))).scalars().all()
    return {
        "total": total,
        "items": [
            {
                "thread_id": str(t.id),
                "title": t.title,
                "status": t.status,
                "reply_count": t.reply_count,
                "vote_count": t.vote_count,
                "is_pinned": t.is_pinned,
                "created_at": t.created_at.isoformat() if t.created_at else None,
            }
            for t in rows
        ],
    }


@router.patch("/threads/{thread_id}/status")
async def update_thread_status(
    thread_id: uuid.UUID,
    body: UpdateThreadStatusRequest,
    db: AsyncSession = Depends(get_db_session),
    principal=Depends(require_role("student", "teacher", "admin")),
):
    if body.status not in ("open", "resolved"):
        raise ContractHTTPError(ErrorCode.VALIDATION_ERROR, "status must be open or resolved")
    thread = (await db.execute(select(DiscussionThreadModel).where(DiscussionThreadModel.id == thread_id).with_for_update())).scalar_one_or_none()
    if not thread:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, "Thread not found")
    if thread.status == "pending_moderation":
        raise ContractHTTPError(ErrorCode.CONFLICT, "Thread is pending moderation")
    if str(thread.author_id) != principal.student_id and principal.role not in ("teacher", "admin"):
        raise ContractHTTPError(ErrorCode.FORBIDDEN, "Only thread author or teacher can update status")
    thread.status = body.status
    await db.flush()
    return {"thread_id": str(thread.id), "status": thread.status}


@router.post("/posts/{post_id}/endorse")
async def endorse_post(
    post_id: uuid.UUID,
    db: AsyncSession = Depends(get_db_session),
    principal=Depends(require_role("teacher", "admin")),
):
    import datetime as _dt
    post = (await db.execute(select(DiscussionPostModel).where(DiscussionPostModel.id == post_id).with_for_update())).scalar_one_or_none()
    if not post:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, "Post not found")
    post.endorsed_by_id = uuid.UUID(principal.student_id)
    await db.flush()
    return {
        "post_id": str(post.id),
        "endorsed_by_id": str(post.endorsed_by_id),
        "endorsed_at": _dt.datetime.now(_dt.timezone.utc).isoformat(),
    }

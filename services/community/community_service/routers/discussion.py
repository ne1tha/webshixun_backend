from __future__ import annotations

import uuid
from typing import Literal

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import and_, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from packages.contracts import ErrorCode

from ..dependencies import get_current_principal, get_db_session
from ..errors import ContractHTTPError
from ..models import DiscussionPostModel, DiscussionThreadModel, DiscussionVoteModel, ReputationEventModel, StudentModel
from ..security import require_role

router = APIRouter(prefix="/api/v1/discussion", tags=["discussion"])


class CreateQuestionRequest(BaseModel):
    course_id: uuid.UUID
    title: str
    body_md: str
    kc_ids: list[uuid.UUID] = []
    anchor_type: str | None = None
    anchor_id: uuid.UUID | None = None


class PostAnswerRequest(BaseModel):
    body_md: str


class VoteRequest(BaseModel):
    object_id: uuid.UUID
    object_type: Literal["question", "answer", "post"]
    direction: Literal["up", "down", "cancel"]


@router.post("/questions", status_code=201)
async def create_question(
    body: CreateQuestionRequest,
    db: AsyncSession = Depends(get_db_session),
    principal=Depends(require_role("student", "teacher", "admin")),
):
    thread = DiscussionThreadModel(
        id=uuid.uuid4(),
        course_id=body.course_id,
        author_id=uuid.UUID(principal.student_id),
        thread_type="question",
        title=body.title,
        body_md=body.body_md,
        status="open",
        kc_ids=[str(k) for k in body.kc_ids],
        anchor_type=body.anchor_type,
        anchor_id=body.anchor_id,
    )
    db.add(thread)
    await db.flush()
    return {"question_id": str(thread.id), "status": "open"}


@router.get("/questions")
async def list_questions(
    course_id: uuid.UUID = Query(...),
    order: str = Query("newest"),
    kc_id: uuid.UUID | None = Query(None),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    db: AsyncSession = Depends(get_db_session),
    principal=Depends(get_current_principal),
):
    q = select(DiscussionThreadModel).where(
        and_(
            DiscussionThreadModel.course_id == course_id,
            DiscussionThreadModel.thread_type == "question",
        )
    )
    if kc_id is not None:
        # JSON array contains check
        q = q.where(DiscussionThreadModel.kc_ids.contains([str(kc_id)]))
    if order == "hot":
        q = q.order_by(DiscussionThreadModel.vote_count.desc(), DiscussionThreadModel.created_at.desc())
    elif order == "unanswered":
        q = q.where(DiscussionThreadModel.reply_count == 0).order_by(DiscussionThreadModel.created_at.desc())
    else:
        q = q.order_by(DiscussionThreadModel.created_at.desc())

    # count total
    from sqlalchemy import func as sqlfunc
    count_q = select(sqlfunc.count()).select_from(q.subquery())
    total = (await db.execute(count_q)).scalar_one()

    q = q.offset((page - 1) * page_size).limit(page_size)
    rows = (await db.execute(q)).scalars().all()
    return {
        "total": total,
        "items": [
            {
                "question_id": str(r.id),
                "title": r.title,
                "vote_count": r.vote_count,
                "answer_count": r.reply_count,
                "created_at": r.created_at.isoformat() if r.created_at else None,
            }
            for r in rows
        ],
    }


@router.post("/questions/{question_id}/answers", status_code=201)
async def post_answer(
    question_id: uuid.UUID,
    body: PostAnswerRequest,
    db: AsyncSession = Depends(get_db_session),
    principal=Depends(require_role("student", "teacher", "admin")),
):
    thread = (
        await db.execute(
            select(DiscussionThreadModel).where(DiscussionThreadModel.id == question_id)
        )
    ).scalar_one_or_none()
    if not thread:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, "Question not found")
    post = DiscussionPostModel(
        id=uuid.uuid4(),
        thread_id=question_id,
        author_id=uuid.UUID(principal.student_id),
        body_md=body.body_md,
    )
    db.add(post)
    thread.reply_count = (thread.reply_count or 0) + 1
    await db.flush()
    return {"answer_id": str(post.id)}


@router.post("/answers/{answer_id}/accept")
async def accept_answer(
    answer_id: uuid.UUID,
    db: AsyncSession = Depends(get_db_session),
    principal=Depends(require_role("student", "teacher", "admin")),
):
    post = (
        await db.execute(select(DiscussionPostModel).where(DiscussionPostModel.id == answer_id))
    ).scalar_one_or_none()
    if not post:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, "Answer not found")
    thread = (
        await db.execute(
            select(DiscussionThreadModel)
            .where(DiscussionThreadModel.id == post.thread_id)
            .with_for_update()
        )
    ).scalar_one_or_none()
    if not thread:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, "Thread not found")
    if str(thread.author_id) != principal.student_id and principal.role not in ("teacher", "admin"):
        raise ContractHTTPError(ErrorCode.FORBIDDEN, "Only question author or teacher can accept an answer")
    import datetime as _dt
    thread.accepted_post_id = answer_id
    thread.status = "resolved"
    db.add(ReputationEventModel(id=uuid.uuid4(), student_id=post.author_id, event_type="answer_accepted", delta=15.0))
    _contrib = (await db.execute(select(StudentModel).where(StudentModel.id == post.author_id).with_for_update())).scalar_one_or_none()
    if _contrib:
        _contrib.reputation_score = min(500.0, float(_contrib.reputation_score or 0) + 15.0)
    await db.flush()
    return {
        "question_id": str(thread.id),
        "accepted_answer_id": str(answer_id),
        "updated_at": _dt.datetime.now(_dt.timezone.utc).isoformat(),
    }


@router.post("/vote")
async def vote(
    body: VoteRequest,
    db: AsyncSession = Depends(get_db_session),
    principal=Depends(get_current_principal),
):
    object_id = body.object_id
    object_type = body.object_type
    direction = body.direction
    voter_id = uuid.UUID(principal.student_id)

    # Resolve target model for vote_count update
    if object_type == "question":
        target_model = DiscussionThreadModel
    else:
        target_model = DiscussionPostModel

    target = (
        await db.execute(select(target_model).where(target_model.id == object_id).with_for_update())
    ).scalar_one_or_none()
    if not target:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, f"{object_type} not found")

    existing = (
        await db.execute(
            select(DiscussionVoteModel).where(
                and_(
                    DiscussionVoteModel.voter_id == voter_id,
                    DiscussionVoteModel.object_id == object_id,
                    DiscussionVoteModel.object_type == object_type,
                )
            )
        )
    ).scalar_one_or_none()

    if direction == "cancel":
        if existing:
            prev_dir = existing.direction
            await db.delete(existing)
            target.vote_count = max(0, (target.vote_count or 0) - (1 if prev_dir == "up" else -1))
    else:
        if existing:
            if existing.direction != direction:
                delta = 2 if direction == "up" else -2
                target.vote_count = (target.vote_count or 0) + delta
                existing.direction = direction
        else:
            db.add(DiscussionVoteModel(
                id=uuid.uuid4(),
                voter_id=voter_id,
                object_id=object_id,
                object_type=object_type,
                direction=direction,
            ))
            target.vote_count = (target.vote_count or 0) + (1 if direction == "up" else -1)

    await db.flush()
    return {"vote_count": target.vote_count}

from __future__ import annotations

import uuid
from typing import Literal

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import and_, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from packages.contracts import ErrorCode

from ..dependencies import get_current_principal, get_db_session, get_settings
from ..errors import ContractHTTPError
from ..models import DiscussionPostModel, DiscussionThreadModel, DiscussionVoteModel
from ..reputation_client import award_reputation
from ..security import require_role

router = APIRouter(prefix="/api/v1/discussion", tags=["qa"])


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
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    db: AsyncSession = Depends(get_db_session),
    principal=Depends(get_current_principal),
):
    from sqlalchemy import func as sqlfunc
    q = select(DiscussionThreadModel).where(
        and_(
            DiscussionThreadModel.course_id == course_id,
            DiscussionThreadModel.thread_type == "question",
        )
    ).order_by(DiscussionThreadModel.created_at.desc())
    total = (await db.execute(select(sqlfunc.count()).select_from(q.subquery()))).scalar_one()
    rows = (await db.execute(q.offset((page - 1) * page_size).limit(page_size))).scalars().all()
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
        await db.execute(select(DiscussionThreadModel).where(DiscussionThreadModel.id == question_id))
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


@router.get("/questions/{question_id}/answers")
async def list_answers(
    question_id: uuid.UUID,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    db: AsyncSession = Depends(get_db_session),
    principal=Depends(get_current_principal),
):
    from sqlalchemy import func as sqlfunc
    q = select(DiscussionPostModel).where(
        DiscussionPostModel.thread_id == question_id
    ).order_by(DiscussionPostModel.created_at.asc())
    total = (await db.execute(select(sqlfunc.count()).select_from(q.subquery()))).scalar_one()
    rows = (await db.execute(q.offset((page - 1) * page_size).limit(page_size))).scalars().all()
    return {
        "total": total,
        "items": [
            {
                "answer_id": str(r.id),
                "author_id": str(r.author_id),
                "body_md": r.body_md,
                "vote_count": r.vote_count,
                "created_at": r.created_at.isoformat() if r.created_at else None,
            }
            for r in rows
        ],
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

    target_model = DiscussionThreadModel if object_type == "question" else DiscussionPostModel
    target = (
        await db.execute(select(target_model).where(target_model.id == object_id).with_for_update())
    ).scalar_one_or_none()
    if not target:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, f"{object_type} not found")

    existing = (
        await db.execute(
            select(DiscussionVoteModel).where(
                DiscussionVoteModel.voter_id == voter_id,
                DiscussionVoteModel.object_id == object_id,
                DiscussionVoteModel.object_type == object_type,
            ).with_for_update()
        )
    ).scalar_one_or_none()

    delta = 0
    if direction == "cancel":
        if existing:
            delta = -1 if existing.direction == "up" else 1
            await db.delete(existing)
    else:
        if existing:
            if existing.direction != direction:
                delta = 2 if direction == "up" else -2
                existing.direction = direction
        else:
            delta = 1 if direction == "up" else -1
            db.add(DiscussionVoteModel(
                id=uuid.uuid4(),
                voter_id=voter_id,
                object_id=object_id,
                object_type=object_type,
                direction=direction,
            ))

    target.vote_count = (target.vote_count or 0) + delta
    await db.flush()
    return {"object_id": str(object_id), "vote_count": target.vote_count}


@router.post("/answers/{answer_id}/accept")
async def accept_answer(
    answer_id: uuid.UUID,
    db: AsyncSession = Depends(get_db_session),
    principal=Depends(require_role("student", "teacher", "admin")),
    settings=Depends(get_settings),
):
    answer = (
        await db.execute(select(DiscussionPostModel).where(DiscussionPostModel.id == answer_id))
    ).scalar_one_or_none()
    if not answer:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, "Answer not found")

    thread = (
        await db.execute(select(DiscussionThreadModel).where(DiscussionThreadModel.id == answer.thread_id).with_for_update())
    ).scalar_one_or_none()
    if not thread:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, "Thread not found")

    if str(thread.author_id) != principal.student_id:
        raise ContractHTTPError(ErrorCode.FORBIDDEN, "Only the thread author can accept an answer")

    thread.accepted_post_id = answer_id
    thread.status = "resolved"
    await db.flush()

    await award_reputation(str(answer.author_id), "answer_accepted", 15.0, settings)

    return {
        "answer_id": str(answer.id),
        "thread_id": str(answer.thread_id),
        "author_id": str(answer.author_id),
        "body_md": answer.body_md,
        "vote_count": answer.vote_count,
        "accepted": True,
    }

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, JSON, Numeric, String, Text, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class DiscussionThreadModel(Base):
    __tablename__ = "discussion_thread"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    course_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    author_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    thread_type: Mapped[str] = mapped_column(String(20), nullable=False, default="discussion")
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    body_md: Mapped[str | None] = mapped_column(Text, nullable=True, default=None)
    body_html: Mapped[str | None] = mapped_column(Text, nullable=True, default=None)
    status: Mapped[str] = mapped_column(String(30), nullable=False, default="open")
    is_pinned: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    pinned_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    is_anonymous: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    locked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    anchor_type: Mapped[str | None] = mapped_column(String(30), nullable=True)
    anchor_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    kc_ids: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    vote_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    reply_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    accepted_post_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    endorsed_by_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class DiscussionPostModel(Base):
    __tablename__ = "discussion_post"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    thread_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("discussion_thread.id", ondelete="CASCADE"), nullable=False)
    parent_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("discussion_post.id", ondelete="SET NULL"), nullable=True)
    author_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    body_md: Mapped[str | None] = mapped_column(Text, nullable=True, default=None)
    body_html: Mapped[str | None] = mapped_column(Text, nullable=True, default=None)
    is_anonymous: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_deleted: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    endorsed_by_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    endorsed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    vote_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class AnnotationModel(Base):
    __tablename__ = "annotation"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    author_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    course_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    anchor_type: Mapped[str] = mapped_column(String(30), nullable=False)
    anchor_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    position_json: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    body_md: Mapped[str | None] = mapped_column(Text, nullable=True, default=None)
    body_html: Mapped[str | None] = mapped_column(Text, nullable=True, default=None)
    is_private: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_stale: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    vote_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    submission_version: Mapped[str | None] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class DiscussionVoteModel(Base):
    __tablename__ = "discussion_vote"
    __table_args__ = (UniqueConstraint("voter_id", "object_id", "object_type", name="uq_dv_voter_object"),)

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    voter_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    object_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    object_type: Mapped[str] = mapped_column(String(20), nullable=False)
    direction: Mapped[str] = mapped_column(String(10), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class PeerReviewModel(Base):
    __tablename__ = "peer_review"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    submission_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    submitter_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    reviewer_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    task_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    review_type: Mapped[str] = mapped_column(String(20), nullable=False, default="rubric")
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="assigned")
    overall_score: Mapped[float | None] = mapped_column(Numeric(6, 2), nullable=True)
    overall_comment_md: Mapped[str | None] = mapped_column(Text, nullable=True, default=None)
    is_anonymous: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    ai_assist_used: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    assigned_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class PeerReviewAnswerModel(Base):
    __tablename__ = "peer_review_answer"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    peer_review_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("peer_review.id", ondelete="CASCADE"), nullable=False)
    criterion: Mapped[str] = mapped_column(String(128), nullable=False)
    score: Mapped[float] = mapped_column(Numeric(6, 2), nullable=False, default=0)
    max_score: Mapped[float] = mapped_column(Numeric(6, 2), nullable=False, default=10)
    feedback_md: Mapped[str | None] = mapped_column(Text, nullable=True, default=None)
    choice_label: Mapped[str | None] = mapped_column(String(32), nullable=True)

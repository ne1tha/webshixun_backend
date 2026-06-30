from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, JSON, Numeric, String, Text, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class StudentModel(Base):
    __tablename__ = "student"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    email: Mapped[str] = mapped_column(String(255), nullable=False, unique=True)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    trust_level: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    reputation_score: Mapped[float] = mapped_column(Numeric(8, 2), nullable=False, default=0)
    role: Mapped[str] = mapped_column(String(20), nullable=False, default="student")
    profile_json: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    # Auth infrastructure fields
    name: Mapped[str | None] = mapped_column(String(100), nullable=True, default=None)
    email_verified: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    email_verification_token: Mapped[str | None] = mapped_column(String(6), nullable=True, default=None)
    email_verification_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    email_verification_rate_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    email_verification_rate_reset_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    password_reset_token: Mapped[str | None] = mapped_column(String(6), nullable=True, default=None)
    password_reset_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    password_reset_attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    password_reset_rate_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    password_reset_rate_reset_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    failed_login_attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    locked_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    account_status: Mapped[str] = mapped_column(String(20), nullable=False, default="active")
    locked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    locked_reason: Mapped[str | None] = mapped_column(String(255), nullable=True, default=None)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    totp_secret: Mapped[str | None] = mapped_column(String(64), nullable=True, default=None)
    backup_codes: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    totp_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    new_email_pending: Mapped[str | None] = mapped_column(String(255), nullable=True, default=None)
    new_email_verification_token: Mapped[str | None] = mapped_column(String(6), nullable=True, default=None)
    new_email_verification_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class CourseModel(Base):
    __tablename__ = "course"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    teacher_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("student.id"), nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="draft")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class TaskModel(Base):
    __tablename__ = "task"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    course_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("course.id", ondelete="CASCADE"), nullable=False)
    type: Mapped[str] = mapped_column(String(30), nullable=False)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True, default=None)
    deadline: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    submission_config: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)


class SubmissionModel(Base):
    __tablename__ = "submission"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    student_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("student.id"), nullable=False)
    task_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("task.id"), nullable=False)
    content_path: Mapped[str | None] = mapped_column(String(1024), nullable=True)
    code_content: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="submitted")
    ai_score: Mapped[float | None] = mapped_column(Numeric(6, 2), nullable=True)
    rubric_scores: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    feedback_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class FeedbackInteractionModel(Base):
    __tablename__ = "feedback_interaction"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    submission_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("submission.id", ondelete="CASCADE"), nullable=False)
    student_viewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    student_acted: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    acted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    revised_submission_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)


class KnowledgeConceptModel(Base):
    __tablename__ = "knowledge_concept"
    __table_args__ = (UniqueConstraint("course_id", "name", name="uq_kc_course_name"),)

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    bloom_level: Mapped[str] = mapped_column(String(20), nullable=False, default="remember")
    difficulty_level: Mapped[str] = mapped_column(String(20), nullable=False, default="medium")
    confidence: Mapped[float] = mapped_column(Numeric(4, 3), nullable=False, default=1.0)
    course_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("course.id", ondelete="CASCADE"), nullable=False)
    parent_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("knowledge_concept.id", ondelete="SET NULL"), nullable=True)
    source_proposal_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)


class KnowledgePrerequisiteModel(Base):
    __tablename__ = "knowledge_prerequisite"

    concept_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("knowledge_concept.id", ondelete="CASCADE"), primary_key=True)
    prerequisite_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("knowledge_concept.id", ondelete="CASCADE"), primary_key=True)


class ResourceModel(Base):
    __tablename__ = "resource"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    type: Mapped[str] = mapped_column(String(20), nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="pending")
    source_type: Mapped[str] = mapped_column(String(30), nullable=False)
    trust_level: Mapped[int] = mapped_column(Integer, nullable=False)
    contributor_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("student.id", ondelete="RESTRICT"), nullable=False)
    content_url: Mapped[str] = mapped_column(String(1024), nullable=False)
    related_kcs: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    description: Mapped[str | None] = mapped_column(Text, nullable=True, default=None)
    reviewed_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("student.id", ondelete="SET NULL"), nullable=True)
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    review_feedback: Mapped[str | None] = mapped_column(Text, nullable=True)
    content_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)
    source_platform: Mapped[str | None] = mapped_column(String(20), nullable=True)
    ai_check_skipped: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)


class ReviewItemModel(Base):
    __tablename__ = "review_item"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    resource_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("resource.id", ondelete="CASCADE"), nullable=False)
    reviewer_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("student.id", ondelete="RESTRICT"), nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="pending")
    feedback: Mapped[str | None] = mapped_column(Text, nullable=True)
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class LearnerStateModel(Base):
    __tablename__ = "learner_state"
    __table_args__ = (UniqueConstraint("student_id", "kc_id", name="uq_ls_student_kc"),)

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    student_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("student.id", ondelete="CASCADE"), nullable=False)
    kc_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("knowledge_concept.id", ondelete="CASCADE"), nullable=False)
    mastery_prob: Mapped[float] = mapped_column(Numeric(5, 4), nullable=False, default=0)
    misconceptions: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    last_review_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    next_review_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    stability: Mapped[float | None] = mapped_column(Numeric(8, 4), nullable=True)
    difficulty: Mapped[float | None] = mapped_column(Numeric(5, 4), nullable=True)
    reps: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    lapses: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    elapse_days: Mapped[float] = mapped_column(Numeric(10, 4), nullable=False, default=0)


class VideoEventModel(Base):
    __tablename__ = "video_event"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    student_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("student.id", ondelete="CASCADE"), nullable=False)
    resource_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("resource.id", ondelete="SET NULL"), nullable=True)
    verb: Mapped[str] = mapped_column(String(20), nullable=False)
    time_from: Mapped[float] = mapped_column(Numeric(10, 3), nullable=False, default=0)
    time_to: Mapped[float] = mapped_column(Numeric(10, 3), nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class NotificationLogModel(Base):
    __tablename__ = "notification_log"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    student_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("student.id", ondelete="CASCADE"), nullable=False)
    channel: Mapped[str] = mapped_column(String(20), nullable=False)
    kind: Mapped[str] = mapped_column(String(50), nullable=False)
    payload: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="queued")
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class XAPIStatementModel(Base):
    __tablename__ = "xapi_statements"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    statement_id: Mapped[str] = mapped_column(String(255), unique=True, nullable=False)
    statement: Mapped[dict] = mapped_column(JSON, nullable=False)
    stored_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class RefreshTokenModel(Base):
    __tablename__ = "refresh_token"

    token_id: Mapped[str] = mapped_column(String(255), primary_key=True)
    student_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("student.id", ondelete="CASCADE"), nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    revoked: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    device_info: Mapped[str | None] = mapped_column(String(255), nullable=True, default=None)
    ip_address: Mapped[str | None] = mapped_column(String(45), nullable=True, default=None)
    last_active_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class GradeRecordModel(Base):
    """Grades the grading lifecycle: draft → published.  One record per submission."""

    __tablename__ = "grade_record"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    submission_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("submission.id", ondelete="CASCADE"), nullable=False, unique=True)
    grader_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("student.id", ondelete="RESTRICT"), nullable=False)
    state: Mapped[str] = mapped_column(String(20), nullable=False, default="draft")
    score: Mapped[float | None] = mapped_column(Numeric(6, 2), nullable=True)
    rubric_items: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    feedback_md: Mapped[str | None] = mapped_column(Text, nullable=True, default=None)
    ai_confidence_score: Mapped[float | None] = mapped_column(Numeric(4, 3), nullable=True)
    integrity_flag: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    version_token: Mapped[str | None] = mapped_column(String(64), nullable=True, default=None)
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


# ── Community layer models (D-package schema, same DB) ──────────────────────

class DiscussionThreadModel(Base):
    __tablename__ = "discussion_thread"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    course_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("course.id", ondelete="CASCADE"), nullable=False)
    author_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("student.id", ondelete="RESTRICT"), nullable=False)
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
    endorsed_by_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("student.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class DiscussionPostModel(Base):
    __tablename__ = "discussion_post"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    thread_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("discussion_thread.id", ondelete="CASCADE"), nullable=False)
    parent_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("discussion_post.id", ondelete="SET NULL"), nullable=True)
    author_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("student.id", ondelete="RESTRICT"), nullable=False)
    body_md: Mapped[str | None] = mapped_column(Text, nullable=True, default=None)
    body_html: Mapped[str | None] = mapped_column(Text, nullable=True, default=None)
    is_anonymous: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_deleted: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    endorsed_by_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("student.id", ondelete="SET NULL"), nullable=True)
    vote_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class AnnotationModel(Base):
    __tablename__ = "annotation"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    author_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("student.id", ondelete="RESTRICT"), nullable=False)
    course_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("course.id", ondelete="CASCADE"), nullable=False)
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


class PeerReviewModel(Base):
    __tablename__ = "peer_review"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    submission_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("submission.id", ondelete="RESTRICT"), nullable=False)
    reviewer_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("student.id", ondelete="RESTRICT"), nullable=False)
    task_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("task.id", ondelete="RESTRICT"), nullable=False)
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


class ContentReportModel(Base):
    __tablename__ = "content_report"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    object_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    object_type: Mapped[str] = mapped_column(String(30), nullable=False)
    reporter_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("student.id", ondelete="RESTRICT"), nullable=False)
    course_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("course.id", ondelete="CASCADE"), nullable=False)
    reason: Mapped[str] = mapped_column(String(30), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True, default=None)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="pending")
    action_taken: Mapped[str | None] = mapped_column(String(64), nullable=True)
    resolver_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("student.id", ondelete="SET NULL"), nullable=True)
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class ResourceSimilarityModel(Base):
    __tablename__ = "resource_similarity"

    id_a: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("resource.id", ondelete="CASCADE"), primary_key=True)
    id_b: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("resource.id", ondelete="CASCADE"), primary_key=True)
    similarity: Mapped[float] = mapped_column(Numeric(6, 5), nullable=False)
    model_version: Mapped[str] = mapped_column(String(64), nullable=False, default="text-embedding-v4")
    computed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class NodeProposalModel(Base):
    __tablename__ = "node_proposal"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    course_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("course.id", ondelete="CASCADE"), nullable=False)
    proposer_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("student.id", ondelete="RESTRICT"), nullable=False)
    proposed_name: Mapped[str] = mapped_column(String(200), nullable=False)
    proposed_description: Mapped[str | None] = mapped_column(Text, nullable=True, default=None)
    proposed_bloom_level: Mapped[str | None] = mapped_column(String(20), nullable=True)
    proposed_difficulty: Mapped[str | None] = mapped_column(String(20), nullable=True)
    proposed_parent_kc_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("knowledge_concept.id", ondelete="SET NULL"), nullable=True)
    rationale: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="draft")
    voting_ends_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    approved_kc_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("knowledge_concept.id", ondelete="SET NULL"), nullable=True)
    reviewer_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("student.id", ondelete="SET NULL"), nullable=True)
    review_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    vote_snapshot_at_review: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    vote_count_up: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    vote_count_down: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class NodeProposalVoteModel(Base):
    __tablename__ = "node_proposal_vote"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    proposal_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("node_proposal.id", ondelete="CASCADE"), nullable=False)
    voter_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("student.id", ondelete="RESTRICT"), nullable=False)
    is_upvote: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    voted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


# ── Auth infrastructure tables ──────────────────────────────────────────────

class AdminAuditLogModel(Base):
    __tablename__ = "admin_audit_log"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    admin_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("student.id", ondelete="RESTRICT"), nullable=False)
    target_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    action: Mapped[str] = mapped_column(String(50), nullable=False)
    detail: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class NotificationPreferenceModel(Base):
    __tablename__ = "notification_preference"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    student_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("student.id", ondelete="CASCADE"), nullable=False, unique=True)
    email_grade: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    email_deadline: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    email_review_result: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    email_announcement: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    in_app_grade: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    in_app_deadline: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    in_app_review_result: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    in_app_announcement: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    quiet_hours_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    quiet_start: Mapped[str] = mapped_column(String(5), nullable=False, default="22:00")
    quiet_end: Mapped[str] = mapped_column(String(5), nullable=False, default="08:00")
    email_digest_freq: Mapped[str] = mapped_column(String(20), nullable=False, default="realtime")


class DataExportTaskModel(Base):
    __tablename__ = "data_export_task"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    student_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("student.id", ondelete="CASCADE"), nullable=False)
    scope: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    format: Mapped[str] = mapped_column(String(10), nullable=False)
    time_range_start: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    time_range_end: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="pending")
    progress: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    file_url: Mapped[str | None] = mapped_column(String(1024), nullable=True)
    file_size_bytes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    error_msg: Mapped[str | None] = mapped_column(Text, nullable=True)
    celery_task_id: Mapped[str | None] = mapped_column(String(255), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


# ── Exam layer models (E4 exam-assessment-flow) ──────────────────────────────

class ExamSessionModel(Base):
    """One exam attempt by one student for one task (exam type)."""

    __tablename__ = "exam_session"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    task_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("task.id", ondelete="CASCADE"), nullable=False)
    student_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("student.id", ondelete="CASCADE"), nullable=False)
    # Snapshot of all question metadata at session creation time.
    # Each item: {question_id, type, content, kc_id, difficulty_b, bloom_level, max_score}
    questions_snapshot: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    # Aggregated answers map keyed by question_id
    answers: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="active")
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    ends_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    force_submitted: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class ExamAnswerModel(Base):
    """One code submission for one question within an exam session."""

    __tablename__ = "exam_answer"
    __table_args__ = (UniqueConstraint("session_id", "question_id", name="uq_exam_answer_session_question"),)

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    session_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("exam_session.id", ondelete="CASCADE"), nullable=False)
    question_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    # Token returned by Execution Runner for async callback correlation
    execution_token: Mapped[str | None] = mapped_column(String(255), nullable=True, unique=True)
    source_code: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_correct: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    points_earned: Mapped[float | None] = mapped_column(Numeric(6, 2), nullable=True)
    max_score: Mapped[float | None] = mapped_column(Numeric(6, 2), nullable=True)
    test_results: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    submitted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class ExamReflectionModel(Base):
    """Post-exam structured reflection submitted by the student."""

    __tablename__ = "exam_reflection"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    session_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("exam_session.id", ondelete="CASCADE"), nullable=False, unique=True)
    q1_hardest: Mapped[str | None] = mapped_column(Text, nullable=True)
    q2_strategy: Mapped[str | None] = mapped_column(Text, nullable=True)
    q3_resources_needed: Mapped[str | None] = mapped_column(Text, nullable=True)
    submitted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


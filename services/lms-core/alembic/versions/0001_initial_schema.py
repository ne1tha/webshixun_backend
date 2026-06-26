"""initial schema

Revision ID: 0001
Revises:
Create Date: 2026-06-25

"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    # ── student ────────────────────────────────────────────────────────────
    op.create_table(
        "student",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("email", sa.String(255), nullable=False, unique=True),
        sa.Column("password_hash", sa.String(255), nullable=False),
        sa.Column("trust_level", sa.SmallInteger(), nullable=False, server_default="1"),
        sa.Column("reputation_score", sa.Numeric(8, 2), nullable=False, server_default="0.00"),
        sa.Column("role", sa.String(20), nullable=False, server_default="student"),
        sa.Column("profile_json", sa.JSON(), nullable=False, server_default="{}"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )
    op.create_index("idx_student_email", "student", ["email"])
    op.create_index("idx_student_role", "student", ["role"])
    op.create_index("idx_student_trust", "student", ["trust_level"])

    # ── course ─────────────────────────────────────────────────────────────
    op.create_table(
        "course",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("name", sa.String(255), nullable=False),
        sa.Column("teacher_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("student.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("status", sa.String(20), nullable=False, server_default="draft"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )
    op.create_index("idx_course_teacher", "course", ["teacher_id"])
    op.create_index("idx_course_status", "course", ["status"])

    # ── knowledge_concept ──────────────────────────────────────────────────
    op.create_table(
        "knowledge_concept",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("name", sa.String(255), nullable=False),
        sa.Column("bloom_level", sa.String(20), nullable=False, server_default="remember"),
        sa.Column("difficulty_level", sa.String(20), nullable=False, server_default="medium"),
        sa.Column("confidence", sa.Numeric(4, 3), nullable=False, server_default="1.000"),
        sa.Column("course_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("course.id", ondelete="CASCADE"), nullable=False),
        sa.Column("parent_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("knowledge_concept.id", ondelete="SET NULL"), nullable=True),
        sa.Column("source_proposal_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.UniqueConstraint("course_id", "name", name="uq_kc_course_name"),
    )
    op.create_index("idx_kc_course", "knowledge_concept", ["course_id"])
    op.create_index("idx_kc_parent", "knowledge_concept", ["parent_id"])
    op.create_index("idx_kc_bloom", "knowledge_concept", ["bloom_level"])

    # ── knowledge_prerequisite ─────────────────────────────────────────────
    op.create_table(
        "knowledge_prerequisite",
        sa.Column("concept_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("knowledge_concept.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("prerequisite_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("knowledge_concept.id", ondelete="CASCADE"), primary_key=True),
    )

    # ── task ───────────────────────────────────────────────────────────────
    op.create_table(
        "task",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("course_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("course.id", ondelete="CASCADE"), nullable=False),
        sa.Column("type", sa.String(30), nullable=False),
        sa.Column("title", sa.String(255), nullable=False),
        sa.Column("description", sa.Text(), nullable=False, server_default=""),
        sa.Column("deadline", sa.DateTime(timezone=True), nullable=True),
        sa.Column("submission_config", sa.JSON(), nullable=False, server_default="{}"),
    )
    op.create_index("idx_task_course", "task", ["course_id"])
    op.create_index("idx_task_type", "task", ["type"])

    # ── resource ───────────────────────────────────────────────────────────
    op.create_table(
        "resource",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("title", sa.String(255), nullable=False),
        sa.Column("type", sa.String(20), nullable=False),
        sa.Column("status", sa.String(20), nullable=False, server_default="pending"),
        sa.Column("source_type", sa.String(30), nullable=False),
        sa.Column("trust_level", sa.SmallInteger(), nullable=False),
        sa.Column("contributor_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("student.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("content_url", sa.String(1024), nullable=False),
        sa.Column("related_kcs", sa.JSON(), nullable=False, server_default="[]"),
        sa.Column("description", sa.Text(), nullable=False, server_default=""),
        sa.Column("reviewed_by", postgresql.UUID(as_uuid=True), sa.ForeignKey("student.id", ondelete="SET NULL"), nullable=True),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("review_feedback", sa.Text(), nullable=True),
        sa.Column("content_hash", sa.String(64), nullable=True),
        sa.Column("source_platform", sa.String(20), nullable=True),
        sa.Column("ai_check_skipped", sa.Boolean(), nullable=False, server_default="false"),
    )
    op.create_index("idx_resource_status", "resource", ["status"])
    op.create_index("idx_resource_source_type", "resource", ["source_type"])
    op.create_index("idx_resource_trust_level", "resource", ["trust_level"])
    op.create_index("idx_resource_contributor", "resource", ["contributor_id"])
    op.create_index("idx_resource_status_source", "resource", ["status", "source_type"])

    # ── learner_state ──────────────────────────────────────────────────────
    op.create_table(
        "learner_state",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("student_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("student.id", ondelete="CASCADE"), nullable=False),
        sa.Column("kc_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("knowledge_concept.id", ondelete="CASCADE"), nullable=False),
        sa.Column("mastery_prob", sa.Numeric(5, 4), nullable=False, server_default="0.0000"),
        sa.Column("misconceptions", sa.JSON(), nullable=False, server_default="[]"),
        sa.Column("last_review_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("next_review_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("stability", sa.Numeric(8, 4), nullable=True),
        sa.Column("difficulty", sa.Numeric(5, 4), nullable=True),
        sa.UniqueConstraint("student_id", "kc_id", name="uq_ls_student_kc"),
    )
    op.create_index("idx_ls_student", "learner_state", ["student_id"])
    op.create_index("idx_ls_kc", "learner_state", ["kc_id"])
    op.create_index("idx_ls_mastery", "learner_state", ["student_id", "mastery_prob"])
    op.create_index("idx_ls_next_review", "learner_state", ["student_id", "next_review_at"])

    # ── submission ─────────────────────────────────────────────────────────
    op.create_table(
        "submission",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("student_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("student.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("task_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("task.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("content_path", sa.String(1024), nullable=True),
        sa.Column("code_content", sa.Text(), nullable=True),
        sa.Column("status", sa.String(20), nullable=False, server_default="submitted"),
        sa.Column("ai_score", sa.Numeric(6, 2), nullable=True),
        sa.Column("rubric_scores", sa.JSON(), nullable=False, server_default="{}"),
        sa.Column("feedback_text", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )
    op.create_index("idx_sub_student", "submission", ["student_id"])
    op.create_index("idx_sub_task", "submission", ["task_id"])
    op.create_index("idx_sub_status", "submission", ["status"])
    op.create_index("idx_sub_task_status", "submission", ["task_id", "status"])

    # ── grade_record ───────────────────────────────────────────────────────
    op.create_table(
        "grade_record",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("submission_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("submission.id", ondelete="CASCADE"), nullable=False, unique=True),
        sa.Column("grader_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("student.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("state", sa.String(20), nullable=False, server_default="draft"),
        sa.Column("score", sa.Numeric(6, 2), nullable=True),
        sa.Column("rubric_items", sa.JSON(), nullable=False, server_default="[]"),
        sa.Column("feedback_md", sa.Text(), nullable=False, server_default=""),
        sa.Column("ai_confidence_score", sa.Numeric(4, 3), nullable=True),
        sa.Column("integrity_flag", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("version_token", sa.String(64), nullable=False, server_default=""),
        sa.Column("published_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )

    # ── feedback_interaction ───────────────────────────────────────────────
    op.create_table(
        "feedback_interaction",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("submission_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("submission.id", ondelete="CASCADE"), nullable=False),
        sa.Column("student_viewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("student_acted", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("acted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revised_submission_id", postgresql.UUID(as_uuid=True), nullable=True),
    )
    op.create_index("idx_fi_submission", "feedback_interaction", ["submission_id"])
    op.create_index("idx_fi_acted", "feedback_interaction", ["student_acted"])

    # ── review_item ────────────────────────────────────────────────────────
    op.create_table(
        "review_item",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("resource_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("resource.id", ondelete="CASCADE"), nullable=False),
        sa.Column("reviewer_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("student.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("status", sa.String(20), nullable=False, server_default="pending"),
        sa.Column("feedback", sa.Text(), nullable=True),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("idx_ri_resource", "review_item", ["resource_id"])
    op.create_index("idx_ri_reviewer", "review_item", ["reviewer_id"])
    op.create_index("idx_ri_status", "review_item", ["status"])

    # ── video_event ────────────────────────────────────────────────────────
    op.create_table(
        "video_event",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("student_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("student.id", ondelete="CASCADE"), nullable=False),
        sa.Column("resource_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("verb", sa.String(20), nullable=False),
        sa.Column("time_from", sa.Numeric(10, 3), nullable=False, server_default="0"),
        sa.Column("time_to", sa.Numeric(10, 3), nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )
    op.create_index("idx_ve_resource", "video_event", ["resource_id"])
    op.create_index("idx_ve_student", "video_event", ["student_id"])
    op.create_index("idx_ve_student_resource", "video_event", ["student_id", "resource_id", "created_at"])

    # ── notification_log ───────────────────────────────────────────────────
    op.create_table(
        "notification_log",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("student_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("channel", sa.String(20), nullable=False),
        sa.Column("kind", sa.String(50), nullable=False),
        sa.Column("payload", sa.JSON(), nullable=False, server_default="{}"),
        sa.Column("status", sa.String(20), nullable=False, server_default="queued"),
        sa.Column("attempts", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )

    # ── xapi_statements ────────────────────────────────────────────────────
    op.create_table(
        "xapi_statements",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("statement_id", sa.String(255), nullable=False, unique=True),
        sa.Column("statement", sa.JSON(), nullable=False),
        sa.Column("stored_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )

    # ── refresh_token ──────────────────────────────────────────────────────
    op.create_table(
        "refresh_token",
        sa.Column("token_id", sa.String(255), primary_key=True),
        sa.Column("student_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("student.id", ondelete="CASCADE"), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("revoked", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )


def downgrade() -> None:
    op.drop_table("refresh_token")
    op.drop_table("xapi_statements")
    op.drop_table("notification_log")
    op.drop_table("video_event")
    op.drop_table("review_item")
    op.drop_table("feedback_interaction")
    op.drop_table("grade_record")
    op.drop_table("submission")
    op.drop_table("learner_state")
    op.drop_table("resource")
    op.drop_table("task")
    op.drop_table("knowledge_prerequisite")
    op.drop_table("knowledge_concept")
    op.drop_table("course")
    op.drop_table("student")

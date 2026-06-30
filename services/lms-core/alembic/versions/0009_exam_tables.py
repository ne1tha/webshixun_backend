"""exam_session, exam_answer, exam_reflection tables

Revision ID: 0009
Revises: 0008
Create Date: 2026-06-30
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB, UUID

revision = "0009"
down_revision = "0008"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # ── exam_session ─────────────────────────────────────────────────────────
    op.create_table(
        "exam_session",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "task_id",
            UUID(as_uuid=True),
            sa.ForeignKey("task.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "student_id",
            UUID(as_uuid=True),
            sa.ForeignKey("student.id", ondelete="CASCADE"),
            nullable=False,
        ),
        # Snapshot of question metadata at session creation time.
        # Each item: {question_id, type, content, kc_id, difficulty_b, bloom_level, max_score}
        sa.Column("questions_snapshot", JSONB, nullable=False, server_default="'[]'::jsonb"),
        # Aggregated answers map: {question_id: {source_code, is_correct, points_earned, ...}}
        sa.Column("answers", JSONB, nullable=False, server_default="'{}'::jsonb"),
        sa.Column("status", sa.String(20), nullable=False, server_default="'active'"),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("ends_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("force_submitted", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
    )
    op.create_index("ix_exam_session_task_id", "exam_session", ["task_id"])
    op.create_index("ix_exam_session_student_id", "exam_session", ["student_id"])

    # ── exam_answer ──────────────────────────────────────────────────────────
    op.create_table(
        "exam_answer",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "session_id",
            UUID(as_uuid=True),
            sa.ForeignKey("exam_session.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("question_id", UUID(as_uuid=True), nullable=False),
        # Token returned by Execution Runner; used for async callback correlation
        sa.Column("execution_token", sa.String(255), nullable=True),
        sa.Column("source_code", sa.Text, nullable=True),
        sa.Column("is_correct", sa.Boolean(), nullable=True),
        sa.Column("points_earned", sa.Numeric(6, 2), nullable=True),
        sa.Column("max_score", sa.Numeric(6, 2), nullable=True),
        sa.Column("test_results", JSONB, nullable=False, server_default="'[]'::jsonb"),
        sa.Column(
            "submitted_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
        sa.UniqueConstraint("session_id", "question_id", name="uq_exam_answer_session_question"),
    )
    op.create_index("ix_exam_answer_session_id", "exam_answer", ["session_id"])
    op.create_index(
        "ix_exam_answer_execution_token", "exam_answer", ["execution_token"], unique=True,
        postgresql_where=sa.text("execution_token IS NOT NULL"),
    )

    # ── exam_reflection ──────────────────────────────────────────────────────
    op.create_table(
        "exam_reflection",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "session_id",
            UUID(as_uuid=True),
            sa.ForeignKey("exam_session.id", ondelete="CASCADE"),
            nullable=False,
            unique=True,
        ),
        sa.Column("q1_hardest", sa.Text, nullable=True),
        sa.Column("q2_strategy", sa.Text, nullable=True),
        sa.Column("q3_resources_needed", sa.Text, nullable=True),
        sa.Column(
            "submitted_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
    )
    op.create_index("ix_exam_reflection_session_id", "exam_reflection", ["session_id"])


def downgrade() -> None:
    op.drop_table("exam_reflection")
    op.drop_table("exam_answer")
    op.drop_table("exam_session")

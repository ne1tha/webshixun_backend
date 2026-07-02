"""section_profile_snapshot, attendance_amendment_request, lesson_unlock_state, export_job (new),
peer_review补字段 (section_id)

Revision ID: 0024
Revises: 0023
Create Date: 2026-07-01
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0024"
down_revision = "0023"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # ── section_profile_snapshot ───────────────────────────────────────────────
    op.create_table(
        "section_profile_snapshot",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            
        ),
        sa.Column(
            "section_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("section.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("snapshot_date", sa.Date(), nullable=False),
        sa.Column(
            "kc_mastery_dist",
            postgresql.JSONB(),
            nullable=False,
            server_default=sa.text("'{}'::jsonb"),
        ),
        sa.Column(
            "progress_strata",
            postgresql.JSONB(),
            nullable=False,
            server_default=sa.text("'{}'::jsonb"),
        ),
        sa.Column(
            "submission_patterns",
            postgresql.JSONB(),
            nullable=False,
            server_default=sa.text("'{}'::jsonb"),
        ),
        sa.Column(
            "engagement_metrics",
            postgresql.JSONB(),
            nullable=False,
            server_default=sa.text("'{}'::jsonb"),
        ),
        sa.Column(
            "error_clusters",
            postgresql.JSONB(),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
        sa.Column(
            "risk_distribution",
            postgresql.JSONB(),
            nullable=False,
            server_default=sa.text("'{}'::jsonb"),
        ),
        sa.Column(
            "cold_start_count",
            sa.SmallInteger(),
            nullable=False,
            server_default=sa.text("0"),
        ),
        sa.Column(
            "created_at",
            sa.TIMESTAMP(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.UniqueConstraint(
            "section_id", "snapshot_date", name="uq_sps_section_date"
        ),
    )
    op.create_index(
        "idx_sps_section_date",
        "section_profile_snapshot",
        ["section_id", sa.text("snapshot_date DESC")],
    )
    op.create_index(
        "idx_sps_risk_dist",
        "section_profile_snapshot",
        ["risk_distribution"],
        postgresql_using="gin",
    )

    # ── attendance_amendment_request ───────────────────────────────────────────
    op.create_table(
        "attendance_amendment_request",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            
        ),
        sa.Column(
            "record_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("attendance_record.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "student_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("student.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("reason", sa.Text(), nullable=False),
        sa.Column("evidence_url", sa.String(1024), nullable=True),
        sa.Column(
            "status",
            sa.String(20),
            nullable=False,
            server_default=sa.text("'pending'"),
        ),
        sa.Column(
            "reviewer_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("student.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("reviewed_at", sa.TIMESTAMP(timezone=True), nullable=True),
        sa.Column("reviewer_comment", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.TIMESTAMP(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.CheckConstraint(
            "status IN ('pending', 'approved', 'rejected')",
            name="ck_aar_status",
        ),
    )
    op.create_index(
        "idx_aar_record",
        "attendance_amendment_request",
        ["record_id", "status"],
    )
    op.create_index(
        "idx_aar_student",
        "attendance_amendment_request",
        ["student_id", "status"],
    )
    op.create_index(
        "idx_aar_reviewer",
        "attendance_amendment_request",
        ["reviewer_id", "status"],
        postgresql_where=sa.text("status = 'pending'"),
    )

    # ── lesson_unlock_state ────────────────────────────────────────────────────
    op.create_table(
        "lesson_unlock_state",
        sa.Column(
            "student_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("student.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "lesson_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("course_lesson.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "is_unlocked",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
        sa.Column("unlocked_at", sa.TIMESTAMP(timezone=True), nullable=True),
    )
    op.create_index(
        "idx_lus_student",
        "lesson_unlock_state",
        ["student_id", "is_unlocked"],
    )
    op.create_index("idx_lus_lesson", "lesson_unlock_state", ["lesson_id"])

    # ── export_job ─────────────────────────────────────────────────────────────
    op.create_table(
        "export_job",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            
        ),
        sa.Column(
            "operator_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("student.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("export_type", sa.String(50), nullable=False),
        sa.Column(
            "scope_params",
            postgresql.JSONB(),
            nullable=False,
            server_default=sa.text("'{}'::jsonb"),
        ),
        sa.Column(
            "output_format",
            sa.String(10),
            nullable=False,
            server_default=sa.text("'xlsx'"),
        ),
        sa.Column(
            "section_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("section.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "course_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("course.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "status",
            sa.String(20),
            nullable=False,
            server_default=sa.text("'pending'"),
        ),
        sa.Column(
            "progress",
            sa.SmallInteger(),
            nullable=False,
            server_default=sa.text("0"),
        ),
        sa.Column("file_url", sa.String(1024), nullable=True),
        sa.Column("file_size_bytes", sa.Integer(), nullable=True),
        sa.Column("expires_at", sa.TIMESTAMP(timezone=True), nullable=True),
        sa.Column("error_msg", sa.Text(), nullable=True),
        sa.Column("celery_task_id", sa.String(255), nullable=True),
        sa.Column("column_preset_config", postgresql.JSONB(), nullable=True),
        sa.Column(
            "created_at",
            sa.TIMESTAMP(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.Column(
            "updated_at",
            sa.TIMESTAMP(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.CheckConstraint(
            "progress >= 0 AND progress <= 100", name="ck_ej_progress"
        ),
        sa.CheckConstraint(
            "status IN ('pending', 'processing', 'completed', 'failed', 'expired')",
            name="ck_ej_status",
        ),
        sa.CheckConstraint(
            "output_format IN ('xlsx', 'csv', 'pdf', 'json', 'xml')",
            name="ck_ej_output_format",
        ),
    )
    op.create_index(
        "idx_ej_operator",
        "export_job",
        ["operator_id", sa.text("created_at DESC")],
    )
    op.create_index(
        "idx_ej_status",
        "export_job",
        ["status", "created_at"],
        postgresql_where=sa.text("status IN ('pending', 'processing')"),
    )
    op.create_index(
        "idx_ej_expires",
        "export_job",
        ["expires_at"],
        postgresql_where=sa.text("status = 'completed'"),
    )

    # ── peer_review: add section_id ────────────────────────────────────────────
    op.add_column(
        "peer_review",
        sa.Column(
            "section_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("section.id", ondelete="RESTRICT"),
            nullable=True,
        ),
    )
    op.create_index(
        "idx_pr_section",
        "peer_review",
        ["section_id", "status"],
    )


def downgrade() -> None:
    op.drop_index("idx_pr_section", table_name="peer_review")
    op.drop_column("peer_review", "section_id")

    op.drop_index("idx_ej_expires", table_name="export_job")
    op.drop_index("idx_ej_status", table_name="export_job")
    op.drop_index("idx_ej_operator", table_name="export_job")
    op.drop_table("export_job")

    op.drop_index("idx_lus_lesson", table_name="lesson_unlock_state")
    op.drop_index("idx_lus_student", table_name="lesson_unlock_state")
    op.drop_table("lesson_unlock_state")

    op.drop_index("idx_aar_reviewer", table_name="attendance_amendment_request")
    op.drop_index("idx_aar_student", table_name="attendance_amendment_request")
    op.drop_index("idx_aar_record", table_name="attendance_amendment_request")
    op.drop_table("attendance_amendment_request")

    op.drop_index("idx_sps_risk_dist", table_name="section_profile_snapshot")
    op.drop_index("idx_sps_section_date", table_name="section_profile_snapshot")
    op.drop_table("section_profile_snapshot")

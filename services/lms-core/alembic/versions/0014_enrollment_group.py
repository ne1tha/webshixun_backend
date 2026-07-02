"""enrollment, group, group_membership

Revision ID: 0014
Revises: 0013
Create Date: 2026-07-01
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0014"
down_revision = "0013"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # ── enrollment ─────────────────────────────────────────────────────────────
    op.create_table(
        "enrollment",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            
        ),
        sa.Column(
            "student_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("student.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "section_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("section.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "status",
            sa.String(20),
            nullable=False,
            server_default=sa.text("'active'"),
        ),
        sa.Column(
            "enrolled_at",
            sa.TIMESTAMP(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.Column("dropped_at", sa.TIMESTAMP(timezone=True), nullable=True),
        sa.Column("grade_released_at", sa.TIMESTAMP(timezone=True), nullable=True),
        sa.Column(
            "attendance_rate",
            sa.Numeric(4, 3),
            nullable=False,
            server_default=sa.text("1.000"),
        ),
        sa.Column(
            "total_sessions",
            sa.SmallInteger(),
            nullable=False,
            server_default=sa.text("0"),
        ),
        sa.Column(
            "attended_sessions",
            sa.SmallInteger(),
            nullable=False,
            server_default=sa.text("0"),
        ),
        sa.Column(
            "is_exam_banned",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
        sa.Column("ban_reason", sa.Text(), nullable=True),
        sa.Column("ban_lifted_at", sa.TIMESTAMP(timezone=True), nullable=True),
        sa.Column("final_score", sa.Numeric(5, 2), nullable=True),
        sa.Column("final_grade", sa.String(5), nullable=True),
        sa.Column(
            "learner_state_initialized",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
        sa.Column("last_active_at", sa.TIMESTAMP(timezone=True), nullable=True),
        sa.Column("deleted_at", sa.TIMESTAMP(timezone=True), nullable=True),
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
        sa.UniqueConstraint("student_id", "section_id", name="uq_enrollment"),
        sa.CheckConstraint(
            "attendance_rate >= 0 AND attendance_rate <= 1",
            name="ck_enroll_attendance_rate",
        ),
        sa.CheckConstraint(
            "attended_sessions <= total_sessions",
            name="ck_enroll_sessions",
        ),
        sa.CheckConstraint(
            "final_score IS NULL OR (final_score >= 0 AND final_score <= 100)",
            name="ck_enroll_final_score",
        ),
        sa.CheckConstraint(
            "status IN ('active', 'dropped', 'waitlisted', 'withdrawn', 'completed')",
            name="ck_enroll_status",
        ),
    )
    op.create_index(
        "idx_enroll_section_status",
        "enrollment",
        ["section_id", "status"],
    )
    op.create_index(
        "idx_enroll_student",
        "enrollment",
        ["student_id", "status"],
    )
    op.create_index(
        "idx_enroll_banned",
        "enrollment",
        ["section_id", "is_exam_banned"],
        postgresql_where=sa.text("is_exam_banned = true"),
    )

    # ── group ──────────────────────────────────────────────────────────────────
    op.create_table(
        "group",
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
        sa.Column("name", sa.String(100), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column(
            "created_by_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("student.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "creation_mode",
            sa.String(20),
            nullable=False,
            server_default=sa.text("'manual'"),
        ),
        sa.Column(
            "status",
            sa.String(20),
            nullable=False,
            server_default=sa.text("'active'"),
        ),
        sa.Column(
            "group_type",
            sa.String(20),
            nullable=False,
            server_default=sa.text("'permanent'"),
        ),
        sa.Column(
            "task_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("task.id", ondelete="CASCADE"),
            nullable=True,
        ),
        sa.Column(
            "max_members",
            sa.SmallInteger(),
            nullable=False,
            server_default=sa.text("5"),
        ),
        sa.Column(
            "current_members",
            sa.SmallInteger(),
            nullable=False,
            server_default=sa.text("0"),
        ),
        sa.Column("deleted_at", sa.TIMESTAMP(timezone=True), nullable=True),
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
        sa.CheckConstraint("max_members >= 1", name="ck_group_max_members"),
        sa.CheckConstraint(
            "creation_mode IN ('manual', 'random', 'student_formed')",
            name="ck_group_creation_mode",
        ),
        sa.CheckConstraint(
            "status IN ('pending_approval', 'active', 'disbanded')",
            name="ck_group_status",
        ),
        sa.CheckConstraint(
            "group_type IN ('permanent', 'task_scoped')",
            name="ck_group_type",
        ),
    )
    op.create_index("idx_group_section", "group", ["section_id", "status"])
    op.create_index("idx_group_creator", "group", ["created_by_id"])

    # ── group_membership ───────────────────────────────────────────────────────
    op.create_table(
        "group_membership",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            
        ),
        sa.Column(
            "group_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("group.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "student_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("student.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "role",
            sa.String(20),
            nullable=False,
            server_default=sa.text("'member'"),
        ),
        sa.Column(
            "status",
            sa.String(20),
            nullable=False,
            server_default=sa.text("'active'"),
        ),
        sa.Column(
            "joined_at",
            sa.TIMESTAMP(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.Column("left_at", sa.TIMESTAMP(timezone=True), nullable=True),
        sa.CheckConstraint(
            "role IN ('leader', 'member')", name="ck_gm_role"
        ),
        sa.CheckConstraint(
            "status IN ('active', 'left', 'removed')", name="ck_gm_status"
        ),
    )
    op.create_index(
        "uq_gm_active",
        "group_membership",
        ["group_id", "student_id"],
        unique=True,
        postgresql_where=sa.text("status = 'active'"),
    )
    op.create_index(
        "uq_gm_leader",
        "group_membership",
        ["group_id", "role"],
        unique=True,
        postgresql_where=sa.text("role = 'leader' AND status = 'active'"),
    )
    op.create_index(
        "idx_gm_student",
        "group_membership",
        ["student_id", "status"],
    )


def downgrade() -> None:
    op.drop_index("idx_gm_student", table_name="group_membership")
    op.drop_index("uq_gm_leader", table_name="group_membership")
    op.drop_index("uq_gm_active", table_name="group_membership")
    op.drop_table("group_membership")

    op.drop_index("idx_group_creator", table_name="group")
    op.drop_index("idx_group_section", table_name="group")
    op.drop_table("group")

    op.drop_index("idx_enroll_banned", table_name="enrollment")
    op.drop_index("idx_enroll_student", table_name="enrollment")
    op.drop_index("idx_enroll_section_status", table_name="enrollment")
    op.drop_table("enrollment")

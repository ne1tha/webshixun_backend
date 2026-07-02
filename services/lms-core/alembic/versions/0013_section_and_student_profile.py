"""section (teaching class) and student_profile

Revision ID: 0013
Revises: 0012
Create Date: 2026-07-01
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0013"
down_revision = "0012"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # ── section ────────────────────────────────────────────────────────────────
    op.create_table(
        "section",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            
        ),
        sa.Column(
            "course_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("course.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "semester_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("semester.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "teacher_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("student.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("section_code", sa.String(20), nullable=False),
        sa.Column(
            "max_capacity",
            sa.SmallInteger(),
            nullable=False,
            server_default=sa.text("60"),
        ),
        sa.Column(
            "current_enrollment",
            sa.SmallInteger(),
            nullable=False,
            server_default=sa.text("0"),
        ),
        sa.Column("location", sa.String(255), nullable=True),
        sa.Column(
            "schedule_json",
            postgresql.JSONB(),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
        sa.Column(
            "status",
            sa.String(20),
            nullable=False,
            server_default=sa.text("'open'"),
        ),
        sa.Column(
            "attendance_threshold",
            sa.Numeric(3, 2),
            nullable=False,
            server_default=sa.text("0.75"),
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
        sa.UniqueConstraint(
            "course_id", "semester_id", "section_code", name="uq_section_code"
        ),
        sa.CheckConstraint("max_capacity > 0", name="ck_section_capacity"),
        sa.CheckConstraint(
            "current_enrollment >= 0", name="ck_section_enroll_nonneg"
        ),
        sa.CheckConstraint(
            "attendance_threshold >= 0 AND attendance_threshold <= 1",
            name="ck_section_threshold",
        ),
        sa.CheckConstraint(
            "status IN ('open', 'closed', 'cancelled', 'completed')",
            name="ck_section_status",
        ),
    )
    op.create_index(
        "idx_section_semester",
        "section",
        ["semester_id", "status"],
    )
    op.create_index(
        "idx_section_teacher",
        "section",
        ["teacher_id", "semester_id"],
    )

    # ── student_profile ────────────────────────────────────────────────────────
    op.create_table(
        "student_profile",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            
        ),
        sa.Column(
            "student_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("student.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("student_number", sa.String(50), nullable=True),
        sa.Column("real_name", sa.String(100), nullable=True),
        sa.Column("id_card_number", sa.String(18), nullable=True),
        sa.Column("gender", sa.String(10), nullable=True),
        sa.Column("birth_date", sa.Date(), nullable=True),
        sa.Column("phone", sa.String(20), nullable=True),
        sa.Column(
            "administrative_class_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("administrative_class.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("department", sa.String(100), nullable=True),
        sa.Column("grade_year", sa.SmallInteger(), nullable=True),
        sa.Column(
            "enrollment_status",
            sa.String(20),
            nullable=False,
            server_default=sa.text("'enrolled'"),
        ),
        sa.Column("prior_knowledge_level", sa.String(20), nullable=True),
        sa.Column(
            "learning_goals",
            postgresql.JSONB(),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
        sa.Column(
            "preferred_language",
            sa.String(10),
            nullable=False,
            server_default=sa.text("'zh-CN'"),
        ),
        sa.Column("emergency_contact_name", sa.String(100), nullable=True),
        sa.Column("emergency_contact_phone", sa.String(20), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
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
        sa.UniqueConstraint("student_id", name="uq_sp_student_id"),
        sa.CheckConstraint(
            "enrollment_status IN ('enrolled', 'suspended', 'withdrawn', 'graduated', 'transferred')",
            name="ck_sp_enroll_status",
        ),
    )
    op.create_index(
        "uq_sp_student_number",
        "student_profile",
        ["student_number"],
        unique=True,
        postgresql_where=sa.text("student_number IS NOT NULL"),
    )
    op.create_index(
        "idx_sp_admin_class",
        "student_profile",
        ["administrative_class_id", "enrollment_status"],
    )
    op.create_index(
        "idx_sp_grade_dept",
        "student_profile",
        ["grade_year", "department"],
    )


def downgrade() -> None:
    op.drop_index("idx_sp_grade_dept", table_name="student_profile")
    op.drop_index("idx_sp_admin_class", table_name="student_profile")
    op.drop_index("uq_sp_student_number", table_name="student_profile")
    op.drop_table("student_profile")

    op.drop_index("idx_section_teacher", table_name="section")
    op.drop_index("idx_section_semester", table_name="section")
    op.drop_table("section")

"""grading_scheme, grade_component, grade_component_record

Revision ID: 0016
Revises: 0015
Create Date: 2026-07-01
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0016"
down_revision = "0015"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # ── grading_scheme ─────────────────────────────────────────────────────────
    op.create_table(
        "grading_scheme",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            
        ),
        sa.Column(
            "section_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("section.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "name",
            sa.String(100),
            nullable=False,
            server_default=sa.text("'标准成绩方案'"),
        ),
        sa.Column(
            "is_published",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
        sa.Column("published_at", sa.TIMESTAMP(timezone=True), nullable=True),
        sa.Column(
            "total_weight_check",
            sa.Numeric(4, 3),
            nullable=False,
            server_default=sa.text("0.000"),
        ),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column(
            "template_scheme_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("grading_scheme.id", ondelete="SET NULL"),
            nullable=True,
        ),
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
        sa.UniqueConstraint("section_id", name="uq_scheme_section"),
        sa.CheckConstraint(
            "total_weight_check = 1.000 OR is_published = false",
            name="ck_gs_weight_published",
        ),
    )

    # ── grade_component ────────────────────────────────────────────────────────
    op.create_table(
        "grade_component",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            
        ),
        sa.Column(
            "scheme_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("grading_scheme.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "parent_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("grade_component.id", ondelete="RESTRICT"),
            nullable=True,
        ),
        sa.Column("name", sa.String(100), nullable=False),
        sa.Column("weight", sa.Numeric(4, 3), nullable=False),
        sa.Column(
            "max_score",
            sa.Numeric(5, 1),
            nullable=False,
            server_default=sa.text("100.0"),
        ),
        sa.Column(
            "source_type",
            sa.String(30),
            nullable=False,
            server_default=sa.text("'manual'"),
        ),
        sa.Column(
            "source_task_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("task.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "display_order",
            sa.SmallInteger(),
            nullable=False,
            server_default=sa.text("0"),
        ),
        sa.Column(
            "is_leaf",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("true"),
        ),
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
            "weight > 0 AND weight <= 1", name="ck_gc_weight"
        ),
        sa.CheckConstraint(
            "source_type IN ('manual', 'task_aggregate', 'attendance_rate', 'peer_review_aggregate')",
            name="ck_gc_source_type",
        ),
    )
    op.create_index("idx_gc_scheme", "grade_component", ["scheme_id", "parent_id"])
    op.create_index(
        "idx_gc_source_task",
        "grade_component",
        ["source_task_id"],
        postgresql_where=sa.text("source_task_id IS NOT NULL"),
    )

    # ── grade_component_record ─────────────────────────────────────────────────
    op.create_table(
        "grade_component_record",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            
        ),
        sa.Column(
            "component_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("grade_component.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "enrollment_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("enrollment.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("score", sa.Numeric(5, 2), nullable=True),
        sa.Column("override_score", sa.Numeric(5, 2), nullable=True),
        sa.Column("override_reason", sa.Text(), nullable=True),
        sa.Column(
            "overridden_by_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("student.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("overridden_at", sa.TIMESTAMP(timezone=True), nullable=True),
        sa.Column(
            "grader_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("student.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "is_released",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
        sa.Column("released_at", sa.TIMESTAMP(timezone=True), nullable=True),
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
            "component_id", "enrollment_id", name="uq_gcr_component_enrollment"
        ),
        sa.CheckConstraint("score IS NULL OR score >= 0", name="ck_gcr_score"),
        sa.CheckConstraint(
            "override_score IS NULL OR override_reason IS NOT NULL",
            name="ck_gcr_override_reason",
        ),
    )
    op.create_index(
        "idx_gcr_enrollment", "grade_component_record", ["enrollment_id"]
    )
    op.create_index(
        "idx_gcr_released",
        "grade_component_record",
        ["component_id", "is_released"],
        postgresql_where=sa.text("is_released = false"),
    )


def downgrade() -> None:
    op.drop_index("idx_gcr_released", table_name="grade_component_record")
    op.drop_index("idx_gcr_enrollment", table_name="grade_component_record")
    op.drop_table("grade_component_record")

    op.drop_index("idx_gc_source_task", table_name="grade_component")
    op.drop_index("idx_gc_scheme", table_name="grade_component")
    op.drop_table("grade_component")

    op.drop_table("grading_scheme")

"""course_syllabus, course_unit, course_lesson, lesson_resource_mapping, lesson_task_mapping

Revision ID: 0018
Revises: 0017
Create Date: 2026-07-01
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0018"
down_revision = "0017"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # ── course_syllabus ────────────────────────────────────────────────────────
    op.create_table(
        "course_syllabus",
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
        sa.Column("title", sa.String(255), nullable=False),
        sa.Column("learning_objectives_md", sa.Text(), nullable=True),
        sa.Column("total_credit_hours", sa.SmallInteger(), nullable=True),
        sa.Column(
            "reference_books_json",
            postgresql.JSONB(),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
        sa.Column(
            "status",
            sa.String(20),
            nullable=False,
            server_default=sa.text("'draft'"),
        ),
        sa.Column("published_at", sa.TIMESTAMP(timezone=True), nullable=True),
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
        sa.UniqueConstraint("section_id", name="uq_syllabus_section"),
        sa.CheckConstraint(
            "status IN ('draft', 'published', 'archived')",
            name="ck_syllabus_status",
        ),
    )

    # ── course_unit ────────────────────────────────────────────────────────────
    op.create_table(
        "course_unit",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            
        ),
        sa.Column(
            "syllabus_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("course_syllabus.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("unit_number", sa.SmallInteger(), nullable=False),
        sa.Column("title", sa.String(255), nullable=False),
        sa.Column("description_md", sa.Text(), nullable=True),
        sa.Column("planned_hours", sa.SmallInteger(), nullable=True),
        sa.Column(
            "kc_ids",
            postgresql.ARRAY(postgresql.UUID(as_uuid=True)),
            nullable=False,
            server_default=sa.text("'{}'::uuid[]"),
        ),
        sa.Column(
            "display_order",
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
        sa.Column(
            "updated_at",
            sa.TIMESTAMP(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.UniqueConstraint(
            "syllabus_id", "unit_number", name="uq_cu_syllabus_number"
        ),
    )
    # ── course_lesson ──────────────────────────────────────────────────────────
    op.create_table(
        "course_lesson",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            
        ),
        sa.Column(
            "unit_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("course_unit.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("lesson_number", sa.SmallInteger(), nullable=False),
        sa.Column("title", sa.String(255), nullable=False),
        sa.Column("description_md", sa.Text(), nullable=True),
        sa.Column("planned_date", sa.Date(), nullable=True),
        sa.Column("actual_date", sa.Date(), nullable=True),
        sa.Column(
            "planned_hours",
            sa.Numeric(3, 1),
            nullable=False,
            server_default=sa.text("2.0"),
        ),
        sa.Column(
            "lesson_type",
            sa.String(20),
            nullable=False,
            server_default=sa.text("'lecture'"),
        ),
        sa.Column(
            "kc_ids",
            postgresql.ARRAY(postgresql.UUID(as_uuid=True)),
            nullable=False,
            server_default=sa.text("'{}'::uuid[]"),
        ),
        sa.Column(
            "display_order",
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
        sa.Column(
            "updated_at",
            sa.TIMESTAMP(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.UniqueConstraint(
            "unit_id", "lesson_number", name="uq_cl_unit_number"
        ),
        sa.CheckConstraint(
            "lesson_type IN ('lecture', 'lab', 'discussion', 'review', 'exam')",
            name="ck_cl_lesson_type",
        ),
    )

    # ── lesson_resource_mapping ────────────────────────────────────────────────
    op.create_table(
        "lesson_resource_mapping",
        sa.Column(
            "lesson_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("course_lesson.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "resource_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("resource.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "display_order",
            sa.SmallInteger(),
            nullable=False,
            server_default=sa.text("0"),
        ),
    )
    op.create_index(
        "idx_lrm_resource", "lesson_resource_mapping", ["resource_id"]
    )

    # ── lesson_task_mapping ────────────────────────────────────────────────────
    op.create_table(
        "lesson_task_mapping",
        sa.Column(
            "lesson_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("course_lesson.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "task_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("task.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "release_after_lesson",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("true"),
        ),
    )
    op.create_index(
        "idx_ltm_task", "lesson_task_mapping", ["task_id"]
    )


def downgrade() -> None:
    op.drop_index("idx_ltm_task", table_name="lesson_task_mapping")
    op.drop_table("lesson_task_mapping")

    op.drop_index("idx_lrm_resource", table_name="lesson_resource_mapping")
    op.drop_table("lesson_resource_mapping")

    op.drop_table("course_lesson")

    op.drop_table("course_unit")

    op.drop_table("course_syllabus")

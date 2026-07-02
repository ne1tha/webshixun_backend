"""task补字段, task_section_assignment, submission补字段

Revision ID: 0021
Revises: 0020
Create Date: 2026-07-01
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0021"
down_revision = "0020"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # ── task: add 3 new fields ─────────────────────────────────────────────────
    op.add_column(
        "task",
        sa.Column(
            "default_section_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("section.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.add_column(
        "task",
        sa.Column(
            "target_student_ids",
            postgresql.ARRAY(postgresql.UUID(as_uuid=True)),
            nullable=True,
        ),
    )
    op.add_column(
        "task",
        sa.Column(
            "is_optional",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
    )

    # ── task_section_assignment ────────────────────────────────────────────────
    op.create_table(
        "task_section_assignment",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            
        ),
        sa.Column(
            "task_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("task.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "section_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("section.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("due_date_override", sa.TIMESTAMP(timezone=True), nullable=True),
        sa.Column(
            "is_visible",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("true"),
        ),
        sa.Column("max_score_override", sa.Numeric(5, 2), nullable=True),
        sa.Column("extra_instructions", sa.Text(), nullable=True),
        sa.Column(
            "assigned_by",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("student.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "assigned_at",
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
        sa.UniqueConstraint("task_id", "section_id", name="uq_tsa_task_section"),
    )
    op.create_index("idx_tsa_task", "task_section_assignment", ["task_id"])
    op.create_index(
        "idx_tsa_section_visible",
        "task_section_assignment",
        ["section_id", "is_visible"],
    )

    # ── submission: add 3 new fields ───────────────────────────────────────────
    op.add_column(
        "submission",
        sa.Column(
            "section_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("section.id", ondelete="RESTRICT"),
            nullable=True,
        ),
    )
    op.add_column(
        "submission",
        sa.Column("similarity_score", sa.Numeric(4, 3), nullable=True),
    )
    op.add_column(
        "submission",
        sa.Column(
            "similarity_cluster_id",
            postgresql.UUID(as_uuid=True),
            nullable=True,
        ),
    )
    op.create_check_constraint(
        "ck_sub_similarity_score",
        "submission",
        "similarity_score IS NULL OR (similarity_score >= 0 AND similarity_score <= 1)",
    )
    op.create_index(
        "idx_sub_section",
        "submission",
        ["section_id", "task_id"],
    )
    op.create_index(
        "idx_sub_similarity",
        "submission",
        ["similarity_cluster_id"],
        postgresql_where=sa.text("similarity_cluster_id IS NOT NULL"),
    )


def downgrade() -> None:
    op.drop_index("idx_sub_similarity", table_name="submission")
    op.drop_index("idx_sub_section", table_name="submission")
    op.drop_constraint("ck_sub_similarity_score", "submission", type_="check")
    op.drop_column("submission", "similarity_cluster_id")
    op.drop_column("submission", "similarity_score")
    op.drop_column("submission", "section_id")

    op.drop_index("idx_tsa_section_visible", table_name="task_section_assignment")
    op.drop_index("idx_tsa_task", table_name="task_section_assignment")
    op.drop_table("task_section_assignment")

    op.drop_column("task", "is_optional")
    op.drop_column("task", "target_student_ids")
    op.drop_column("task", "default_section_id")

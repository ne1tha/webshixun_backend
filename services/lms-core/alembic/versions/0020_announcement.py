"""announcement and announcement_read

Revision ID: 0020
Revises: 0019
Create Date: 2026-07-01
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0020"
down_revision = "0019"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # ── announcement ───────────────────────────────────────────────────────────
    op.create_table(
        "announcement",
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
        sa.Column(
            "author_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("student.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("title", sa.String(255), nullable=False),
        sa.Column("body_md", sa.Text(), nullable=False),
        # body_html: cached render — kept as nullable to avoid NOT NULL DEFAULT '' openGauss trap
        sa.Column("body_html", sa.Text(), nullable=True),
        sa.Column(
            "priority",
            sa.String(20),
            nullable=False,
            server_default=sa.text("'normal'"),
        ),
        sa.Column(
            "status",
            sa.String(20),
            nullable=False,
            server_default=sa.text("'draft'"),
        ),
        sa.Column("publish_at", sa.TIMESTAMP(timezone=True), nullable=True),
        sa.Column("published_at", sa.TIMESTAMP(timezone=True), nullable=True),
        sa.Column("retracted_at", sa.TIMESTAMP(timezone=True), nullable=True),
        sa.Column("pin_until", sa.TIMESTAMP(timezone=True), nullable=True),
        sa.Column(
            "is_pinned",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
        sa.Column(
            "attachments_json",
            postgresql.JSONB(),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
        sa.Column(
            "task_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("task.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "read_count",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("0"),
        ),
        sa.Column(
            "total_recipients",
            sa.Integer(),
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
        sa.CheckConstraint(
            "priority IN ('low', 'normal', 'urgent')",
            name="ck_ann_priority",
        ),
        sa.CheckConstraint(
            "status IN ('draft', 'scheduled', 'published', 'retracted')",
            name="ck_ann_status",
        ),
    )
    op.create_index(
        "idx_ann_section_status",
        "announcement",
        ["section_id", "status", sa.text("publish_at DESC")],
        postgresql_where=sa.text("deleted_at IS NULL"),
    )
    op.create_index(
        "idx_ann_pinned",
        "announcement",
        ["section_id", "is_pinned"],
        postgresql_where=sa.text("is_pinned = true"),
    )
    op.create_index(
        "idx_ann_scheduled",
        "announcement",
        ["status", "publish_at"],
        postgresql_where=sa.text("status = 'scheduled'"),
    )

    # ── announcement_read ──────────────────────────────────────────────────────
    op.create_table(
        "announcement_read",
        sa.Column(
            "announcement_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("announcement.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "student_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("student.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "read_at",
            sa.TIMESTAMP(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
    )


def downgrade() -> None:
    op.drop_table("announcement_read")

    op.drop_index("idx_ann_scheduled", table_name="announcement")
    op.drop_index("idx_ann_pinned", table_name="announcement")
    op.drop_index("idx_ann_section_status", table_name="announcement")
    op.drop_table("announcement")

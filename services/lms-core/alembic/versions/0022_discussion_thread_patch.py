"""discussion_thread补字段 (section_id, visibility_scope, highlighted_at, highlighted_by, reply_required)

Revision ID: 0022
Revises: 0021
Create Date: 2026-07-01
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0022"
down_revision = "0021"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "discussion_thread",
        sa.Column(
            "section_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("section.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.add_column(
        "discussion_thread",
        sa.Column(
            "visibility_scope",
            sa.String(20),
            nullable=False,
            server_default=sa.text("'section'"),
        ),
    )
    op.add_column(
        "discussion_thread",
        sa.Column("highlighted_at", sa.TIMESTAMP(timezone=True), nullable=True),
    )
    op.add_column(
        "discussion_thread",
        sa.Column(
            "highlighted_by",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("student.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.add_column(
        "discussion_thread",
        sa.Column(
            "reply_required",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
    )
    op.create_check_constraint(
        "ck_dt_visibility_scope",
        "discussion_thread",
        "visibility_scope IN ('section', 'course', 'highlighted')",
    )
    op.create_index(
        "idx_dt_section",
        "discussion_thread",
        ["section_id", sa.text("created_at DESC")],
        postgresql_where=sa.text("section_id IS NOT NULL"),
    )
    op.create_index(
        "idx_dt_highlighted",
        "discussion_thread",
        ["course_id", "visibility_scope"],
        postgresql_where=sa.text("visibility_scope = 'highlighted'"),
    )


def downgrade() -> None:
    op.drop_index("idx_dt_highlighted", table_name="discussion_thread")
    op.drop_index("idx_dt_section", table_name="discussion_thread")
    op.drop_constraint("ck_dt_visibility_scope", "discussion_thread", type_="check")
    op.drop_column("discussion_thread", "reply_required")
    op.drop_column("discussion_thread", "highlighted_by")
    op.drop_column("discussion_thread", "highlighted_at")
    op.drop_column("discussion_thread", "visibility_scope")
    op.drop_column("discussion_thread", "section_id")

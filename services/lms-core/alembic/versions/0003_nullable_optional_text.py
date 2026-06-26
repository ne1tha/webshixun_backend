"""opengauss compat: nullable optional text fields

openGauss treats empty string '' as NULL (Oracle compatibility mode).
All optional text/varchar columns that had default='' must be nullable.

Revision ID: 0003
Revises: 0002
Create Date: 2026-06-25

"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None

# (table, column) pairs that must become nullable
_NULLABLE_COLUMNS = [
    ("task", "description"),
    ("grade_record", "feedback_md"),
    ("discussion_thread", "body_md"),
    ("discussion_thread", "body_html"),
    ("discussion_post", "body_md"),
    ("discussion_post", "body_html"),
    ("annotation", "body_md"),
    ("annotation", "body_html"),
    ("peer_review", "overall_comment_md"),
    ("peer_review_answer", "feedback_md"),
    ("content_report", "description"),
    ("node_proposal", "proposed_description"),
    ("resource", "description"),
    ("review_item", "feedback"),
]


def upgrade() -> None:
    for table, column in _NULLABLE_COLUMNS:
        op.alter_column(table, column, nullable=True, existing_type=sa.Text())


def downgrade() -> None:
    for table, column in reversed(_NULLABLE_COLUMNS):
        op.alter_column(table, column, nullable=False,
                        existing_type=sa.Text(), server_default="")

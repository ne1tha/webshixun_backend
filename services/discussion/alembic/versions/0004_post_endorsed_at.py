"""add endorsed_at to discussion_post

Revision ID: 0004
Revises: 0003
Create Date: 2026-06-28

"""
from alembic import op
import sqlalchemy as sa

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("discussion_post", sa.Column("endorsed_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    op.drop_column("discussion_post", "endorsed_at")

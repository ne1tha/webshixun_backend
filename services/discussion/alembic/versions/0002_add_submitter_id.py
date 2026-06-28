"""add submitter_id to peer_review

Revision ID: 0002
Revises: 0001
Create Date: 2026-06-28

"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import UUID

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("peer_review", sa.Column("submitter_id", UUID(as_uuid=True), nullable=True))


def downgrade() -> None:
    op.drop_column("peer_review", "submitter_id")

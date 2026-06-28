"""add discussion_vote table

Revision ID: 0005
Revises: 0004
Create Date: 2026-06-28

"""
from alembic import op
import sqlalchemy as sa

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "discussion_vote",
        sa.Column("id", sa.dialects.postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("voter_id", sa.dialects.postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("object_id", sa.dialects.postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("object_type", sa.String(20), nullable=False),
        sa.Column("direction", sa.String(10), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.UniqueConstraint("voter_id", "object_id", "object_type", name="uq_dv_voter_object"),
    )


def downgrade() -> None:
    op.drop_table("discussion_vote")

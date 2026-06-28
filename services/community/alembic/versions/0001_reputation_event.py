"""reputation_event table

Revision ID: 0001
Revises:
Create Date: 2026-06-28
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "reputation_event",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("student_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("student.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("event_type", sa.String(50), nullable=False),
        sa.Column("delta", sa.Numeric(8, 2), nullable=False),
        sa.Column("resource_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("resource.id", ondelete="SET NULL"), nullable=True),
        sa.Column("reference_id", sa.String(255), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )
    op.create_index("idx_re_student", "reputation_event", ["student_id"])
    op.create_index("idx_re_resource", "reputation_event", ["resource_id"])


def downgrade() -> None:
    op.drop_index("idx_re_resource", table_name="reputation_event")
    op.drop_index("idx_re_student", table_name="reputation_event")
    op.drop_table("reputation_event")

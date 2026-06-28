"""make annotation.course_id nullable

Revision ID: 0003
Revises: 0002
Create Date: 2026-06-28

"""
from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.alter_column("annotation", "course_id", nullable=True)


def downgrade() -> None:
    op.alter_column("annotation", "course_id", nullable=False)

"""Add irt_b_value column to knowledge_concept for IRT b-parameter persistence

Revision ID: 0006
Revises: 0005
Create Date: 2026-06-26
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("knowledge_concept", sa.Column("irt_b_value", sa.Numeric(6, 3), nullable=True))


def downgrade() -> None:
    op.drop_column("knowledge_concept", "irt_b_value")

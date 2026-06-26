"""fsrs fields: reps, lapses, elapse_days on learner_state

Revision ID: 0004
Revises: 0003
Create Date: 2026-06-25
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("learner_state", sa.Column("reps", sa.Integer(), nullable=False, server_default="0"))
    op.add_column("learner_state", sa.Column("lapses", sa.Integer(), nullable=False, server_default="0"))
    op.add_column("learner_state", sa.Column("elapse_days", sa.Numeric(10, 4), nullable=False, server_default="0"))


def downgrade() -> None:
    op.drop_column("learner_state", "elapse_days")
    op.drop_column("learner_state", "lapses")
    op.drop_column("learner_state", "reps")

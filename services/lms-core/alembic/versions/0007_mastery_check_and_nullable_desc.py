"""mastery_prob range check constraint on learner_state

task.description and resource.description nullable changes were already
applied in 0003_nullable_optional_text.py — nothing to do here for those.

Revision ID: 0007
Revises: 0006
Create Date: 2026-06-26
"""
from __future__ import annotations

from alembic import op

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        "ALTER TABLE learner_state "
        "ADD CONSTRAINT ck_learner_state_mastery_prob_range "
        "CHECK (mastery_prob >= 0 AND mastery_prob <= 1)"
    )


def downgrade() -> None:
    op.execute(
        "ALTER TABLE learner_state "
        "DROP CONSTRAINT ck_learner_state_mastery_prob_range"
    )

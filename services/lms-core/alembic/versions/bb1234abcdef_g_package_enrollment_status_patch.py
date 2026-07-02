"""g_package_enrollment_status_patch

Revision ID: bb1234abcdef
Revises: aaf429c6b698
Create Date: 2026-07-01 16:40:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = 'bb1234abcdef'
down_revision: Union[str, Sequence[str], None] = 'aaf429c6b698'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Migrate enrollment.status values to G-package spec:
    # active → enrolled
    # waitlisted → pending (with waitlist_position set)
    op.execute("UPDATE enrollment SET status = 'enrolled' WHERE status = 'active'")
    op.execute("UPDATE enrollment SET status = 'pending', waitlist_position = 1 WHERE status = 'waitlisted'")
    op.execute("UPDATE enrollment SET status = 'dropped' WHERE status = 'withdrawn'")
    # Drop old check constraint and add new one
    op.execute("ALTER TABLE enrollment DROP CONSTRAINT IF EXISTS ck_enroll_status")
    op.execute("ALTER TABLE enrollment ADD CONSTRAINT ck_enroll_status CHECK (status IN ('pending', 'enrolled', 'dropped', 'completed', 'banned'))")


def downgrade() -> None:
    op.execute("ALTER TABLE enrollment DROP CONSTRAINT IF EXISTS ck_enroll_status")
    op.execute("UPDATE enrollment SET status = 'active' WHERE status = 'enrolled'")
    op.execute("UPDATE enrollment SET status = 'waitlisted' WHERE status = 'pending'")
    op.execute("UPDATE enrollment SET status = 'withdrawn' WHERE status = 'dropped' AND status != 'dropped'")
    op.execute("ALTER TABLE enrollment ADD CONSTRAINT ck_enroll_status CHECK (status IN ('active', 'dropped', 'waitlisted', 'withdrawn', 'completed'))")

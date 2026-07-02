"""fill schema drift: data_export_task missing columns

Adds celery_task_id and updated_at to data_export_task.

All other items listed in the drift report (irt_b_value, resource timestamps,
peer_review.submitter_id, discussion_post.endorsed_at, reputation_event table,
discussion_vote table, all idx_* indexes, and the three unique constraints) are
already present in the database and do not require migration.

Revision ID: 0011
Revises: 0010
Create Date: 2026-07-01

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0011"
down_revision: Union[str, Sequence[str], None] = "0010"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # ── data_export_task: celery_task_id ────────────────────────────────────
    # ORM: celery_task_id: Mapped[str | None] = mapped_column(String(255), nullable=True)
    op.add_column(
        "data_export_task",
        sa.Column("celery_task_id", sa.String(255), nullable=True),
    )

    # ── data_export_task: updated_at ────────────────────────────────────────
    # ORM: updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True),
    #          server_default=func.now(), onupdate=func.now())
    op.add_column(
        "data_export_task",
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=True,
        ),
    )


def downgrade() -> None:
    op.drop_column("data_export_task", "updated_at")
    op.drop_column("data_export_task", "celery_task_id")

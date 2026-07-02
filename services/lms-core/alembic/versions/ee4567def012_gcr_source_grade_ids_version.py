"""grade_component_record: add source_grade_ids and version columns

Revision ID: ee4567def012
Revises: dd3456cdef01
Create Date: 2026-07-01
"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "ee4567def012"
down_revision: Union[str, Sequence[str], None] = "dd3456cdef01"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "grade_component_record",
        sa.Column("source_grade_ids", sa.JSON(), nullable=False, server_default="[]"),
    )
    op.add_column(
        "grade_component_record",
        sa.Column("version", sa.Integer(), nullable=False, server_default="0"),
    )


def downgrade() -> None:
    op.drop_column("grade_component_record", "version")
    op.drop_column("grade_component_record", "source_grade_ids")

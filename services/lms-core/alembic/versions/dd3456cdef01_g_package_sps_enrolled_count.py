"""g_package_sps_enrolled_count

Revision ID: dd3456cdef01
Revises: cc2345bcdef0
Create Date: 2026-07-01 17:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = 'dd3456cdef01'
down_revision: Union[str, Sequence[str], None] = 'cc2345bcdef0'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('section_profile_snapshot', sa.Column('enrolled_count', sa.SmallInteger(), nullable=False, server_default='0'))


def downgrade() -> None:
    op.drop_column('section_profile_snapshot', 'enrolled_count')

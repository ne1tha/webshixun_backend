"""g_package_academic_infra

Revision ID: 515938441679
Revises: 0024
Create Date: 2026-07-01 15:54:43.598134

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = '515938441679'
down_revision: Union[str, Sequence[str], None] = '0024'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('enrollment', sa.Column('waitlist_position', sa.SmallInteger(), nullable=True))
    op.add_column('enrollment', sa.Column('exam_ban_override', sa.Boolean(), nullable=False, server_default='false'))
    op.add_column('enrollment', sa.Column('is_failing', sa.Boolean(), nullable=False, server_default='false'))
    op.add_column('section', sa.Column('max_waitlist', sa.SmallInteger(), nullable=False, server_default='20'))
    op.add_column('section', sa.Column('requires_approval', sa.Boolean(), nullable=False, server_default='false'))
    op.add_column('section', sa.Column('drop_deadline', sa.DateTime(timezone=True), nullable=True))
    op.add_column('section', sa.Column('drop_no_penalty_deadline', sa.DateTime(timezone=True), nullable=True))
    op.add_column('section', sa.Column('expected_participation_count', sa.Integer(), nullable=False, server_default='10'))
    op.create_table(
        'enrollment_ban_log',
        sa.Column('id', sa.UUID(), nullable=False),
        sa.Column('enrollment_id', sa.UUID(), nullable=False),
        sa.Column('action', sa.String(30), nullable=False),
        sa.Column('reason', sa.Text(), nullable=False),
        sa.Column('actor_id', sa.UUID(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.ForeignKeyConstraint(['actor_id'], ['student.id'], ondelete='RESTRICT'),
        sa.ForeignKeyConstraint(['enrollment_id'], ['enrollment.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_table(
        'remedial_record',
        sa.Column('id', sa.UUID(), nullable=False),
        sa.Column('student_id', sa.UUID(), nullable=False),
        sa.Column('section_id', sa.UUID(), nullable=False),
        sa.Column('type', sa.String(20), nullable=False, server_default='resit'),
        sa.Column('triggered_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('notes', sa.Text(), nullable=True),
        sa.ForeignKeyConstraint(['section_id'], ['section.id'], ondelete='RESTRICT'),
        sa.ForeignKeyConstraint(['student_id'], ['student.id'], ondelete='RESTRICT'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_table(
        'dead_letter_log',
        sa.Column('id', sa.UUID(), nullable=False),
        sa.Column('task_name', sa.String(100), nullable=False),
        sa.Column('task_args', sa.JSON(), nullable=False),
        sa.Column('error_msg', sa.Text(), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('resolved_at', sa.DateTime(timezone=True), nullable=True),
        sa.PrimaryKeyConstraint('id'),
    )


def downgrade() -> None:
    op.drop_table('dead_letter_log')
    op.drop_table('remedial_record')
    op.drop_table('enrollment_ban_log')
    op.drop_column('enrollment', 'is_failing')
    op.drop_column('enrollment', 'exam_ban_override')
    op.drop_column('enrollment', 'waitlist_position')
    op.drop_column('section', 'expected_participation_count')
    op.drop_column('section', 'drop_no_penalty_deadline')
    op.drop_column('section', 'drop_deadline')
    op.drop_column('section', 'requires_approval')
    op.drop_column('section', 'max_waitlist')

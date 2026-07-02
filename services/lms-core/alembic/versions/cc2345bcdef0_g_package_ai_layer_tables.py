"""g_package_ai_layer_tables

Revision ID: cc2345bcdef0
Revises: bb1234abcdef
Create Date: 2026-07-01 16:50:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = 'cc2345bcdef0'
down_revision: Union[str, Sequence[str], None] = 'bb1234abcdef'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'learner_course_state',
        sa.Column('id', sa.UUID(), nullable=False),
        sa.Column('student_id', sa.UUID(), nullable=False),
        sa.Column('enrollment_id', sa.UUID(), nullable=False),
        sa.Column('course_id', sa.UUID(), nullable=False),
        sa.Column('overall_score', sa.Numeric(5, 2), nullable=True),
        sa.Column('grade_letter', sa.String(2), nullable=True),
        sa.Column('grade_published_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('is_honor_student', sa.Boolean(), nullable=False, server_default='false'),
        sa.Column('prior_for_next_sem', sa.Numeric(5, 4), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.ForeignKeyConstraint(['course_id'], ['course.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['enrollment_id'], ['enrollment.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['student_id'], ['student.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('student_id', 'enrollment_id', name='uq_lcs_student_enrollment'),
    )
    op.create_table(
        'section_teaching_suggestion_log',
        sa.Column('id', sa.UUID(), nullable=False),
        sa.Column('section_id', sa.UUID(), nullable=False),
        sa.Column('kc_id', sa.UUID(), nullable=False),
        sa.Column('suggested_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('channel', sa.String(20), nullable=False, server_default='in_app'),
        sa.Column('delivered', sa.Boolean(), nullable=False, server_default='false'),
        sa.ForeignKeyConstraint(['section_id'], ['section.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
    )
    # Add is_retake field to enrollment
    op.add_column('enrollment', sa.Column('is_retake', sa.Boolean(), nullable=False, server_default='false'))
    # Add xapi_sync_status to attendance_record
    op.add_column('attendance_record', sa.Column('xapi_sync_status', sa.String(20), nullable=False, server_default='pending'))
    # Add use_peer_prior and attendance_difficulty_adjustment to section
    op.add_column('section', sa.Column('use_peer_prior', sa.Boolean(), nullable=False, server_default='false'))
    op.add_column('section', sa.Column('attendance_difficulty_adjustment', sa.Numeric(3, 2), nullable=False, server_default='-0.20'))
    # Add last_irt_calibration_at and answer_count to question
    op.add_column('question', sa.Column('last_irt_calibration_at', sa.DateTime(timezone=True), nullable=True))
    op.add_column('question', sa.Column('answer_count', sa.Integer(), nullable=False, server_default='0'))


def downgrade() -> None:
    op.drop_column('question', 'answer_count')
    op.drop_column('question', 'last_irt_calibration_at')
    op.drop_column('section', 'attendance_difficulty_adjustment')
    op.drop_column('section', 'use_peer_prior')
    op.drop_column('attendance_record', 'xapi_sync_status')
    op.drop_column('enrollment', 'is_retake')
    op.drop_table('section_teaching_suggestion_log')
    op.drop_table('learner_course_state')

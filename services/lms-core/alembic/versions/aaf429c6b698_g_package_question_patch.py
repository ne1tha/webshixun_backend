"""g_package_question_patch

Revision ID: aaf429c6b698
Revises: 515938441679
Create Date: 2026-07-01 16:32:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = 'aaf429c6b698'
down_revision: Union[str, Sequence[str], None] = '515938441679'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # question table: add missing G-package columns
    op.add_column('question', sa.Column('status', sa.String(20), nullable=False, server_default='draft'))
    op.add_column('question', sa.Column('difficulty_manually_set', sa.Boolean(), nullable=False, server_default='false'))
    op.add_column('question', sa.Column('difficulty_confidence', sa.String(20), nullable=True))
    op.add_column('question', sa.Column('is_in_use', sa.Boolean(), nullable=False, server_default='false'))
    op.add_column('question', sa.Column('is_ai_generated', sa.Boolean(), nullable=False, server_default='false'))
    op.add_column('question', sa.Column('ai_review_rejected', sa.Boolean(), nullable=False, server_default='false'))
    op.add_column('question', sa.Column('version', sa.Integer(), nullable=False, server_default='0'))
    # knowledge_concept_ids: change from uuid[] to json
    op.execute("ALTER TABLE question ALTER COLUMN knowledge_concept_ids DROP DEFAULT")
    op.execute("ALTER TABLE question ALTER COLUMN knowledge_concept_ids TYPE json USING to_json(knowledge_concept_ids)")
    op.execute("ALTER TABLE question ALTER COLUMN knowledge_concept_ids SET DEFAULT '[]'::json")
    # attendance_session: add missing columns
    op.add_column('attendance_session', sa.Column('late_threshold_minutes', sa.SmallInteger(), nullable=False, server_default='10'))
    op.add_column('attendance_session', sa.Column('qr_nonce', sa.String(64), nullable=True))
    op.add_column('attendance_session', sa.Column('attendance_code', sa.String(6), nullable=True))
    # attendance_amendment_request: add updated_at
    op.add_column('attendance_amendment_request', sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False))


def downgrade() -> None:
    op.drop_column('attendance_amendment_request', 'updated_at')
    op.drop_column('attendance_session', 'attendance_code')
    op.drop_column('attendance_session', 'qr_nonce')
    op.drop_column('attendance_session', 'late_threshold_minutes')
    op.execute("ALTER TABLE question ALTER COLUMN knowledge_concept_ids TYPE uuid[] USING ARRAY(SELECT uuid(value::text) FROM json_array_elements_text(knowledge_concept_ids::json))")
    op.drop_column('question', 'version')
    op.drop_column('question', 'ai_review_rejected')
    op.drop_column('question', 'is_ai_generated')
    op.drop_column('question', 'is_in_use')
    op.drop_column('question', 'difficulty_confidence')
    op.drop_column('question', 'difficulty_manually_set')
    op.drop_column('question', 'status')

"""fk_and_nullable_fixes

Revision ID: 0005
Revises: 0004
Create Date: 2026-06-26

- grade_record.version_token: NOT NULL default '' → nullable (openGauss '' = NULL)
- video_event.resource_id: add FK → resource.id ON DELETE CASCADE
- notification_log.student_id: add FK → student.id ON DELETE CASCADE
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # grade_record.version_token: drop NOT NULL constraint, allow NULL
    op.alter_column(
        "grade_record",
        "version_token",
        existing_type=sa.String(64),
        nullable=True,
        server_default=None,
    )

    # video_event.resource_id: delete orphaned rows before adding FK
    op.execute(
        "DELETE FROM video_event WHERE resource_id NOT IN (SELECT id FROM resource)"
    )
    # Make resource_id nullable to allow xAPI events without a mapped resource record
    op.alter_column("video_event", "resource_id", existing_type=postgresql.UUID(as_uuid=True), nullable=True)
    op.create_foreign_key(
        "fk_video_event_resource_id",
        "video_event",
        "resource",
        ["resource_id"],
        ["id"],
        ondelete="SET NULL",
    )

    # notification_log.student_id: delete orphaned rows before adding FK
    op.execute(
        "DELETE FROM notification_log WHERE student_id NOT IN (SELECT id FROM student)"
    )
    op.create_foreign_key(
        "fk_notification_log_student_id",
        "notification_log",
        "student",
        ["student_id"],
        ["id"],
        ondelete="CASCADE",
    )


def downgrade() -> None:
    op.drop_constraint("fk_notification_log_student_id", "notification_log", type_="foreignkey")
    op.drop_constraint("fk_video_event_resource_id", "video_event", type_="foreignkey")
    op.alter_column(
        "grade_record",
        "version_token",
        existing_type=sa.String(64),
        nullable=False,
        server_default="",
    )

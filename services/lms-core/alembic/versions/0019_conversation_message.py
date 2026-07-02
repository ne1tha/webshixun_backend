"""conversation, conversation_participant, message

Revision ID: 0019
Revises: 0018
Create Date: 2026-07-01
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0019"
down_revision = "0018"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # ── conversation ───────────────────────────────────────────────────────────
    op.create_table(
        "conversation",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            
        ),
        sa.Column(
            "conversation_type",
            sa.String(20),
            nullable=False,
            server_default=sa.text("'direct'"),
        ),
        sa.Column(
            "course_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("course.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "section_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("section.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("subject", sa.String(255), nullable=True),
        sa.Column("last_message_at", sa.TIMESTAMP(timezone=True), nullable=True),
        sa.Column("last_message_preview", sa.String(200), nullable=True),
        sa.Column(
            "message_count",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("0"),
        ),
        sa.Column("deleted_at", sa.TIMESTAMP(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.TIMESTAMP(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.Column(
            "updated_at",
            sa.TIMESTAMP(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.CheckConstraint(
            "conversation_type IN ('direct', 'system', 'group_chat', 'section_broadcast')",
            name="ck_conv_type",
        ),
    )
    op.create_index(
        "idx_conv_last_msg",
        "conversation",
        [sa.text("last_message_at DESC")],
    )

    # ── conversation_participant ───────────────────────────────────────────────
    op.create_table(
        "conversation_participant",
        sa.Column(
            "conversation_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("conversation.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("student.id", ondelete="RESTRICT"),
            primary_key=True,
        ),
        sa.Column(
            "role",
            sa.String(20),
            nullable=False,
            server_default=sa.text("'member'"),
        ),
        sa.Column(
            "unread_count",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("0"),
        ),
        sa.Column("last_read_at", sa.TIMESTAMP(timezone=True), nullable=True),
        sa.Column(
            "is_muted",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
        sa.Column(
            "joined_at",
            sa.TIMESTAMP(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
    )
    op.create_index(
        "idx_cp_user",
        "conversation_participant",
        ["user_id", "last_read_at"],
    )

    # ── message ────────────────────────────────────────────────────────────────
    op.create_table(
        "message",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            
        ),
        sa.Column(
            "conversation_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("conversation.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "sender_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("student.id", ondelete="RESTRICT"),
            nullable=True,
        ),
        sa.Column(
            "reply_to_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("message.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "content_type",
            sa.String(20),
            nullable=False,
            server_default=sa.text("'text'"),
        ),
        sa.Column("body_md", sa.Text(), nullable=True),
        sa.Column(
            "attachments_json",
            postgresql.JSONB(),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
        sa.Column(
            "is_deleted_by_sender",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
        sa.Column(
            "status",
            sa.String(20),
            nullable=False,
            server_default=sa.text("'sent'"),
        ),
        sa.Column(
            "created_at",
            sa.TIMESTAMP(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.CheckConstraint(
            "content_type IN ('text', 'file', 'system')",
            name="ck_msg_content_type",
        ),
        sa.CheckConstraint(
            "status IN ('sending', 'sent', 'failed')",
            name="ck_msg_status",
        ),
    )
    op.create_index(
        "idx_msg_conversation",
        "message",
        ["conversation_id", sa.text("created_at ASC")],
    )
    op.create_index(
        "idx_msg_sender",
        "message",
        ["sender_id", sa.text("created_at DESC")],
    )


def downgrade() -> None:
    op.drop_index("idx_msg_sender", table_name="message")
    op.drop_index("idx_msg_conversation", table_name="message")
    op.drop_table("message")

    op.drop_index("idx_cp_user", table_name="conversation_participant")
    op.drop_table("conversation_participant")

    op.drop_index("idx_conv_last_msg", table_name="conversation")
    op.drop_table("conversation")

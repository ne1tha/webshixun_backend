"""auth infrastructure fields: student security columns, refresh_token device tracking,
admin_audit_log, notification_preference, data_export_task tables

Revision ID: 0008
Revises: 0007
Create Date: 2026-06-30
"""
from __future__ import annotations

import uuid

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import UUID

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # ── StudentModel new columns ─────────────────────────────────────────────
    op.add_column("student", sa.Column("name", sa.String(100), nullable=True))
    op.add_column("student", sa.Column("email_verified", sa.Boolean(), nullable=False, server_default=sa.text("false")))
    op.add_column("student", sa.Column("email_verification_token", sa.String(6), nullable=True))
    op.add_column("student", sa.Column("email_verification_expires_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("student", sa.Column("email_verification_rate_count", sa.Integer(), nullable=False, server_default=sa.text("0")))
    op.add_column("student", sa.Column("email_verification_rate_reset_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("student", sa.Column("password_reset_token", sa.String(6), nullable=True))
    op.add_column("student", sa.Column("password_reset_expires_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("student", sa.Column("password_reset_attempts", sa.Integer(), nullable=False, server_default=sa.text("0")))
    op.add_column("student", sa.Column("password_reset_rate_count", sa.Integer(), nullable=False, server_default=sa.text("0")))
    op.add_column("student", sa.Column("password_reset_rate_reset_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("student", sa.Column("failed_login_attempts", sa.Integer(), nullable=False, server_default=sa.text("0")))
    op.add_column("student", sa.Column("locked_until", sa.DateTime(timezone=True), nullable=True))
    op.add_column("student", sa.Column("account_status", sa.String(20), nullable=False, server_default=sa.text("'active'")))
    op.add_column("student", sa.Column("locked_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("student", sa.Column("locked_reason", sa.String(255), nullable=True))
    op.add_column("student", sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("student", sa.Column("totp_secret", sa.String(64), nullable=True))
    op.add_column("student", sa.Column("backup_codes", sa.JSON(), nullable=False, server_default=sa.text("'[]'")))
    op.add_column("student", sa.Column("totp_enabled", sa.Boolean(), nullable=False, server_default=sa.text("false")))
    op.add_column("student", sa.Column("new_email_pending", sa.String(255), nullable=True))
    op.add_column("student", sa.Column("new_email_verification_token", sa.String(6), nullable=True))
    op.add_column("student", sa.Column("new_email_verification_expires_at", sa.DateTime(timezone=True), nullable=True))

    # ── RefreshTokenModel new columns ────────────────────────────────────────
    op.add_column("refresh_token", sa.Column("device_info", sa.String(255), nullable=True))
    op.add_column("refresh_token", sa.Column("ip_address", sa.String(45), nullable=True))
    op.add_column("refresh_token", sa.Column("last_active_at", sa.DateTime(timezone=True), nullable=True))

    # ── AdminAuditLogModel ───────────────────────────────────────────────────
    op.create_table(
        "admin_audit_log",
        sa.Column("id", UUID(as_uuid=True), primary_key=True, default=uuid.uuid4),
        sa.Column("admin_id", UUID(as_uuid=True), sa.ForeignKey("student.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("target_id", UUID(as_uuid=True), nullable=True),
        sa.Column("action", sa.String(50), nullable=False),
        sa.Column("detail", sa.JSON(), nullable=False, server_default=sa.text("'{}'")),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )

    # ── NotificationPreferenceModel ──────────────────────────────────────────
    op.create_table(
        "notification_preference",
        sa.Column("id", UUID(as_uuid=True), primary_key=True, default=uuid.uuid4),
        sa.Column("student_id", UUID(as_uuid=True), sa.ForeignKey("student.id", ondelete="CASCADE"), nullable=False, unique=True),
        sa.Column("email_grade", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("email_deadline", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("email_review_result", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("email_announcement", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("in_app_grade", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("in_app_deadline", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("in_app_review_result", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("in_app_announcement", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("quiet_hours_enabled", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("quiet_start", sa.String(5), nullable=False, server_default=sa.text("'22:00'")),
        sa.Column("quiet_end", sa.String(5), nullable=False, server_default=sa.text("'08:00'")),
        sa.Column("email_digest_freq", sa.String(20), nullable=False, server_default=sa.text("'realtime'")),
    )

    # ── DataExportTaskModel ──────────────────────────────────────────────────
    op.create_table(
        "data_export_task",
        sa.Column("id", UUID(as_uuid=True), primary_key=True, default=uuid.uuid4),
        sa.Column("student_id", UUID(as_uuid=True), sa.ForeignKey("student.id", ondelete="CASCADE"), nullable=False),
        sa.Column("scope", sa.JSON(), nullable=False, server_default=sa.text("'[]'")),
        sa.Column("format", sa.String(10), nullable=False),
        sa.Column("time_range_start", sa.DateTime(timezone=True), nullable=True),
        sa.Column("time_range_end", sa.DateTime(timezone=True), nullable=True),
        sa.Column("status", sa.String(20), nullable=False, server_default=sa.text("'pending'")),
        sa.Column("progress", sa.Integer(), nullable=False, server_default=sa.text("0")),
        sa.Column("file_url", sa.String(1024), nullable=True),
        sa.Column("file_size_bytes", sa.Integer(), nullable=True),
        sa.Column("error_msg", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
    )


def downgrade() -> None:
    # Drop new tables
    op.drop_table("data_export_task")
    op.drop_table("notification_preference")
    op.drop_table("admin_audit_log")

    # Drop refresh_token additions
    op.drop_column("refresh_token", "last_active_at")
    op.drop_column("refresh_token", "ip_address")
    op.drop_column("refresh_token", "device_info")

    # Drop student additions (reverse order)
    op.drop_column("student", "new_email_verification_expires_at")
    op.drop_column("student", "new_email_verification_token")
    op.drop_column("student", "new_email_pending")
    op.drop_column("student", "totp_enabled")
    op.drop_column("student", "backup_codes")
    op.drop_column("student", "totp_secret")
    op.drop_column("student", "deleted_at")
    op.drop_column("student", "locked_reason")
    op.drop_column("student", "locked_at")
    op.drop_column("student", "account_status")
    op.drop_column("student", "locked_until")
    op.drop_column("student", "failed_login_attempts")
    op.drop_column("student", "password_reset_rate_reset_at")
    op.drop_column("student", "password_reset_rate_count")
    op.drop_column("student", "password_reset_attempts")
    op.drop_column("student", "password_reset_expires_at")
    op.drop_column("student", "password_reset_token")
    op.drop_column("student", "email_verification_rate_reset_at")
    op.drop_column("student", "email_verification_rate_count")
    op.drop_column("student", "email_verification_expires_at")
    op.drop_column("student", "email_verification_token")
    op.drop_column("student", "email_verified")
    op.drop_column("student", "name")

"""attendance_session and attendance_record

Revision ID: 0015
Revises: 0014
Create Date: 2026-07-01
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0015"
down_revision = "0014"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # ── attendance_session ─────────────────────────────────────────────────────
    op.create_table(
        "attendance_session",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            
        ),
        sa.Column(
            "section_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("section.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "created_by_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("student.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("session_date", sa.Date(), nullable=False),
        sa.Column(
            "session_type",
            sa.String(30),
            nullable=False,
            server_default=sa.text("'lecture'"),
        ),
        sa.Column(
            "check_in_method",
            sa.String(30),
            nullable=False,
            server_default=sa.text("'manual'"),
        ),
        sa.Column("check_in_open_at", sa.TIMESTAMP(timezone=True), nullable=True),
        sa.Column("check_in_close_at", sa.TIMESTAMP(timezone=True), nullable=True),
        sa.Column("topic", sa.String(255), nullable=True),
        sa.Column(
            "weight",
            sa.Numeric(3, 2),
            nullable=False,
            server_default=sa.text("1.00"),
        ),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column(
            "status",
            sa.String(20),
            nullable=False,
            server_default=sa.text("'open'"),
        ),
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
            "session_type IN ('lecture', 'lab', 'online', 'exam', 'makeup')",
            name="ck_as_session_type",
        ),
        sa.CheckConstraint(
            "check_in_method IN ('manual', 'qr_code', 'location', 'face', 'auto')",
            name="ck_as_check_in_method",
        ),
        sa.CheckConstraint(
            "status IN ('open', 'closed', 'cancelled')",
            name="ck_as_status",
        ),
    )
    op.create_index(
        "idx_as_section_date",
        "attendance_session",
        ["section_id", sa.text("session_date DESC")],
    )
    op.create_index(
        "idx_as_status",
        "attendance_session",
        ["section_id", "status"],
        postgresql_where=sa.text("status = 'open'"),
    )

    # ── attendance_record ──────────────────────────────────────────────────────
    op.create_table(
        "attendance_record",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            
        ),
        sa.Column(
            "session_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("attendance_session.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "student_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("student.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "status",
            sa.String(20),
            nullable=False,
            server_default=sa.text("'absent'"),
        ),
        sa.Column(
            "is_excused",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
        sa.Column("checked_in_at", sa.TIMESTAMP(timezone=True), nullable=True),
        sa.Column("location_lat", sa.Numeric(9, 6), nullable=True),
        sa.Column("location_lng", sa.Numeric(9, 6), nullable=True),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column(
            "xapi_statement_id",
            sa.String(255),
            sa.ForeignKey("xapi_statements.statement_id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "recorded_by_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("student.id", ondelete="SET NULL"),
            nullable=True,
        ),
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
        sa.UniqueConstraint(
            "session_id", "student_id", name="uq_ar_session_student"
        ),
        sa.CheckConstraint(
            "status IN ('present', 'absent', 'late', 'left_early', 'excused')",
            name="ck_ar_status",
        ),
    )
    op.create_index(
        "idx_ar_student",
        "attendance_record",
        ["student_id", sa.text("created_at DESC")],
    )
    op.create_index(
        "idx_ar_session_status",
        "attendance_record",
        ["session_id", "status"],
    )


def downgrade() -> None:
    op.drop_index("idx_ar_session_status", table_name="attendance_record")
    op.drop_index("idx_ar_student", table_name="attendance_record")
    op.drop_table("attendance_record")

    op.drop_index("idx_as_status", table_name="attendance_session")
    op.drop_index("idx_as_section_date", table_name="attendance_session")
    op.drop_table("attendance_session")

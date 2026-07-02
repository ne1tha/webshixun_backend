"""academic_year, semester, administrative_class

Revision ID: 0012
Revises: 0011
Create Date: 2026-07-01
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0012"
down_revision = "0011"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # ── academic_year ──────────────────────────────────────────────────────────
    op.create_table(
        "academic_year",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            
        ),
        sa.Column("name", sa.String(50), nullable=False),
        sa.Column("start_date", sa.Date(), nullable=False),
        sa.Column("end_date", sa.Date(), nullable=False),
        sa.Column("is_current", sa.Boolean(), nullable=False, server_default=sa.text("false")),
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
        sa.UniqueConstraint("name", name="uq_ay_name"),
        sa.CheckConstraint("end_date > start_date", name="ck_ay_dates"),
    )
    op.create_index(
        "uq_ay_current",
        "academic_year",
        ["is_current"],
        unique=True,
        postgresql_where=sa.text("is_current = true"),
    )
    op.create_index(
        "idx_ay_start_date",
        "academic_year",
        [sa.text("start_date DESC")],
    )

    # ── semester ───────────────────────────────────────────────────────────────
    op.create_table(
        "semester",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            
        ),
        sa.Column(
            "academic_year_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("academic_year.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("name", sa.String(50), nullable=False),
        sa.Column(
            "term_order",
            sa.SmallInteger(),
            nullable=False,
            server_default=sa.text("1"),
        ),
        sa.Column("start_date", sa.Date(), nullable=False),
        sa.Column("end_date", sa.Date(), nullable=False),
        sa.Column("enrollment_start", sa.Date(), nullable=False),
        sa.Column("enrollment_end", sa.Date(), nullable=False),
        sa.Column(
            "is_current",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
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
        sa.UniqueConstraint("academic_year_id", "term_order", name="uq_sem_ay_order"),
        sa.CheckConstraint("end_date > start_date", name="ck_sem_dates"),
        sa.CheckConstraint("enrollment_end <= start_date", name="ck_sem_enroll_end"),
        sa.CheckConstraint("term_order IN (1, 2, 3)", name="ck_sem_term_order"),
    )
    op.create_index(
        "uq_sem_current",
        "semester",
        ["is_current"],
        unique=True,
        postgresql_where=sa.text("is_current = true"),
    )
    op.create_index("idx_sem_dates", "semester", ["start_date", "end_date"])

    # ── administrative_class ───────────────────────────────────────────────────
    op.create_table(
        "administrative_class",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            
        ),
        sa.Column("name", sa.String(100), nullable=False),
        sa.Column("short_code", sa.String(20), nullable=False),
        sa.Column("department", sa.String(100), nullable=False),
        sa.Column("grade_year", sa.SmallInteger(), nullable=False),
        sa.Column(
            "advisor_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("student.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "student_count",
            sa.SmallInteger(),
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
        sa.UniqueConstraint("short_code", name="uq_admin_class_code"),
    )
    op.create_index(
        "idx_admin_class_grade",
        "administrative_class",
        ["grade_year", "department"],
    )


def downgrade() -> None:
    op.drop_index("idx_admin_class_grade", table_name="administrative_class")
    op.drop_constraint("uq_admin_class_code", "administrative_class", type_="unique")
    op.drop_table("administrative_class")

    op.drop_index("idx_sem_dates", table_name="semester")
    op.drop_index("uq_sem_current", table_name="semester")
    op.drop_table("semester")

    op.drop_index("idx_ay_start_date", table_name="academic_year")
    op.drop_index("uq_ay_current", table_name="academic_year")
    op.drop_table("academic_year")

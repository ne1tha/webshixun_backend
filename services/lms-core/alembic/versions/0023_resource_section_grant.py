"""resource补字段 (default_scope, is_extension, scope_changed_at), resource_section_grant (new table)

Revision ID: 0023
Revises: 0022
Create Date: 2026-07-01
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0023"
down_revision = "0022"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # ── resource: add 3 new fields ─────────────────────────────────────────────
    op.add_column(
        "resource",
        sa.Column(
            "default_scope",
            sa.String(20),
            nullable=False,
            server_default=sa.text("'course'"),
        ),
    )
    op.add_column(
        "resource",
        sa.Column(
            "is_extension",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
    )
    op.add_column(
        "resource",
        sa.Column("scope_changed_at", sa.TIMESTAMP(timezone=True), nullable=True),
    )
    op.create_check_constraint(
        "ck_resource_default_scope",
        "resource",
        "default_scope IN ('course', 'section', 'private')",
    )

    # ── resource_section_grant ─────────────────────────────────────────────────
    op.create_table(
        "resource_section_grant",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            
        ),
        sa.Column(
            "resource_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("resource.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "section_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("section.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "granted_by",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("student.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "granted_at",
            sa.TIMESTAMP(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.UniqueConstraint(
            "resource_id", "section_id", name="uq_rsg_resource_section"
        ),
    )
    op.create_index("idx_rsg_section", "resource_section_grant", ["section_id"])
    op.create_index("idx_rsg_resource", "resource_section_grant", ["resource_id"])


def downgrade() -> None:
    op.drop_index("idx_rsg_resource", table_name="resource_section_grant")
    op.drop_index("idx_rsg_section", table_name="resource_section_grant")
    op.drop_table("resource_section_grant")

    op.drop_constraint("ck_resource_default_scope", "resource", type_="check")
    op.drop_column("resource", "scope_changed_at")
    op.drop_column("resource", "is_extension")
    op.drop_column("resource", "default_scope")

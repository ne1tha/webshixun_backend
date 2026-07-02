"""question_bank, question, question_option, question_tag, question_tag_mapping

Revision ID: 0017
Revises: 0016
Create Date: 2026-07-01
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0017"
down_revision = "0016"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # ── question_bank ──────────────────────────────────────────────────────────
    op.create_table(
        "question_bank",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            
        ),
        sa.Column(
            "course_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("course.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "owner_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("student.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("name", sa.String(255), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column(
            "visibility",
            sa.String(20),
            nullable=False,
            server_default=sa.text("'private'"),
        ),
        sa.Column(
            "owner_section_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("section.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "question_count",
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
            "visibility IN ('private', 'course', 'shared', 'section_private')",
            name="ck_qb_visibility",
        ),
    )
    op.create_index("idx_qb_course", "question_bank", ["course_id", "visibility"])
    op.create_index("idx_qb_owner", "question_bank", ["owner_id"])

    # ── question ───────────────────────────────────────────────────────────────
    op.create_table(
        "question",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            
        ),
        sa.Column(
            "bank_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("question_bank.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "created_by_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("student.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("question_type", sa.String(30), nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column(
            "content_json",
            postgresql.JSONB(),
            nullable=False,
            server_default=sa.text("'{}'::jsonb"),
        ),
        sa.Column("explanation_md", sa.Text(), nullable=True),
        sa.Column(
            "source",
            sa.String(20),
            nullable=False,
            server_default=sa.text("'manual'"),
        ),
        sa.Column(
            "knowledge_concept_ids",
            postgresql.ARRAY(postgresql.UUID(as_uuid=True)),
            nullable=False,
            server_default=sa.text("'{}'::uuid[]"),
        ),
        sa.Column("difficulty_score", sa.Numeric(3, 2), nullable=True),
        sa.Column(
            "bloom_level",
            sa.String(20),
            nullable=False,
            server_default=sa.text("'remember'"),
        ),
        sa.Column(
            "max_score",
            sa.Numeric(5, 1),
            nullable=False,
            server_default=sa.text("10.0"),
        ),
        sa.Column("estimated_minutes", sa.SmallInteger(), nullable=True),
        sa.Column(
            "usage_count",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("0"),
        ),
        sa.Column(
            "is_public",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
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
            "question_type IN ('single_choice', 'multiple_choice', 'true_false', "
            "'fill_blank', 'short_answer', 'code', 'essay', 'matching', 'ordering', 'file_upload')",
            name="ck_q_type",
        ),
        sa.CheckConstraint(
            "source IN ('manual', 'ai_generated', 'ai_assisted')",
            name="ck_q_source",
        ),
        sa.CheckConstraint(
            "difficulty_score IS NULL OR (difficulty_score >= 0 AND difficulty_score <= 1)",
            name="ck_q_difficulty",
        ),
        sa.CheckConstraint("max_score > 0", name="ck_q_max_score"),
        sa.CheckConstraint(
            "bloom_level IN ('remember', 'understand', 'apply', 'analyze', 'evaluate', 'create')",
            name="ck_q_bloom",
        ),
    )
    op.create_index(
        "idx_q_bank",
        "question",
        ["bank_id", "question_type", "deleted_at"],
    )
    op.create_index(
        "idx_q_source",
        "question",
        ["source", sa.text("created_at DESC")],
    )
    op.create_index(
        "idx_q_difficulty",
        "question",
        ["difficulty_score", "question_type"],
    )

    # ── question_option ────────────────────────────────────────────────────────
    op.create_table(
        "question_option",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            
        ),
        sa.Column(
            "question_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("question.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("option_label", sa.String(10), nullable=False),
        sa.Column("content_md", sa.Text(), nullable=False),
        sa.Column(
            "is_correct",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
        sa.Column(
            "display_order",
            sa.SmallInteger(),
            nullable=False,
            server_default=sa.text("0"),
        ),
        sa.Column(
            "select_count",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("0"),
        ),
        sa.UniqueConstraint(
            "question_id", "option_label", name="uq_qo_label"
        ),
    )
    op.create_index(
        "idx_qo_question",
        "question_option",
        ["question_id", "display_order"],
    )

    # ── question_tag ───────────────────────────────────────────────────────────
    op.create_table(
        "question_tag",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            
        ),
        sa.Column(
            "course_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("course.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("name", sa.String(50), nullable=False),
        sa.Column(
            "color",
            sa.String(7),
            nullable=False,
            server_default=sa.text("'#6B7280'"),
        ),
        sa.Column(
            "created_by_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("student.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "usage_count",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("0"),
        ),
        sa.Column(
            "created_at",
            sa.TIMESTAMP(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.UniqueConstraint("course_id", "name", name="uq_qt_course_name"),
    )

    # ── question_tag_mapping ───────────────────────────────────────────────────
    op.create_table(
        "question_tag_mapping",
        sa.Column(
            "question_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("question.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "tag_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("question_tag.id", ondelete="CASCADE"),
            primary_key=True,
        ),
    )
    op.create_index("idx_qtm_tag", "question_tag_mapping", ["tag_id"])


def downgrade() -> None:
    op.drop_index("idx_qtm_tag", table_name="question_tag_mapping")
    op.drop_table("question_tag_mapping")

    op.drop_table("question_tag")

    op.drop_table("question_option")

    op.drop_index("idx_q_difficulty", table_name="question")
    op.drop_index("idx_q_source", table_name="question")
    op.drop_index("idx_q_bank", table_name="question")
    op.drop_table("question")

    op.drop_index("idx_qb_owner", table_name="question_bank")
    op.drop_index("idx_qb_course", table_name="question_bank")
    op.drop_table("question_bank")

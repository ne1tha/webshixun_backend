"""initial tables

Revision ID: 0001
Revises:
Create Date: 2026-06-28

"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import UUID

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "discussion_thread",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column("course_id", UUID(as_uuid=True), nullable=False),
        sa.Column("author_id", UUID(as_uuid=True), nullable=False),
        sa.Column("thread_type", sa.String(20), nullable=False, server_default="discussion"),
        sa.Column("title", sa.String(255), nullable=False),
        sa.Column("body_md", sa.Text, nullable=True),
        sa.Column("body_html", sa.Text, nullable=True),
        sa.Column("status", sa.String(30), nullable=False, server_default="open"),
        sa.Column("is_pinned", sa.Boolean, nullable=False, server_default=sa.false()),
        sa.Column("pinned_until", sa.DateTime(timezone=True), nullable=True),
        sa.Column("is_anonymous", sa.Boolean, nullable=False, server_default=sa.false()),
        sa.Column("locked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("anchor_type", sa.String(30), nullable=True),
        sa.Column("anchor_id", UUID(as_uuid=True), nullable=True),
        sa.Column("kc_ids", sa.JSON, nullable=False, server_default="[]"),
        sa.Column("vote_count", sa.Integer, nullable=False, server_default="0"),
        sa.Column("reply_count", sa.Integer, nullable=False, server_default="0"),
        sa.Column("accepted_post_id", UUID(as_uuid=True), nullable=True),
        sa.Column("endorsed_by_id", UUID(as_uuid=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )

    op.create_table(
        "discussion_post",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column("thread_id", UUID(as_uuid=True), sa.ForeignKey("discussion_thread.id", ondelete="CASCADE"), nullable=False),
        sa.Column("parent_id", UUID(as_uuid=True), sa.ForeignKey("discussion_post.id", ondelete="SET NULL"), nullable=True),
        sa.Column("author_id", UUID(as_uuid=True), nullable=False),
        sa.Column("body_md", sa.Text, nullable=True),
        sa.Column("body_html", sa.Text, nullable=True),
        sa.Column("is_anonymous", sa.Boolean, nullable=False, server_default=sa.false()),
        sa.Column("is_deleted", sa.Boolean, nullable=False, server_default=sa.false()),
        sa.Column("endorsed_by_id", UUID(as_uuid=True), nullable=True),
        sa.Column("vote_count", sa.Integer, nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )

    op.create_table(
        "annotation",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column("author_id", UUID(as_uuid=True), nullable=False),
        sa.Column("course_id", UUID(as_uuid=True), nullable=False),
        sa.Column("anchor_type", sa.String(30), nullable=False),
        sa.Column("anchor_id", UUID(as_uuid=True), nullable=False),
        sa.Column("position_json", sa.JSON, nullable=False, server_default="{}"),
        sa.Column("body_md", sa.Text, nullable=True),
        sa.Column("body_html", sa.Text, nullable=True),
        sa.Column("is_private", sa.Boolean, nullable=False, server_default=sa.false()),
        sa.Column("is_stale", sa.Boolean, nullable=False, server_default=sa.false()),
        sa.Column("vote_count", sa.Integer, nullable=False, server_default="0"),
        sa.Column("submission_version", sa.String(64), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )

    op.create_table(
        "peer_review",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column("submission_id", UUID(as_uuid=True), nullable=False),
        sa.Column("reviewer_id", UUID(as_uuid=True), nullable=False),
        sa.Column("task_id", UUID(as_uuid=True), nullable=False),
        sa.Column("review_type", sa.String(20), nullable=False, server_default="rubric"),
        sa.Column("status", sa.String(20), nullable=False, server_default="assigned"),
        sa.Column("overall_score", sa.Numeric(6, 2), nullable=True),
        sa.Column("overall_comment_md", sa.Text, nullable=True),
        sa.Column("is_anonymous", sa.Boolean, nullable=False, server_default=sa.true()),
        sa.Column("ai_assist_used", sa.Boolean, nullable=False, server_default=sa.false()),
        sa.Column("assigned_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=True),
    )

    op.create_table(
        "peer_review_answer",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column("peer_review_id", UUID(as_uuid=True), sa.ForeignKey("peer_review.id", ondelete="CASCADE"), nullable=False),
        sa.Column("criterion", sa.String(128), nullable=False),
        sa.Column("score", sa.Numeric(6, 2), nullable=False, server_default="0"),
        sa.Column("max_score", sa.Numeric(6, 2), nullable=False, server_default="10"),
        sa.Column("feedback_md", sa.Text, nullable=True),
        sa.Column("choice_label", sa.String(32), nullable=True),
    )


def downgrade() -> None:
    op.drop_table("peer_review_answer")
    op.drop_table("peer_review")
    op.drop_table("annotation")
    op.drop_table("discussion_post")
    op.drop_table("discussion_thread")

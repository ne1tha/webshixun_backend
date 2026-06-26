"""community layer tables

Revision ID: 0002
Revises: 0001
Create Date: 2026-06-25

"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # ── discussion_thread ──────────────────────────────────────────────────
    op.create_table(
        "discussion_thread",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("course_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("course.id", ondelete="CASCADE"), nullable=False),
        sa.Column("author_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("student.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("thread_type", sa.String(20), nullable=False, server_default="discussion"),
        sa.Column("title", sa.String(255), nullable=False),
        sa.Column("body_md", sa.Text(), nullable=False, server_default=""),
        sa.Column("body_html", sa.Text(), nullable=False, server_default=""),
        sa.Column("status", sa.String(30), nullable=False, server_default="open"),
        sa.Column("is_pinned", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("pinned_until", sa.DateTime(timezone=True), nullable=True),
        sa.Column("is_anonymous", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("locked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("anchor_type", sa.String(30), nullable=True),
        sa.Column("anchor_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("kc_ids", sa.JSON(), nullable=False, server_default="[]"),
        sa.Column("vote_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("reply_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("accepted_post_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("endorsed_by_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("student.id", ondelete="SET NULL"), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )
    op.create_index("idx_dt_course", "discussion_thread", ["course_id"])
    op.create_index("idx_dt_author", "discussion_thread", ["author_id"])
    op.create_index("idx_dt_status", "discussion_thread", ["status"])
    op.create_index("idx_dt_type", "discussion_thread", ["thread_type"])

    # ── discussion_post ────────────────────────────────────────────────────
    op.create_table(
        "discussion_post",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("thread_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("discussion_thread.id", ondelete="CASCADE"), nullable=False),
        sa.Column("parent_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("discussion_post.id", ondelete="SET NULL"), nullable=True),
        sa.Column("author_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("student.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("body_md", sa.Text(), nullable=False, server_default=""),
        sa.Column("body_html", sa.Text(), nullable=False, server_default=""),
        sa.Column("is_anonymous", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("is_deleted", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("endorsed_by_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("student.id", ondelete="SET NULL"), nullable=True),
        sa.Column("vote_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )
    op.create_index("idx_dp_thread", "discussion_post", ["thread_id"])
    op.create_index("idx_dp_author", "discussion_post", ["author_id"])

    # ── annotation ────────────────────────────────────────────────────────
    op.create_table(
        "annotation",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("author_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("student.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("course_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("course.id", ondelete="CASCADE"), nullable=False),
        sa.Column("anchor_type", sa.String(30), nullable=False),
        sa.Column("anchor_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("position_json", sa.JSON(), nullable=False, server_default="{}"),
        sa.Column("body_md", sa.Text(), nullable=False, server_default=""),
        sa.Column("body_html", sa.Text(), nullable=False, server_default=""),
        sa.Column("is_private", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("is_stale", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("vote_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("submission_version", sa.String(64), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )
    op.create_index("idx_ann_anchor", "annotation", ["anchor_type", "anchor_id"])
    op.create_index("idx_ann_author", "annotation", ["author_id"])

    # ── peer_review ────────────────────────────────────────────────────────
    op.create_table(
        "peer_review",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("submission_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("submission.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("reviewer_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("student.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("task_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("task.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("review_type", sa.String(20), nullable=False, server_default="rubric"),
        sa.Column("status", sa.String(20), nullable=False, server_default="assigned"),
        sa.Column("overall_score", sa.Numeric(6, 2), nullable=True),
        sa.Column("overall_comment_md", sa.Text(), nullable=False, server_default=""),
        sa.Column("is_anonymous", sa.Boolean(), nullable=False, server_default="true"),
        sa.Column("ai_assist_used", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("assigned_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint("submission_id", "reviewer_id", name="uq_pr_submission_reviewer"),
    )
    op.create_index("idx_pr_submission", "peer_review", ["submission_id"])
    op.create_index("idx_pr_reviewer", "peer_review", ["reviewer_id"])

    # ── peer_review_answer ─────────────────────────────────────────────────
    op.create_table(
        "peer_review_answer",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("peer_review_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("peer_review.id", ondelete="CASCADE"), nullable=False),
        sa.Column("criterion", sa.String(128), nullable=False),
        sa.Column("score", sa.Numeric(6, 2), nullable=False, server_default="0"),
        sa.Column("max_score", sa.Numeric(6, 2), nullable=False, server_default="10"),
        sa.Column("feedback_md", sa.Text(), nullable=False, server_default=""),
        sa.Column("choice_label", sa.String(32), nullable=True),
    )
    op.create_index("idx_pra_review", "peer_review_answer", ["peer_review_id"])

    # ── content_report ─────────────────────────────────────────────────────
    op.create_table(
        "content_report",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("object_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("object_type", sa.String(30), nullable=False),
        sa.Column("reporter_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("student.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("course_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("course.id", ondelete="CASCADE"), nullable=False),
        sa.Column("reason", sa.String(30), nullable=False),
        sa.Column("description", sa.Text(), nullable=False, server_default=""),
        sa.Column("status", sa.String(20), nullable=False, server_default="pending"),
        sa.Column("action_taken", sa.String(64), nullable=True),
        sa.Column("resolver_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("student.id", ondelete="SET NULL"), nullable=True),
        sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )
    op.create_index("idx_cr_course_status", "content_report", ["course_id", "status"])
    op.create_index("idx_cr_object", "content_report", ["object_type", "object_id"])

    # ── resource_similarity ────────────────────────────────────────────────
    op.create_table(
        "resource_similarity",
        sa.Column("id_a", postgresql.UUID(as_uuid=True), sa.ForeignKey("resource.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("id_b", postgresql.UUID(as_uuid=True), sa.ForeignKey("resource.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("similarity", sa.Numeric(6, 5), nullable=False),
        sa.Column("model_version", sa.String(64), nullable=False, server_default="text-embedding-3-small"),
        sa.Column("computed_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )

    # ── node_proposal ──────────────────────────────────────────────────────
    op.create_table(
        "node_proposal",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("course_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("course.id", ondelete="CASCADE"), nullable=False),
        sa.Column("proposer_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("student.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("proposed_name", sa.String(200), nullable=False),
        sa.Column("proposed_description", sa.Text(), nullable=False, server_default=""),
        sa.Column("proposed_bloom_level", sa.String(20), nullable=True),
        sa.Column("proposed_difficulty", sa.String(20), nullable=True),
        sa.Column("proposed_parent_kc_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("knowledge_concept.id", ondelete="SET NULL"), nullable=True),
        sa.Column("rationale", sa.Text(), nullable=True),
        sa.Column("status", sa.String(20), nullable=False, server_default="draft"),
        sa.Column("voting_ends_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("approved_kc_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("knowledge_concept.id", ondelete="SET NULL"), nullable=True),
        sa.Column("reviewer_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("student.id", ondelete="SET NULL"), nullable=True),
        sa.Column("review_note", sa.Text(), nullable=True),
        sa.Column("vote_snapshot_at_review", sa.JSON(), nullable=True),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("vote_count_up", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("vote_count_down", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )
    op.create_index("idx_np_course", "node_proposal", ["course_id"])
    op.create_index("idx_np_proposer", "node_proposal", ["proposer_id"])

    # ── node_proposal_vote ─────────────────────────────────────────────────
    op.create_table(
        "node_proposal_vote",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("proposal_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("node_proposal.id", ondelete="CASCADE"), nullable=False),
        sa.Column("voter_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("student.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("is_upvote", sa.Boolean(), nullable=False, server_default="true"),
        sa.Column("voted_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.UniqueConstraint("proposal_id", "voter_id", name="uq_npv_proposal_voter"),
    )
    op.create_index("idx_npv_proposal", "node_proposal_vote", ["proposal_id"])


def downgrade() -> None:
    op.drop_table("node_proposal_vote")
    op.drop_table("node_proposal")
    op.drop_table("resource_similarity")
    op.drop_table("content_report")
    op.drop_table("peer_review_answer")
    op.drop_table("peer_review")
    op.drop_table("annotation")
    op.drop_table("discussion_post")
    op.drop_table("discussion_thread")

from __future__ import annotations

import datetime
import uuid
from typing import Literal

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from packages.contracts import ErrorCode

from ..dependencies import get_db_session, get_current_principal
from ..errors import ContractHTTPError
from ..models import ContentReportModel, KnowledgeConceptModel, NodeProposalModel, NodeProposalVoteModel, ReputationEventModel, ResourceModel, StudentModel
from ..security import require_role

router = APIRouter(prefix="/api/v1", tags=["moderation"])


class CreateReportRequest(BaseModel):
    object_id: uuid.UUID
    object_type: str
    reason: str
    description: str | None = None
    course_id: uuid.UUID | None = None


class ActionReportRequest(BaseModel):
    action: Literal["dismiss", "hide_content", "delete_content", "warn_user", "ban_user"]
    note: str | None = None


class CreateNodeProposalRequest(BaseModel):
    course_id: uuid.UUID
    proposed_name: str
    proposed_description: str | None = None
    proposed_bloom_level: str | None = None
    proposed_difficulty: str | None = None
    proposed_parent_kc_id: uuid.UUID | None = None
    rationale: str | None = None


class VoteNodeProposalRequest(BaseModel):
    vote_type: Literal["up", "down"] = "up"


class ReviewNodeProposalRequest(BaseModel):
    decision: Literal["approve", "reject", "merge"]
    review_note: str | None = None
    merge_target_kc_id: uuid.UUID | None = None
    kc_override: dict | None = None

    def validate_review_note(self) -> None:
        from ..errors import ContractHTTPError
        if self.decision == "reject" and (not self.review_note or len(self.review_note) < 10):
            raise ContractHTTPError(ErrorCode.BAD_REQUEST, "review_note must be at least 10 characters when rejecting")
        if self.decision == "merge" and not self.merge_target_kc_id:
            raise ContractHTTPError(ErrorCode.BAD_REQUEST, "merge_target_kc_id is required when decision=merge")


@router.post("/moderation/reports", status_code=201)
async def create_report(
    body: CreateReportRequest,
    db: AsyncSession = Depends(get_db_session),
    principal=Depends(require_role("student", "teacher", "admin")),
):
    report = ContentReportModel(
        id=uuid.uuid4(),
        object_id=body.object_id,
        object_type=body.object_type,
        reporter_id=uuid.UUID(principal.student_id),
        course_id=body.course_id,
        reason=body.reason,
        description=body.description,
    )
    db.add(report)
    await db.flush()
    return {"report_id": str(report.id), "status": "pending"}


@router.post("/moderation/reports/{report_id}/action")
async def action_report(
    report_id: uuid.UUID,
    body: ActionReportRequest,
    db: AsyncSession = Depends(get_db_session),
    principal=Depends(require_role("teacher", "admin")),
):
    report = (
        await db.execute(
            select(ContentReportModel).where(ContentReportModel.id == report_id).with_for_update()
        )
    ).scalar_one_or_none()
    if not report:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, "Report not found")
    now = datetime.datetime.now(datetime.timezone.utc)
    report.status = "resolved"
    report.action_taken = body.action
    report.resolver_id = uuid.UUID(principal.student_id)
    report.resolved_at = now
    if body.action in ("hide_content", "delete_content", "warn_user", "ban_user") and report.object_type == "resource":
        resource = (
            await db.execute(select(ResourceModel).where(ResourceModel.id == report.object_id).with_for_update())
        ).scalar_one_or_none()
        if resource:
            if body.action in ("hide_content", "delete_content"):
                resource.status = "withdrawn"
            db.add(ReputationEventModel(id=uuid.uuid4(), student_id=resource.contributor_id, event_type="content_report_confirmed", delta=-3.0))
            contributor = (await db.execute(select(StudentModel).where(StudentModel.id == resource.contributor_id).with_for_update())).scalar_one_or_none()
            if contributor:
                contributor.reputation_score = max(0.0, float(contributor.reputation_score or 0) - 3.0)
    await db.flush()
    return {"report_id": str(report.id), "action_taken": body.action, "resolved_at": now.isoformat()}


@router.post("/node-proposals", status_code=201)
async def create_node_proposal(
    body: CreateNodeProposalRequest,
    db: AsyncSession = Depends(get_db_session),
    principal=Depends(require_role("student", "teacher", "admin")),
):
    if principal.role == "student":
        principal_student = (
            await db.execute(select(StudentModel).where(StudentModel.id == uuid.UUID(principal.student_id)))
        ).scalar_one_or_none()
        if not principal_student or principal_student.trust_level < 2:
            raise ContractHTTPError(ErrorCode.FORBIDDEN, "Minimum trust level 2 required to submit proposals")
    existing = (await db.execute(
        select(NodeProposalModel).where(
            NodeProposalModel.course_id == body.course_id,
            NodeProposalModel.proposed_name == body.proposed_name,
            NodeProposalModel.status.in_(["submitted", "voting", "approved"]),
        )
    )).scalar_one_or_none()
    if existing:
        raise ContractHTTPError(ErrorCode.CONFLICT, "A proposal with this name already exists or was approved")
    existing_kc = (await db.execute(
        select(KnowledgeConceptModel).where(
            KnowledgeConceptModel.course_id == body.course_id,
            KnowledgeConceptModel.name == body.proposed_name,
        )
    )).scalar_one_or_none()
    if existing_kc:
        raise ContractHTTPError(ErrorCode.CONFLICT, "A knowledge concept with this name already exists")
    voting_ends_at = datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(days=7)
    proposal = NodeProposalModel(
        id=uuid.uuid4(),
        course_id=body.course_id,
        proposer_id=uuid.UUID(principal.student_id),
        proposed_name=body.proposed_name,
        proposed_description=body.proposed_description,
        proposed_bloom_level=body.proposed_bloom_level,
        proposed_difficulty=body.proposed_difficulty,
        proposed_parent_kc_id=body.proposed_parent_kc_id,
        rationale=body.rationale,
        status="submitted",
        voting_ends_at=voting_ends_at,
    )
    db.add(proposal)
    await db.flush()
    return {"proposal_id": str(proposal.id), "status": "submitted", "voting_ends_at": voting_ends_at.isoformat()}


@router.get("/node-proposals/{proposal_id}")
async def get_node_proposal(
    proposal_id: uuid.UUID,
    db: AsyncSession = Depends(get_db_session),
    principal=Depends(get_current_principal),
):
    p = (
        await db.execute(select(NodeProposalModel).where(NodeProposalModel.id == proposal_id))
    ).scalar_one_or_none()
    if not p:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, "Proposal not found")
    # current user's vote
    vote_row = (
        await db.execute(
            select(NodeProposalVoteModel).where(
                NodeProposalVoteModel.proposal_id == proposal_id,
                NodeProposalVoteModel.voter_id == uuid.UUID(principal.student_id),
            )
        )
    ).scalar_one_or_none()
    current_vote = None
    if vote_row is not None:
        current_vote = "up" if vote_row.is_upvote else "down"
    return {
        "proposal_id": str(p.id),
        "proposed_name": p.proposed_name,
        "proposed_description": p.proposed_description,
        "status": p.status,
        "vote_count_up": p.vote_count_up,
        "vote_count_down": p.vote_count_down,
        "current_user_vote": current_vote,
        "review_note": p.review_note,
        "vote_snapshot_at_review": p.vote_snapshot_at_review,
        "approved_kc_id": str(p.approved_kc_id) if p.approved_kc_id else None,
    }


@router.get("/node-proposals")
async def list_node_proposals(
    course_id: uuid.UUID = Query(...),
    status: str = Query(None),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    db: AsyncSession = Depends(get_db_session),
    principal=Depends(get_current_principal),
):
    from sqlalchemy import func as sqlfunc
    q = select(NodeProposalModel).where(NodeProposalModel.course_id == course_id)
    if status:
        q = q.where(NodeProposalModel.status == status)
    total = (await db.execute(select(sqlfunc.count()).select_from(q.subquery()))).scalar_one()
    q = q.order_by(NodeProposalModel.created_at.desc()).offset((page - 1) * page_size).limit(page_size)
    rows = (await db.execute(q)).scalars().all()
    return {"total": total, "items": [{"proposal_id": str(p.id), "proposed_name": p.proposed_name, "status": p.status, "vote_count_up": p.vote_count_up, "vote_count_down": p.vote_count_down} for p in rows]}


@router.delete("/node-proposals/{proposal_id}/vote", status_code=200)
async def delete_node_proposal_vote(
    proposal_id: uuid.UUID,
    db: AsyncSession = Depends(get_db_session),
    principal=Depends(require_role("student", "teacher", "admin")),
):
    proposal = (await db.execute(select(NodeProposalModel).where(NodeProposalModel.id == proposal_id).with_for_update())).scalar_one_or_none()
    if not proposal:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, "Proposal not found")
    voter_id = uuid.UUID(principal.student_id)
    existing = (await db.execute(select(NodeProposalVoteModel).where(NodeProposalVoteModel.proposal_id == proposal_id, NodeProposalVoteModel.voter_id == voter_id).with_for_update())).scalar_one_or_none()
    if not existing:
        return {"proposal_id": str(proposal_id), "vote_count_up": proposal.vote_count_up, "vote_count_down": proposal.vote_count_down}
    if existing.is_upvote:
        proposal.vote_count_up = max(0, proposal.vote_count_up - 1)
    else:
        proposal.vote_count_down = max(0, proposal.vote_count_down - 1)
    await db.delete(existing)
    await db.flush()
    return {"proposal_id": str(proposal_id), "vote_count_up": proposal.vote_count_up, "vote_count_down": proposal.vote_count_down}


@router.post("/node-proposals/{proposal_id}/vote")
async def vote_node_proposal(
    proposal_id: uuid.UUID,
    body: VoteNodeProposalRequest,
    db: AsyncSession = Depends(get_db_session),
    principal=Depends(require_role("student", "teacher", "admin")),
):
    is_upvote = body.vote_type == "up"

    proposal = (
        await db.execute(
            select(NodeProposalModel).where(NodeProposalModel.id == proposal_id).with_for_update()
        )
    ).scalar_one_or_none()
    if not proposal:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, "Proposal not found")

    voter_id = uuid.UUID(principal.student_id)
    if voter_id == proposal.proposer_id:
        raise ContractHTTPError(ErrorCode.FORBIDDEN, "Cannot vote on your own proposal")
    if proposal.status != "voting":
        raise ContractHTTPError(ErrorCode.VALIDATION_ERROR, "Proposal is not in voting state")
    existing = (
        await db.execute(
            select(NodeProposalVoteModel).where(
                NodeProposalVoteModel.proposal_id == proposal_id,
                NodeProposalVoteModel.voter_id == voter_id,
            ).with_for_update()
        )
    ).scalar_one_or_none()

    now = datetime.datetime.now(datetime.timezone.utc)
    previous_vote_type: str | None = None

    if existing is not None:
        previous_vote_type = "up" if existing.is_upvote else "down"
        if existing.is_upvote == is_upvote:
            return {
                "proposal_id": str(proposal_id),
                "vote_type": body.vote_type,
                "previous_vote_type": previous_vote_type,
                "vote_count_up": proposal.vote_count_up,
                "vote_count_down": proposal.vote_count_down,
                "voted_at": existing.voted_at.isoformat() if existing.voted_at else now.isoformat(),
            }
        if existing.is_upvote:
            proposal.vote_count_up -= 1
            proposal.vote_count_down += 1
        else:
            proposal.vote_count_down -= 1
            proposal.vote_count_up += 1
        existing.is_upvote = is_upvote
        existing.voted_at = now
    else:
        db.add(NodeProposalVoteModel(
            id=uuid.uuid4(),
            proposal_id=proposal_id,
            voter_id=voter_id,
            is_upvote=is_upvote,
            voted_at=now,
        ))
        if is_upvote:
            proposal.vote_count_up += 1
        else:
            proposal.vote_count_down += 1

    await db.flush()
    return {
        "proposal_id": str(proposal_id),
        "vote_type": body.vote_type,
        "previous_vote_type": previous_vote_type,
        "vote_count_up": proposal.vote_count_up,
        "vote_count_down": proposal.vote_count_down,
        "voted_at": now.isoformat(),
    }


@router.patch("/node-proposals/{proposal_id}/review")
async def review_node_proposal(
    proposal_id: uuid.UUID,
    body: ReviewNodeProposalRequest,
    db: AsyncSession = Depends(get_db_session),
    principal=Depends(require_role("teacher", "admin")),
):
    proposal = (
        await db.execute(
            select(NodeProposalModel).where(NodeProposalModel.id == proposal_id).with_for_update()
        )
    ).scalar_one_or_none()
    if not proposal:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, "Proposal not found")
    if proposal.status not in ("submitted", "voting"):
        raise ContractHTTPError(ErrorCode.CONFLICT, f"Proposal already reviewed with status: {proposal.status}")
    body.validate_review_note()
    now = datetime.datetime.now(datetime.timezone.utc)
    if body.decision == "approve":
        proposal.status = "approved"
    elif body.decision == "merge":
        proposal.status = "approved"
    else:
        proposal.status = "rejected"
    proposal.reviewer_id = uuid.UUID(principal.student_id)
    proposal.review_note = body.review_note
    proposal.vote_snapshot_at_review = {"vote_count_up": proposal.vote_count_up, "vote_count_down": proposal.vote_count_down, "reviewed_at": now.isoformat()}
    proposal.reviewed_at = now
    approved_kc_id: uuid.UUID | None = None
    merge_target_kc_id: uuid.UUID | None = None
    if body.decision == "approve":
        override = body.kc_override or {}
        new_kc = KnowledgeConceptModel(
            id=uuid.uuid4(),
            name=override.get("name", proposal.proposed_name),
            bloom_level=override.get("bloom_level", proposal.proposed_bloom_level or "remember"),
            difficulty_level=override.get("difficulty", proposal.proposed_difficulty or "medium"),
            course_id=proposal.course_id,
            parent_id=proposal.proposed_parent_kc_id,
            source_proposal_id=proposal.id,
        )
        db.add(new_kc)
        proposal.approved_kc_id = new_kc.id
        approved_kc_id = new_kc.id
    elif body.decision == "merge":
        merge_target_kc_id = body.merge_target_kc_id
        proposal.approved_kc_id = body.merge_target_kc_id
    await db.flush()
    return {
        "proposal_id": str(proposal_id),
        "decision": body.decision,
        "new_status": proposal.status,
        "review_note": proposal.review_note,
        "vote_snapshot_at_review": proposal.vote_snapshot_at_review,
        "approved_kc_id": str(approved_kc_id) if approved_kc_id else None,
        "merge_target_kc_id": str(merge_target_kc_id) if merge_target_kc_id else None,
        "reviewed_at": now.isoformat(),
    }

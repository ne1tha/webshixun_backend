from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, status
from pydantic import BaseModel
from sqlalchemy import select, text

from packages.contracts import ErrorCode

from ..dependencies import get_analytics_service, get_db_session, get_learner_state_service, get_settings, get_task_service
from ..errors import ContractHTTPError
from ..schemas import (
    FeedbackEventRequest,
    FeedbackEventResponse,
    LearnerStatePatchRequest,
    SpacedRepetitionDueResponse,
    SpacedRepetitionDueItem,
    SpacedRepetitionReviewRequest,
    SpacedRepetitionReviewResponse,
    SubmissionReviewRequest,
)
from ..security import CurrentPrincipal, require_roles
from ..services import AnalyticsService, LearnerStateService, TaskService
from ..models import KnowledgeConceptModel, KnowledgePrerequisiteModel, LearnerStateModel
from ..settings import AppSettings


def _require_internal_key(
    request: Request,
    settings: AppSettings = Depends(get_settings),
) -> None:
    """Shared-secret gate for service-to-service internal endpoints.

    A missing key is a misconfiguration, not a dev shortcut — we reject all
    requests rather than silently opening the endpoint to everyone.
    """
    incoming = request.headers.get("x-internal-key", "")
    if not settings.INTERNAL_API_KEY:
        raise ContractHTTPError(ErrorCode.FORBIDDEN, "Internal API key not configured on server")
    if incoming != settings.INTERNAL_API_KEY:
        raise ContractHTTPError(ErrorCode.FORBIDDEN, "Invalid internal API key")

analytics_router = APIRouter(tags=["analytics"])
internal_router = APIRouter(tags=["internal"])
review_router = APIRouter(tags=["submissions"])


class KTInteractionEvent(BaseModel):
    student_id: str
    kc_id: str
    course_id: str
    interactions: list[dict]  # [{concept_id, question_id, correct, timestamp}]
    interaction_count: int
    kc_names: list[str] = []


class KTInteractionResponse(BaseModel):
    student_id: str
    kc_id: str
    mastery_prob: float
    updated_kc_ids: list[str] = []
    misconceptions: list[str]
    updated_at: str


class ResolveActorRequest(BaseModel):
    actor_name: str


class ResolveActorResponse(BaseModel):
    student_id: str | None
    resolved: bool


@internal_router.post("/students/resolve-actor", response_model=ResolveActorResponse)
async def resolve_actor(
    request: ResolveActorRequest,
    db=Depends(get_db_session),
    _key: None = Depends(_require_internal_key),
) -> ResolveActorResponse:
    """Resolve an xAPI actor.account.name to the canonical student UUID."""
    from ..models import StudentModel

    result = await db.execute(
        select(StudentModel.id).where(StudentModel.email == request.actor_name).limit(1)
    )
    student_id = result.scalar_one_or_none()
    if student_id is None:
        result = await db.execute(
            select(StudentModel.id)
            .where(StudentModel.profile_json["actor_name"].as_string() == request.actor_name)
            .limit(1)
        )
        student_id = result.scalar_one_or_none()
    return ResolveActorResponse(
        student_id=str(student_id) if student_id is not None else None,
        resolved=student_id is not None,
    )


@internal_router.post("/kt/interactions", response_model=KTInteractionResponse)
async def handle_kt_interaction(
    event: KTInteractionEvent,
    db=Depends(get_db_session),
    _key: None = Depends(_require_internal_key),
    settings: AppSettings = Depends(get_settings),
) -> KTInteractionResponse:
    """Receive xAPI-derived interactions, call pykt, write learner_state."""
    import httpx
    import os
    from ..models import KnowledgeConceptModel

    pykt_url = os.environ.get("PYKT_SERVICE_URL", "http://pykt-service:8000")

    # Call pykt service
    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            resp = await client.post(
                f"{pykt_url.rstrip('/')}/api/v1/kt/infer",
                json={
                    "student_id": event.student_id,
                    "interactions": event.interactions,
                    "interaction_count": event.interaction_count,
                    "kc_names": event.kc_names,
                },
                headers={"X-Internal-Key": settings.INTERNAL_API_KEY or ""},
            )
        if resp.status_code != 200:
            from fastapi import HTTPException
            raise HTTPException(status_code=resp.status_code, detail="pykt call failed")
        kt_result = resp.json()
    except httpx.ConnectError:
        from fastapi import HTTPException
        raise HTTPException(status_code=503, detail="pykt service unreachable")
    except httpx.TimeoutException:
        from fastapi import HTTPException
        raise HTTPException(status_code=503, detail="pykt service timeout")

    kc_mastery = kt_result.get("kcMastery", {})
    misconceptions = kt_result.get("misconceptions", [])

    # Parse or resolve IDs. ETL should resolve actor names before posting; this
    # fallback keeps the endpoint tolerant for direct internal callers.
    try:
        student_uuid = uuid.UUID(event.student_id)
    except ValueError:
        result = await db.execute(
            text(
                """
                SELECT id
                FROM student
                WHERE email = :actor_name
                   OR profile_json->>'actor_name' = :actor_name
                LIMIT 1
                """
            ),
            {"actor_name": event.student_id},
        )
        row = result.first()
        if row is None:
            return KTInteractionResponse(
                student_id=event.student_id,
                kc_id=event.kc_id,
                mastery_prob=0.0,
                updated_kc_ids=[],
                misconceptions=[],
                updated_at=datetime.now(timezone.utc).isoformat(),
            )
        student_uuid = row.id

    try:
        primary_kc_uuid = uuid.UUID(event.kc_id)
    except ValueError:
        primary_kc_uuid = None

    now = datetime.now(timezone.utc)
    svc = LearnerStateService(db)
    updated: list[tuple[uuid.UUID, float]] = []

    for kc_key, prob in kc_mastery.items():
        kc_uuid: uuid.UUID | None = None
        try:
            kc_uuid = uuid.UUID(str(kc_key))
        except ValueError:
            result = await db.execute(
                select(KnowledgeConceptModel.id)
                .where(
                    KnowledgeConceptModel.course_id == uuid.UUID(event.course_id),
                    KnowledgeConceptModel.name == str(kc_key),
                )
                .limit(1)
            )
            kc_uuid = result.scalar_one_or_none()
        if kc_uuid is None:
            continue
        mastery = float(prob)
        await svc.update_mastery_prob(student_uuid, kc_uuid, mastery, last_review_at=now)
        updated.append((kc_uuid, mastery))

    if not updated and primary_kc_uuid is not None:
        mastery = float(next(iter(kc_mastery.values()), 0.0))
        await svc.update_mastery_prob(student_uuid, primary_kc_uuid, mastery, last_review_at=now)
        updated.append((primary_kc_uuid, mastery))

    # Update misconceptions with FIFO 20 limit
    if misconceptions and updated:
        await svc.update_misconceptions(
            student_uuid, updated[0][0], misconceptions[:20], merge_strategy="fifo_20"
        )
    primary_kc = updated[0][0] if updated else (primary_kc_uuid or event.kc_id)
    primary_mastery = updated[0][1] if updated else 0.0

    return KTInteractionResponse(
        student_id=str(student_uuid),
        kc_id=str(primary_kc),
        mastery_prob=primary_mastery,
        updated_kc_ids=[str(kc_id) for kc_id, _mastery in updated],
        misconceptions=misconceptions[:20],
        updated_at=now.isoformat(),
    )


@internal_router.patch("/learner-state/{student_id}/{course_id}")
async def patch_learner_state(
    student_id: str,
    course_id: str,
    request: LearnerStatePatchRequest,
    service: Annotated[LearnerStateService, Depends(get_learner_state_service)],
    _key: None = Depends(_require_internal_key),
) -> dict[str, object]:
    return await service.patch(student_id, course_id, request)



# IRT difficulty_level → initial b-value mapping (Rasch 1PL, per adaptive-difficulty-flow.md §4)
_DIFFICULTY_B: dict[str, float] = {
    "easy": -1.0,
    "medium": 0.0,
    "hard": 1.0,
    "expert": 2.0,
}

_FLOW_ZONE_LOW = 0.40
_FLOW_ZONE_HIGH = 0.70
_ADAPTIVE_B_STEP = 0.3


class AdaptiveNextDifficultyResponse(BaseModel):
    recommendation: str  # continue | skip | reinforce | revisit | challenge
    target_difficulty_b: float
    success_rate_recent: float
    flow_status: str  # in_zone | too_easy | too_hard


@analytics_router.get(
    "/adaptive/next-difficulty/{student_id}",
    response_model=AdaptiveNextDifficultyResponse,
    summary="心流自适应难度建议",
)
async def get_adaptive_next_difficulty(
    student_id: str,
    principal: CurrentPrincipal,
    db=Depends(get_db_session),
    kc_id: str = Query(..., description="Knowledge concept UUID"),
    recent_window: int = Query(default=10, ge=1, le=50),
) -> AdaptiveNextDifficultyResponse:
    """Return adaptive difficulty recommendation for a student/KC pair.

    Logic (per C2.6 adaptive-difficulty-flow.md §3):
    - success_rate derived from reps/lapses (reps>0) or mastery_prob (cold-start).
    - flow_status: too_easy >0.70, too_hard <0.40, in_zone otherwise.
    - Calibrating (reps < recent_window): treat mastery_prob as success rate proxy.
    - BOLA: students can only query themselves.
    """
    if principal.role == "student" and student_id != principal.student_id:
        raise ContractHTTPError(ErrorCode.FORBIDDEN, "学生只能查询自己的自适应难度状态")

    sid = uuid.UUID(student_id)
    kc_uuid = uuid.UUID(kc_id)

    # Fetch learner_state and KC in one query
    result = await db.execute(
        select(LearnerStateModel, KnowledgeConceptModel)
        .join(KnowledgeConceptModel, LearnerStateModel.kc_id == KnowledgeConceptModel.id)
        .where(
            LearnerStateModel.student_id == sid,
            LearnerStateModel.kc_id == kc_uuid,
        )
        .limit(1)
    )
    row = result.first()

    # No learner state: cold-start fallback — medium difficulty, calibrating
    if row is None:
        return AdaptiveNextDifficultyResponse(
            recommendation="continue",
            target_difficulty_b=_DIFFICULTY_B["medium"],
            success_rate_recent=0.5,
            flow_status="in_zone",
        )

    ls, kc = row
    reps = int(ls.reps) if ls.reps is not None else 0
    lapses = int(ls.lapses) if ls.lapses is not None else 0
    mastery = float(ls.mastery_prob) if ls.mastery_prob is not None else 0.0
    diff_level = (kc.difficulty_level or "medium").lower()

    # Compute success rate:
    # When reps >= recent_window: use (reps - lapses) / reps as empirical success rate.
    # When reps < recent_window (calibrating): use mastery_prob as proxy.
    if reps >= recent_window:
        success_rate = max(0.0, min(1.0, (reps - lapses) / reps))
    else:
        success_rate = mastery

    current_b = _DIFFICULTY_B.get(diff_level, 0.0)

    # Peak guard: expert KC already at mastery — don't push further
    if diff_level == "expert" and mastery > 0.9:
        return AdaptiveNextDifficultyResponse(
            recommendation="continue",
            target_difficulty_b=current_b,
            success_rate_recent=round(success_rate, 4),
            flow_status="in_zone",
        )

    # Determine flow_status and recommendation
    if success_rate > _FLOW_ZONE_HIGH:
        flow_status = "too_easy"
        if mastery > 0.85:
            recommendation = "skip"
            target_b = current_b  # no b change — skip KC entirely
        else:
            recommendation = "challenge"
            target_b = round(current_b + _ADAPTIVE_B_STEP, 2)
    elif success_rate < _FLOW_ZONE_LOW:
        flow_status = "too_hard"
        # Check for prerequisite KCs with low mastery → revisit
        prereq_result = await db.execute(
            select(LearnerStateModel)
            .join(
                KnowledgePrerequisiteModel,
                LearnerStateModel.kc_id == KnowledgePrerequisiteModel.prerequisite_id,
            )
            .where(
                KnowledgePrerequisiteModel.concept_id == kc_uuid,
                LearnerStateModel.student_id == sid,
                LearnerStateModel.mastery_prob < 0.6,
            )
            .limit(1)
        )
        has_weak_prereq = prereq_result.first() is not None
        if has_weak_prereq:
            recommendation = "revisit"
        else:
            recommendation = "reinforce"
        target_b = round(current_b - _ADAPTIVE_B_STEP, 2)
    else:
        flow_status = "in_zone"
        recommendation = "continue"
        target_b = current_b

    return AdaptiveNextDifficultyResponse(
        recommendation=recommendation,
        target_difficulty_b=target_b,
        success_rate_recent=round(success_rate, 4),
        flow_status=flow_status,
    )


@analytics_router.get("/analytics/student/{student_id}")
async def get_student_analytics(
    student_id: str,
    principal: CurrentPrincipal,
    service: Annotated[AnalyticsService, Depends(get_analytics_service)],
    course_id: str = Query(..., description="Course UUID"),
    limit: int = Query(default=200, ge=1, le=1000),
    offset: int = Query(default=0, ge=0),
) -> dict[str, object]:
    if principal.role == "student" and student_id != principal.student_id:
        raise ContractHTTPError(ErrorCode.FORBIDDEN, "学生只能查询自己的数据")
    return await service.student_analytics(student_id, course_id, limit=limit, offset=offset)


@analytics_router.get("/analytics/class/{course_id}")
async def get_class_analytics(
    course_id: str,
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    service: Annotated[AnalyticsService, Depends(get_analytics_service)],
    limit: int = Query(default=200, ge=1, le=1000),
    offset: int = Query(default=0, ge=0),
) -> dict[str, object]:
    # Ownership check is delegated to service; it uses the same session as the analytics query.
    return await service.class_analytics(
        course_id, limit=limit, offset=offset,
        principal_id=principal.student_id, principal_role=principal.role,
    )


@review_router.patch("/submissions/{submission_id}/review")
async def review_submission(
    submission_id: str,
    request: SubmissionReviewRequest,
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    service: Annotated[TaskService, Depends(get_task_service)],
) -> dict[str, object]:
    return await service.review_submission(
        submission_id,
        principal_id=principal.student_id,
        principal_role=principal.role,
        feedback_text=request.feedback_text,
        ai_score=request.ai_score,
        student_viewed=request.student_viewed,
        student_acted=request.student_acted,
    )


@review_router.post("/feedback-events", status_code=status.HTTP_201_CREATED, response_model=FeedbackEventResponse)
async def record_feedback_event(
    request: FeedbackEventRequest,
    principal: Annotated[CurrentPrincipal, Depends(require_roles("student"))],
    db=Depends(get_db_session),
) -> FeedbackEventResponse:
    from .. import db_repository as repo
    from ..models import SubmissionModel

    sid = uuid.UUID(request.submission_id)
    submission = await db.get(SubmissionModel, sid)
    if submission is None:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, f"Submission {sid} not found")

    if str(submission.student_id) != principal.student_id:
        raise ContractHTTPError(ErrorCode.FORBIDDEN, "只能记录自己提交的反馈事件")

    student_viewed_at = None
    acted_at = None
    student_acted = False

    if request.event_type == "feedback_viewed":
        student_viewed_at = datetime.now(timezone.utc)
    elif request.event_type in ("submission_modified", "resubmitted"):
        student_acted = True
        acted_at = datetime.now(timezone.utc)

    interaction = await repo.create_feedback_interaction(
        db,
        submission_id=sid,
        student_viewed_at=student_viewed_at,
        student_acted=student_acted,
        acted_at=acted_at,
    )
    return FeedbackEventResponse(event_id=str(interaction.id))


@analytics_router.get("/spaced-repetition/{student_id}/due", response_model=SpacedRepetitionDueResponse)
async def get_spaced_repetition_due(
    student_id: str,
    course_id: str,
    principal: CurrentPrincipal,
    db=Depends(get_db_session),
    limit: int = Query(default=10, ge=1, le=100),
) -> SpacedRepetitionDueResponse:
    from sqlalchemy import select
    from datetime import datetime, timezone
    from ..models import LearnerStateModel, KnowledgeConceptModel

    if principal.role == "student" and student_id != principal.student_id:
        raise ContractHTTPError(ErrorCode.FORBIDDEN, "只能查询自己的复习计划")

    sid = uuid.UUID(student_id)
    now = datetime.now(timezone.utc)

    result = await db.execute(
        select(LearnerStateModel, KnowledgeConceptModel)
        .join(KnowledgeConceptModel, LearnerStateModel.kc_id == KnowledgeConceptModel.id)
        .where(
            LearnerStateModel.student_id == sid,
            KnowledgeConceptModel.course_id == uuid.UUID(course_id),
            LearnerStateModel.next_review_at <= now,
        )
        .order_by(LearnerStateModel.next_review_at)
        .limit(limit)
    )
    rows = result.all()

    due_reviews = []
    for ls, kc in rows:
        stability = float(ls.stability) if ls.stability is not None else None
        difficulty = float(ls.difficulty) if ls.difficulty is not None else 5.0
        retrievability = _fsrs_retrievability(stability, ls.last_review_at, now)
        due_reviews.append(SpacedRepetitionDueItem(
            kc_id=str(ls.kc_id),
            kc_name=kc.name,
            due_at=ls.next_review_at.isoformat() + "Z" if ls.next_review_at else None,
            stability=stability,
            retrievability=retrievability,
            review_question=f"请复习：{kc.name}（{kc.bloom_level}层级）",
        ))

    return SpacedRepetitionDueResponse(due_reviews=due_reviews)


@analytics_router.post("/spaced-repetition/{student_id}/review-result", response_model=SpacedRepetitionReviewResponse)
async def submit_review_result(
    student_id: str,
    request: SpacedRepetitionReviewRequest,
    principal: CurrentPrincipal,
    db=Depends(get_db_session),
) -> SpacedRepetitionReviewResponse:
    from sqlalchemy import select
    from datetime import datetime, timezone
    from ..models import LearnerStateModel

    if principal.role == "student" and student_id != principal.student_id:
        raise ContractHTTPError(ErrorCode.FORBIDDEN, "只能更新自己的复习记录")

    sid = uuid.UUID(student_id)
    kc_id = uuid.UUID(request.kc_id)

    result = await db.execute(
        select(LearnerStateModel).where(
            LearnerStateModel.student_id == sid,
            LearnerStateModel.kc_id == kc_id,
        ).with_for_update()
    )
    ls = result.scalar_one_or_none()
    if ls is None:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, f"LearnerState for kc {kc_id} not found")

    now = datetime.now(timezone.utc)
    elapse_days = 0.0
    prev_review_at = ls.last_review_at
    if prev_review_at is not None:
        elapse_days = (now - prev_review_at).total_seconds() / 86400

    new_stability, new_difficulty, next_review_at, new_reps, new_lapses, _ = _fsrs_schedule(
        rating=request.rating,
        stability=float(ls.stability) if ls.stability is not None else 1.0,
        difficulty=float(ls.difficulty) if ls.difficulty is not None else 5.0,
        last_review_at=now,
        reps=int(ls.reps) if ls.reps is not None else 0,
        lapses=int(ls.lapses) if ls.lapses is not None else 0,
        prev_review_at=prev_review_at,
    )
    ls.stability = new_stability
    ls.difficulty = new_difficulty
    ls.next_review_at = next_review_at
    ls.last_review_at = now
    ls.reps = new_reps
    ls.lapses = new_lapses
    ls.elapse_days = round(elapse_days, 4)

    await db.flush()

    return SpacedRepetitionReviewResponse(
        kc_id=str(kc_id),
        next_review_at=next_review_at.isoformat() + "Z" if next_review_at else None,
        new_stability=new_stability,
        new_difficulty=new_difficulty,
    )


@analytics_router.get("/analytics/kc/{kc_id}/at-risk")
async def get_kc_at_risk_students(
    kc_id: str,
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    service: Annotated[AnalyticsService, Depends(get_analytics_service)],
    course_id: str = Query(..., description="Course UUID"),
) -> dict[str, object]:
    """Return students with low mastery for a given KC. Teacher/admin only."""
    return await service.kc_at_risk(kc_id, course_id)


@analytics_router.get("/motivation/fogg-trigger/{student_id}")
async def get_fogg_trigger(
    student_id: str,
    principal: CurrentPrincipal,
    service: Annotated[AnalyticsService, Depends(get_analytics_service)],
    course_id: str = Query(..., description="Course UUID"),
    current_task_id: str | None = Query(default=None, description="Current task UUID (optional)"),
) -> dict[str, object]:
    """Fogg B=MAP motivation trigger analysis. Students can only query themselves."""
    if principal.role == "student" and student_id != principal.student_id:
        raise ContractHTTPError(ErrorCode.FORBIDDEN, "学生只能查询自己的动机状态")
    return await service.fogg_trigger(student_id, course_id, current_task_id)


def _fsrs_retrievability(stability: float | None, last_review_at, now) -> float:
    """FSRS-4.5 retrievability: R = (1 + FACTOR * t/S)^DECAY where t = elapsed days since last review."""
    if stability is None or stability <= 0 or last_review_at is None:
        return 0.5
    DECAY = -0.5
    FACTOR = 19 / 81
    elapsed = max(0.0, (now - last_review_at).total_seconds() / 86400)
    r = (1 + FACTOR * elapsed / stability) ** DECAY
    return round(max(0.0, min(1.0, r)), 4)


# FSRS-4.5 default parameter vector from py-fsrs (w[0..16])
_FSRS_W = (
    0.4072, 1.1829, 3.1262, 15.4722,  # w[0..3]: S0 for Again/Hard/Good/Easy
    7.2102, 0.5316, 1.0651, 0.0589,   # w[4..7]: D0, mean_rev, diff_delta, ...
    1.5330, 0.1544, 1.0070,            # w[8..10]: recall stability factors
    1.9395, 0.1100, 0.2900, 2.2700,   # w[11..14]: lapse stability factors
    0.2000, 2.9898,                    # w[15..16]: hard_penalty, easy_bonus
)
_FSRS_DECAY = -0.5
_FSRS_FACTOR = 19 / 81
_FSRS_TARGET_R = 0.9


def _fsrs_schedule(
    rating: int,
    stability: float,
    difficulty: float,
    last_review_at,
    *,
    reps: int = 0,
    lapses: int = 0,
    prev_review_at=None,
) -> tuple:
    """FSRS-4.5 scheduling. Returns (new_stability, new_difficulty, next_review_at, new_reps, new_lapses, elapse_days)."""
    import math
    from datetime import timedelta

    w = _FSRS_W
    now = last_review_at

    if reps == 0:
        new_stability = w[rating - 1]
        new_difficulty = w[4] - (rating - 3) * w[6]
        new_difficulty = max(1.0, min(10.0, new_difficulty))
        new_reps = 1
        new_lapses = lapses
        elapse_days = 0.0
    else:
        if prev_review_at is not None:
            elapse_days = max(0.0, (now - prev_review_at).total_seconds() / 86400)
        else:
            elapse_days = 0.0
        r = _fsrs_retrievability(stability, prev_review_at, now)
        raw_d = difficulty - w[6] * (rating - 3)
        new_difficulty = w[5] * w[4] + (1 - w[5]) * raw_d
        new_difficulty = max(1.0, min(10.0, new_difficulty))

        if rating == 1:
            s_lapse = (
                w[11]
                * (new_difficulty ** (-w[12]))
                * ((stability + 1) ** w[13] - 1)
                * math.exp(w[14] * (1 - r))
            )
            new_stability = max(0.1, min(s_lapse, stability))
            new_lapses = lapses + 1
        else:
            hard_penalty = w[15] if rating == 2 else 1.0
            easy_bonus = w[16] if rating == 4 else 1.0
            s_recall = (
                stability
                * math.exp(w[8])
                * (11 - new_difficulty)
                * (stability ** (-w[9]))
                * (math.exp(w[10] * (1 - r)) - 1)
                * hard_penalty
                * easy_bonus
            )
            new_stability = max(0.1, s_recall)
            new_lapses = lapses

        new_reps = reps + 1

    interval_days = max(1, round(new_stability))
    next_review_at = now + timedelta(days=interval_days)
    return round(new_stability, 4), round(new_difficulty, 4), next_review_at, new_reps, new_lapses, elapse_days

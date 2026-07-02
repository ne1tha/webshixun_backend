from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query, status

from ..dependencies import get_db_session, get_settings
from ..security import CurrentPrincipal, require_roles
from ..services_ai import (
    KCMasteryDistributionService,
    LearnerCourseStateService,
    QuestionRecommendService,
    get_section_rag_scope,
)
from sqlalchemy.ext.asyncio import AsyncSession
from ..settings import AppSettings

ai_router = APIRouter(tags=["ai"])


def _recommend_svc(db: AsyncSession = Depends(get_db_session)) -> QuestionRecommendService:
    return QuestionRecommendService(db)


def _mastery_svc(db: AsyncSession = Depends(get_db_session)) -> KCMasteryDistributionService:
    return KCMasteryDistributionService(db)


def _lcs_svc(db: AsyncSession = Depends(get_db_session)) -> LearnerCourseStateService:
    return LearnerCourseStateService(db)


@ai_router.get("/question-banks/recommend")
async def recommend_questions(
    principal: CurrentPrincipal,
    kc_ids: str | None = Query(None, description="Comma-separated KC UUIDs"),
    difficulty_min: float = Query(0.0, ge=0, le=1),
    difficulty_max: float = Query(1.0, ge=0, le=1),
    exclude_ids: str | None = Query(None),
    limit: int = Query(5, ge=1, le=50),
    source_filter: str | None = Query(None, description="Comma-separated: manual,ai_generated"),
    student_ids: str | None = Query(None),
    svc: QuestionRecommendService = Depends(_recommend_svc),
) -> dict[str, Any]:
    return await svc.recommend(
        kc_ids=kc_ids.split(",") if kc_ids else None,
        difficulty_min=difficulty_min,
        difficulty_max=difficulty_max,
        exclude_ids=exclude_ids.split(",") if exclude_ids else None,
        limit=limit,
        source_filter=source_filter.split(",") if source_filter else None,
        student_ids=student_ids.split(",") if student_ids else None,
    )


@ai_router.get("/sections/{section_id}/kc-mastery-distribution")
async def get_kc_mastery_distribution(
    section_id: str,
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    svc: KCMasteryDistributionService = Depends(_mastery_svc),
) -> dict[str, Any]:
    return await svc.get_distribution(section_id)


@ai_router.get("/students/{student_id}/course-state")
async def get_student_course_state(
    student_id: str,
    course_id: str = Query(...),
    principal: CurrentPrincipal = None,
    svc: LearnerCourseStateService = Depends(_lcs_svc),
) -> dict[str, Any]:
    result = await svc.get(student_id, course_id)
    if result is None:
        return {"student_id": student_id, "course_id": course_id, "overall_score": None, "grade_letter": None}
    return result


@ai_router.get("/sections/{section_id}/rag-scope")
async def get_section_rag_scope_endpoint(
    section_id: str,
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    settings: AppSettings = Depends(get_settings),
) -> dict[str, Any]:
    return await get_section_rag_scope(settings, section_id)


@ai_router.post("/internal/suggest-question", status_code=status.HTTP_201_CREATED)
async def suggest_question_to_bank(
    body: dict[str, Any],
    principal: Annotated[CurrentPrincipal, Depends(require_roles("admin"))],
    db: AsyncSession = Depends(get_db_session),
) -> dict[str, Any]:
    from ..services_g import QuestionService
    svc = QuestionService(db)
    bank_id = body.get("bank_id")
    if not bank_id:
        from packages.contracts import ErrorCode
        from ..errors import ContractHTTPError
        raise ContractHTTPError(ErrorCode.BAD_REQUEST, "bank_id 不可为空")
    result = await svc.create(
        bank_id=bank_id,
        created_by_id=principal.student_id,
        question_type=body.get("question_type", "short_answer"),
        title=body.get("title", ""),
        content_json=body.get("content_json", {}),
        source="ai_generated",
        is_ai_generated=True,
        knowledge_concept_ids=body.get("knowledge_concept_ids", []),
    )
    return result

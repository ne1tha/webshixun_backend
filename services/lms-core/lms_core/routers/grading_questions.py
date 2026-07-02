from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query, status

from ..dependencies import get_db_session
from ..security import CurrentPrincipal, require_roles
from ..services_g import GradingSchemeService, QuestionService
from sqlalchemy.ext.asyncio import AsyncSession

grading_router = APIRouter(tags=["grading"])
questions_router = APIRouter(tags=["questions"])


def _scheme_svc(db: AsyncSession = Depends(get_db_session)) -> GradingSchemeService:
    return GradingSchemeService(db)


def _question_svc(db: AsyncSession = Depends(get_db_session)) -> QuestionService:
    return QuestionService(db)


# ── Grading Scheme ──────────────────────────────────────────────────────────────

@grading_router.post("/sections/{section_id}/grading-scheme", status_code=status.HTTP_201_CREATED)
async def create_grading_scheme(
    section_id: str,
    body: dict[str, Any],
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    svc: GradingSchemeService = Depends(_scheme_svc),
) -> dict[str, Any]:
    return await svc.create_scheme(
        section_id=section_id,
        name=body.get("name", "标准成绩方案"),
        notes=body.get("notes"),
    )


@grading_router.post("/grading-schemes/{scheme_id}/publish")
async def publish_grading_scheme(
    scheme_id: str,
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    svc: GradingSchemeService = Depends(_scheme_svc),
) -> dict[str, Any]:
    return await svc.publish_scheme(scheme_id=scheme_id, teacher_id=principal.student_id)


@grading_router.post("/grading-schemes/{scheme_id}/components", status_code=status.HTTP_201_CREATED)
async def add_grade_component(
    scheme_id: str,
    body: dict[str, Any],
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    svc: GradingSchemeService = Depends(_scheme_svc),
) -> dict[str, Any]:
    return await svc.add_component(
        scheme_id=scheme_id,
        name=body["name"],
        weight=float(body["weight"]),
        source_type=body.get("source_type", "manual"),
        parent_id=body.get("parent_id"),
        max_score=float(body.get("max_score", 100.0)),
        display_order=int(body.get("display_order", 0)),
    )


@grading_router.put("/grade-components/{component_id}/records/{enrollment_id}")
async def upsert_grade_component_record(
    component_id: str,
    enrollment_id: str,
    body: dict[str, Any],
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    svc: GradingSchemeService = Depends(_scheme_svc),
) -> dict[str, Any]:
    return await svc.upsert_component_record(
        component_id=component_id,
        enrollment_id=enrollment_id,
        score=float(body["score"]) if "score" in body else None,
        grader_id=principal.student_id,
    )


@grading_router.post("/enrollments/{enrollment_id}/calculate-final-score")
async def trigger_calculate_final_score(
    enrollment_id: str,
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    svc: GradingSchemeService = Depends(_scheme_svc),
) -> dict[str, Any]:
    return await svc.calculate_final_score(enrollment_id=enrollment_id)


# ── Questions ───────────────────────────────────────────────────────────────────

@questions_router.post("/question-banks/{bank_id}/questions", status_code=status.HTTP_201_CREATED)
async def create_question(
    bank_id: str,
    body: dict[str, Any],
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    svc: QuestionService = Depends(_question_svc),
) -> dict[str, Any]:
    return await svc.create(
        bank_id=bank_id,
        created_by_id=principal.student_id,
        question_type=body["question_type"],
        title=body["title"],
        content_json=body.get("content_json", {}),
        bloom_level=body.get("bloom_level", "remember"),
        max_score=float(body.get("max_score", 10.0)),
        knowledge_concept_ids=body.get("knowledge_concept_ids", []),
        is_ai_generated=bool(body.get("is_ai_generated", False)),
    )


@questions_router.patch("/questions/{question_id}")
async def update_question(
    question_id: str,
    body: dict[str, Any],
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    svc: QuestionService = Depends(_question_svc),
) -> dict[str, Any]:
    return await svc.update(question_id, principal.student_id, body)


@questions_router.post("/questions/{question_id}/submit-review")
async def submit_question_for_review(
    question_id: str,
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    svc: QuestionService = Depends(_question_svc),
) -> dict[str, Any]:
    return await svc.submit_for_review(question_id, principal.student_id)


@questions_router.post("/questions/{question_id}/approve")
async def approve_question(
    question_id: str,
    body: dict[str, Any],
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    svc: QuestionService = Depends(_question_svc),
) -> dict[str, Any]:
    return await svc.approve(question_id, principal.student_id, version=int(body.get("version", 0)))


@questions_router.post("/questions/{question_id}/reject")
async def reject_question(
    question_id: str,
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    svc: QuestionService = Depends(_question_svc),
) -> dict[str, Any]:
    return await svc.reject(question_id, principal.student_id)


@questions_router.post("/questions/{question_id}/deprecate")
async def deprecate_question(
    question_id: str,
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    svc: QuestionService = Depends(_question_svc),
) -> dict[str, Any]:
    return await svc.deprecate(question_id, principal.student_id)

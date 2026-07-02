from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query, status

from ..dependencies import get_db_session
from ..security import CurrentPrincipal, require_roles
from ..services_g import QuestionBankService, QuestionService
from sqlalchemy.ext.asyncio import AsyncSession

question_banks_router = APIRouter(tags=["question_banks"])


def _qb_service(db: AsyncSession = Depends(get_db_session)) -> QuestionBankService:
    return QuestionBankService(db)


def _question_service(db: AsyncSession = Depends(get_db_session)) -> QuestionService:
    return QuestionService(db)


@question_banks_router.get("/question-banks")
async def list_question_banks(
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    svc: QuestionBankService = Depends(_qb_service),
) -> dict[str, Any]:
    return await svc.list(owner_id=principal.student_id, page=page, page_size=page_size)


@question_banks_router.post("/question-banks", status_code=status.HTTP_201_CREATED)
async def create_question_bank(
    body: dict[str, Any],
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    svc: QuestionBankService = Depends(_qb_service),
) -> dict[str, Any]:
    return await svc.create(
        course_id=body["course_id"],
        owner_id=principal.student_id,
        name=body["name"],
        description=body.get("description"),
        visibility=body.get("visibility", "private"),
        owner_section_id=body.get("owner_section_id"),
    )


@question_banks_router.get("/question-banks/{bank_id}")
async def get_question_bank(
    bank_id: str,
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    svc: QuestionBankService = Depends(_qb_service),
) -> dict[str, Any]:
    from ..services_g import _qb_to_dict
    bank = await svc.get(bank_id)
    return _qb_to_dict(bank)


@question_banks_router.delete("/question-banks/{bank_id}")
async def delete_question_bank(
    bank_id: str,
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    svc: QuestionBankService = Depends(_qb_service),
) -> dict[str, Any]:
    return await svc.delete(bank_id)


@question_banks_router.get("/question-banks/{bank_id}/questions")
async def list_questions_in_bank(
    bank_id: str,
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    question_type: str | None = Query(None),
    status: str | None = Query(None),
    svc: QuestionService = Depends(_question_service),
) -> dict[str, Any]:
    return await svc.list_by_bank(
        bank_id=bank_id,
        page=page,
        page_size=page_size,
        question_type=question_type,
        status=status,
    )


@question_banks_router.post("/question-banks/{bank_id}/questions", status_code=status.HTTP_201_CREATED)
async def create_question(
    bank_id: str,
    body: dict[str, Any],
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    svc: QuestionService = Depends(_question_service),
) -> dict[str, Any]:
    return await svc.create(
        bank_id=bank_id,
        created_by_id=principal.student_id,
        question_type=body["question_type"],
        title=body["content"],
        content_json=body.get("content_json", {}),
        difficulty_score=body.get("difficulty_score"),
        knowledge_concept_ids=body.get("knowledge_concept_ids", []),
        source=body.get("source", "manual"),
        explanation_md=body.get("explanation_md"),
        bloom_level=body.get("bloom_level", "remember"),
        max_score=body.get("max_score", 10.0),
    )


@question_banks_router.get("/questions/{question_id}")
async def get_question(
    question_id: str,
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    svc: QuestionService = Depends(_question_service),
) -> dict[str, Any]:
    return await svc.get(question_id)


@question_banks_router.patch("/questions/{question_id}")
async def update_question(
    question_id: str,
    body: dict[str, Any],
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    svc: QuestionService = Depends(_question_service),
) -> dict[str, Any]:
    return await svc.update(
        question_id=question_id,
        actor_id=principal.student_id,
        updates=body,
    )


@question_banks_router.delete("/questions/{question_id}")
async def delete_question(
    question_id: str,
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    svc: QuestionService = Depends(_question_service),
) -> dict[str, Any]:
    return await svc.delete(question_id, principal.student_id)

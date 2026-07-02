from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query, status

from ..dependencies import get_db_session
from ..security import CurrentPrincipal, require_roles
from ..services_g import (
    AttendanceService,
    EnrollmentService,
    SectionService,
)
from sqlalchemy.ext.asyncio import AsyncSession

sections_router = APIRouter(tags=["sections"])


def _section_svc(db: AsyncSession = Depends(get_db_session)) -> SectionService:
    return SectionService(db)


def _enrollment_svc(db: AsyncSession = Depends(get_db_session)) -> EnrollmentService:
    return EnrollmentService(db)


def _attendance_svc(db: AsyncSession = Depends(get_db_session)) -> AttendanceService:
    return AttendanceService(db)


# ── Sections ────────────────────────────────────────────────────────────────────

@sections_router.post("/courses/{course_id}/sections", status_code=status.HTTP_201_CREATED)
async def create_section(
    course_id: str,
    body: dict[str, Any],
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    svc: SectionService = Depends(_section_svc),
) -> dict[str, Any]:
    return await svc.create(
        course_id=course_id,
        semester_id=body["semester_id"],
        teacher_id=body.get("teacher_id", principal.student_id),
        section_code=body["section_code"],
        max_capacity=int(body.get("max_capacity", 60)),
        location=body.get("location"),
        schedule_json=body.get("schedule_json", []),
    )


@sections_router.get("/courses/{course_id}/sections")
async def list_sections(
    course_id: str,
    principal: CurrentPrincipal,
    semester_id: str | None = Query(None),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    svc: SectionService = Depends(_section_svc),
) -> dict[str, Any]:
    return await svc.list_by_course(course_id, semester_id=semester_id, page=page, page_size=page_size)


@sections_router.get("/sections/{section_id}")
async def get_section(
    section_id: str,
    principal: CurrentPrincipal,
    svc: SectionService = Depends(_section_svc),
) -> dict[str, Any]:
    return _section_dict(await svc.get(section_id))


@sections_router.patch("/sections/{section_id}")
async def patch_section(
    section_id: str,
    body: dict[str, Any],
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    svc: SectionService = Depends(_section_svc),
) -> dict[str, Any]:
    return await svc.patch(section_id, principal.student_id, principal.role, body)


def _section_dict(s: Any) -> dict[str, Any]:
    from ..services_g import _section_to_dict
    return _section_to_dict(s)


# ── Enrollments ──────────────────────────────────────────────────────────────────

@sections_router.post("/sections/{section_id}/enrollments", status_code=status.HTTP_201_CREATED)
async def enroll(
    section_id: str,
    principal: CurrentPrincipal,
    svc: EnrollmentService = Depends(_enrollment_svc),
) -> dict[str, Any]:
    return await svc.enroll(student_id=principal.student_id, section_id=section_id)


@sections_router.get("/sections/{section_id}/enrollments")
async def list_enrollments(
    section_id: str,
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    status_filter: str | None = Query(None, alias="status"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    svc: EnrollmentService = Depends(_enrollment_svc),
) -> dict[str, Any]:
    return await svc.list_by_section(section_id, status=status_filter, page=page, page_size=page_size)


@sections_router.patch("/sections/{section_id}/enrollments/{enrollment_id}/approve")
async def approve_enrollment(
    section_id: str,
    enrollment_id: str,
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    svc: EnrollmentService = Depends(_enrollment_svc),
) -> dict[str, Any]:
    return await svc.approve(section_id=section_id, enrollment_id=enrollment_id, teacher_id=principal.student_id)


@sections_router.patch("/sections/{section_id}/enrollments/{enrollment_id}/drop")
async def drop_enrollment(
    section_id: str,
    enrollment_id: str,
    principal: CurrentPrincipal,
    svc: EnrollmentService = Depends(_enrollment_svc),
) -> dict[str, Any]:
    return await svc.drop(section_id=section_id, enrollment_id=enrollment_id,
                          student_id=principal.student_id, role=principal.role)


@sections_router.patch("/sections/{section_id}/enrollments/{enrollment_id}/ban")
async def ban_enrollment(
    section_id: str,
    enrollment_id: str,
    body: dict[str, Any],
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    svc: EnrollmentService = Depends(_enrollment_svc),
) -> dict[str, Any]:
    return await svc.ban(section_id=section_id, enrollment_id=enrollment_id,
                         actor_id=principal.student_id, reason=body.get("reason", ""))


@sections_router.patch("/sections/{section_id}/enrollments/{enrollment_id}/exam-ban")
async def lift_exam_ban(
    section_id: str,
    enrollment_id: str,
    body: dict[str, Any],
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    svc: EnrollmentService = Depends(_enrollment_svc),
) -> dict[str, Any]:
    is_override = bool(body.get("is_override", False)) and principal.role == "admin"
    return await svc.lift_exam_ban(enrollment_id=enrollment_id, actor_id=principal.student_id,
                                   reason=body.get("reason", ""), is_override=is_override)


# ── Attendance ──────────────────────────────────────────────────────────────────

@sections_router.post("/sections/{section_id}/attendance-sessions", status_code=status.HTTP_201_CREATED)
async def create_attendance_session(
    section_id: str,
    body: dict[str, Any],
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    svc: AttendanceService = Depends(_attendance_svc),
) -> dict[str, Any]:
    from datetime import date
    return await svc.create_session(
        section_id=section_id,
        teacher_id=principal.student_id,
        session_date=date.fromisoformat(body["session_date"]),
        check_in_method=body.get("check_in_method", "manual"),
        topic=body.get("topic"),
        late_threshold_minutes=int(body.get("late_threshold_minutes", 10)),
    )


@sections_router.post("/attendance-sessions/{session_id}/checkin", status_code=status.HTTP_201_CREATED)
async def student_checkin(
    session_id: str,
    principal: CurrentPrincipal,
    svc: AttendanceService = Depends(_attendance_svc),
) -> dict[str, Any]:
    return await svc.check_in(session_id=session_id, student_id=principal.student_id)


@sections_router.post("/attendance-sessions/{session_id}/close")
async def close_attendance_session(
    session_id: str,
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    svc: AttendanceService = Depends(_attendance_svc),
) -> dict[str, Any]:
    return await svc.close_session(session_id=session_id, actor_id=principal.student_id)


@sections_router.patch("/attendance-records/{record_id}")
async def patch_attendance_record(
    record_id: str,
    body: dict[str, Any],
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    svc: AttendanceService = Depends(_attendance_svc),
) -> dict[str, Any]:
    return await svc.update_record(
        record_id=record_id, teacher_id=principal.student_id,
        new_status=body["status"], reason=body.get("reason", ""),
    )


@sections_router.post("/sections/{section_id}/attendance-amendments", status_code=status.HTTP_201_CREATED)
async def submit_amendment(
    section_id: str,
    body: dict[str, Any],
    principal: CurrentPrincipal,
    svc: AttendanceService = Depends(_attendance_svc),
) -> dict[str, Any]:
    return await svc.submit_amendment(
        record_id=body["record_id"],
        student_id=principal.student_id,
        reason=body["reason"],
    )


@sections_router.patch("/attendance-amendments/{amendment_id}/review")
async def review_amendment(
    amendment_id: str,
    body: dict[str, Any],
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    svc: AttendanceService = Depends(_attendance_svc),
) -> dict[str, Any]:
    return await svc.review_amendment(
        amendment_id=amendment_id, teacher_id=principal.student_id,
        action=body["action"], note=body.get("note"),
    )


# ── Grading Scheme ──────────────────────────────────────────────────────────────

def _grading_svc(db: AsyncSession = Depends(get_db_session)):
    from ..services_g import GradingSchemeService
    return GradingSchemeService(db)


def _question_svc(db: AsyncSession = Depends(get_db_session)):
    from ..services_g import QuestionService
    return QuestionService(db)


@sections_router.post("/sections/{section_id}/grading-scheme", status_code=status.HTTP_201_CREATED)
async def create_grading_scheme(
    section_id: str,
    body: dict[str, Any],
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    svc=Depends(_grading_svc),
) -> dict[str, Any]:
    return await svc.create_scheme(
        section_id=section_id,
        name=body.get("name", "标准成绩方案"),
        notes=body.get("notes"),
    )


@sections_router.post("/grading-schemes/{scheme_id}/components", status_code=status.HTTP_201_CREATED)
async def add_grade_component(
    scheme_id: str,
    body: dict[str, Any],
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    svc=Depends(_grading_svc),
) -> dict[str, Any]:
    return await svc.add_component(
        scheme_id=scheme_id,
        name=body["name"],
        weight=float(body["weight"]),
        source_type=body.get("source_type", "manual"),
        parent_id=body.get("parent_id"),
        max_score=float(body.get("max_score", 100.0)),
    )


@sections_router.post("/grading-schemes/{scheme_id}/publish")
async def publish_grading_scheme(
    scheme_id: str,
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    svc=Depends(_grading_svc),
) -> dict[str, Any]:
    return await svc.publish_scheme(scheme_id=scheme_id, teacher_id=principal.student_id)


@sections_router.post("/enrollments/{enrollment_id}/grade-records/{component_id}")
async def upsert_grade_component_record(
    enrollment_id: str,
    component_id: str,
    body: dict[str, Any],
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    svc=Depends(_grading_svc),
) -> dict[str, Any]:
    return await svc.upsert_component_record(
        component_id=component_id,
        enrollment_id=enrollment_id,
        score=float(body["score"]) if "score" in body else None,
        grader_id=principal.student_id,
    )


@sections_router.post("/enrollments/{enrollment_id}/calculate-final-score")
async def calculate_final_score(
    enrollment_id: str,
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    svc=Depends(_grading_svc),
) -> dict[str, Any]:
    return await svc.calculate_final_score(enrollment_id)


# ── Question Lifecycle ──────────────────────────────────────────────────────────

@sections_router.post("/question-banks/{bank_id}/questions", status_code=status.HTTP_201_CREATED)
async def create_question(
    bank_id: str,
    body: dict[str, Any],
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    svc=Depends(_question_svc),
) -> dict[str, Any]:
    return await svc.create(
        bank_id=bank_id,
        created_by_id=principal.student_id,
        question_type=body["question_type"],
        title=body["title"],
        content_json=body.get("content_json", {}),
        bloom_level=body.get("bloom_level", "remember"),
        max_score=float(body.get("max_score", 10.0)),
    )


@sections_router.post("/questions/{question_id}/submit-review")
async def submit_question_for_review(
    question_id: str,
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    svc=Depends(_question_svc),
) -> dict[str, Any]:
    return await svc.submit_for_review(question_id, principal.student_id)


@sections_router.post("/questions/{question_id}/approve")
async def approve_question(
    question_id: str,
    body: dict[str, Any],
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    svc=Depends(_question_svc),
) -> dict[str, Any]:
    return await svc.approve(question_id, principal.student_id, version=int(body.get("version", 1)))


@sections_router.patch("/questions/{question_id}")
async def update_question(
    question_id: str,
    body: dict[str, Any],
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    svc=Depends(_question_svc),
) -> dict[str, Any]:
    return await svc.update(question_id, principal.student_id, body)


@sections_router.put("/grade-components/{component_id}/records/{enrollment_id}", status_code=status.HTTP_200_OK)
async def put_grade_component_record(
    component_id: str,
    enrollment_id: str,
    body: dict[str, Any],
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    svc=Depends(_grading_svc),
) -> dict[str, Any]:
    return await svc.upsert_component_record(
        component_id=component_id,
        enrollment_id=enrollment_id,
        score=float(body["score"]) if "score" in body else None,
        grader_id=principal.student_id,
    )

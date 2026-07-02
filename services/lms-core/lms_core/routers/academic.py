from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query, status

from ..dependencies import get_db_session
from ..security import CurrentPrincipal, require_roles
from ..services_g import AcademicYearService, AdministrativeClassService, SemesterService
from sqlalchemy.ext.asyncio import AsyncSession

academic_router = APIRouter(tags=["academic"])


def _ay_service(db: AsyncSession = Depends(get_db_session)) -> AcademicYearService:
    return AcademicYearService(db)


def _sem_service(db: AsyncSession = Depends(get_db_session)) -> SemesterService:
    return SemesterService(db)


def _ac_service(db: AsyncSession = Depends(get_db_session)) -> AdministrativeClassService:
    return AdministrativeClassService(db)


@academic_router.get("/academic-years")
async def list_academic_years(
    principal: CurrentPrincipal,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    svc: AcademicYearService = Depends(_ay_service),
) -> dict[str, Any]:
    return await svc.list(page=page, page_size=page_size)


@academic_router.post("/academic-years", status_code=status.HTTP_201_CREATED)
async def create_academic_year(
    body: dict[str, Any],
    principal: Annotated[CurrentPrincipal, Depends(require_roles("admin"))],
    svc: AcademicYearService = Depends(_ay_service),
) -> dict[str, Any]:
    from datetime import date
    return await svc.create(
        name=body["name"],
        start_date=date.fromisoformat(body["start_date"]),
        end_date=date.fromisoformat(body["end_date"]),
        is_current=bool(body.get("is_current", False)),
    )


@academic_router.get("/academic-years/{ay_id}/semesters")
async def list_semesters(
    ay_id: str,
    principal: CurrentPrincipal,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    svc: SemesterService = Depends(_sem_service),
) -> dict[str, Any]:
    return await svc.list_by_year(ay_id, page=page, page_size=page_size)


@academic_router.post("/semesters", status_code=status.HTTP_201_CREATED)
async def create_semester(
    body: dict[str, Any],
    principal: Annotated[CurrentPrincipal, Depends(require_roles("admin"))],
    svc: SemesterService = Depends(_sem_service),
) -> dict[str, Any]:
    from datetime import date
    return await svc.create(
        academic_year_id=body["academic_year_id"],
        name=body["name"],
        term_order=int(body["term_order"]),
        start_date=date.fromisoformat(body["start_date"]),
        end_date=date.fromisoformat(body["end_date"]),
        enrollment_start=date.fromisoformat(body["enrollment_start"]),
        enrollment_end=date.fromisoformat(body["enrollment_end"]),
        is_current=bool(body.get("is_current", False)),
    )


@academic_router.patch("/semesters/{sem_id}")
async def patch_semester(
    sem_id: str,
    body: dict[str, Any],
    principal: Annotated[CurrentPrincipal, Depends(require_roles("admin"))],
    svc: SemesterService = Depends(_sem_service),
) -> dict[str, Any]:
    from datetime import date
    updates: dict[str, Any] = {}
    for field in ("name", "is_current"):
        if field in body:
            updates[field] = body[field]
    for field in ("start_date", "end_date", "enrollment_start", "enrollment_end"):
        if field in body:
            updates[field] = date.fromisoformat(body[field])
    return await svc.patch(sem_id, updates)


@academic_router.get("/semesters")
async def list_all_semesters(
    principal: CurrentPrincipal,
    is_current: bool | None = Query(None),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    svc: SemesterService = Depends(_sem_service),
) -> dict[str, Any]:
    return await svc.list_all(is_current=is_current, page=page, page_size=page_size)


@academic_router.get("/semesters/current")
async def get_current_semester(
    svc: SemesterService = Depends(_sem_service),
) -> dict[str, Any]:
    return await svc.get_current()


@academic_router.patch("/academic-years/{ay_id}")
async def patch_academic_year(
    ay_id: str,
    body: dict[str, Any],
    principal: Annotated[CurrentPrincipal, Depends(require_roles("admin"))],
    svc: AcademicYearService = Depends(_ay_service),
) -> dict[str, Any]:
    from datetime import date
    updates: dict[str, Any] = {}
    if "start_date" in body:
        updates["start_date"] = date.fromisoformat(body["start_date"])
    if "end_date" in body:
        updates["end_date"] = date.fromisoformat(body["end_date"])
    if "is_current" in body:
        updates["is_current"] = bool(body["is_current"])
    return await svc.patch(ay_id, updates)


@academic_router.delete("/academic-years/{ay_id}")
async def delete_academic_year(
    ay_id: str,
    principal: Annotated[CurrentPrincipal, Depends(require_roles("admin"))],
    svc: AcademicYearService = Depends(_ay_service),
) -> dict[str, Any]:
    return await svc.delete(ay_id)


@academic_router.delete("/semesters/{sem_id}")
async def delete_semester(
    sem_id: str,
    principal: Annotated[CurrentPrincipal, Depends(require_roles("admin"))],
    svc: SemesterService = Depends(_sem_service),
) -> dict[str, Any]:
    return await svc.delete(sem_id)


# ── Administrative Classes ───────────────────────────────────────────────────────

@academic_router.get("/administrative-classes")
async def list_admin_classes(
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    department: str | None = Query(None),
    grade_year: int | None = Query(None),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    svc: AdministrativeClassService = Depends(_ac_service),
) -> dict[str, Any]:
    return await svc.list(department=department, grade_year=grade_year, page=page, page_size=page_size)


@academic_router.post("/administrative-classes", status_code=status.HTTP_201_CREATED)
async def create_admin_class(
    body: dict[str, Any],
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    svc: AdministrativeClassService = Depends(_ac_service),
) -> dict[str, Any]:
    return await svc.create(
        name=body["name"],
        short_code=body["short_code"],
        department=body["department"],
        grade_year=int(body["grade_year"]),
        advisor_id=body.get("advisor_id"),
    )


@academic_router.get("/administrative-classes/{ac_id}/students")
async def list_admin_class_students(
    ac_id: str,
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    svc: AdministrativeClassService = Depends(_ac_service),
) -> dict[str, Any]:
    return await svc.list_students(ac_id, page=page, page_size=page_size)


@academic_router.post("/administrative-classes/{ac_id}/students/bulk-assign", status_code=status.HTTP_200_OK)
async def bulk_assign_students(
    ac_id: str,
    body: dict[str, Any],
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    svc: AdministrativeClassService = Depends(_ac_service),
) -> dict[str, Any]:
    student_ids: list[str] = body.get("student_ids", [])
    return await svc.assign_students(ac_id, student_ids=student_ids)

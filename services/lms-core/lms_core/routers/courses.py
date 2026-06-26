from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, File, UploadFile, status

from ..dependencies import get_course_service, get_db_session
from ..schemas import (
    BatchImportRow,
    CourseCreateRequest,
    CourseStudentsResponse,
    CourseUpdateRequest,
    StudentSummary,
    StudentUpdateRequest,
    StudentUpdateResponse,
)
from ..security import CurrentPrincipal, require_roles
from ..services import CourseService

course_router = APIRouter(tags=["courses"])
batch_import_router = APIRouter(tags=["courses"])


@course_router.post("/courses", status_code=status.HTTP_201_CREATED)
async def create_course(
    request: CourseCreateRequest,
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    service: Annotated[CourseService, Depends(get_course_service)],
) -> dict[str, str]:
    result = await service.create(teacher_id=principal.student_id, name=request.name)
    return result.model_dump()


@course_router.get("/courses")
async def list_courses(
    principal: CurrentPrincipal,
    service: Annotated[CourseService, Depends(get_course_service)],
) -> list[dict[str, str]]:
    courses = await service.list(principal_id=principal.student_id, role=principal.role)
    return [course.model_dump() for course in courses]


@course_router.get("/courses/{course_id}")
async def get_course(
    course_id: str,
    principal: CurrentPrincipal,
    service: Annotated[CourseService, Depends(get_course_service)],
) -> dict[str, str]:
    result = await service.get(course_id)
    return result.model_dump()


@course_router.patch("/courses/{course_id}")
async def update_course(
    course_id: str,
    request: CourseUpdateRequest,
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    service: Annotated[CourseService, Depends(get_course_service)],
) -> dict[str, str]:
    result = await service.update(
        course_id, principal_id=principal.student_id, name=request.name, status=request.status
    )
    return result.model_dump()


@course_router.post("/courses/{course_id}/publish")
async def publish_course(
    course_id: str,
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    service: Annotated[CourseService, Depends(get_course_service)],
) -> dict[str, str]:
    result = await service.publish(course_id, principal_id=principal.student_id)
    return result.model_dump()


@course_router.get("/courses/{course_id}/students", response_model=CourseStudentsResponse)
async def list_course_students(
    course_id: str,
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    service: Annotated[CourseService, Depends(get_course_service)],
) -> CourseStudentsResponse:
    students = await service.list_course_students(
        course_id, principal_id=principal.student_id, role=principal.role
    )
    return CourseStudentsResponse(students=students)


@course_router.patch("/students/{student_id}", response_model=StudentUpdateResponse)
async def update_student(
    student_id: str,
    request: StudentUpdateRequest,
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin", "student"))],
    service: Annotated[CourseService, Depends(get_course_service)],
) -> StudentUpdateResponse:
    return await service.update_student(
        student_id, request, principal_id=principal.student_id, role=principal.role
    )


@batch_import_router.post("/students/batch-import")
async def batch_import_students(
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    service: Annotated[CourseService, Depends(get_course_service)],
    rows: list[BatchImportRow] | None = None,
    file: UploadFile | None = File(default=None),
) -> dict[str, int]:
    _MAX_FILE_BYTES = 10 * 1024 * 1024  # 10 MB
    if rows is not None:
        return await service.batch_import_students([row.model_dump() for row in rows])
    if file is None:
        return {"imported_count": 0, "failed_rows": 0}
    raw = await file.read()
    if len(raw) > _MAX_FILE_BYTES:
        from ..errors import ContractHTTPError
        from packages.contracts import ErrorCode
        raise ContractHTTPError(ErrorCode.BAD_REQUEST, "文件超过 10 MB 限制")
    content = raw.decode("utf-8")
    parsed_rows: list[dict[str, str]] = []
    for line in content.splitlines():
        line = line.strip()
        if not line or line.lower().startswith("email"):
            continue
        parts = [p.strip() for p in line.split(",")]
        if len(parts) < 2:
            continue
        email = parts[0]
        password = parts[1]
        role = parts[2] if len(parts) > 2 else "student"
        parsed_rows.append({"email": email, "password": password, "role": role})
    return await service.batch_import_students(parsed_rows)

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Query, status

from ..dependencies import get_task_service, get_video_heatmap_service, get_video_service
from ..schemas import SubmissionCreateRequest, TaskCreateRequest, VideoEventRequest
from ..security import CurrentPrincipal, require_roles
from ..services import TaskService, VideoHeatmapService, VideoService

task_router = APIRouter(tags=["tasks"])
video_router = APIRouter(tags=["video"])


@task_router.post("/tasks", status_code=status.HTTP_201_CREATED)
async def create_task(
    request: TaskCreateRequest,
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    service: Annotated[TaskService, Depends(get_task_service)],
) -> dict[str, object]:
    result = await service.create(request.model_dump())
    return result.model_dump()


@task_router.get("/tasks")
async def list_tasks(
    principal: CurrentPrincipal,
    service: Annotated[TaskService, Depends(get_task_service)],
    course_id: str | None = Query(default=None),
) -> list[dict[str, object]]:
    tasks = await service.list(course_id)
    return [task.model_dump() for task in tasks]


@task_router.get("/tasks/{task_id}")
async def get_task(
    task_id: str,
    principal: CurrentPrincipal,
    service: Annotated[TaskService, Depends(get_task_service)],
) -> dict[str, object]:
    result = await service.get(task_id)
    return result.model_dump()


@task_router.post("/tasks/{task_id}/submit", status_code=status.HTTP_202_ACCEPTED)
async def submit_task(
    task_id: str,
    request: SubmissionCreateRequest,
    principal: Annotated[CurrentPrincipal, Depends(require_roles("student"))],
    service: Annotated[TaskService, Depends(get_task_service)],
) -> dict[str, str]:
    return await service.submit(
        task_id=task_id,
        student_id=principal.student_id,
        task_type=request.task_type,
        content_url=request.content_url,
    )


@task_router.get("/tasks/{task_id}/submissions")
async def list_task_submissions(
    task_id: str,
    principal: CurrentPrincipal,
    service: Annotated[TaskService, Depends(get_task_service)],
    student_id: str | None = Query(default=None),
) -> dict[str, list[dict[str, object]]]:
    if principal.role == "student":
        effective_student = principal.student_id
    else:
        effective_student = student_id
    return await service.list_submissions(task_id, effective_student)


@video_router.post("/video-events", status_code=status.HTTP_201_CREATED)
@video_router.post("/video/event", status_code=status.HTTP_201_CREATED)
async def record_video_event(
    request: VideoEventRequest,
    principal: Annotated[CurrentPrincipal, Depends(require_roles("student"))],
    service: Annotated[VideoService, Depends(get_video_service)],
) -> dict[str, str]:
    return await service.record_event(
        student_id=principal.student_id,
        video_id=request.video_id,
        verb=request.verb,
        time_from=request.time_from,
        time_to=request.time_to,
        timestamp=request.timestamp,
    )


@video_router.get("/videos/{resource_id}/heatmap")
async def get_video_heatmap(
    resource_id: str,
    principal: Annotated[CurrentPrincipal, Depends(require_roles("student", "teacher", "admin"))],
    service: Annotated[VideoHeatmapService, Depends(get_video_heatmap_service)],
) -> dict[str, object]:
    """Return hotspot buckets for a video resource.

    Buckets paused/seeked events into 10-second intervals.  Buckets exceeding
    1.5x the per-resource average are flagged as hotspots (max 5 returned).
    Results are cached in Kvrocks for 1 hour.
    """
    return await service.get_heatmap(
        resource_id=resource_id,
        principal_role=principal.role,
        principal_student_id=principal.student_id,
    )

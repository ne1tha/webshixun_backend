from __future__ import annotations

from collections.abc import AsyncIterator

from fastapi import Request
from sqlalchemy.ext.asyncio import AsyncSession

from .notifications import NotificationService
from .services import (
    AnalyticsService,
    AuthService,
    CourseService,
    LearnerStateService,
    TaskService,
    VideoHeatmapService,
    VideoService,
)
from .settings import AppSettings


async def get_db_session(request: Request) -> AsyncIterator[AsyncSession]:
    factory = request.app.state.database_session_factory
    if factory is None:
        raise RuntimeError("No database configured")
    async with factory() as session:
        async with session.begin():
            yield session


def get_settings(request: Request) -> AppSettings:
    return request.app.state.settings


def get_notifications(request: Request) -> NotificationService:
    return request.app.state.notifications


async def get_auth_service(request: Request) -> AsyncIterator[AuthService]:
    async for session in get_db_session(request):
        yield AuthService(session, get_settings(request))


async def get_course_service(request: Request) -> AsyncIterator[CourseService]:
    async for session in get_db_session(request):
        yield CourseService(session)


async def get_task_service(request: Request) -> AsyncIterator[TaskService]:
    async for session in get_db_session(request):
        yield TaskService(session, get_notifications(request))


async def get_learner_state_service(request: Request) -> AsyncIterator[LearnerStateService]:
    async for session in get_db_session(request):
        yield LearnerStateService(session)


async def get_video_service(request: Request) -> AsyncIterator[VideoService]:
    async for session in get_db_session(request):
        yield VideoService(session)


async def get_video_heatmap_service(request: Request) -> AsyncIterator[VideoHeatmapService]:
    async for session in get_db_session(request):
        yield VideoHeatmapService(session, get_settings(request))


async def get_analytics_service(request: Request) -> AsyncIterator[AnalyticsService]:
    async for session in get_db_session(request):
        yield AnalyticsService(session)

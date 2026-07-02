from __future__ import annotations

import os
from contextlib import asynccontextmanager
from typing import Any

import structlog
from fastapi import FastAPI
from opentelemetry.instrumentation.fastapi import FastAPIInstrumentor
from prometheus_client import Counter
from prometheus_fastapi_instrumentator import Instrumentator
from sqlalchemy import text

from packages.config.observability_config import ObservabilityConfig
from packages.shared.observability import setup_logging, setup_tracing

from .celery_app import build_celery
from .database import create_engine, create_session_factory
from .errors import install_error_handlers
from .notifications import NotificationService
from .routers import (
    admin_mgmt_router,
    analytics_router,
    auth_router,
    batch_import_router,
    course_router,
    debug_router,
    exam_router,
    grade_router,
    health_router,
    internal_router,
    profile_router,
    review_router,
    task_router,
    video_router,
)
from .routers.academic import academic_router
from .routers.question_banks import question_banks_router
from .routers.resources import resources_router
from .routers.sections import sections_router
from .settings import AppSettings

log = structlog.get_logger()

GRADING_JOBS_TOTAL = Counter(
    "grading_jobs_total",
    "Total grading Celery jobs dispatched",
    ["grading_engine"],
)


def load_observability_config() -> ObservabilityConfig:
    service_name = os.environ.get("SERVICE_NAME", "lms-core")
    return ObservabilityConfig(SERVICE_NAME=service_name)


def create_app(
    config: ObservabilityConfig | None = None,
    *,
    settings_override: dict[str, Any] | None = None,
) -> FastAPI:
    obs = config or load_observability_config()
    settings = AppSettings.from_override(settings_override)

    setup_logging(obs)
    setup_tracing(obs)

    engine = create_engine(settings.DATABASE_URL)

    @asynccontextmanager
    async def lifespan(app: FastAPI):  # noqa: ANN001
        if engine is not None:
            try:
                async with engine.begin() as conn:
                    await conn.execute(text("SELECT 1"))
                log.info("db_connection_ok")
            except Exception:
                log.warning("db_connection_unavailable_at_startup")
        yield

    app = FastAPI(title=obs.SERVICE_NAME, lifespan=lifespan)
    app.state.observability = obs
    app.state.settings = settings
    app.state.database_engine = engine
    app.state.database_session_factory = create_session_factory(engine)
    app.state.celery = build_celery(settings)
    app.state.notifications = NotificationService(backend=settings.NOTIFICATION_BACKEND)

    install_error_handlers(app)

    app.include_router(health_router)

    for prefix in ("/auth", "/api/v1/auth"):
        app.include_router(auth_router, prefix=prefix)

    app.include_router(course_router, prefix="/api/v1")
    app.include_router(batch_import_router, prefix="/api/v1")
    app.include_router(task_router, prefix="/api/v1")
    app.include_router(video_router, prefix="/api/v1")
    app.include_router(analytics_router, prefix="/api/v1")
    app.include_router(review_router, prefix="/api/v1")
    app.include_router(grade_router, prefix="/api/v1")
    app.include_router(profile_router, prefix="/api/v1")
    app.include_router(admin_mgmt_router, prefix="/api/v1")
    app.include_router(exam_router, prefix="/api/v1")

    for prefix in ("/internal", "/api/v1/internal"):
        app.include_router(internal_router, prefix=prefix)

    app.include_router(academic_router, prefix="/api/v1")
    app.include_router(sections_router, prefix="/api/v1")
    app.include_router(question_banks_router, prefix="/api/v1")
    app.include_router(resources_router, prefix="/api/v1")

    if settings.ENABLE_DEBUG_ENDPOINTS:
        app.include_router(debug_router, prefix="/api/v1")

    FastAPIInstrumentor.instrument_app(app)
    Instrumentator(
        excluded_handlers=["/health", "/healthz", "/ready", "/readyz", "/metrics"],
    ).instrument(app).expose(app, include_in_schema=False)

    return app

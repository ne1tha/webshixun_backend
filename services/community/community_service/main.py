from __future__ import annotations

import os
from contextlib import asynccontextmanager
from typing import Any

import structlog
from fastapi import FastAPI
from opentelemetry.instrumentation.fastapi import FastAPIInstrumentor
from prometheus_fastapi_instrumentator import Instrumentator
from sqlalchemy import text

from packages.config.observability_config import ObservabilityConfig
from packages.shared.observability import setup_logging, setup_tracing

from .celery_app import build_celery
from .database import create_engine, create_session_factory
from .errors import install_error_handlers
from .routers import annotations_router, discussion_router, forums_router, health_router, internal_router, moderation_router, peer_reviews_router, quality_router, resources_router, review_router, rubric_reviews_router, social_router
from .settings import AppSettings

log = structlog.get_logger()


def load_observability_config() -> ObservabilityConfig:
    service_name = os.environ.get("SERVICE_NAME", "community")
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

    app = FastAPI(title="community-service", lifespan=lifespan)
    app.state.observability = obs
    app.state.settings = settings
    app.state.database_engine = engine
    app.state.database_session_factory = create_session_factory(engine)
    app.state.celery = build_celery(settings)

    install_error_handlers(app)

    app.include_router(health_router)
    app.include_router(internal_router)
    app.include_router(moderation_router)
    app.include_router(review_router)
    app.include_router(resources_router)
    app.include_router(discussion_router)
    app.include_router(quality_router)
    app.include_router(annotations_router)
    app.include_router(forums_router)
    app.include_router(peer_reviews_router)
    app.include_router(rubric_reviews_router)
    app.include_router(social_router)

    FastAPIInstrumentor.instrument_app(app)
    Instrumentator(
        excluded_handlers=["/health", "/healthz", "/ready", "/readyz", "/metrics"],
    ).instrument(app).expose(app, include_in_schema=False)

    return app

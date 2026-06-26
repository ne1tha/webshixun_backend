from __future__ import annotations

import asyncio
import structlog
from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from sqlalchemy import text

from packages.contracts import ServiceHealth

health_router = APIRouter(tags=["health"])
log = structlog.get_logger()


@health_router.get("/health")
@health_router.get("/healthz")
async def health(request: Request) -> JSONResponse:
    obs = request.app.state.observability
    payload = ServiceHealth(
        status="ok",
        service=obs.SERVICE_NAME,
        environment=obs.ENVIRONMENT,
    )
    return JSONResponse(status_code=200, content=payload.model_dump(exclude_none=True))


@health_router.get("/ready")
@health_router.get("/readyz")
async def ready(request: Request) -> JSONResponse:
    obs = request.app.state.observability
    checks: dict[str, str] = {}

    # DB check
    factory = request.app.state.database_session_factory
    if factory is not None:
        try:
            async with factory() as session:
                await session.execute(text("SELECT 1"))
            checks["database"] = "ok"
        except Exception:
            log.error("readiness_db_failed", exc_info=True)
            checks["database"] = "error"
    else:
        checks["database"] = "error"

    # Redis check — absence of REDIS_URL is a misconfiguration; return 503
    settings = request.app.state.settings
    redis_url = settings.REDIS_URL if settings.REDIS_URL else ""
    if redis_url:
        try:
            import redis.asyncio as aioredis
            r = aioredis.from_url(redis_url, socket_timeout=2.0)
            await r.ping()
            await r.aclose()
            checks["redis"] = "ok"
        except Exception:
            log.error("readiness_redis_failed", exc_info=True)
            checks["redis"] = "error"
    else:
        checks["redis"] = "error"
        log.warning("readiness_redis_url_not_configured")

    # Celery broker check — run sync inspect in thread to avoid blocking event loop
    try:
        celery_app = request.app.state.celery
        if celery_app is not None:
            insp = celery_app.control.inspect(timeout=1.0)
            await asyncio.to_thread(insp.ping)
            checks["celery"] = "ok"
        else:
            checks["celery"] = "error"
    except Exception:
        log.error("readiness_celery_failed", exc_info=True)
        checks["celery"] = "error"

    all_ok = all(v == "ok" for v in checks.values())
    payload = ServiceHealth(
        status="ready" if all_ok else "not_ready",
        service=obs.SERVICE_NAME,
        environment=obs.ENVIRONMENT,
        checks=checks,
    )
    return JSONResponse(
        status_code=200 if all_ok else 503,
        content=payload.model_dump(exclude_none=True),
    )

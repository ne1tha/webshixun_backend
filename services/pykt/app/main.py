"""FastAPI application entry point for the pykt service."""
from __future__ import annotations

import re
import logging
from contextlib import asynccontextmanager
from typing import AsyncIterator


def _patch_opengauss_dialect() -> None:
    try:
        from sqlalchemy.dialects.postgresql.base import PGDialect
        _orig = PGDialect._get_server_version_info
        def _patched(self, connection):  # type: ignore[override]
            try:
                return _orig(self, connection)
            except AssertionError:
                v = connection.exec_driver_sql("SELECT version()").scalar() or ""
                m = re.search(r"openGauss\s+(\d+)\.(\d+)", v)
                return (int(m.group(1)), int(m.group(2))) if m else (14, 0)
        PGDialect._get_server_version_info = _patched
    except Exception:
        pass

_patch_opengauss_dialect()

import structlog
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from openai import AsyncOpenAI
from prometheus_fastapi_instrumentator import Instrumentator

from app.config import get_settings
from app.kt_engine import load_kc_vocab, load_model
from app.observability import setup_telemetry
from app.routers.kt_routes import router as kt_router

# ─── Structured logging ───────────────────────────────────────────────────────
structlog.configure(
    wrapper_class=structlog.make_filtering_bound_logger(logging.INFO),
    logger_factory=structlog.PrintLoggerFactory(),
)
logger = structlog.get_logger(__name__)


# ─── Application lifespan ─────────────────────────────────────────────────────
@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    settings = get_settings()
    app.state.settings = settings

    # Telemetry
    setup_telemetry(
        service_name=settings.service_name,
        otlp_endpoint=settings.otlp_endpoint,
    )

    # KT model
    logger.info("Loading KT model …")
    load_model(settings)
    await load_kc_vocab(settings)
    logger.info("KT model ready")

    # LLM client (Aliyun MaaS via OpenAI-compatible API)
    llm_client = AsyncOpenAI(
        api_key=settings.aliyun_api_key or "dummy",
        base_url=settings.llm_api_base,
        timeout=settings.llm_timeout,
    )
    app.state.llm_client = llm_client

    # Ollama fallback client (enabled when OLLAMA_ENABLED=true)
    ollama_client: AsyncOpenAI | None = None
    if settings.ollama_enabled:
        ollama_client = AsyncOpenAI(
            api_key="ollama",
            base_url=f"{settings.ollama_base_url}/v1",
            timeout=settings.llm_timeout * 2,
        )
        logger.info("Ollama fallback enabled → %s", settings.ollama_base_url)
    app.state.ollama_client = ollama_client
    app.state.ollama_model = settings.ollama_model
    logger.info("LLM client initialised → %s", settings.llm_api_base)

    yield

    # Shutdown
    await llm_client.close()
    logger.info("pykt service shut down")


# ─── App factory ──────────────────────────────────────────────────────────────
def create_app() -> FastAPI:
    settings = get_settings()
    application = FastAPI(
        title="pykt KT Inference Service",
        version="0.1.0",
        description="Knowledge tracing inference (SimpleKT / CLST / MAML) for python-data-nexus",
        lifespan=lifespan,
    )

    # Prometheus metrics at /metrics
    Instrumentator().instrument(application).expose(application, endpoint="/metrics")

    # CORS — never combine allow_origins=["*"] with allow_credentials=True
    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "Accept"],
    )

    # Routes
    application.include_router(kt_router, prefix="/api/v1/kt", tags=["kt"])

    # Health check
    @application.get("/health", tags=["ops"])
    async def health() -> dict:
        return {"status": "ok", "service": settings.service_name}

    return application


app = create_app()

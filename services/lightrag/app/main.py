"""FastAPI application entry point for the lightrag service."""
from __future__ import annotations

import os
from contextlib import asynccontextmanager
from typing import Any

import structlog
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from neo4j import AsyncGraphDatabase
from prometheus_client import make_asgi_app
from prometheus_fastapi_instrumentator import Instrumentator
from qdrant_client import AsyncQdrantClient
from redis.asyncio import Redis

from .config import Settings, get_settings
from .kg_pipeline import init_kg_pipeline
from .llm import init_llm_client
from .observability import instrument_fastapi, setup_observability
from .rag_engine import init_rag_engine
from .routers import kg_routes, qa_routes, kt_routes, kg_edit_routes

log = structlog.get_logger(__name__)


# ── Application factory ───────────────────────────────────────────────────────

def create_app(settings_override: dict[str, Any] | None = None) -> FastAPI:
    settings = Settings(**(settings_override or {})) if settings_override else get_settings()

    # Observability must come first — structlog processors need OTel tracer
    setup_observability(settings)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        # ── Startup ────────────────────────────────────────────────────────
        log.info("lightrag.startup", service=settings.SERVICE_NAME)

        # Redis / Kvrocks (port 16379, NOT 6379)
        redis = Redis.from_url(settings.REDIS_URL, decode_responses=True)
        try:
            await redis.ping()
            log.info("redis.connected", url=settings.REDIS_URL)
        except Exception as exc:
            log.warning("redis.connection_failed", error=str(exc))

        # Qdrant
        qdrant = AsyncQdrantClient(
            host=settings.QDRANT_HOST,
            port=settings.QDRANT_REST_PORT,
            prefer_grpc=settings.QDRANT_PREFER_GRPC,
        )
        try:
            await qdrant.get_collections()
            log.info("qdrant.connected", host=settings.QDRANT_HOST)
        except Exception as exc:
            log.warning("qdrant.connection_failed", error=str(exc))

        # TuGraph via neo4j bolt
        neo4j_driver = AsyncGraphDatabase.driver(
            settings.TUGRAPH_BOLT_URI,
            auth=(settings.TUGRAPH_USER, settings.TUGRAPH_PASSWORD),
        )
        try:
            async with neo4j_driver.session(
                database=settings.TUGRAPH_DATABASE
            ) as session:
                await session.run("RETURN 1")
            log.info("tugraph.connected", uri=settings.TUGRAPH_BOLT_URI)
        except Exception as exc:
            log.warning("tugraph.connection_failed", error=str(exc))

        # LLM client
        llm = init_llm_client(settings)

        # KG pipeline
        pipeline = init_kg_pipeline(
            settings=settings,
            llm=llm,
            qdrant=qdrant,
            neo4j_driver=neo4j_driver,
            redis=redis,
        )

        # RAG engine
        rag = init_rag_engine(
            settings=settings,
            llm=llm,
            qdrant=qdrant,
            neo4j_driver=neo4j_driver,
        )

        # Stash on app.state for dependency injection
        app.state.settings = settings
        app.state.redis = redis
        app.state.qdrant = qdrant
        app.state.neo4j_driver = neo4j_driver
        app.state.llm = llm
        app.state.kg_pipeline = pipeline
        app.state.rag_engine = rag

        # Wire up dependency overrides now that we have real clients
        _install_dependency_overrides(app, redis=redis, neo4j_driver=neo4j_driver)

        log.info("lightrag.ready")
        yield

        # ── Shutdown ───────────────────────────────────────────────────────
        log.info("lightrag.shutdown")
        await redis.aclose()
        await qdrant.close()
        await neo4j_driver.close()

    app = FastAPI(
        title="lightrag",
        version="0.1.0",
        description="Knowledge Graph + RAG service for python-data-nexus",
        lifespan=lifespan,
    )

    # ── CORS ──────────────────────────────────────────────────────────────────
    # Never combine allow_origins=["*"] with allow_credentials=True.
    # Origins are read from settings so they can be overridden per environment.
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    # OTel FastAPI instrumentation
    instrument_fastapi(app)

    # Prometheus metrics endpoint at /metrics
    metrics_app = make_asgi_app()
    app.mount("/metrics", metrics_app)
    Instrumentator().instrument(app).expose(app, endpoint="/_prom_metrics")

    # Health
    @app.get("/health", tags=["ops"], summary="Liveness probe")
    async def health(request: Request):
        components: dict[str, str] = {}
        overall = "ok"

        # Redis
        try:
            await request.app.state.redis.ping()
            components["redis"] = "ok"
        except Exception as exc:
            components["redis"] = f"error: {exc}"
            overall = "degraded"

        # Qdrant
        try:
            await request.app.state.qdrant.get_collections()
            components["qdrant"] = "ok"
        except Exception as exc:
            components["qdrant"] = f"error: {exc}"
            overall = "degraded"

        # TuGraph
        try:
            async with request.app.state.neo4j_driver.session(
                database=request.app.state.settings.TUGRAPH_DATABASE
            ) as session:
                await session.run("RETURN 1")
            components["tugraph"] = "ok"
        except Exception as exc:
            components["tugraph"] = f"error: {exc}"
            overall = "degraded"

        return JSONResponse(
            status_code=200 if overall == "ok" else 207,
            content={
                "status": overall,
                "service": "lightrag",
                "components": components,
            },
        )

    # Routers
    app.include_router(kg_routes.router)
    app.include_router(kg_edit_routes.router)
    app.include_router(qa_routes.router)
    app.include_router(kt_routes.router)
    app.include_router(kt_routes.learning_path_router)

    return app


def _install_dependency_overrides(app: FastAPI, *, redis, neo4j_driver) -> None:
    """Wire real clients into FastAPI dependency injection at startup."""

    async def _redis_dep():
        yield app.state.redis

    async def _neo4j_dep():
        yield app.state.neo4j_driver

    app.dependency_overrides[kg_routes._get_redis_client] = _redis_dep
    app.dependency_overrides[kg_routes._get_neo4j_driver] = _neo4j_dep
    app.dependency_overrides[kg_edit_routes._get_neo4j_driver] = _neo4j_dep


# ── ASGI entry point ──────────────────────────────────────────────────────────
app = create_app()

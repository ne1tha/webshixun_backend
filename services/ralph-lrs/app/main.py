from __future__ import annotations

import os
import uuid
from contextlib import asynccontextmanager
from typing import Any

import structlog
from fastapi import FastAPI
from fastapi.responses import JSONResponse

from packages.config.observability_config import ObservabilityConfig
from packages.shared.observability import setup_logging, setup_tracing

obs = ObservabilityConfig(SERVICE_NAME="ralph-lrs")
setup_logging(obs)
setup_tracing(obs)

from opentelemetry.instrumentation.fastapi import FastAPIInstrumentor
from prometheus_fastapi_instrumentator import Instrumentator

log = structlog.get_logger()

DATABASE_URL = os.environ.get("DATABASE_URL")

# ── DB setup (only when DATABASE_URL is set) ──────────────────────────────────
engine = None
AsyncSessionLocal = None
metadata = None
xapi_statements = None

if DATABASE_URL:
    from sqlalchemy import Column, DateTime, Index, MetaData, String, Table, text
    from sqlalchemy.dialects.postgresql import JSONB, UUID
    from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine
    from sqlalchemy.orm import sessionmaker

    engine = create_async_engine(DATABASE_URL, pool_pre_ping=True)
    AsyncSessionLocal = sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

    metadata = MetaData()
    xapi_statements = Table(
        "xapi_statements",
        metadata,
        Column("id", UUID(as_uuid=True), primary_key=True, default=uuid.uuid4),
        Column("statement_id", String(255), unique=True, nullable=False),
        Column("statement", JSONB, nullable=False),
        Column(
            "stored_at",
            DateTime(timezone=True),
            server_default=text("now()"),
            nullable=False,
        ),
        Column("verb_iri", String(255), nullable=True),
        Column("event_type", String(100), nullable=True),
        Index("ix_xapi_statements_statement_id", "statement_id"),
        Index("ix_xapi_statements_verb_iri", "verb_iri"),
        Index("ix_xapi_statements_event_type", "event_type"),
    )

# ── In-memory fallback ────────────────────────────────────────────────────────
_statements: list[dict[str, Any]] = []
_void_ids: set[str] = set()


@asynccontextmanager
async def lifespan(app: FastAPI):
    if engine is not None:
        async with engine.begin() as conn:
            await conn.run_sync(metadata.create_all)
        log.info("db_tables_ready")
    yield
    if engine is not None:
        await engine.dispose()


app = FastAPI(title="ralph-lrs", lifespan=lifespan)


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/ready")
async def ready() -> JSONResponse:
    return JSONResponse(status_code=200, content={"status": "ready", "checks": {"store": "ok"}})


# ── xAPI routes (full CRUD + about) ──────────────────────────────────────────
from app.routers.statements_router import router as statements_router  # noqa: E402

app.include_router(statements_router)

FastAPIInstrumentor.instrument_app(app)
Instrumentator(
    excluded_handlers=["/health", "/ready", "/metrics"],
).instrument(app).expose(app, include_in_schema=False)

from __future__ import annotations

import os
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from typing import Any

import structlog
from fastapi import FastAPI, Request, status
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
        Index("ix_xapi_statements_statement_id", "statement_id"),
    )

# ── In-memory fallback ────────────────────────────────────────────────────────
_statements: list[dict[str, Any]] = []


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


@app.post("/xAPI/statements", status_code=status.HTTP_200_OK)
async def post_statements(request: Request) -> list[str]:
    body = await request.json()
    statements = body if isinstance(body, list) else [body]
    ids: list[str] = []

    if engine is not None:
        from sqlalchemy.dialects.postgresql import insert as pg_insert

        async with AsyncSessionLocal() as session:
            async with session.begin():
                for stmt in statements:
                    sid = stmt.get("id") or str(uuid.uuid4())
                    stmt["id"] = sid
                    ins = pg_insert(xapi_statements).values(
                        id=uuid.uuid4(),
                        statement_id=sid,
                        statement=stmt,
                    ).on_conflict_do_nothing(index_elements=["statement_id"])
                    await session.execute(ins)
                    ids.append(sid)
                    log.info("xapi_statement_stored", statement_id=sid,
                             verb=stmt.get("verb", {}).get("id", ""))
    else:
        for stmt in statements:
            sid = stmt.get("id") or str(uuid.uuid4())
            stmt["id"] = sid
            stmt["stored"] = datetime.now(timezone.utc).isoformat()
            _statements.append(stmt)
            ids.append(sid)
            log.info("xapi_statement_stored", statement_id=sid,
                     verb=stmt.get("verb", {}).get("id", ""))

    return ids


def _match_agent(stmt: dict[str, Any], agent: str) -> bool:
    """Return True if stmt's actor matches the agent identifier.

    Supports two xAPI actor formats:
    - mbox:    mailto:user@example.com
    - account: name field of actor.account (bare value or prefixed with 'account:')
    """
    actor = stmt.get("actor") or stmt.get("agent") or {}
    if agent.startswith("mailto:"):
        return actor.get("mbox", "") == agent
    bare = agent.removeprefix("account:")
    account = actor.get("account") or {}
    return account.get("name", "") == bare


@app.get("/xAPI/statements")
async def get_statements(
    verb: str | None = None,
    agent: str | None = None,
) -> dict[str, Any]:
    if engine is not None:
        from sqlalchemy import select

        async with AsyncSessionLocal() as session:
            q = select(xapi_statements.c.statement)
            if verb:
                q = q.where(
                    xapi_statements.c.statement["verb"]["id"].as_string() == verb
                )
            if agent:
                if agent.startswith("mailto:"):
                    q = q.where(
                        xapi_statements.c.statement["actor"]["mbox"].as_string() == agent
                    )
                else:
                    bare = agent.removeprefix("account:")
                    q = q.where(
                        xapi_statements.c.statement["actor"]["account"]["name"].as_string() == bare
                    )
            rows = (await session.execute(q)).scalars().all()
        return {"statements": list(rows), "more": ""}
    else:
        results = list(_statements)
        if verb:
            results = [s for s in results if s.get("verb", {}).get("id") == verb]
        if agent:
            results = [s for s in results if _match_agent(s, agent)]
        return {"statements": results, "more": ""}


FastAPIInstrumentor.instrument_app(app)
Instrumentator(
    excluded_handlers=["/health", "/ready", "/metrics"],
).instrument(app).expose(app, include_in_schema=False)

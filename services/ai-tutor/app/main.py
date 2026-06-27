"""FastAPI application entry point for AI Tutor service (port 8022)."""
from __future__ import annotations

import logging
import time

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from prometheus_fastapi_instrumentator import Instrumentator

from app.config import get_settings
from app.observability import setup_observability
from app.routers.anti_copilot_routes import router as anti_copilot_router
from app.routers.fsrs_routes import router as fsrs_router
from app.routers.metacognition_routes import router as metacognition_router
from app.routers.misconception_routes import router as misconception_router
from app.routers.peer_ai_routes import router as peer_ai_router
from app.routers.socratic_routes import router as socratic_router
from app.routers.tutor_routes import router as tutor_router
from app.routers.xai_routes import router as xai_router

settings = get_settings()
logger = logging.getLogger(__name__)

# ── App ───────────────────────────────────────────────────────────────────────

app = FastAPI(
    title="AI Tutor Service",
    description=(
        "LangGraph-powered AI tutoring microservice: Socratic engine, "
        "Anti-Copilot gate, Misconception detection, FSRS scheduler, CAP router."
    ),
    version="0.1.0",
    docs_url="/docs",
    redoc_url="/redoc",
)

# Attach settings to app.state so security.py can retrieve them via request.app.state.settings
app.state.settings = settings

# ── CORS ──────────────────────────────────────────────────────────────────────
# allow_origins=["*"] cannot be combined with allow_credentials=True — browsers
# reject the preflight.  Use an explicit list sourced from CORS_ORIGINS env var.

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ── Prometheus metrics ────────────────────────────────────────────────────────

Instrumentator().instrument(app).expose(app, endpoint="/metrics")

# ── Routers ───────────────────────────────────────────────────────────────────

app.include_router(tutor_router)
app.include_router(socratic_router)
app.include_router(anti_copilot_router)
app.include_router(fsrs_router)
app.include_router(misconception_router)
app.include_router(xai_router)
app.include_router(metacognition_router)
app.include_router(peer_ai_router)

# ── Lifecycle ─────────────────────────────────────────────────────────────────


@app.on_event("startup")
async def startup_event() -> None:
    logging.basicConfig(
        level=getattr(logging, settings.log_level.upper(), logging.INFO),
        format="%(asctime)s %(levelname)s %(name)s — %(message)s",
    )
    setup_observability(
        service_name=settings.service_name,
        otlp_endpoint=settings.otel_exporter_otlp_endpoint,
    )
    # Warm up misconception label embeddings in background
    try:
        from app.agents.misconception_module import get_or_build_label_embeddings
        await get_or_build_label_embeddings()
    except Exception as exc:
        logger.warning("Could not pre-warm misconception embeddings: %s", exc)

    # Warm up LangGraph checkpointers
    try:
        from app.agents.socratic_engine import get_compiled_graph
        from app.agents.cap_router import get_cap_graph
        await get_compiled_graph()
        await get_cap_graph()
    except Exception as exc:
        logger.warning("Could not pre-compile LangGraph graphs: %s", exc)

    logger.info("AI Tutor service started on port %d", settings.port)


@app.on_event("shutdown")
async def shutdown_event() -> None:
    logger.info("AI Tutor service shutting down")


# ── Health endpoint ───────────────────────────────────────────────────────────


@app.get("/health", tags=["ops"])
async def health() -> JSONResponse:
    return JSONResponse({"status": "ok", "service": settings.service_name})


# ── Request timing middleware ─────────────────────────────────────────────────


@app.middleware("http")
async def add_process_time_header(request: Request, call_next):
    t0 = time.monotonic()
    response = await call_next(request)
    response.headers["X-Process-Time-Ms"] = str(
        round((time.monotonic() - t0) * 1000, 1)
    )
    return response

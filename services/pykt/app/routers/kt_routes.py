"""KT inference router: POST /api/v1/kt/infer"""
from __future__ import annotations

import logging
import time
from datetime import datetime, timezone
from typing import Any, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, ConfigDict, Field

from app import cold_start, kt_engine
from app.config import Settings
from app.observability import record_infer_latency
from app.security import Principal, require_jwt

logger = logging.getLogger(__name__)

router = APIRouter()


# ─── Request / Response schemas ──────────────────────────────────────────────

class Interaction(BaseModel):
    concept_id: str
    question_id: str
    correct: Literal[0, 1]
    # Unix epoch milliseconds; str accepted for backward compatibility
    timestamp: Optional[int] = None


class KTInferRequest(BaseModel):
    student_id: str = Field(..., min_length=1, max_length=128)
    interactions: list[Interaction] = Field(default_factory=list)
    # interaction_count must be provided by the caller (who has access to the
    # verified DB count). The service trusts this value and uses it to route
    # cold-start tiers. Caller must pass the verified count from lms-core or
    # the learner_state table; do not recompute from internal state.
    interaction_count: Optional[int] = Field(default=None, ge=0)
    kc_names: list[str] = Field(default_factory=list, description="Human-readable KC names for CLST prompt")


class KTInferResponse(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    student_id: str
    # Internally named kc_mastery (snake_case); serialized as "kcMastery" in JSON
    kc_mastery: dict[str, float] = Field(alias="kcMastery")
    misconceptions: list[str]
    updated_at: str


# ─── Dependency helpers ───────────────────────────────────────────────────────

def get_settings(request: Request) -> Settings:
    return request.app.state.settings  # type: ignore[attr-defined]


def get_llm_client(request: Request):  # → AsyncOpenAI
    return request.app.state.llm_client  # type: ignore[attr-defined]


def get_ollama_client(request: Request):  # → AsyncOpenAI | None
    return getattr(request.app.state, "ollama_client", None)


def get_ollama_model(request: Request) -> str:
    return getattr(request.app.state, "ollama_model", "qwen2.5:7b")


# ─── Endpoint ────────────────────────────────────────────────────────────────

@router.post(
    "/infer",
    response_model=KTInferResponse,
    summary="Run knowledge tracing inference for a student",
)
async def kt_infer(
    payload: KTInferRequest,
    principal: Principal = Depends(require_jwt),
    settings: Settings = Depends(get_settings),
    llm_client=Depends(get_llm_client),
    ollama_client=Depends(get_ollama_client),
    ollama_model: str = Depends(get_ollama_model),
) -> KTInferResponse:
    start_ms = time.monotonic() * 1000

    # Convert Pydantic interactions to plain dicts for downstream functions
    raw_interactions: list[dict[str, Any]] = [
        {
            "concept_id": i.concept_id,
            "question_id": i.question_id,
            "correct": int(i.correct),  # ensure int 0/1
            "timestamp": i.timestamp if i.timestamp is not None else 0,
        }
        for i in payload.interactions
    ]

    # Sort by timestamp ascending
    raw_interactions.sort(key=lambda item: int(item.get("timestamp") or 0))

    # Use caller-provided interaction_count (verified by lms-core) when available;
    # fall back to len(interactions) for backward compatibility.
    interaction_count = (
        payload.interaction_count
        if payload.interaction_count is not None
        else len(raw_interactions)
    )

    # Use kc_names if provided, otherwise derive from interactions
    if payload.kc_names:
        concept_names = payload.kc_names
    else:
        concept_names: list[str] = list(
            dict.fromkeys(i.concept_id for i in payload.interactions if i.concept_id)
        )
        if not concept_names:
            concept_names = ["default"]

    try:
        # Route: CLST / MAML / main KT engine
        mastery, route_label = await cold_start.route(
            interactions=raw_interactions,
            concept_names=concept_names,
            llm_client=llm_client,
            llm_model=settings.llm_model,
            ollama_client=ollama_client,
            ollama_model=ollama_model,
            interaction_count=interaction_count,
        )

        if route_label == "kt":
            mastery = await kt_engine.infer(
                interactions=raw_interactions,
                concept_names=concept_names,
                settings=settings,
            )

    except Exception as exc:
        logger.exception("KT inference failed for student_id=%s", payload.student_id)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"KT inference error: {exc}",
        ) from exc

    # Identify potential misconceptions: concepts with mastery < 0.6
    misconceptions = [c for c, prob in mastery.items() if prob < 0.6]

    elapsed_ms = time.monotonic() * 1000 - start_ms
    record_infer_latency(elapsed_ms, route_label)

    logger.info(
        "kt_infer student=%s route=%s concepts=%d latency_ms=%.1f",
        payload.student_id,
        route_label,
        len(mastery),
        elapsed_ms,
    )

    return KTInferResponse(
        **{"kcMastery": mastery},
        student_id=payload.student_id,
        misconceptions=misconceptions,
        updated_at=datetime.now(tz=timezone.utc).isoformat(),
    )

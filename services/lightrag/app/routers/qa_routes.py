"""QA (question-answering) endpoints.

Routes:
  POST /api/v1/qa/query
"""
from __future__ import annotations

import json
import uuid
from typing import AsyncIterator

import structlog
from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field, field_validator

from ..rag_engine import get_rag_engine, RetrievedChunk
from ..security import CurrentPrincipal, Principal, require_jwt

log = structlog.get_logger(__name__)

router = APIRouter(prefix="/api/v1/qa", tags=["question-answering"])


# ── Request / Response models ─────────────────────────────────────────────────

class QAQueryRequest(BaseModel):
    student_id: str = Field(..., min_length=1, description="Student UUID")
    session_id: str | None = Field(
        default=None,
        description="Session UUID; null creates a new session",
    )
    query: str = Field(..., min_length=1, max_length=4096)
    course_id: str = Field(..., min_length=1)
    weak_kcs: list[str] = Field(
        default_factory=list,
        description="Knowledge concept names the student is weak on (from pykt)",
    )
    trust_level_min: int = Field(
        default=1,
        ge=1,
        le=3,
        description="Minimum trust level for retrieved chunks",
    )
    stream: bool = Field(
        default=False,
        description="If true, return NDJSON token stream",
    )

    @field_validator("weak_kcs")
    @classmethod
    def _cap_weak_kcs(cls, v: list[str]) -> list[str]:
        return v[:20]  # sanity cap


class QueryReference(BaseModel):
    reference_id: str
    file_path: str
    trust_level: int


class QAQueryResponse(BaseModel):
    session_id: str | None
    response: str  # renamed from "answer" to match API spec
    references: list[QueryReference] = Field(default_factory=list)
    course_id: str
    chunks_used: int | None = None


def _chunks_to_references(chunks: list[RetrievedChunk]) -> list[QueryReference]:
    """Convert retrieved chunks to API reference objects."""
    return [
        QueryReference(
            reference_id=c.chunk_id,
            # Use source_type as a stand-in path when no file_path in payload
            file_path=c.source_type,
            trust_level=c.trust_level,
        )
        for c in chunks
    ]


# ── Endpoint ──────────────────────────────────────────────────────────────────

@router.post(
    "/query",
    summary="Ask a question answered by the course knowledge base",
)
async def qa_query(
    request: QAQueryRequest,
    _principal: Principal = Depends(require_jwt),
):
    """
    Non-streaming: returns JSON with the response and references.
    Streaming: when `stream=true`, returns application/x-ndjson lines.
    """
    engine = get_rag_engine()
    session_id = request.session_id or str(uuid.uuid4())

    if request.stream:
        async def ndjson_generator() -> AsyncIterator[str]:
            try:
                chunks = await engine.retrieve(
                    query=request.query,
                    course_id=request.course_id,
                    weak_kcs=request.weak_kcs,
                    trust_level_min=request.trust_level_min,
                )
                refs = _chunks_to_references(chunks)
                yield json.dumps(
                    {"references": [r.model_dump() for r in refs]},
                    ensure_ascii=False,
                ) + "\n"

                async for token in engine.stream_query(
                    query=request.query,
                    course_id=request.course_id,
                    weak_kcs=request.weak_kcs,
                    trust_level_min=request.trust_level_min,
                    session_id=session_id,
                    _pre_retrieved_chunks=chunks,
                ):
                    yield json.dumps({"response": token}, ensure_ascii=False) + "\n"
            except Exception as exc:
                log.error(
                    "qa_stream.error",
                    error=str(exc),
                    course_id=request.course_id,
                )
                yield json.dumps({"error": str(exc)}, ensure_ascii=False) + "\n"

        return StreamingResponse(
            ndjson_generator(),
            media_type="application/x-ndjson",
            headers={
                "Cache-Control": "no-cache",
                "X-Accel-Buffering": "no",
            },
        )

    # Non-streaming: retrieve chunks, then generate answer
    try:
        chunks = await engine.retrieve(
            query=request.query,
            course_id=request.course_id,
            weak_kcs=request.weak_kcs,
            trust_level_min=request.trust_level_min,
        )
        refs = _chunks_to_references(chunks)

        answer = await engine.query(
            query=request.query,
            course_id=request.course_id,
            weak_kcs=request.weak_kcs,
            trust_level_min=request.trust_level_min,
            session_id=session_id,
        )
    except Exception as exc:
        log.error(
            "qa_query.error",
            error=str(exc),
            course_id=request.course_id,
        )
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="RAG query failed — please retry",
        )

    return QAQueryResponse(
        session_id=session_id,
        response=answer,
        references=refs,
        course_id=request.course_id,
        chunks_used=len(chunks),
    )

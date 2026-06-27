"""RAG query engine.

Retrieval strategy — 3-path mix mode:
  Path 1 (vector): dense similarity search in Qdrant on the query embedding
  Path 2 (keyword): Qdrant scroll filtered on entity_names matching weak_kcs
  Path 3 (graph): BFS neighbourhood in TuGraph for each weak_kc node

Reranking formula:
  final_score = vector_score × VECTOR_WEIGHT + log(1 + trust_level) × TRUST_WEIGHT

weak_kcs are injected as highlighted keywords into the retrieval to accelerate
recall for concepts the student has identified as weak (KT module signal).
"""
from __future__ import annotations

import json
import math
import time
from dataclasses import dataclass, field
from typing import Any, AsyncIterator, Optional

import structlog
from neo4j import AsyncDriver
from qdrant_client import AsyncQdrantClient
from qdrant_client.models import Filter, FieldCondition, MatchAny, Range

from .config import Settings
from .llm import LLMClient
from .observability import get_tracer, get_rag_retrieval_latency, get_rag_queries

log = structlog.get_logger(__name__)

_RAG_ANSWER_SYSTEM_PROMPT = """\
You are an expert Python and data analysis tutor. Answer the student's question
using ONLY the provided context passages. Be precise, cite relevant code when helpful,
and explain concepts clearly.

If the context does not contain enough information to answer confidently, say so
and suggest what the student should review.

Context passages (ordered by relevance):
{context}
"""


@dataclass
class RetrievedChunk:
    chunk_id: str
    text: str
    trust_level: int
    source_type: str
    vector_score: float
    final_score: float
    entity_names: list[str] = field(default_factory=list)


class RAGEngine:
    def __init__(
        self,
        settings: Settings,
        llm: LLMClient,
        qdrant: AsyncQdrantClient,
        neo4j_driver: AsyncDriver,
        redis: Optional[Any] = None,
    ) -> None:
        self._settings = settings
        self._llm = llm
        self._qdrant = qdrant
        self._driver = neo4j_driver
        self._redis = redis

    # ── Public API ────────────────────────────────────────────────────────────

    async def query(
        self,
        *,
        query: str,
        course_id: str,
        weak_kcs: list[str],
        trust_level_min: int,
        top_k: int | None = None,
        session_id: str | None = None,
    ) -> str:
        """Retrieve context and generate an answer."""
        counter = get_rag_queries()
        if counter:
            counter.add(1, {"course_id": course_id})

        chunks = await self.retrieve(
            query=query,
            course_id=course_id,
            weak_kcs=weak_kcs,
            trust_level_min=trust_level_min,
            top_k=top_k,
        )
        if not chunks:
            return (
                "I couldn't find relevant content in the course materials for your "
                "question. Please check that materials have been uploaded for this course."
            )

        context = _format_context(chunks)
        answer = await self._llm.complete(
            messages=[
                {
                    "role": "system",
                    "content": _RAG_ANSWER_SYSTEM_PROMPT.format(context=context),
                },
                {"role": "user", "content": query},
            ],
            temperature=0.3,
            max_tokens=1024,
        )

        if session_id and self._redis is not None:
            await self._store_session_history(session_id, query, answer)

        return answer

    async def stream_query(
        self,
        *,
        query: str,
        course_id: str,
        weak_kcs: list[str],
        trust_level_min: int,
        session_id: str | None = None,
        _pre_retrieved_chunks: list[RetrievedChunk] | None = None,
    ) -> AsyncIterator[str]:
        """Stream the answer token by token after retrieving context."""
        counter = get_rag_queries()
        if counter:
            counter.add(1, {"course_id": course_id, "stream": "true"})

        chunks = (
            _pre_retrieved_chunks
            if _pre_retrieved_chunks is not None
            else await self.retrieve(
                query=query,
                course_id=course_id,
                weak_kcs=weak_kcs,
                trust_level_min=trust_level_min,
            )
        )
        if not chunks:
            yield (
                "I couldn't find relevant content in the course materials for your "
                "question. Please check that materials have been uploaded for this course."
            )
            return

        context = _format_context(chunks)
        full_answer_parts: list[str] = []
        async for token in self._llm.stream(
            messages=[
                {
                    "role": "system",
                    "content": _RAG_ANSWER_SYSTEM_PROMPT.format(context=context),
                },
                {"role": "user", "content": query},
            ],
            temperature=0.3,
            max_tokens=1024,
        ):
            full_answer_parts.append(token)
            yield token

        if session_id and self._redis is not None:
            await self._store_session_history(
                session_id, query, "".join(full_answer_parts)
            )

    async def retrieve(
        self,
        *,
        query: str,
        course_id: str,
        weak_kcs: list[str],
        trust_level_min: int,
        top_k: int | None = None,
    ) -> list[RetrievedChunk]:
        """3-path retrieval with reranking. Returns top_k deduplicated chunks."""
        k = top_k or self._settings.RAG_TOP_K
        tracer = get_tracer()
        with tracer.start_as_current_span("rag.retrieve") as span:
            span.set_attribute("course_id", course_id)
            span.set_attribute("weak_kcs_count", len(weak_kcs))
            t0 = time.monotonic()

            # Build augmented query: inject weak_kcs as highlighted keywords
            augmented_query = query
            if weak_kcs:
                kc_hint = " ".join(weak_kcs[:10])  # cap to avoid token blowup
                augmented_query = f"{query} [focus: {kc_hint}]"

            collection_name = f"course_{course_id}_chunks"

            # Check collection exists; return empty if not
            try:
                await self._qdrant.get_collection(collection_name)
            except Exception:
                log.warning(
                    "rag.collection_missing", collection=collection_name
                )
                return []

            # Path 1 — dense vector search
            path1 = await self._vector_path(
                augmented_query, collection_name, trust_level_min, k * 2
            )

            # Path 2 — keyword / entity filter (weak_kcs)
            path2: list[RetrievedChunk] = []
            if weak_kcs:
                path2 = await self._keyword_path(
                    collection_name, weak_kcs, trust_level_min, k
                )

            # Path 3 — graph neighbourhood expansion
            path3: list[RetrievedChunk] = []
            if weak_kcs:
                graph_entity_names = await self._graph_neighbour_path(
                    course_id, weak_kcs, depth=2
                )
                if graph_entity_names:
                    path3 = await self._keyword_path(
                        collection_name, graph_entity_names, trust_level_min, k
                    )

            # Merge, deduplicate, rerank
            all_chunks = _merge_deduplicate(path1, path2, path3)
            all_chunks.sort(key=lambda c: c.final_score, reverse=True)
            result = all_chunks[:k]

            elapsed_ms = (time.monotonic() - t0) * 1000
            hist = get_rag_retrieval_latency()
            if hist:
                hist.record(elapsed_ms, {"course_id": course_id})

            log.info(
                "rag.retrieve_done",
                course_id=course_id,
                candidates=len(all_chunks),
                returned=len(result),
                elapsed_ms=round(elapsed_ms),
            )
            return result

    # ── Retrieval paths ───────────────────────────────────────────────────────

    async def _vector_path(
        self,
        query: str,
        collection_name: str,
        trust_level_min: int,
        limit: int,
    ) -> list[RetrievedChunk]:
        tracer = get_tracer()
        with tracer.start_as_current_span("rag.vector_path"):
            vectors = await self._llm.embed([query])
            query_vec = vectors[0]

            qdrant_filter = None
            if trust_level_min > 0:
                qdrant_filter = Filter(
                    must=[
                        FieldCondition(
                            key="trust_level",
                            range=Range(gte=trust_level_min),
                        )
                    ]
                )

            # qdrant-client >= 1.10 uses query_points() instead of search()
            response = await self._qdrant.query_points(
                collection_name=collection_name,
                query=query_vec,
                query_filter=qdrant_filter,
                limit=limit,
                with_payload=True,
            )
            return [self._make_chunk_from_point(p) for p in response.points]

    async def _keyword_path(
        self,
        collection_name: str,
        keywords: list[str],
        trust_level_min: int,
        limit: int,
    ) -> list[RetrievedChunk]:
        """Filter Qdrant by entity_names matching any of the keywords."""
        tracer = get_tracer()
        with tracer.start_as_current_span("rag.keyword_path"):
            must_conditions = [
                FieldCondition(
                    key="entity_names",
                    match=MatchAny(any=keywords[:50]),  # Qdrant limit
                )
            ]
            if trust_level_min > 0:
                must_conditions.append(
                    FieldCondition(
                        key="trust_level",
                        range=Range(gte=trust_level_min),
                    )
                )
            scroll_filter = Filter(must=must_conditions)
            # Qdrant scroll returns (records, next_offset)
            records, _ = await self._qdrant.scroll(
                collection_name=collection_name,
                scroll_filter=scroll_filter,
                limit=limit,
                with_payload=True,
                with_vectors=False,
            )
            return [self._make_chunk_from_record(r) for r in records]

    async def _graph_neighbour_path(
        self,
        course_id: str,
        weak_kcs: list[str],
        depth: int,
    ) -> list[str]:
        """BFS in TuGraph; returns entity names within `depth` hops of any weak_kc."""
        tracer = get_tracer()
        with tracer.start_as_current_span("rag.graph_neighbour"):
            try:
                async with self._driver.session(
                    database=self._settings.TUGRAPH_DATABASE
                ) as session:
                    depth_clamped = max(1, min(3, depth))
                    result = await session.run(
                        f"""
                        MATCH (start:KnowledgeNode)
                        WHERE start.course_id = $cid AND start.name IN $seeds
                        MATCH path = (start)-[*1..{depth_clamped}]-(neighbour:KnowledgeNode)
                        WHERE neighbour.course_id = $cid
                        RETURN DISTINCT neighbour.name AS name
                        LIMIT 50
                        """,
                        cid=course_id,
                        seeds=weak_kcs,
                    )
                    names = []
                    async for record in result:
                        names.append(record["name"])
                    return names
            except Exception as exc:
                log.warning(
                    "rag.graph_neighbour_failed", error=str(exc), course_id=course_id
                )
                return []

    # ── Chunk construction (settings-driven weights) ──────────────────────────

    def _make_chunk_from_point(self, point: Any) -> RetrievedChunk:
        """Convert a QueryResponse ScoredPoint to RetrievedChunk using settings weights."""
        payload = point.payload or {}
        trust = int(payload.get("trust_level", 1))
        vs = float(getattr(point, "score", 0.0))
        vw = self._settings.RAG_VECTOR_WEIGHT
        tw = self._settings.RAG_TRUST_WEIGHT
        return RetrievedChunk(
            chunk_id=str(point.id),
            text=str(payload.get("text", "")),
            trust_level=trust,
            source_type=str(payload.get("source_type", "unknown")),
            vector_score=vs,
            final_score=_compute_final_score(vs, trust, vw, tw),
            entity_names=list(payload.get("entity_names", [])),
        )

    def _make_chunk_from_record(self, record: Any) -> RetrievedChunk:
        """Convert a Qdrant scroll record to RetrievedChunk using settings weights."""
        payload = record.payload or {}
        trust = int(payload.get("trust_level", 1))
        # Assign a modest baseline score so keyword hits remain eligible
        baseline_vs = 0.5
        vw = self._settings.RAG_VECTOR_WEIGHT
        tw = self._settings.RAG_TRUST_WEIGHT
        return RetrievedChunk(
            chunk_id=str(record.id),
            text=str(payload.get("text", "")),
            trust_level=trust,
            source_type=str(payload.get("source_type", "unknown")),
            vector_score=baseline_vs,
            final_score=_compute_final_score(baseline_vs, trust, vw, tw),
            entity_names=list(payload.get("entity_names", [])),
        )

    # ── Session history (Redis) ───────────────────────────────────────────────

    async def _store_session_history(
        self, session_id: str, query: str, answer: str
    ) -> None:
        """Append a (query, answer) pair to Redis conversation history for session_id."""
        key = f"qa:session:{session_id}"
        try:
            raw = await self._redis.get(key)
            history: list[dict[str, str]] = json.loads(raw) if raw else []
            history.append({"query": query, "answer": answer})
            await self._redis.set(key, json.dumps(history), ex=3600)
        except Exception as exc:
            log.warning(
                "rag.session_history_store_failed",
                session_id=session_id,
                error=str(exc),
            )

    async def get_session_history(
        self, session_id: str
    ) -> list[dict[str, str]]:
        """Retrieve conversation history for a session from Redis."""
        if self._redis is None:
            return []
        key = f"qa:session:{session_id}"
        try:
            raw = await self._redis.get(key)
            return json.loads(raw) if raw else []
        except Exception as exc:
            log.warning(
                "rag.session_history_get_failed",
                session_id=session_id,
                error=str(exc),
            )
            return []


# ── Helpers ───────────────────────────────────────────────────────────────────


def _compute_final_score(
    vector_score: float,
    trust_level: int,
    vector_weight: float,
    trust_weight: float,
) -> float:
    """final_score = vector_score × vector_weight + log(1 + trust_level) × trust_weight"""
    trust_component = math.log(1 + max(0, trust_level))
    return vector_score * vector_weight + trust_component * trust_weight


def _scored_point_to_chunk(point: Any) -> RetrievedChunk:
    """Convert a QueryResponse ScoredPoint to RetrievedChunk."""
    payload = point.payload or {}
    trust = int(payload.get("trust_level", 1))
    vs = float(getattr(point, "score", 0.0))
    return RetrievedChunk(
        chunk_id=str(point.id),
        text=str(payload.get("text", "")),
        trust_level=trust,
        source_type=str(payload.get("source_type", "unknown")),
        vector_score=vs,
        final_score=_compute_final_score(vs, trust, 0.7, 0.3),
        entity_names=list(payload.get("entity_names", [])),
    )


def _hit_to_chunk(hit: Any) -> RetrievedChunk:
    """Convert a legacy search ScoredPoint to RetrievedChunk (kept for compatibility)."""
    return _scored_point_to_chunk(hit)


def _record_to_chunk(record: Any) -> RetrievedChunk:
    """Convert a Qdrant scroll record to RetrievedChunk (no vector score available)."""
    payload = record.payload or {}
    trust = int(payload.get("trust_level", 1))
    # Assign a modest baseline score so keyword hits remain eligible
    baseline_vs = 0.5
    return RetrievedChunk(
        chunk_id=str(record.id),
        text=str(payload.get("text", "")),
        trust_level=trust,
        source_type=str(payload.get("source_type", "unknown")),
        vector_score=baseline_vs,
        final_score=_compute_final_score(baseline_vs, trust, 0.7, 0.3),
        entity_names=list(payload.get("entity_names", [])),
    )


def _merge_deduplicate(
    *paths: list[RetrievedChunk],
) -> list[RetrievedChunk]:
    """Merge multiple path results; keep the highest-scoring version per chunk."""
    seen: dict[str, RetrievedChunk] = {}
    for path in paths:
        for chunk in path:
            existing = seen.get(chunk.chunk_id)
            if existing is None or chunk.final_score > existing.final_score:
                seen[chunk.chunk_id] = chunk
    return list(seen.values())


def _format_context(chunks: list[RetrievedChunk]) -> str:
    parts = []
    for i, c in enumerate(chunks, 1):
        trust_label = f"trust={c.trust_level}"
        parts.append(f"[{i}] ({c.source_type}, {trust_label})\n{c.text}")
    return "\n\n---\n\n".join(parts)


# ── Module-level singleton ────────────────────────────────────────────────────
_engine: RAGEngine | None = None


def init_rag_engine(
    settings: Settings,
    llm: LLMClient,
    qdrant: AsyncQdrantClient,
    neo4j_driver: AsyncDriver,
    redis: Optional[Any] = None,
) -> RAGEngine:
    global _engine
    _engine = RAGEngine(
        settings=settings,
        llm=llm,
        qdrant=qdrant,
        neo4j_driver=neo4j_driver,
        redis=redis,
    )
    return _engine


def get_rag_engine() -> RAGEngine:
    if _engine is None:
        raise RuntimeError(
            "RAGEngine not initialised — call init_rag_engine() first"
        )
    return _engine

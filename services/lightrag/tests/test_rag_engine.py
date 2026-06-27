"""Integration tests for the RAG engine.

Connects to real Qdrant (localhost:16333).
Uses local substitutes for LLM embed + complete and the TuGraph neo4j driver.
"""
from __future__ import annotations

import math
import uuid
from typing import Any

import pytest
from qdrant_client import AsyncQdrantClient
from qdrant_client.models import Distance, VectorParams, PointStruct

from app.config import Settings
from app.rag_engine import (
    RAGEngine,
    RetrievedChunk,
    _compute_final_score,
    _merge_deduplicate,
    _format_context,
    _hit_to_chunk,
)

# ── Fixtures ──────────────────────────────────────────────────────────────────

COURSE_ID = "test-rag-integration"
COLLECTION = f"course_{COURSE_ID}_chunks"
VECTOR_SIZE = 4


@pytest.fixture(scope="module")
def settings() -> Settings:
    return Settings(
        QDRANT_HOST="localhost",
        QDRANT_REST_PORT=16333,
        REDIS_URL="redis://localhost:16379/0",
        ALIYUN_API_KEY="test-key",
        QDRANT_VECTOR_SIZE=VECTOR_SIZE,
        RAG_TOP_K=5,
        RAG_VECTOR_WEIGHT=0.7,
        RAG_TRUST_WEIGHT=0.3,
    )


@pytest.fixture
def qdrant(settings: Settings) -> AsyncQdrantClient:
    """Per-test Qdrant client to avoid cross-loop issues."""
    return AsyncQdrantClient(
        host=settings.QDRANT_HOST,
        port=settings.QDRANT_REST_PORT,
        prefer_grpc=False,
        check_compatibility=False,
    )


class _RAGLLMStub:
    def __init__(self):
        self._complete_count = 0

    async def embed(self, texts: list[str]) -> list[list[float]]:
        return [[0.1, 0.2, 0.3, 0.4] for _ in texts]

    async def _complete_fn(self, messages, **kwargs) -> str:
        self._complete_count += 1
        return "This is a test answer about Python list comprehensions."

    @property
    def complete(self):
        class _Spy:
            def __init__(spy, parent):
                spy._parent = parent
            async def __call__(spy, *a, **k):
                spy._parent._complete_count += 1
                return "This is a test answer about Python list comprehensions."
            def reset_call_count(spy): spy._parent._complete_count = 0
            def assert_called_once_call(spy):
                assert spy._parent._complete_count == 1, f"Expected 1 call, got {spy._parent._complete_count}"
        return _Spy(self)

    async def stream(self, messages, **kwargs):
        for token in ["This ", "is ", "a ", "stream."]:
            yield token


class _NullRecord:
    def __aiter__(self): return self
    async def __anext__(self): raise StopAsyncIteration


class _NullNeo4jSession:
    async def __aenter__(self): return self
    async def __aexit__(self, *_): pass
    async def run(self, *args, **kwargs): return _NullRecord()


class _NullNeo4jDriver:
    def session(self, **kwargs): return _NullNeo4jSession()
    async def close(self): pass


@pytest.fixture
def llm_client():
    return _RAGLLMStub()


@pytest.fixture
def neo4j_driver_driver():
    return _NullNeo4jDriver()


@pytest.fixture
def engine(settings, llm_client, qdrant, neo4j_driver_driver):
    return RAGEngine(
        settings=settings,
        llm=llm_client,
        qdrant=qdrant,
        neo4j_driver=neo4j_driver_driver,
    )


@pytest.fixture(autouse=True)
async def seed_qdrant(qdrant: AsyncQdrantClient):
    """Seed Qdrant with test data before each test, clean up after."""
    # Recreate collection
    try:
        await qdrant.delete_collection(COLLECTION)
    except Exception:
        pass
    await qdrant.create_collection(
        collection_name=COLLECTION,
        vectors_config=VectorParams(size=VECTOR_SIZE, distance=Distance.COSINE),
    )

    points = [
        PointStruct(
            id=str(uuid.uuid4()),
            vector=[0.1, 0.2, 0.3, 0.4],
            payload={
                "text": "List comprehensions are a concise way to create lists in Python.",
                "course_id": COURSE_ID,
                "trust_level": 3,
                "source_type": "teacher",
                "chunk_index": 0,
                "total_chunks": 1,
                "entity_names": ["List Comprehension"],
                "entity_type": "KnowledgeConcept",
            },
        ),
        PointStruct(
            id=str(uuid.uuid4()),
            vector=[0.2, 0.1, 0.4, 0.3],
            payload={
                "text": "IndexError is raised when accessing a list index that is out of range.",
                "course_id": COURSE_ID,
                "trust_level": 2,
                "source_type": "student",
                "chunk_index": 1,
                "total_chunks": 2,
                "entity_names": ["IndexError"],
                "entity_type": "ErrorType",
            },
        ),
        PointStruct(
            id=str(uuid.uuid4()),
            vector=[0.3, 0.4, 0.1, 0.2],
            payload={
                "text": "DataFrame is a two-dimensional, size-mutable data structure in pandas.",
                "course_id": COURSE_ID,
                "trust_level": 3,
                "source_type": "teacher",
                "chunk_index": 0,
                "total_chunks": 1,
                "entity_names": ["DataFrame", "pandas"],
                "entity_type": "KnowledgeConcept",
            },
        ),
    ]
    await qdrant.upsert(collection_name=COLLECTION, points=points)
    yield

    # Teardown
    try:
        await qdrant.delete_collection(COLLECTION)
    except Exception:
        pass


# ── Unit tests ────────────────────────────────────────────────────────────────

class TestComputeFinalScore:
    def test_trust_zero_contribution(self):
        score = _compute_final_score(0.8, 0, 0.7, 0.3)
        # log(1+0) = 0; final = 0.8 * 0.7 = 0.56
        assert abs(score - 0.56) < 1e-9

    def test_trust_increases_score(self):
        score_t1 = _compute_final_score(0.8, 1, 0.7, 0.3)
        score_t3 = _compute_final_score(0.8, 3, 0.7, 0.3)
        assert score_t3 > score_t1

    def test_formula_correctness(self):
        vs = 0.6
        tl = 2
        expected = vs * 0.7 + math.log(1 + tl) * 0.3
        result = _compute_final_score(vs, tl, 0.7, 0.3)
        assert abs(result - expected) < 1e-9

    def test_negative_trust_clamped_to_zero(self):
        # trust_level should be >= 1 per API; if negative, log(1+max(0,tl)) = 0
        score = _compute_final_score(0.5, -5, 0.7, 0.3)
        assert score == 0.5 * 0.7


class TestMergeDeduplicate:
    def _make_chunk(self, chunk_id: str, score: float) -> RetrievedChunk:
        return RetrievedChunk(
            chunk_id=chunk_id,
            text="text",
            trust_level=1,
            source_type="teacher",
            vector_score=score,
            final_score=score,
        )

    def test_deduplicates_keeping_higher_score(self):
        c1a = self._make_chunk("c1", 0.9)
        c1b = self._make_chunk("c1", 0.6)  # same id, lower score
        c2 = self._make_chunk("c2", 0.7)

        result = _merge_deduplicate([c1a], [c1b, c2])
        ids = {c.chunk_id: c for c in result}
        assert ids["c1"].final_score == 0.9  # higher version kept
        assert "c2" in ids

    def test_empty_paths(self):
        assert _merge_deduplicate([], []) == []

    def test_single_path(self):
        c = self._make_chunk("x", 0.5)
        result = _merge_deduplicate([c])
        assert len(result) == 1


class TestFormatContext:
    def test_format_includes_index_and_source_type(self):
        chunks = [
            RetrievedChunk(
                chunk_id="1",
                text="content A",
                trust_level=3,
                source_type="teacher",
                vector_score=0.9,
                final_score=0.9,
            )
        ]
        ctx = _format_context(chunks)
        assert "[1]" in ctx
        assert "teacher" in ctx
        assert "content A" in ctx

    def test_format_multiple_chunks_separated(self):
        chunks = [
            RetrievedChunk("a", "alpha", 3, "teacher", 0.9, 0.9),
            RetrievedChunk("b", "beta", 1, "student", 0.5, 0.5),
        ]
        ctx = _format_context(chunks)
        assert "[1]" in ctx
        assert "[2]" in ctx
        assert "---" in ctx


# ── Integration tests (real Qdrant, simulated LLM + TuGraph) ─────────────────────

class TestRAGEngineIntegration:
    @pytest.mark.asyncio
    async def test_retrieve_returns_chunks(self, engine: RAGEngine):
        chunks = await engine.retrieve(
            query="What is a list comprehension?",
            course_id=COURSE_ID,
            weak_kcs=[],
            trust_level_min=1,
        )
        assert isinstance(chunks, list)
        assert len(chunks) > 0
        for c in chunks:
            assert isinstance(c, RetrievedChunk)
            assert c.text
            assert 0.0 <= c.vector_score <= 1.1  # cosine can slightly exceed 1.0

    @pytest.mark.asyncio
    async def test_retrieve_trust_level_filter(self, engine: RAGEngine):
        # trust_level_min=3 should filter out the student chunk (trust=2)
        chunks = await engine.retrieve(
            query="IndexError",
            course_id=COURSE_ID,
            weak_kcs=[],
            trust_level_min=3,
        )
        for c in chunks:
            assert c.trust_level >= 3

    @pytest.mark.asyncio
    async def test_retrieve_with_weak_kcs(self, engine: RAGEngine):
        """weak_kcs should trigger keyword path without errors."""
        chunks = await engine.retrieve(
            query="How do I avoid errors in lists?",
            course_id=COURSE_ID,
            weak_kcs=["IndexError", "List Comprehension"],
            trust_level_min=1,
        )
        assert isinstance(chunks, list)

    @pytest.mark.asyncio
    async def test_retrieve_missing_collection_returns_empty(self, engine: RAGEngine):
        chunks = await engine.retrieve(
            query="anything",
            course_id="nonexistent-course-xyz",
            weak_kcs=[],
            trust_level_min=1,
        )
        assert chunks == []

    @pytest.mark.asyncio
    async def test_final_scores_ordered_descending(self, engine: RAGEngine):
        chunks = await engine.retrieve(
            query="Python data structures",
            course_id=COURSE_ID,
            weak_kcs=[],
            trust_level_min=1,
        )
        scores = [c.final_score for c in chunks]
        assert scores == sorted(scores, reverse=True)

    @pytest.mark.asyncio
    async def test_query_calls_llm_complete(self, engine: RAGEngine, llm_client):
        llm_client.complete.reset_call_count()
        answer = await engine.query(
            query="Explain list comprehensions",
            course_id=COURSE_ID,
            weak_kcs=[],
            trust_level_min=1,
        )
        llm_client.complete.assert_called_once_call()
        assert isinstance(answer, str)
        assert len(answer) > 0

    @pytest.mark.asyncio
    async def test_stream_query_yields_tokens(self, engine: RAGEngine):
        tokens = []
        async for token in engine.stream_query(
            query="What is an IndexError?",
            course_id=COURSE_ID,
            weak_kcs=["IndexError"],
            trust_level_min=1,
        ):
            tokens.append(token)
        assert len(tokens) > 0

    @pytest.mark.asyncio
    async def test_top_k_respected(self, engine: RAGEngine):
        chunks = await engine.retrieve(
            query="Python",
            course_id=COURSE_ID,
            weak_kcs=[],
            trust_level_min=1,
            top_k=2,
        )
        assert len(chunks) <= 2

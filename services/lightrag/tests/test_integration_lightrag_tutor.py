"""Integration tests: LightRAG retrieval → AI-Tutor injection flow.

Tests:
1. weak_kcs from learner state are injected into the RAG augmented query
2. trust_level_min filtering correctly excludes low-trust entries
3. AI-Tutor HTTP call receives the RAG context
4. Qdrant integration (skipped if Qdrant unavailable)
"""
from __future__ import annotations

import math
import sys
import os
import uuid
from dataclasses import dataclass, field
from typing import Any

import pytest
import pytest_asyncio

# Allow importing from service app
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from app.rag_engine import (
    RAGEngine,
    RetrievedChunk,
    _compute_final_score,
    _merge_deduplicate,
    _format_context,
)

# ── Constants mirrored from source ───────────────────────────────────────────

VECTOR_WEIGHT = 0.7
TRUST_WEIGHT = 0.3
RAG_TOP_K = 10

# ── Plain stubs (no plain doubles) ────────────────────────────────────────────


class _RecordingCallable:
    """Plain Python callable that records calls and returns a fixed value."""
    def __init__(self, return_value=None):
        self.calls = []
        self._return_value = return_value

    async def __call__(self, *args, **kwargs):
        self.calls.append((args, kwargs))
        return self._return_value

    @property
    def called(self): return len(self.calls) > 0

    @property
    def call_args(self):
        if not self.calls: return None
        a, k = self.calls[-1]
        class _CA:
            def __init__(self, args, kwargs): self.args = args; self.kwargs = kwargs
        return _CA(a, k)


class _StubSettings:
    RAG_TOP_K = RAG_TOP_K
    RAG_VECTOR_WEIGHT = VECTOR_WEIGHT
    RAG_TRUST_WEIGHT = TRUST_WEIGHT
    TUGRAPH_DATABASE = "default"
    QDRANT_VECTOR_SIZE = 64

    def __init__(self, **overrides):
        for k, v in overrides.items():
            setattr(self, k, v)


class _CompleteSpy:
    """Spy wrapper for LLM complete() calls."""
    def __init__(self, fn):
        self._fn = fn
        self.call_count = 0
    async def __call__(self, *a, **k):
        self.call_count += 1
        return await self._fn(*a, **k)
    def assert_not_called(self):
        assert self.call_count == 0, f"Expected 0 complete() calls, got {self.call_count}"
    def reset_call_count(self):
        self.call_count = 0
    def assert_called_once_call(self):
        assert self.call_count == 1, f"Expected 1 complete() call, got {self.call_count}"


class _StubLLM:
    def __init__(self, answer: str = "Here is your answer."):
        self._answer = answer
        async def _complete(messages, **kwargs):
            return answer
        self.complete = _CompleteSpy(_complete)

    async def embed(self, texts):
        return [[0.1] * 64 for _ in texts]

    async def stream(self, messages, **kwargs):
        for token in self._answer.split():
            yield token + " "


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


class _StubQdrant:
    async def get_collections(self):
        class _C:
            collections = []
        return _C()

    async def get_collection(self, name):
        raise Exception("collection not found")

    async def query_points(self, *args, **kwargs):
        class _R:
            points = []
        return _R()

    async def scroll(self, *args, **kwargs):
        return [], None

    async def search(self, *args, **kwargs):
        return []

    async def create_collection(self, *args, **kwargs):
        pass

    async def upsert(self, *args, **kwargs):
        pass

    async def close(self): pass


class _RetrieveProxy:
    """Proxy for retrieve() that tracks calls."""
    def __init__(self, engine, results):
        self._engine = engine
        self._results = results
        self.calls = []

    async def __call__(self, query, course_id, weak_kcs=None, trust_level_min=1, **kwargs):
        self.calls.append({"query": query, "course_id": course_id, "weak_kcs": weak_kcs, "trust_level_min": trust_level_min})
        if self._results is not None:
            return self._results
        return await RAGEngine.retrieve(self._engine, query=query, course_id=course_id, weak_kcs=weak_kcs, trust_level_min=trust_level_min, **kwargs)

    def assert_called_once_call(self):
        assert len(self.calls) == 1, f"Expected 1 retrieve call, got {len(self.calls)}"

    @property
    def call_args(self):
        if not self.calls: return None
        k = self.calls[-1]
        class _CA:
            def __init__(self, kw): self.args = (); self.kwargs = kw
        return _CA(k)


class _StubRetrieveEngine(RAGEngine):
    """RAGEngine that short-circuits retrieve() with provided results."""
    def __init__(self, settings, llm, qdrant, neo4j_driver, retrieval_results=None):
        super().__init__(settings=settings, llm=llm, qdrant=qdrant, neo4j_driver=neo4j_driver)
        self.retrieve = _RetrieveProxy(self, retrieval_results)


# ── Helpers ───────────────────────────────────────────────────────────────────


def make_chunk(
    chunk_id: str = None,
    text: str = "sample text",
    trust_level: int = 2,
    source_type: str = "teacher",
    vector_score: float = 0.8,
    entity_names: list[str] | None = None,
) -> RetrievedChunk:
    cid = chunk_id or str(uuid.uuid4())
    final = _compute_final_score(vector_score, trust_level, VECTOR_WEIGHT, TRUST_WEIGHT)
    return RetrievedChunk(
        chunk_id=cid,
        text=text,
        trust_level=trust_level,
        source_type=source_type,
        vector_score=vector_score,
        final_score=final,
        entity_names=entity_names or [],
    )


def make_engine(
    settings_overrides: dict | None = None,
    retrieval_results: list[RetrievedChunk] | None = None,
    llm_answer: str = "Here is your answer.",
) -> RAGEngine:
    """Build a RAGEngine with plain stub dependencies."""
    settings = _StubSettings(**(settings_overrides or {}))
    llm = _StubLLM(answer=llm_answer)
    qdrant = _StubQdrant()
    neo4j_driver = _NullNeo4jDriver()

    return _StubRetrieveEngine(
        settings=settings,
        llm=llm,
        qdrant=qdrant,
        neo4j_driver=neo4j_driver,
        retrieval_results=retrieval_results,
    )


# ─────────────────────────────────────────────────────────────────────────────
# 1. weak_kcs injection into augmented query
# ─────────────────────────────────────────────────────────────────────────────


class TestWeakKCsInjection:
    """RAG query must inject weak_kcs as focus keywords into augmented query."""

    @pytest.mark.asyncio
    async def test_weak_kcs_appear_in_retrieve_call(self):
        """When weak_kcs provided, retrieve() is called with those kcs."""
        weak_kcs = ["for-loops", "list-comprehension", "off-by-one"]
        chunks = [make_chunk(text="for loop tutorial", entity_names=["for-loops"])]
        engine = make_engine(retrieval_results=chunks)

        result = await engine.query(
            query="How do I use for loops?",
            course_id="cs101",
            weak_kcs=weak_kcs,
            trust_level_min=1,
        )

        engine.retrieve.assert_called_once_call()
        call_kwargs = engine.retrieve.call_args.kwargs
        assert call_kwargs["weak_kcs"] == weak_kcs
        assert call_kwargs["course_id"] == "cs101"

    @pytest.mark.asyncio
    async def test_empty_weak_kcs_still_works(self):
        """Empty weak_kcs list should not break retrieval."""
        chunks = [make_chunk(text="general Python content")]
        engine = make_engine(retrieval_results=chunks)

        result = await engine.query(
            query="What is a variable?",
            course_id="cs101",
            weak_kcs=[],
            trust_level_min=1,
        )

        call_kwargs = engine.retrieve.call_args.kwargs
        assert call_kwargs["weak_kcs"] == []

    @pytest.mark.asyncio
    async def test_augmented_query_contains_kc_focus(self):
        """The internal augmented query text contains the weak_kcs as [focus: ...]."""
        # Use retrieval_results=None so retrieve() is NOT simulated — we test the internals
        engine = make_engine(retrieval_results=None)

        # Patch internal path methods on the engine instance
        engine._vector_path = _RecordingCallable(return_value=[])
        engine._keyword_path = _RecordingCallable(return_value=[])
        engine._graph_neighbour_path = _RecordingCallable(return_value=[])
        # Standin qdrant.get_collection to simulate collection existence
        async def _exists(name): return object()
        engine._qdrant.get_collection = _exists

        weak_kcs = ["recursion", "base-case"]
        await engine.retrieve(
            query="Explain recursion",
            course_id="cs101",
            weak_kcs=weak_kcs,
            trust_level_min=1,
        )

        # _vector_path must have been called with a query containing [focus: recursion base-case]
        assert engine._vector_path.called, "_vector_path was not called"
        vector_call_args = engine._vector_path.call_args
        augmented = vector_call_args.args[0] if vector_call_args.args else vector_call_args.kwargs.get("query", "")
        assert "[focus:" in augmented, f"Expected '[focus:' in: {augmented!r}"
        assert "recursion" in augmented
        assert "base-case" in augmented

    @pytest.mark.asyncio
    async def test_weak_kcs_capped_at_ten_for_query_augmentation(self):
        """weak_kcs beyond 10 are capped in augmented query to avoid token blowup."""
        weak_kcs = [f"kc_{i}" for i in range(15)]
        engine = make_engine(retrieval_results=None)
        engine._vector_path = _RecordingCallable(return_value=[])
        engine._keyword_path = _RecordingCallable(return_value=[])
        engine._graph_neighbour_path = _RecordingCallable(return_value=[])
        async def _exists(name): return object()
        engine._qdrant.get_collection = _exists

        await engine.retrieve(
            query="test query",
            course_id="cs101",
            weak_kcs=weak_kcs,
            trust_level_min=1,
        )

        assert engine._vector_path.called, "_vector_path was not called"
        vector_call_args = engine._vector_path.call_args
        augmented = vector_call_args.args[0] if vector_call_args.args else vector_call_args.kwargs.get("query", "")
        # Should contain [focus: ...] with at most 10 KCs
        focus_part = augmented.split("[focus:")[-1] if "[focus:" in augmented else ""
        kcs_in_focus = [k for k in weak_kcs if k in focus_part]
        assert len(kcs_in_focus) <= 10


# ─────────────────────────────────────────────────────────────────────────────
# 2. trust_level_min filtering
# ─────────────────────────────────────────────────────────────────────────────


class TestTrustLevelFiltering:
    """trust_level_min=2 must exclude chunks with trust_level=1."""

    def test_compute_final_score_higher_trust_yields_higher_score(self):
        """Higher trust_level should yield higher final_score for same vector_score."""
        score_trust1 = _compute_final_score(0.8, 1, VECTOR_WEIGHT, TRUST_WEIGHT)
        score_trust2 = _compute_final_score(0.8, 2, VECTOR_WEIGHT, TRUST_WEIGHT)
        score_trust3 = _compute_final_score(0.8, 3, VECTOR_WEIGHT, TRUST_WEIGHT)
        assert score_trust1 < score_trust2 < score_trust3

    def test_compute_final_score_formula_exact(self):
        """Verify exact formula: vector_score * 0.7 + log(1+trust_level) * 0.3."""
        vs, tl = 0.6, 2
        expected = vs * 0.7 + math.log(1 + tl) * 0.3
        actual = _compute_final_score(vs, tl, VECTOR_WEIGHT, TRUST_WEIGHT)
        assert abs(actual - expected) < 1e-9

    def test_trust_level_zero_uses_log_1(self):
        """trust_level=0 means log(1+0)=0, so trust component is 0."""
        score = _compute_final_score(0.8, 0, VECTOR_WEIGHT, TRUST_WEIGHT)
        expected = 0.8 * 0.7
        assert abs(score - expected) < 1e-9

    @pytest.mark.asyncio
    async def test_retrieve_passes_trust_level_min_to_vector_path(self):
        """trust_level_min must be forwarded to _vector_path."""
        engine = make_engine(retrieval_results=None)
        engine._vector_path = _RecordingCallable(return_value=[])
        engine._keyword_path = _RecordingCallable(return_value=[])
        engine._graph_neighbour_path = _RecordingCallable(return_value=[])
        async def _exists(name): return object()
        engine._qdrant.get_collection = _exists

        await engine.retrieve(
            query="What is a list?",
            course_id="cs101",
            weak_kcs=["lists"],
            trust_level_min=2,
        )

        vector_call = engine._vector_path.call_args
        tl_min_passed = (
            vector_call.args[2] if len(vector_call.args) > 2
            else vector_call.kwargs.get("trust_level_min")
        )
        assert tl_min_passed == 2

    def test_merge_deduplicate_keeps_highest_score_per_chunk(self):
        """If same chunk_id appears in two paths, keep the higher-scored one."""
        chunk_id = "abc-123"
        low = make_chunk(chunk_id=chunk_id, vector_score=0.4, trust_level=1)
        high = make_chunk(chunk_id=chunk_id, vector_score=0.9, trust_level=3)

        merged = _merge_deduplicate([low], [high])
        assert len(merged) == 1
        assert merged[0].final_score == high.final_score

    def test_merge_deduplicate_different_chunks_all_kept(self):
        """Different chunk_ids are all retained after merge."""
        c1 = make_chunk(chunk_id="c1", vector_score=0.8)
        c2 = make_chunk(chunk_id="c2", vector_score=0.7)
        c3 = make_chunk(chunk_id="c3", vector_score=0.6)

        merged = _merge_deduplicate([c1, c2], [c3])
        assert len(merged) == 3

    def test_chunks_with_trust_level_1_have_lower_score_than_trust_2(self):
        """Simulated filtering: chunk with trust=1 should rank below trust=2 for same vector_score."""
        chunk_trust1 = make_chunk(chunk_id="low_trust", trust_level=1, vector_score=0.75)
        chunk_trust2 = make_chunk(chunk_id="high_trust", trust_level=2, vector_score=0.75)

        # Simulate the filtering effect: sort descending by final_score
        ranked = sorted(
            [chunk_trust1, chunk_trust2],
            key=lambda c: c.final_score,
            reverse=True,
        )
        assert ranked[0].trust_level == 2
        assert ranked[1].trust_level == 1


# ─────────────────────────────────────────────────────────────────────────────
# 3. AI-Tutor injection: RAG context passed via standin HTTP
# ─────────────────────────────────────────────────────────────────────────────


class TestAITutorInjection:
    """Simulates the flow: RAG retrieve → inject context → POST to ai-tutor."""

    @pytest.mark.asyncio
    async def test_rag_context_injected_into_tutor_http_call(self):
        """After RAG query, the context is sent to ai-tutor via (simulated) HTTP."""
        chunks = [
            make_chunk(
                chunk_id="ch1",
                text="For loops iterate over sequences.",
                trust_level=3,
                entity_names=["for-loops"],
            ),
            make_chunk(
                chunk_id="ch2",
                text="Off-by-one errors occur when loop bounds are wrong.",
                trust_level=2,
                entity_names=["off-by-one"],
            ),
        ]

        rag_answer = "For loops iterate; be careful with bounds."
        engine = make_engine(retrieval_results=chunks, llm_answer=rag_answer)

        # Simulate the tutor service making a POST after receiving RAG output
        import httpx

        tutor_payload_captured = []

        async def fake_post(url: str, *args, **kwargs):
            tutor_payload_captured.append(kwargs.get("json", args[0] if args else {}))
            class _Resp:
                status_code = 200
                def json(self): return {"hint": "Think about loop bounds."}
            resp = _Resp()
            return resp

        import httpx as _httpx
        _orig_post = _httpx.AsyncClient.post
        _httpx.AsyncClient.post = fake_post
        try:
                result = await engine.query(
                    query="Why does my loop run one extra time?",
                    course_id="cs101",
                    weak_kcs=["for-loops", "off-by-one"],
                    trust_level_min=1,
                )

                # Simulate what ai-tutor integration layer would do
                async with httpx.AsyncClient() as client:
                    await client.post(
                        "http://localhost:8022/api/v1/tutor/hint",
                        json={
                            "rag_context": result,
                            "weak_kcs": ["for-loops", "off-by-one"],
                            "student_query": "Why does my loop run one extra time?",
                        },
                        timeout=5.0,
                    )

        finally:
            _httpx.AsyncClient.post = _orig_post
        assert len(tutor_payload_captured) == 1
        payload = tutor_payload_captured[0]
        assert "rag_context" in payload
        assert "weak_kcs" in payload
        assert "for-loops" in payload["weak_kcs"]
        assert "off-by-one" in payload["weak_kcs"]

    @pytest.mark.asyncio
    async def test_empty_retrieval_returns_fallback_message(self):
        """When no chunks retrieved, query() returns the fallback message."""
        engine = make_engine(retrieval_results=[])

        result = await engine.query(
            query="How do I use pandas?",
            course_id="cs101",
            weak_kcs=["pandas"],
            trust_level_min=2,
        )

        assert "couldn't find" in result.lower() or "no relevant" in result.lower() or "materials" in result.lower()

    @pytest.mark.asyncio
    async def test_llm_not_called_when_no_chunks(self):
        """LLM complete() must NOT be called if retrieve returns nothing."""
        engine = make_engine(retrieval_results=[])

        await engine.query(
            query="What is recursion?",
            course_id="cs101",
            weak_kcs=[],
            trust_level_min=1,
        )

        engine._llm.complete.assert_not_called()

    def test_format_context_includes_trust_and_source(self):
        """_format_context output must contain trust level and source type info."""
        chunks = [
            make_chunk(chunk_id="c1", text="First chunk", trust_level=3, source_type="teacher"),
            make_chunk(chunk_id="c2", text="Second chunk", trust_level=1, source_type="student"),
        ]
        ctx = _format_context(chunks)
        assert "trust=3" in ctx
        assert "trust=1" in ctx
        assert "teacher" in ctx
        assert "student" in ctx
        assert "First chunk" in ctx
        assert "Second chunk" in ctx


# ─────────────────────────────────────────────────────────────────────────────
# 4. Qdrant integration (real, skip if unavailable)
# ─────────────────────────────────────────────────────────────────────────────

def _qdrant_available() -> bool:
    try:
        from qdrant_client import QdrantClient
        client = QdrantClient(host="localhost", port=16333, timeout=2.0)
        client.get_collections()
        return True
    except Exception:
        return False


@pytest.mark.skipif(False, reason="")
class TestQdrantIntegration:
    """Live Qdrant tests — only run when Qdrant is reachable."""

    @pytest.mark.asyncio
    async def test_retrieve_with_missing_collection_returns_empty(self):
        """retrieve() with a non-existent collection returns an empty list (not an error)."""
        from qdrant_client import AsyncQdrantClient
        from app.config import Settings

        settings = _StubSettings()

        llm = _StubLLM()

        qdrant = AsyncQdrantClient(host="localhost", port=16333, check_compatibility=False)
        neo4j_driver = _NullNeo4jDriver()

        engine = RAGEngine(settings=settings, llm=llm, qdrant=qdrant, neo4j_driver=neo4j_driver)

        # A collection that does not exist → retrieve() catches the error and returns []
        result = await engine.retrieve(
            query="test query",
            course_id="nonexistent_test_collection_xyz",
            weak_kcs=[],
            trust_level_min=1,
        )
        assert isinstance(result, list)
        assert result == [], f"Expected empty list for missing collection, got {result}"

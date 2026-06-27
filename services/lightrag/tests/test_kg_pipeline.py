"""Integration tests for the KG pipeline.

Connects to real Qdrant (localhost:16333).
LLM and TuGraph use plain Python stubs (no plain doubles).
"""
from __future__ import annotations

import json
import uuid
from typing import Any

import pytest
from qdrant_client import AsyncQdrantClient
from redis.asyncio import Redis

from app.config import Settings
from app.kg_pipeline import (
    KGPipeline,
    ChunkRecord,
    _parse_extraction_response,
    _split_paragraphs,
    _suffix_from_filename,
)

# ── Fixtures ──────────────────────────────────────────────────────────────────

@pytest.fixture(scope="module")
def settings() -> Settings:
    return Settings(
        QDRANT_HOST="localhost",
        QDRANT_REST_PORT=16333,
        REDIS_URL="redis://localhost:6379/0",
        ALIYUN_API_KEY="test-key",
        LLM_MODEL="qwen3.7-plus",
        EMBEDDING_MODEL="text-embedding-v4",
        QDRANT_VECTOR_SIZE=4,  # tiny vectors for tests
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


@pytest.fixture
def redis_client() -> Redis:
    """Per-test Redis client to avoid cross-loop issues."""
    import redis as sync_redis
    try:
        sync_redis.from_url("redis://localhost:6379/0", socket_connect_timeout=2).ping()
    except Exception:
        pytest.skip("Redis not available at localhost:6379")
    return Redis.from_url("redis://localhost:6379/0", decode_responses=True)


_KG_ENTITY_RESPONSE = json.dumps({
    "entities": [
        {"name": "List Comprehension", "type": "KnowledgeConcept", "description": "Concise way to create lists in Python"},
        {"name": "IndexError", "type": "ErrorType", "description": "Raised when index out of range"},
    ],
    "relations": [
        {"source": "List Comprehension", "target": "IndexError", "type": "SOLVES", "description": "Using list comprehension avoids index errors"},
    ],
})


class _KGCompleteSpy:
    def __init__(self):
        self._count = 0
    async def __call__(self, *a, **k):
        self._count += 1
        return _KG_ENTITY_RESPONSE
    def assert_called_once_call(self):
        assert self._count == 1, f"Expected 1 call, got {self._count}"
    def reset_call_count(self): self._count = 0


class _KGLLMStub:
    def __init__(self):
        self.complete = _KGCompleteSpy()

    async def embed(self, texts: list[str]) -> list[list[float]]:
        return [[0.1, 0.2, 0.3, 0.4] for _ in texts]

    async def stream(self, messages, **kwargs):
        yield _KG_ENTITY_RESPONSE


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
def llm_client(settings: Settings):
    return _KGLLMStub()


@pytest.fixture
def neo4j_driver_driver():
    return _NullNeo4jDriver()


@pytest.fixture
def pipeline(settings, llm_client, qdrant, neo4j_driver_driver, redis_client):
    return KGPipeline(
        settings=settings,
        llm=llm_client,
        qdrant=qdrant,
        neo4j_driver=neo4j_driver_driver,
        redis=redis_client,
    )


# ── Unit tests ────────────────────────────────────────────────────────────────

class TestParseExtractionResponse:
    def test_valid_json_parsed(self):
        raw = json.dumps(
            {
                "entities": [
                    {"name": "DataFrame", "type": "KnowledgeConcept", "description": "2D table"}
                ],
                "relations": [],
            }
        )
        graph = _parse_extraction_response(raw)
        assert len(graph.entities) == 1
        assert graph.entities[0]["name"] == "DataFrame"

    def test_fenced_json_stripped(self):
        raw = "```json\n" + json.dumps({"entities": [], "relations": []}) + "\n```"
        graph = _parse_extraction_response(raw)
        assert graph.entities == []
        assert graph.relations == []

    def test_invalid_entity_type_filtered(self):
        raw = json.dumps(
            {
                "entities": [
                    {"name": "Unknown", "type": "WeirdType", "description": "x"},
                    {"name": "For Loop", "type": "CodeExample", "description": "loop"},
                ],
                "relations": [],
            }
        )
        graph = _parse_extraction_response(raw)
        # Only CodeExample survives the type filter
        assert len(graph.entities) == 1
        assert graph.entities[0]["type"] == "CodeExample"

    def test_invalid_relation_type_filtered(self):
        raw = json.dumps(
            {
                "entities": [
                    {"name": "A", "type": "KnowledgeConcept", "description": ""},
                    {"name": "B", "type": "KnowledgeConcept", "description": ""},
                ],
                "relations": [
                    {"source": "A", "target": "B", "type": "INVENTED_TYPE", "description": ""},
                    {"source": "A", "target": "B", "type": "DEMONSTRATES", "description": "ok"},
                ],
            }
        )
        graph = _parse_extraction_response(raw)
        assert len(graph.relations) == 1
        assert graph.relations[0]["type"] == "DEMONSTRATES"

    def test_empty_response_returns_empty_graph(self):
        graph = _parse_extraction_response("")
        assert graph.entities == []
        assert graph.relations == []

    def test_malformed_json_returns_empty_graph(self):
        graph = _parse_extraction_response("not json at all !")
        assert graph.entities == []


class TestSplitParagraphs:
    def test_splits_on_blank_lines(self):
        text = "Para 1.\n\nPara 2.\n\nPara 3."
        result = _split_paragraphs(text)
        assert result == ["Para 1.", "Para 2.", "Para 3."]

    def test_filters_empty_paragraphs(self):
        text = "A\n\n\n\nB"
        result = _split_paragraphs(text)
        assert result == ["A", "B"]

    def test_single_paragraph(self):
        text = "No blank lines here."
        result = _split_paragraphs(text)
        assert result == ["No blank lines here."]


class TestSuffixFromFilename:
    def test_pdf_suffix(self):
        assert _suffix_from_filename("lecture.pdf") == ".pdf"

    def test_no_extension(self):
        assert _suffix_from_filename("README") == ".bin"

    def test_dot_in_name(self):
        assert _suffix_from_filename("notes.v2.txt") == ".txt"


# ── Integration tests (real Qdrant, simulated LLM + TuGraph) ─────────────────────

class TestKGPipelineIntegration:
    COURSE_ID = "test-kg-integration"
    COLLECTION = f"course_test-kg-integration_chunks"

    async def _cleanup_qdrant(self, qdrant: AsyncQdrantClient):
        try:
            await qdrant.delete_collection(self.COLLECTION)
        except Exception:
            pass

    @pytest.mark.asyncio
    async def test_chunk_text_produces_records(self, pipeline: KGPipeline):
        text = "\n\n".join([f"Paragraph {i} with some content." for i in range(10)])
        chunks = pipeline._chunk_text(
            text,
            course_id=self.COURSE_ID,
            trust_level=3,
            source_type="teacher",
            strategy="paragraph_semantic",
        )
        assert len(chunks) >= 1
        for c in chunks:
            assert c.course_id == self.COURSE_ID
            assert c.trust_level == 3
            assert c.chunk_id  # non-empty UUID
            assert c.text  # non-empty text

    @pytest.mark.asyncio
    async def test_extract_entities_calls_llm(self, pipeline: KGPipeline, llm_client):
        chunk = ChunkRecord(
            chunk_id=str(uuid.uuid4()),
            text="A list comprehension can raise IndexError if bounds are exceeded.",
            course_id=self.COURSE_ID,
            trust_level=3,
            source_type="teacher",
            chunk_index=0,
            total_chunks=1,
        )
        graph = await pipeline._extract_entities(chunk)
        llm_client.complete.assert_called_once_call()
        assert len(graph.entities) == 2
        assert any(e["type"] == "ErrorType" for e in graph.entities)

    @pytest.mark.asyncio
    async def test_ensure_qdrant_collection_creates_it(
        self, pipeline: KGPipeline, qdrant: AsyncQdrantClient
    ):
        await self._cleanup_qdrant(qdrant)
        await pipeline._ensure_qdrant_collection(self.COURSE_ID)
        info = await qdrant.get_collection(self.COLLECTION)
        # Collection exists and is in a valid state
        assert info.status is not None

    @pytest.mark.asyncio
    async def test_upsert_qdrant_stores_chunk(
        self, pipeline: KGPipeline, qdrant: AsyncQdrantClient
    ):
        # Ensure collection exists with correct vector size
        await self._cleanup_qdrant(qdrant)
        await pipeline._ensure_qdrant_collection(self.COURSE_ID)

        chunk = ChunkRecord(
            chunk_id=str(uuid.uuid4()),
            text="Python lists are mutable sequences.",
            course_id=self.COURSE_ID,
            trust_level=2,
            source_type="student",
            chunk_index=0,
            total_chunks=1,
        )
        from app.kg_pipeline import ExtractedGraph

        graph = ExtractedGraph(
            entities=[
                {"name": "Python List", "type": "KnowledgeConcept", "description": "mutable seq"}
            ],
            relations=[],
        )
        await pipeline._upsert_qdrant(chunk, graph)

        # Verify stored in Qdrant
        results, _ = await qdrant.scroll(
            collection_name=self.COLLECTION,
            limit=10,
            with_payload=True,
            with_vectors=False,
        )
        ids = [str(r.id) for r in results]
        assert chunk.chunk_id in ids

        # Check payload fields
        point = next(r for r in results if str(r.id) == chunk.chunk_id)
        assert point.payload["trust_level"] == 2
        assert point.payload["source_type"] == "student"
        assert "Python List" in point.payload["entity_names"]

    @pytest.mark.asyncio
    async def test_set_status_writes_to_redis(self, pipeline: KGPipeline, redis_client: Redis):
        track_id = str(uuid.uuid4())
        await pipeline._set_status(track_id, "extracting", 5, 12)
        raw = await redis_client.get(f"kg:track:{track_id}")
        assert raw is not None
        data = json.loads(raw)
        assert data["status"] == "extracting"
        assert data["chunks_count"] == 5
        assert data["nodes_extracted"] == 12

    @pytest.mark.asyncio
    async def test_full_pipeline_run(
        self,
        pipeline: KGPipeline,
        qdrant: AsyncQdrantClient,
        redis_client: Redis,
    ):
        """End-to-end test with a small text document (no file parsing)."""
        await self._cleanup_qdrant(qdrant)
        track_id = str(uuid.uuid4())

        # Patch _parse_document to skip actual Docling (no real file)
        sample_text = (
            "List comprehensions provide a concise way to create lists.\n\n"
            "They can raise IndexError if the source sequence is modified.\n\n"
            "Pandas DataFrames are 2D tabular data structures.\n\n"
            "The groupby method is used to group data for aggregation."
        )
        async def _fake_parse(self, *a, **k): return sample_text
        _orig = pipeline._parse_document
        import types
        pipeline._parse_document = types.MethodType(_fake_parse, pipeline)
        try:
                await pipeline.run(
                    file_bytes=b"dummy",
                    filename="lecture.txt",
                    course_id=self.COURSE_ID,
                    trust_level=3,
                    source_type="teacher",
                    chunking_strategy="paragraph_semantic",
                    track_id=track_id,
                )

        finally:
            pipeline._parse_document = _orig
        # Check final Redis status
        raw = await redis_client.get(f"kg:track:{track_id}")
        data = json.loads(raw)
        assert data["status"] == "processed"
        assert data["chunks_count"] > 0
        assert data["error_msg"] is None

        # Check Qdrant has points
        collection_info = await qdrant.get_collection(self.COLLECTION)
        assert (collection_info.points_count or 0) > 0

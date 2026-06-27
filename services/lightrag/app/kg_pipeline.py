"""KG generation pipeline.

Stages:
  1. Docling parse — convert uploaded file to markdown/plain text
  2. Paragraph-semantic chunking with configurable max tokens + overlap
  3. LLM entity/relation extraction (types: KnowledgeConcept, CodeExample, ErrorType;
     relations: PREREQUISITE_OF, DEMONSTRATES, SOLVES)
  4. TuGraph MERGE — upsert nodes + edges via neo4j bolt
  5. Qdrant upsert — chunk embeddings with trust_level payload
  6. Redis (Kvrocks) track status updates throughout

Track status JSON stored at key  kg:track:{track_id}
"""
from __future__ import annotations

import asyncio
import json
import math
import re
import time
import uuid
from dataclasses import dataclass, field
from typing import Any, Literal

SourceType = Literal["teacher", "student", "system"]

import structlog
from docling.document_converter import DocumentConverter
from neo4j import AsyncGraphDatabase, AsyncDriver
from qdrant_client import AsyncQdrantClient
from qdrant_client.models import (
    Distance,
    PointStruct,
    VectorParams,
)
from redis.asyncio import Redis

from .config import Settings
from .llm import LLMClient
from .observability import (
    get_tracer,
    get_kg_pipeline_latency,
    get_kg_nodes_extracted,
    get_kg_chunks_processed,
)

log = structlog.get_logger(__name__)

# ── Entity / relation types ────────────────────────────────────────────────────
ENTITY_TYPES = ("KnowledgeConcept", "CodeExample", "ErrorType")
RELATION_TYPES = ("PREREQUISITE_OF", "DEMONSTRATES", "SOLVES")

_ENTITY_TYPES_GUIDANCE = """\
Classify each entity using one of the following types:
- KnowledgeConcept: An abstract programming or data-analysis concept, theory, or principle
  (e.g., "list comprehension", "DataFrame", "gradient descent")
- CodeExample: A concrete code snippet, function, class, or library usage pattern
  (e.g., "pd.merge()", "for loop", "numpy.zeros")
- ErrorType: A Python exception, error condition, or common mistake
  (e.g., "IndexError", "NameError", "off-by-one error")
"""

_EXTRACTION_SYSTEM_PROMPT = """\
You are a Knowledge Graph Specialist for a Python programming and data analysis course.
Extract structured entities and relationships from the provided text chunk.

Entity types: KnowledgeConcept, CodeExample, ErrorType
Relation types: PREREQUISITE_OF, DEMONSTRATES, SOLVES

{entity_types_guidance}

Output ONE JSON object with this exact schema (no prose, no markdown fences):
{{
  "entities": [
    {{"name": "<entity_name>", "type": "<entity_type>", "description": "<concise description>"}}
  ],
  "relations": [
    {{"source": "<entity_name>", "target": "<entity_name>", "type": "<RELATION_TYPE>",
      "description": "<why this relation holds>"}}
  ]
}}

Rules:
- entity_name: title-cased, consistent across this document
- Only emit relation types from the approved list
- Only emit relations between entities you also declared in this response
- If nothing qualifies, return {{"entities": [], "relations": []}}
- NO trailing commas, valid JSON only
"""


@dataclass
class ChunkRecord:
    chunk_id: str
    text: str
    course_id: str
    trust_level: int
    source_type: SourceType
    chunk_index: int
    total_chunks: int


@dataclass
class ExtractedGraph:
    entities: list[dict[str, Any]] = field(default_factory=list)
    relations: list[dict[str, Any]] = field(default_factory=list)


class KGPipeline:
    def __init__(
        self,
        settings: Settings,
        llm: LLMClient,
        qdrant: AsyncQdrantClient,
        neo4j_driver: AsyncDriver,
        redis: Redis,
    ) -> None:
        self._settings = settings
        self._llm = llm
        self._qdrant = qdrant
        self._driver = neo4j_driver
        self._redis = redis
        self._converter = DocumentConverter()

    # ── Public entry point ────────────────────────────────────────────────────

    async def run(
        self,
        *,
        file_bytes: bytes,
        filename: str,
        course_id: str,
        trust_level: int,
        source_type: SourceType,
        chunking_strategy: str,
        track_id: str,
    ) -> None:
        """Full pipeline. Updates Redis status throughout."""
        # Validate source_type / trust_level contract
        if source_type == "teacher" and trust_level != 3:
            raise ValueError(
                f"teacher content must have trust_level=3, got {trust_level}"
            )
        if source_type == "student" and trust_level == 3:
            raise ValueError(
                "student content cannot have trust_level=3; "
                "only teacher content may claim that level"
            )
        tracer = get_tracer()
        with tracer.start_as_current_span("kg_pipeline.run") as span:
            span.set_attribute("course_id", course_id)
            span.set_attribute("trust_level", trust_level)
            span.set_attribute("source_type", source_type)
            t0 = time.monotonic()
            try:
                await self._set_status(track_id, "pending", 0, 0)

                # Stage 1 — parse
                text = await self._parse_document(file_bytes, filename)
                log.info("kg_pipeline.parsed", track_id=track_id, chars=len(text))

                # Stage 2 — chunk
                chunks = self._chunk_text(
                    text,
                    course_id=course_id,
                    trust_level=trust_level,
                    source_type=source_type,
                    strategy=chunking_strategy,
                )
                total = len(chunks)
                await self._set_status(track_id, "preprocessing", total, 0)
                log.info("kg_pipeline.chunked", track_id=track_id, chunks=total)

                counter_chunks = get_kg_chunks_processed()
                if counter_chunks:
                    counter_chunks.add(total, {"course_id": course_id})

                # Ensure Qdrant collection exists
                await self._ensure_qdrant_collection(course_id)

                # Stages 3-5 — per chunk
                all_entities_count = 0
                for i, chunk in enumerate(chunks, 1):
                    graph = await self._extract_entities(chunk)
                    if graph.entities:
                        await self._upsert_tugraph(graph, course_id=course_id, trust_level=trust_level)
                        all_entities_count += len(graph.entities)
                    await self._upsert_qdrant(chunk, graph)
                    if i % 5 == 0 or i == total:
                        await self._set_status(
                            track_id, "preprocessing", total, all_entities_count
                        )

                counter_nodes = get_kg_nodes_extracted()
                if counter_nodes:
                    counter_nodes.add(
                        all_entities_count, {"course_id": course_id}
                    )

                elapsed_ms = (time.monotonic() - t0) * 1000
                hist = get_kg_pipeline_latency()
                if hist:
                    hist.record(elapsed_ms, {"course_id": course_id})

                await self._set_status(
                    track_id, "processed", total, all_entities_count
                )
                log.info(
                    "kg_pipeline.done",
                    track_id=track_id,
                    chunks=total,
                    nodes=all_entities_count,
                    elapsed_ms=round(elapsed_ms),
                )
            except Exception as exc:
                log.error("kg_pipeline.error", track_id=track_id, error=str(exc))
                await self._set_status(
                    track_id, "failed", 0, 0, error_msg=str(exc)
                )

    # ── Stage 1: parse ─────────────────────────────────────────────────────────

    async def _parse_document(self, file_bytes: bytes, filename: str) -> str:
        """Use Docling to extract text from the uploaded document."""
        import tempfile
        import os

        with tempfile.NamedTemporaryFile(
            suffix=_suffix_from_filename(filename), delete=False
        ) as tmp:
            tmp.write(file_bytes)
            tmp_path = tmp.name

        try:
            result = await asyncio.to_thread(self._converter.convert, tmp_path)
            # Docling returns a DoclingDocument; export to markdown for clean text
            md = result.document.export_to_markdown()
            return md or ""
        except Exception as exc:
            log.warning(
                "docling_parse_failed", filename=filename, error=str(exc)
            )
            # Fallback: try plain UTF-8 decode
            return file_bytes.decode("utf-8", errors="replace")
        finally:
            try:
                os.unlink(tmp_path)
            except OSError:
                pass

    # ── Stage 2: chunk ─────────────────────────────────────────────────────────

    def _chunk_text(
        self,
        text: str,
        *,
        course_id: str,
        trust_level: int,
        source_type: str,
        strategy: str,
    ) -> list[ChunkRecord]:
        """Paragraph-semantic chunking respecting CHUNK_MAX_TOKENS."""
        paragraphs = _split_paragraphs(text)
        max_tokens = self._settings.CHUNK_MAX_TOKENS
        overlap = self._settings.CHUNK_OVERLAP_TOKENS

        # Rough token estimate: 1 token ≈ 4 chars (good enough for budget calc)
        def tok(s: str) -> int:
            return max(1, len(s) // 4)

        # Greedy merge paragraphs into chunks up to max_tokens
        chunks: list[str] = []
        current_parts: list[str] = []
        current_tokens = 0

        for para in paragraphs:
            para_tokens = tok(para)
            if current_tokens + para_tokens > max_tokens and current_parts:
                chunks.append("\n\n".join(current_parts))
                # Overlap: keep last ≈overlap tokens worth of content
                overlap_parts: list[str] = []
                budget = overlap
                for p in reversed(current_parts):
                    t = tok(p)
                    if budget <= 0:
                        break
                    overlap_parts.insert(0, p)
                    budget -= t
                current_parts = overlap_parts
                current_tokens = sum(tok(p) for p in current_parts)
            current_parts.append(para)
            current_tokens += para_tokens

        if current_parts:
            chunks.append("\n\n".join(current_parts))

        total = len(chunks)
        return [
            ChunkRecord(
                chunk_id=str(uuid.uuid4()),
                text=c,
                course_id=course_id,
                trust_level=trust_level,
                source_type=source_type,
                chunk_index=i,
                total_chunks=total,
            )
            for i, c in enumerate(chunks)
        ]

    # ── Stage 3: entity/relation extraction ────────────────────────────────────

    async def _extract_entities(self, chunk: ChunkRecord) -> ExtractedGraph:
        """Call LLM to extract entities and relations from a chunk."""
        system_prompt = _EXTRACTION_SYSTEM_PROMPT.format(
            entity_types_guidance=_ENTITY_TYPES_GUIDANCE
        )
        user_msg = (
            f"Extract entities and relations from this Python/data-analysis text:\n\n"
            f"---\n{chunk.text[:3000]}\n---"
        )
        tracer = get_tracer()
        with tracer.start_as_current_span("kg.extract_entities") as span:
            span.set_attribute("chunk_id", chunk.chunk_id)
            try:
                raw = await self._llm.complete(
                    messages=[
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": user_msg},
                    ],
                    temperature=self._settings.ENTITY_EXTRACT_TEMPERATURE,
                    max_tokens=1024,
                )
                return _parse_extraction_response(raw)
            except Exception as exc:
                log.warning(
                    "entity_extraction_failed",
                    chunk_id=chunk.chunk_id,
                    error=str(exc),
                )
                return ExtractedGraph()

    # ── Stage 4: TuGraph upsert ────────────────────────────────────────────────

    async def _upsert_tugraph(
        self, graph: ExtractedGraph, *, course_id: str, trust_level: int = 1
    ) -> None:
        """MERGE nodes and edges into TuGraph via neo4j bolt."""
        tracer = get_tracer()
        with tracer.start_as_current_span("kg.tugraph_upsert"):
            async with self._driver.session(
                database=self._settings.TUGRAPH_DATABASE
            ) as session:
                # Upsert entities
                for ent in graph.entities:
                    await session.run(
                        """
                        MERGE (n:KnowledgeNode {name: $name, course_id: $course_id})
                        ON CREATE SET
                            n.entity_type = $entity_type,
                            n.description = $description,
                            n.trust_level = $trust_level,
                            n.created_at = timestamp()
                        ON MATCH SET
                            n.description = CASE WHEN $trust_level >= coalesce(n.trust_level, 0) THEN $description ELSE n.description END,
                            n.entity_type = CASE WHEN $trust_level >= coalesce(n.trust_level, 0) THEN $entity_type ELSE n.entity_type END,
                            n.trust_level = CASE WHEN $trust_level >= coalesce(n.trust_level, 0) THEN $trust_level ELSE n.trust_level END
                        """,
                        name=ent["name"],
                        course_id=course_id,
                        entity_type=ent.get("type", "KnowledgeConcept"),
                        description=ent.get("description", ""),
                        trust_level=trust_level,
                    )

                # Upsert relations
                for rel in graph.relations:
                    rel_type = rel.get("type", "PREREQUISITE_OF")
                    # neo4j bolt does not support dynamic relationship types in MERGE;
                    # we branch on the three known types
                    if rel_type == "PREREQUISITE_OF":
                        cypher = """
                            MATCH (a:KnowledgeNode {name: $src, course_id: $cid})
                            MATCH (b:KnowledgeNode {name: $tgt, course_id: $cid})
                            MERGE (a)-[r:PREREQUISITE_OF]->(b)
                            ON CREATE SET r.description = $desc, r.created_at = timestamp()
                            ON MATCH SET r.description = $desc
                        """
                    elif rel_type == "DEMONSTRATES":
                        cypher = """
                            MATCH (a:KnowledgeNode {name: $src, course_id: $cid})
                            MATCH (b:KnowledgeNode {name: $tgt, course_id: $cid})
                            MERGE (a)-[r:DEMONSTRATES]->(b)
                            ON CREATE SET r.description = $desc, r.created_at = timestamp()
                            ON MATCH SET r.description = $desc
                        """
                    else:  # SOLVES
                        cypher = """
                            MATCH (a:KnowledgeNode {name: $src, course_id: $cid})
                            MATCH (b:KnowledgeNode {name: $tgt, course_id: $cid})
                            MERGE (a)-[r:SOLVES]->(b)
                            ON CREATE SET r.description = $desc, r.created_at = timestamp()
                            ON MATCH SET r.description = $desc
                        """
                    await session.run(
                        cypher,
                        src=rel["source"],
                        tgt=rel["target"],
                        cid=course_id,
                        desc=rel.get("description", ""),
                    )

    # ── Stage 5: Qdrant upsert ─────────────────────────────────────────────────

    async def _ensure_qdrant_collection(self, course_id: str) -> None:
        collection_name = f"course_{course_id}_chunks"
        tracer = get_tracer()
        with tracer.start_as_current_span("qdrant.ensure_collection"):
            try:
                await self._qdrant.get_collection(collection_name)
            except Exception:
                await self._qdrant.create_collection(
                    collection_name=collection_name,
                    vectors_config=VectorParams(
                        size=self._settings.QDRANT_VECTOR_SIZE,
                        distance=Distance.COSINE,
                    ),
                )
                log.info("qdrant.collection_created", collection=collection_name)

    async def _upsert_qdrant(
        self, chunk: ChunkRecord, graph: ExtractedGraph
    ) -> None:
        """Embed chunk text and upsert to Qdrant with trust_level payload.

        trust_level < 2 means unreviewed student content that must NOT pollute
        the vector store — it has not been validated by a teacher and could
        degrade retrieval quality or introduce misinformation.  We skip the
        embed + upsert entirely for such chunks.
        """
        if chunk.trust_level < 2:  # pending = unreviewed student content
            log.info(
                "qdrant.upsert_skipped_low_trust",
                chunk_id=chunk.chunk_id,
                trust_level=chunk.trust_level,
                source_type=chunk.source_type,
                reason="trust_level<2 (unreviewed student content) excluded from vector store",
            )
            return

        collection_name = f"course_{chunk.course_id}_chunks"
        tracer = get_tracer()
        with tracer.start_as_current_span("qdrant.upsert_chunk") as span:
            span.set_attribute("chunk_id", chunk.chunk_id)
            span.set_attribute("collection", collection_name)
            try:
                vectors = await self._llm.embed([chunk.text])
                embedding = vectors[0]

                entity_names = [e["name"] for e in graph.entities]
                point = PointStruct(
                    id=chunk.chunk_id,
                    vector=embedding,
                    payload={
                        "text": chunk.text,
                        "course_id": chunk.course_id,
                        "trust_level": chunk.trust_level,
                        "source_type": chunk.source_type,
                        "chunk_index": chunk.chunk_index,
                        "total_chunks": chunk.total_chunks,
                        "entity_names": entity_names,
                        # entity_type field holds the most prominent type
                        "entity_type": graph.entities[0]["type"]
                        if graph.entities
                        else None,
                    },
                )
                await self._qdrant.upsert(
                    collection_name=collection_name, points=[point]
                )
            except Exception as exc:
                log.error(
                    "qdrant_upsert_failed",
                    chunk_id=chunk.chunk_id,
                    error=str(exc),
                )
                raise

    # ── Redis status helpers ────────────────────────────────────────────────────

    async def _set_status(
        self,
        track_id: str,
        status: str,
        chunks_count: int,
        nodes_extracted: int,
        error_msg: str | None = None,
    ) -> None:
        key = f"kg:track:{track_id}"
        payload = {
            "status": status,
            "chunks_count": chunks_count,
            "nodes_extracted": nodes_extracted,
            "error_msg": error_msg,
        }
        await self._redis.set(key, json.dumps(payload), ex=86400)  # 24h TTL


# ── Module-level singleton ────────────────────────────────────────────────────
_pipeline: KGPipeline | None = None


def init_kg_pipeline(
    settings: Settings,
    llm: LLMClient,
    qdrant: AsyncQdrantClient,
    neo4j_driver: AsyncDriver,
    redis: Redis,
) -> KGPipeline:
    global _pipeline
    _pipeline = KGPipeline(
        settings=settings,
        llm=llm,
        qdrant=qdrant,
        neo4j_driver=neo4j_driver,
        redis=redis,
    )
    return _pipeline


def get_kg_pipeline() -> KGPipeline:
    if _pipeline is None:
        raise RuntimeError(
            "KGPipeline not initialised — call init_kg_pipeline() first"
        )
    return _pipeline


# ── Helpers ───────────────────────────────────────────────────────────────────

def _suffix_from_filename(filename: str) -> str:
    parts = filename.rsplit(".", 1)
    return f".{parts[-1]}" if len(parts) == 2 else ".bin"


def _split_paragraphs(text: str) -> list[str]:
    """Split text on blank lines, filter empty paragraphs."""
    raw = re.split(r"\n{2,}", text)
    return [p.strip() for p in raw if p.strip()]


def _parse_extraction_response(raw: str) -> ExtractedGraph:
    """Parse the JSON blob returned by the extraction LLM."""
    # Strip possible markdown fences
    text = raw.strip()
    text = re.sub(r"^```(?:json)?\s*", "", text)
    text = re.sub(r"\s*```$", "", text)
    try:
        data = json.loads(text)
    except json.JSONDecodeError:
        # Try to find first {...} object in the response
        match = re.search(r"\{.*\}", text, re.DOTALL)
        if match:
            try:
                data = json.loads(match.group(0))
            except json.JSONDecodeError:
                log.warning("extraction_json_parse_failed", raw_snippet=text[:200])
                return ExtractedGraph()
        else:
            return ExtractedGraph()

    entities = []
    for e in data.get("entities", []):
        if not isinstance(e, dict):
            continue
        name = str(e.get("name", "")).strip()
        etype = str(e.get("type", "KnowledgeConcept")).strip()
        if name and etype in ENTITY_TYPES:
            entities.append(
                {
                    "name": name,
                    "type": etype,
                    "description": str(e.get("description", "")).strip(),
                }
            )

    relations = []
    for r in data.get("relations", []):
        if not isinstance(r, dict):
            continue
        src = str(r.get("source", "")).strip()
        tgt = str(r.get("target", "")).strip()
        rtype = str(r.get("type", "")).strip().upper()
        if src and tgt and rtype in RELATION_TYPES:
            relations.append(
                {
                    "source": src,
                    "target": tgt,
                    "type": rtype,
                    "description": str(r.get("description", "")).strip(),
                }
            )

    return ExtractedGraph(entities=entities, relations=relations)

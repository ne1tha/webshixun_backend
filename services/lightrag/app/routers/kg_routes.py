"""KG (knowledge graph) endpoints.

Routes:
  POST /api/v1/kg/upload-material
  GET  /api/v1/kg/status/{track_id}
  GET  /api/v1/kg/graph
  GET  /api/v1/kg/learner-map/{student_id}
"""
from __future__ import annotations

import json
import uuid
from typing import Annotated, Literal

import structlog
from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    File,
    Form,
    HTTPException,
    Query,
    UploadFile,
    status,
)
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from ..config import Settings, get_settings
from ..kg_pipeline import get_kg_pipeline
from ..rag_engine import get_rag_engine
from ..security import CurrentPrincipal, Principal, require_jwt, require_roles

log = structlog.get_logger(__name__)

router = APIRouter(prefix="/api/v1/kg", tags=["knowledge-graph"])

_db_engine = None
_db_sessions: async_sessionmaker | None = None


# ── Dependency stubs — overridden at app init via app.dependency_overrides ────

async def _get_redis_client():
    """Returns the Redis client. Overridden in main.py after startup."""
    raise NotImplementedError("Override this dependency at app init time")


async def _get_neo4j_driver():
    """Returns the neo4j async driver. Overridden in main.py after startup."""
    raise NotImplementedError("Override this dependency at app init time")


def _get_db_sessions(settings: Settings) -> async_sessionmaker:
    global _db_engine, _db_sessions
    if _db_engine is None:
        _db_engine = create_async_engine(settings.DATABASE_URL, pool_pre_ping=True)
        _db_sessions = async_sessionmaker(_db_engine, expire_on_commit=False)
    return _db_sessions


# ── Response models ───────────────────────────────────────────────────────────

class UploadMaterialResponse(BaseModel):
    track_id: str
    status: str = "queued"
    message: str = "Material processing started"
    estimated_nodes: int = -1  # -1 = unknown until pipeline completes


class TrackStatusResponse(BaseModel):
    track_id: str
    doc_status: Literal["pending", "preprocessing", "processed", "failed"]
    chunks_count: int
    nodes_extracted: int
    error_msg: str | None


class GraphNode(BaseModel):
    id: str
    name: str
    entity_type: str
    description: str | None
    course_id: str
    mastery_prob: float | None = None
    bloom_level: str | None = None  # remember/understand/apply/analyze/evaluate/create


class GraphEdge(BaseModel):
    src_id: str
    tgt_id: str
    relation_type: str
    description: str | None
    weight: float = 1.0
    keywords: list[str] = Field(default_factory=list)


class KGGraphResponse(BaseModel):
    course_id: str
    nodes: list[GraphNode]
    edges: list[GraphEdge]
    total_nodes: int
    total_edges: int


class ContributeNodeRequest(BaseModel):
    student_id: str | None = None
    course_id: str
    concept_name: str = Field(..., min_length=1, max_length=200)
    entity_type: str = Field(default="KnowledgeConcept")
    description: str = Field(..., min_length=10, max_length=2000)
    related_kc_ids: list[uuid.UUID] = Field(
        default_factory=list,
        description="Knowledge concept IDs this contribution relates to",
    )
    source_reference: str = Field(default="", max_length=1000)


class ContributeNodeResponse(BaseModel):
    entity_name: str
    status: Literal["pending_review", "approved"]
    confidence: float
    message: str


class LearnerKCState(BaseModel):
    kc_name: str
    entity_type: str
    mastery: float | None = None  # filled when pykt integration available
    last_seen_at: str | None = None


class LearnerMapResponse(BaseModel):
    student_id: str
    course_id: str
    nodes: list[LearnerKCState]
    edges: list[GraphEdge]


# ── Endpoints ─────────────────────────────────────────────────────────────────

@router.post(
    "/upload-material",
    response_model=UploadMaterialResponse,
    status_code=status.HTTP_202_ACCEPTED,
    summary="Upload course material for KG processing",
)
async def upload_material(
    background_tasks: BackgroundTasks,
    _principal: Principal = Depends(require_roles("teacher", "admin")),
    file: UploadFile = File(...),
    course_id: str = Form(...),
    trust_level: int = Form(default=1, ge=1, le=3),
    source_type: Literal["teacher", "student_approved", "student_pending"] = Form(default="teacher"),
    chunking_strategy: str = Form(default="paragraph_semantic"),
    redis=Depends(_get_redis_client),
):
    """
    Accepts multipart upload and enqueues KG pipeline as a background task.

    trust_level: 1=student, 2=reviewed_student, 3=teacher
    source_type: teacher | student | system
    chunking_strategy: paragraph_semantic (default) | fixed_size
    """
    if not file.filename:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="filename is required",
        )

    allowed_types = {
        "application/pdf",
        "text/plain",
        "text/markdown",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "application/msword",
        "application/octet-stream",
    }
    if file.content_type and file.content_type not in allowed_types:
        log.warning(
            "upload.unsupported_content_type",
            content_type=file.content_type,
            filename=file.filename,
        )
        # We allow it through — Docling will handle unsupported formats gracefully

    _MAX_FILE_BYTES = 100 * 1024 * 1024  # 100 MB
    _CHUNK_SIZE = 1024 * 1024  # 1 MB
    chunks: list[bytes] = []
    total = 0
    while True:
        chunk = await file.read(_CHUNK_SIZE)
        if not chunk:
            break
        total += len(chunk)
        if total > _MAX_FILE_BYTES:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail="File exceeds 100 MB limit",
            )
        chunks.append(chunk)
    file_bytes = b"".join(chunks)

    # Derive trust_level from source_type (caller-provided trust_level is overridden)
    _trust_map = {"teacher": 3, "student_approved": 2, "student_pending": 1}
    trust_level = _trust_map[source_type]

    track_id = str(uuid.uuid4())

    # Set initial Redis status immediately so GET /status returns fast
    initial_status = json.dumps(
        {
            "status": "queued",
            "chunks_count": 0,
            "nodes_extracted": 0,
            "error_msg": None,
        }
    )
    await redis.set(f"kg:track:{track_id}", initial_status, ex=86400)

    # Map route source_type to pipeline's SourceType (teacher | student | system)
    _pipeline_source_type = "teacher" if source_type == "teacher" else "student"

    # Dispatch as background task (non-blocking)
    pipeline = get_kg_pipeline()
    background_tasks.add_task(
        pipeline.run,
        file_bytes=file_bytes,
        filename=file.filename,
        course_id=course_id,
        trust_level=trust_level,
        source_type=_pipeline_source_type,
        chunking_strategy=chunking_strategy,
        track_id=track_id,
    )

    log.info(
        "kg.upload_queued",
        track_id=track_id,
        course_id=course_id,
        filename=file.filename,
        trust_level=trust_level,
    )
    return UploadMaterialResponse(track_id=track_id)


@router.get(
    "/status/{track_id}",
    response_model=TrackStatusResponse,
    summary="Poll KG pipeline processing status",
)
async def get_kg_status(
    track_id: str,
    _principal: Principal = Depends(require_jwt),
    redis=Depends(_get_redis_client),
):
    key = f"kg:track:{track_id}"
    raw = await redis.get(key)
    if raw is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"track_id {track_id!r} not found or expired",
        )
    try:
        data = json.loads(raw)
    except (json.JSONDecodeError, TypeError):
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Corrupt status record",
        )
    raw_status = str(data.get("status", "pending"))
    status_map = {
        "queued": "pending",
        "pending": "pending",
        "running": "preprocessing",
        "processing": "preprocessing",
        "preprocessing": "preprocessing",
        "completed": "processed",
        "processed": "processed",
        "failed": "failed",
        "error": "failed",
    }
    return TrackStatusResponse(
        track_id=track_id,
        doc_status=status_map.get(raw_status, "pending"),
        chunks_count=data.get("chunks_count", 0),
        nodes_extracted=data.get("nodes_extracted", 0),
        error_msg=data.get("error_msg"),
    )


@router.get(
    "/graph",
    response_model=KGGraphResponse,
    summary="Retrieve subgraph for a course (BFS up to max_depth)",
)
async def get_kg_graph(
    course_id: str = Query(...),
    label: str | None = Query(None, description="Filter nodes by label/entity_type"),
    max_depth: int = Query(default=2, ge=1, le=5),
    max_nodes: int = Query(default=100, ge=1, le=500),
    student_id: str | None = Query(None, description="Optional — personalise node weights"),
    neo4j_driver=Depends(_get_neo4j_driver),
    settings: Settings = Depends(get_settings),
    _principal: Principal = Depends(require_jwt),
):
    """Returns a bounded course subgraph by expanding relationships up to max_depth."""
    try:
        async with neo4j_driver.session(
            database=settings.TUGRAPH_DATABASE
        ) as session:
            traversal = f"[*0..{max_depth}]"
            if label is not None:
                node_cypher = f"""
                    MATCH (seed)-{traversal}-(n)
                    WHERE seed.course_id = $cid AND n.course_id = $cid AND seed.entity_type = $label
                    RETURN DISTINCT n.name AS name, n.entity_type AS entity_type,
                           n.description AS description, n.bloom_level AS bloom_level
                    LIMIT {max_nodes}
                """
                params: dict = {"cid": course_id, "label": label}
            else:
                node_cypher = f"""
                    MATCH (seed)-{traversal}-(n)
                    WHERE seed.course_id = $cid AND n.course_id = $cid
                    RETURN DISTINCT n.name AS name, n.entity_type AS entity_type,
                           n.description AS description, n.bloom_level AS bloom_level
                    LIMIT {max_nodes}
                """
                params = {"cid": course_id}
            node_result = await session.run(node_cypher, params)
            node_names = set()
            nodes: list[GraphNode] = []
            async for rec in node_result:
                name = rec["name"]
                node_names.add(name)
                nodes.append(
                    GraphNode(
                        id=name,
                        name=name,
                        entity_type=rec["entity_type"] or "KnowledgeConcept",
                        description=rec["description"],
                        course_id=course_id,
                        bloom_level=rec["bloom_level"],
                    )
                )

            edges: list[GraphEdge] = []
            if node_names:
                edge_cypher = f"""
                    MATCH (a)-[r]->(b)
                    WHERE a.course_id = $cid AND b.course_id = $cid
                      AND a.name IN $names AND b.name IN $names
                    RETURN a.name AS src, b.name AS tgt,
                           type(r) AS rel_type, r.description AS description
                    LIMIT {max_nodes * 3}
                """
                edge_result = await session.run(
                    edge_cypher,
                    {"cid": course_id, "names": list(node_names)},
                )
                async for rec in edge_result:
                    edges.append(
                        GraphEdge(
                            src_id=rec["src"],
                            tgt_id=rec["tgt"],
                            relation_type=rec["rel_type"],
                            description=rec["description"],
                        )
                    )

    except Exception as exc:
        log.error("kg_routes.graph_query_failed", error=str(exc), course_id=course_id)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="TuGraph query failed",
        )

    return KGGraphResponse(
        course_id=course_id,
        nodes=nodes,
        edges=edges,
        total_nodes=len(nodes),
        total_edges=len(edges),
    )


@router.post(
    "/contribute-node",
    response_model=ContributeNodeResponse,
    status_code=status.HTTP_202_ACCEPTED,
    summary="Student contributes a knowledge node (reputation gate)",
)
async def contribute_node(
    request: ContributeNodeRequest,
    neo4j_driver=Depends(_get_neo4j_driver),
    principal: Principal = Depends(require_jwt),
    settings: Settings = Depends(get_settings),
):
    # Reputation gate: only students with role=="student" need reputation check
    # Teachers/admins bypass gate
    if principal.role == "student":
        # trust_level 1 = pending, must be reviewed before entering main graph
        trust_level = 1
        node_status = "pending_review"
        message = "Node submitted for teacher review. It will be visible after approval."
    else:
        trust_level = 3
        node_status = "approved"
        message = "Node merged into knowledge graph."
    confidence = min(1.0, trust_level / 3.0)

    if request.student_id and principal.role == "student" and request.student_id != principal.student_id:
        raise HTTPException(status_code=403, detail="无权代表其他学生贡献知识节点")

    if request.entity_type not in ("KnowledgeConcept", "CodeExample", "ErrorType"):
        raise HTTPException(status_code=400, detail=f"Invalid entity_type: {request.entity_type}")

    try:
        async with neo4j_driver.session(database=settings.TUGRAPH_DATABASE) as session:
            await session.run(
                """
                MERGE (n:KnowledgeNode {name: $name, course_id: $cid})
                ON CREATE SET
                    n.entity_type = $entity_type,
                    n.description = $description,
                    n.trust_level = $trust_level,
                    n.created_by = $student_id,
                    n.review_status = $review_status,
                    n.source_reference = $source_reference,
                    n.confidence = $confidence,
                    n.created_at = timestamp()
                ON MATCH SET
                    n.description = CASE WHEN $trust_level >= n.trust_level THEN $description ELSE n.description END
                """,
                {
                    "name": request.concept_name,
                    "cid": request.course_id,
                    "entity_type": request.entity_type,
                    "description": request.description,
                    "trust_level": trust_level,
                    "student_id": principal.student_id,
                    "review_status": node_status,
                    "source_reference": request.source_reference,
                    "confidence": confidence,
                },
            )
            # Add relations to existing nodes if specified
            for related_id in request.related_kc_ids[:10]:  # cap at 10
                await session.run(
                    """
                    MATCH (a) WHERE a.name = $src AND a.course_id = $cid
                    MATCH (b) WHERE b.name = $tgt AND b.course_id = $cid
                    MERGE (a)-[r:PREREQUISITE_OF]->(b)
                    ON CREATE SET r.description = "contributed", r.created_at = timestamp()
                    """,
                    {"src": request.concept_name, "tgt": str(related_id), "cid": request.course_id},
                )
    except Exception as exc:
        log.error("contribute_node.failed", error=str(exc))
        raise HTTPException(status_code=503, detail="TuGraph write failed")

    return ContributeNodeResponse(
        entity_name=request.concept_name,
        status=node_status,
        confidence=confidence,
        message=message,
    )


@router.get(
    "/learner-map/{student_id}",
    response_model=LearnerMapResponse,
    summary="Get personalised knowledge-concept map for a student",
)
async def get_learner_map(
    student_id: str,
    course_id: str = Query(...),
    kc_filter: Literal["all", "weak", "strong"] = Query(
        "all",
        description="Filter by mastery band: all, weak (<0.6), or strong (>=0.6)",
    ),
    neo4j_driver=Depends(_get_neo4j_driver),
    principal: Principal = Depends(require_jwt),
    settings: Settings = Depends(get_settings),
):
    """
    Returns KnowledgeNodes for the course, optionally filtered by mastery band.
    """
    # Ownership: students can only see their own map
    if principal.role == "student" and principal.student_id != student_id:
        raise HTTPException(status_code=403, detail="无权访问其他学生的学习地图")
    try:
        mastery_by_name: dict[str, tuple[float | None, str | None]] = {}
        try:
            uuid.UUID(student_id)
            uuid.UUID(course_id)
            ids_are_uuid = True
        except ValueError:
            ids_are_uuid = False

        if ids_are_uuid:
            session_factory = _get_db_sessions(settings)
            async with session_factory() as db:
                result = await db.execute(
                    text(
                        """
                        SELECT kc.name,
                               ls.mastery_prob,
                               ls.last_review_at
                        FROM knowledge_concept kc
                        LEFT JOIN learner_state ls
                          ON ls.kc_id = kc.id AND ls.student_id = :student_id
                        WHERE kc.course_id = :course_id
                        """
                    ),
                    {"student_id": student_id, "course_id": course_id},
                )
                for row in result.fetchall():
                    mastery = float(row.mastery_prob) if row.mastery_prob is not None else None
                    last_seen = row.last_review_at.isoformat() if row.last_review_at else None
                    mastery_by_name[row.name] = (mastery, last_seen)

        if kc_filter == "weak":
            selected_names = {
                name for name, (mastery, _last_seen) in mastery_by_name.items()
                if mastery is not None and mastery < 0.6
            }
        elif kc_filter == "strong":
            selected_names = {
                name for name, (mastery, _last_seen) in mastery_by_name.items()
                if mastery is not None and mastery >= 0.6
            }
        else:
            selected_names = set(mastery_by_name.keys())

        async with neo4j_driver.session(
            database=settings.TUGRAPH_DATABASE
        ) as session:
            if kc_filter != "all":
                cypher = """
                    MATCH (n)
                    WHERE n.course_id = $cid AND n.name IN $names
                    RETURN n.name AS name, n.entity_type AS entity_type
                    LIMIT 200
                """
                result = await session.run(cypher, {"cid": course_id, "names": list(selected_names)})
            else:
                cypher = """
                    MATCH (n)
                    WHERE n.course_id = $cid
                    RETURN n.name AS name, n.entity_type AS entity_type
                    LIMIT 200
                """
                result = await session.run(cypher, {"cid": course_id})
            nodes: list[LearnerKCState] = []
            node_names: set[str] = set()
            async for rec in result:
                mastery, last_seen = mastery_by_name.get(rec["name"], (None, None))
                nodes.append(
                    LearnerKCState(
                        kc_name=rec["name"],
                        entity_type=rec["entity_type"] or "KnowledgeConcept",
                        mastery=mastery,
                        last_seen_at=last_seen,
                    )
                )
                node_names.add(rec["name"])

            edges: list[GraphEdge] = []
            if node_names:
                edge_result = await session.run(
                    """
                    MATCH (a)-[r]->(b)
                    WHERE a.course_id = $cid AND b.course_id = $cid
                      AND a.name IN $names AND b.name IN $names
                    RETURN a.name AS src, b.name AS tgt, type(r) AS rel_type, r.description AS description
                    LIMIT 600
                    """,
                    {"cid": course_id, "names": list(node_names)},
                )
                async for rec in edge_result:
                    edges.append(
                        GraphEdge(
                            src_id=rec["src"],
                            tgt_id=rec["tgt"],
                            relation_type=rec["rel_type"],
                            description=rec["description"],
                        )
                    )
    except Exception as exc:
        log.error(
            "kg_routes.learner_map_failed",
            error=str(exc),
            student_id=student_id,
            course_id=course_id,
        )
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="TuGraph query failed",
        )

    return LearnerMapResponse(
        student_id=student_id,
        course_id=course_id,
        nodes=nodes,
        edges=edges,
    )

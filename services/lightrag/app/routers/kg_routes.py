"""KG (knowledge graph) endpoints.

Routes:
  POST /api/v1/kg/materials              — upload course material (replaces /upload-material)
  POST /api/v1/kg/upload-material        — legacy alias (kept for backward compat)
  GET  /api/v1/kg/materials              — list materials for a course with processing status
  GET  /api/v1/kg/materials/{material_id}/kcs — knowledge concepts extracted from a material
  DELETE /api/v1/kg/materials/{material_id}   — delete material + cascade KCs
  GET  /api/v1/kg/status/{track_id}      — poll legacy track_id status (Redis)
  GET  /api/v1/kg/graph
  GET  /api/v1/kg/learner-map/{student_id}

Supported file formats: .pdf .docx .pptx .md .txt .py .ipynb
Single-file limit: 50 MB
Batch limit: 10 files per request (batch endpoint not yet implemented — use sequential calls)
"""
from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone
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
from ..utils.obs_client import OBSClientError, get_obs_client

log = structlog.get_logger(__name__)

router = APIRouter(prefix="/api/v1/kg", tags=["knowledge-graph"])

_db_engine = None
_db_sessions: async_sessionmaker | None = None

# ── Allowed file formats ───────────────────────────────────────────────────────
_ALLOWED_EXTENSIONS: frozenset[str] = frozenset(
    {"pdf", "docx", "pptx", "md", "txt", "py", "ipynb"}
)
_ALLOWED_CONTENT_TYPES: frozenset[str] = frozenset({
    "application/pdf",
    "text/plain",
    "text/markdown",
    "text/x-python",
    "text/x-python-script",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "application/json",        # .ipynb is JSON
    "application/octet-stream",  # browsers often set this for .py/.ipynb
    "application/x-ipynb+json",
})
_MAX_FILE_BYTES: int = 50 * 1024 * 1024  # 50 MB (task spec)
_LEGACY_MAX_FILE_BYTES: int = 100 * 1024 * 1024  # 100 MB kept for old endpoint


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


async def _ensure_material_table(settings: Settings) -> None:
    """Create course_material table if it does not exist.

    Called lazily from endpoints that need it.  DDL is idempotent.
    openGauss supports standard CREATE TABLE IF NOT EXISTS.
    """
    session_factory = _get_db_sessions(settings)
    async with session_factory() as db:
        await db.execute(text("""
            CREATE TABLE IF NOT EXISTS course_material (
                id          UUID        PRIMARY KEY,
                course_id   UUID        NOT NULL,
                track_id    VARCHAR(64) NOT NULL,
                filename    VARCHAR(512) NOT NULL,
                obs_key     VARCHAR(1024),
                file_size   BIGINT      NOT NULL DEFAULT 0,
                source_type VARCHAR(30) NOT NULL DEFAULT 'teacher',
                trust_level INTEGER     NOT NULL DEFAULT 3,
                proc_status VARCHAR(20) NOT NULL DEFAULT 'pending',
                error_message TEXT,
                uploaded_by VARCHAR(128) NOT NULL,
                created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )
        """))
        await db.execute(text(
            "CREATE INDEX IF NOT EXISTS idx_course_material_course "
            "ON course_material (course_id)"
        ))
        await db.commit()
        log.debug("course_material.table_ensured")


# ── Response models ───────────────────────────────────────────────────────────

class UploadMaterialResponse(BaseModel):
    track_id: str
    material_id: str | None = None  # None on legacy endpoint; set on /materials
    status: str = "queued"
    message: str = "Material processing started"
    estimated_nodes: int = -1  # -1 = unknown until pipeline completes


class MaterialStatus(BaseModel):
    """Processing status for a course material record."""
    material_id: str
    course_id: str
    filename: str
    file_size: int
    source_type: str
    trust_level: int
    proc_status: Literal["pending", "processing", "completed", "failed"]
    error_message: str | None = None
    uploaded_by: str
    created_at: str
    updated_at: str
    track_id: str


class MaterialListResponse(BaseModel):
    items: list[MaterialStatus]
    total: int
    course_id: str


class KCItem(BaseModel):
    """A knowledge concept extracted from a material (from TuGraph)."""
    name: str
    entity_type: Literal["KnowledgeConcept", "CodeExample", "ErrorType"]
    description: str | None = None
    bloom_level: str | None = None
    trust_level: int | None = None


class MaterialKCsResponse(BaseModel):
    material_id: str
    course_id: str
    filename: str
    total: int
    kcs: list[KCItem]


class FileValidationError(BaseModel):
    file_name: str
    reason: str
    allowed_formats: list[str] = Field(
        default_factory=lambda: sorted(_ALLOWED_EXTENSIONS)
    )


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

def _validate_file_extension(filename: str) -> str | None:
    """Return the lowercase extension, or raise HTTPException 422 if not allowed."""
    if not filename:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=FileValidationError(
                file_name=filename,
                reason="filename is empty",
            ).model_dump(),
        )
    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    if ext not in _ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=FileValidationError(
                file_name=filename,
                reason=f"format '.{ext}' is not supported" if ext else "no file extension",
            ).model_dump(),
        )
    return ext


async def _read_file_with_limit(file: UploadFile, max_bytes: int) -> bytes:
    """Stream-read UploadFile, raising HTTP 413 if max_bytes exceeded."""
    _CHUNK = 1024 * 1024  # 1 MB
    chunks: list[bytes] = []
    total = 0
    while True:
        chunk = await file.read(_CHUNK)
        if not chunk:
            break
        total += len(chunk)
        if total > max_bytes:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail=FileValidationError(
                    file_name=file.filename or "",
                    reason=f"file exceeds {max_bytes // (1024 * 1024)} MB limit",
                ).model_dump(),
            )
        chunks.append(chunk)
    return b"".join(chunks)


async def _bg_run_pipeline_and_update_db(
    *,
    pipeline,
    file_bytes: bytes,
    filename: str,
    course_id: str,
    trust_level: int,
    source_type: str,
    chunking_strategy: str,
    track_id: str,
    material_id: str,
    settings: Settings,
) -> None:
    """Background task: run KG pipeline then sync proc_status to course_material."""
    pipeline_source = "teacher" if source_type == "teacher" else "student"
    try:
        await pipeline.run(
            file_bytes=file_bytes,
            filename=filename,
            course_id=course_id,
            trust_level=trust_level,
            source_type=pipeline_source,
            chunking_strategy=chunking_strategy,
            track_id=track_id,
        )
        # Determine final status from Redis
        try:
            import json as _json
            from redis.asyncio import Redis
            redis_url = settings.REDIS_URL
            redis = Redis.from_url(redis_url, decode_responses=True)
            raw = await redis.get(f"kg:track:{track_id}")
            await redis.aclose()
            data = _json.loads(raw) if raw else {}
            final_status = data.get("status", "completed")
            mapped = {
                "completed": "completed", "processed": "completed",
                "failed": "failed", "error": "failed",
            }.get(final_status, "completed")
            error_msg = data.get("error_msg")
        except Exception:
            mapped = "completed"
            error_msg = None

        session_factory = _get_db_sessions(settings)
        async with session_factory() as db:
            await db.execute(
                text("""
                    UPDATE course_material
                    SET proc_status = :proc_status,
                        error_message = :error_message,
                        updated_at = NOW()
                    WHERE id = :material_id
                """),
                {
                    "proc_status": mapped,
                    "error_message": error_msg,
                    "material_id": material_id,
                },
            )
            await db.commit()
    except Exception as exc:
        log.error("course_material.pipeline_bg_failed", material_id=material_id, error=str(exc))
        try:
            session_factory = _get_db_sessions(settings)
            async with session_factory() as db:
                await db.execute(
                    text("""
                        UPDATE course_material
                        SET proc_status = 'failed',
                            error_message = :error_message,
                            updated_at = NOW()
                        WHERE id = :material_id
                    """),
                    {"error_message": str(exc), "material_id": material_id},
                )
                await db.commit()
        except Exception:
            pass


@router.post(
    "/materials",
    response_model=UploadMaterialResponse,
    status_code=status.HTTP_202_ACCEPTED,
    summary="Upload course material for KG processing (preferred endpoint)",
    description=(
        "Accepts a single file upload (PDF/DOCX/PPTX/MD/TXT/PY/IPYNB), stores it "
        "on OBS, persists a course_material record, then enqueues the LightRAG pipeline. "
        "**File limits**: single file ≤ 50 MB. "
        "**Format validation**: 422 with `file_name`, `reason`, `allowed_formats` if format unsupported. "
        "**Status tracking**: poll GET /materials?course_id=... or GET /status/{track_id}. "
        "**Auth**: JWT Bearer — teacher or admin only."
    ),
)
async def create_material(
    background_tasks: BackgroundTasks,
    principal: Principal = Depends(require_roles("teacher", "admin")),
    file: UploadFile = File(...),
    course_id: str = Form(...),
    source_type: Literal["teacher", "student_approved", "student_pending"] = Form(default="teacher"),
    chunking_strategy: str = Form(default="paragraph_semantic"),
    redis=Depends(_get_redis_client),
    settings: Settings = Depends(get_settings),
):
    """
    POST /api/v1/kg/materials

    Supported formats: pdf, docx, pptx, md, txt, py, ipynb
    Single-file limit: 50 MB

    422 error body:
      {"file_name": "...", "reason": "...", "allowed_formats": [...]}
    """
    filename = file.filename or ""
    _validate_file_extension(filename)
    file_bytes = await _read_file_with_limit(file, _MAX_FILE_BYTES)

    # Derive trust_level from source_type
    _trust_map = {"teacher": 3, "student_approved": 2, "student_pending": 1}
    trust_level = _trust_map[source_type]

    # Upload to OBS first
    obs_client = get_obs_client()
    try:
        obs_key = await obs_client.upload_file(file_bytes, filename, course_id)
    except OBSClientError as exc:
        log.error("kg.obs_upload_failed", filename=filename, error=str(exc))
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"OBS upload failed: {exc}",
        )

    # Ensure course_material table exists
    await _ensure_material_table(settings)

    material_id = str(uuid.uuid4())
    track_id = str(uuid.uuid4())

    # Persist initial DB record
    session_factory = _get_db_sessions(settings)
    async with session_factory() as db:
        await db.execute(
            text("""
                INSERT INTO course_material
                    (id, course_id, track_id, filename, obs_key,
                     file_size, source_type, trust_level, proc_status,
                     error_message, uploaded_by, created_at, updated_at)
                VALUES
                    (:id, :course_id, :track_id, :filename, :obs_key,
                     :file_size, :source_type, :trust_level, 'pending',
                     NULL, :uploaded_by, NOW(), NOW())
            """),
            {
                "id": material_id,
                "course_id": course_id,
                "track_id": track_id,
                "filename": filename,
                "obs_key": obs_key,
                "file_size": len(file_bytes),
                "source_type": source_type,
                "trust_level": trust_level,
                "uploaded_by": principal.student_id,
            },
        )
        await db.commit()

    # Set Redis initial status
    initial_status = json.dumps(
        {"status": "queued", "chunks_count": 0, "nodes_extracted": 0, "error_msg": None}
    )
    await redis.set(f"kg:track:{track_id}", initial_status, ex=86400)

    pipeline = get_kg_pipeline()
    background_tasks.add_task(
        _bg_run_pipeline_and_update_db,
        pipeline=pipeline,
        file_bytes=file_bytes,
        filename=filename,
        course_id=course_id,
        trust_level=trust_level,
        source_type=source_type,
        chunking_strategy=chunking_strategy,
        track_id=track_id,
        material_id=material_id,
        settings=settings,
    )

    log.info(
        "kg.create_material.queued",
        material_id=material_id,
        track_id=track_id,
        course_id=course_id,
        filename=filename,
        trust_level=trust_level,
    )
    return UploadMaterialResponse(
        track_id=track_id,
        material_id=material_id,
        status="queued",
        message="Material processing started",
    )


@router.get(
    "/materials",
    response_model=MaterialListResponse,
    summary="List course materials with processing status",
    description=(
        "Returns all uploaded materials for a course, each with its current "
        "processing status (pending/processing/completed/failed). "
        "**Auth**: JWT Bearer — teacher or admin only."
    ),
)
async def list_materials(
    course_id: str = Query(...),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    _principal: Principal = Depends(require_roles("teacher", "admin")),
    settings: Settings = Depends(get_settings),
):
    """GET /api/v1/kg/materials?course_id=..."""
    await _ensure_material_table(settings)
    session_factory = _get_db_sessions(settings)
    async with session_factory() as db:
        count_result = await db.execute(
            text("SELECT COUNT(*) FROM course_material WHERE course_id = :cid"),
            {"cid": course_id},
        )
        total = count_result.scalar_one()

        rows = await db.execute(
            text("""
                SELECT id, course_id, track_id, filename, file_size,
                       source_type, trust_level, proc_status, error_message,
                       uploaded_by, created_at, updated_at
                FROM course_material
                WHERE course_id = :cid
                ORDER BY created_at DESC
                LIMIT :limit OFFSET :offset
            """),
            {"cid": course_id, "limit": limit, "offset": offset},
        )
        items: list[MaterialStatus] = []
        for row in rows.fetchall():
            # Normalise proc_status to canonical values
            raw_status = str(row.proc_status)
            canon: Literal["pending", "processing", "completed", "failed"] = {
                "pending": "pending",
                "queued": "pending",
                "preprocessing": "processing",
                "running": "processing",
                "processed": "completed",
                "completed": "completed",
                "failed": "failed",
                "error": "failed",
            }.get(raw_status, "pending")  # type: ignore[assignment]
            items.append(
                MaterialStatus(
                    material_id=str(row.id),
                    course_id=str(row.course_id),
                    filename=row.filename,
                    file_size=row.file_size,
                    source_type=row.source_type,
                    trust_level=row.trust_level,
                    proc_status=canon,
                    error_message=row.error_message,
                    uploaded_by=row.uploaded_by,
                    created_at=row.created_at.isoformat() if row.created_at else "",
                    updated_at=row.updated_at.isoformat() if row.updated_at else "",
                    track_id=row.track_id,
                )
            )

    return MaterialListResponse(items=items, total=total, course_id=course_id)


@router.get(
    "/materials/{material_id}/kcs",
    response_model=MaterialKCsResponse,
    summary="Get knowledge concepts extracted from a material",
    description=(
        "Queries TuGraph for KnowledgeNodes tagged to the material's course, then "
        "cross-references the material's filename in node metadata (nodes upserted "
        "during pipeline carry course_id, not material_id — so all KCs for that course "
        "are returned filtered to those created after the material's upload time).\n\n"
        "Note: because the pipeline associates KCs with `course_id` not `material_id`, "
        "this endpoint returns KCs created after the material was uploaded within the "
        "same course.  A future schema migration can add `material_id` to TuGraph nodes.\n\n"
        "**Auth**: JWT Bearer — teacher or admin only."
    ),
)
async def get_material_kcs(
    material_id: str,
    _principal: Principal = Depends(require_roles("teacher", "admin")),
    neo4j_driver=Depends(_get_neo4j_driver),
    settings: Settings = Depends(get_settings),
):
    """GET /api/v1/kg/materials/{material_id}/kcs"""
    await _ensure_material_table(settings)
    session_factory = _get_db_sessions(settings)

    # Look up the material record
    async with session_factory() as db:
        result = await db.execute(
            text("""
                SELECT id, course_id, filename, proc_status, created_at
                FROM course_material WHERE id = :mid
            """),
            {"mid": material_id},
        )
        row = result.fetchone()

    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"material_id {material_id!r} not found",
        )

    course_id = str(row.course_id)
    filename = row.filename
    upload_ts = row.created_at

    # Query TuGraph for KCs in this course (created >= material upload time is best-effort)
    # TuGraph stores created_at as Unix ms timestamp set by the pipeline
    upload_ts_ms = int(upload_ts.timestamp() * 1000) if upload_ts else 0

    try:
        async with neo4j_driver.session(database=settings.TUGRAPH_DATABASE) as session:
            cypher_result = await session.run(
                """
                MATCH (n:KnowledgeNode)
                WHERE n.course_id = $cid
                  AND n.created_at >= $since_ms
                RETURN n.name AS name, n.entity_type AS entity_type,
                       n.description AS description, n.bloom_level AS bloom_level,
                       n.trust_level AS trust_level
                LIMIT 500
                """,
                {"cid": course_id, "since_ms": upload_ts_ms},
            )
            kcs: list[KCItem] = []
            async for rec in cypher_result:
                kcs.append(
                    KCItem(
                        name=rec["name"],
                        entity_type=rec["entity_type"] or "KnowledgeConcept",
                        description=rec["description"],
                        bloom_level=rec["bloom_level"],
                        trust_level=rec["trust_level"],
                    )
                )
    except Exception as exc:
        log.error("kg_routes.material_kcs_query_failed", material_id=material_id, error=str(exc))
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="TuGraph query failed",
        )

    return MaterialKCsResponse(
        material_id=material_id,
        course_id=course_id,
        filename=filename,
        total=len(kcs),
        kcs=kcs,
    )


@router.delete(
    "/materials/{material_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a course material and cascade its extracted KCs from TuGraph",
    description=(
        "Deletes the course_material DB record and attempts to remove from TuGraph all "
        "KnowledgeNode entries for the material's course that were created at or after "
        "the material's upload timestamp.  Qdrant chunks are NOT deleted (shared collection "
        "per course — chunk-level deletion requires a future dedicated endpoint).\n\n"
        "**Auth**: JWT Bearer — teacher or admin only.\n"
        "**Idempotent**: 204 even if material not found."
    ),
)
async def delete_material(
    material_id: str,
    _principal: Principal = Depends(require_roles("teacher", "admin")),
    neo4j_driver=Depends(_get_neo4j_driver),
    settings: Settings = Depends(get_settings),
):
    """DELETE /api/v1/kg/materials/{material_id}"""
    await _ensure_material_table(settings)
    session_factory = _get_db_sessions(settings)

    # Look up the material
    async with session_factory() as db:
        result = await db.execute(
            text("SELECT id, course_id, created_at, obs_key FROM course_material WHERE id = :mid"),
            {"mid": material_id},
        )
        row = result.fetchone()

    if row is None:
        # Idempotent — 204 even if already gone
        return

    course_id = str(row.course_id)
    upload_ts = row.created_at
    upload_ts_ms = int(upload_ts.timestamp() * 1000) if upload_ts else 0
    obs_key = row.obs_key

    # Delete OBS file if obs_key exists
    if obs_key:
        obs_client = get_obs_client()
        try:
            await obs_client.delete_object(obs_key)
        except Exception as exc:
            log.warning(
                "kg_routes.delete_material.obs_delete_failed",
                material_id=material_id,
                obs_key=obs_key,
                error=str(exc),
            )
            # Soft-fail: continue to delete DB record even if OBS fails

    # Cascade: remove TuGraph KnowledgeNodes created by this material
    try:
        async with neo4j_driver.session(database=settings.TUGRAPH_DATABASE) as session:
            await session.run(
                """
                MATCH (n:KnowledgeNode)
                WHERE n.course_id = $cid AND n.created_at >= $since_ms
                DETACH DELETE n
                """,
                {"cid": course_id, "since_ms": upload_ts_ms},
            )
    except Exception as exc:
        log.warning(
            "kg_routes.delete_material.tugraph_cascade_failed",
            material_id=material_id,
            error=str(exc),
        )
        # Soft-fail: continue to delete DB record — KG data may be stale but
        # the material record should not stay around if we can't reach TuGraph.

    # Delete DB record
    async with session_factory() as db:
        await db.execute(
            text("DELETE FROM course_material WHERE id = :mid"),
            {"mid": material_id},
        )
        await db.commit()

    log.info("kg_routes.delete_material.done", material_id=material_id, course_id=course_id)


@router.post(
    "/upload-material",
    response_model=UploadMaterialResponse,
    status_code=status.HTTP_202_ACCEPTED,
    summary="Upload course material for KG processing",
    description=(
        "**Deprecated** — prefer POST /api/v1/kg/materials which validates file format "
        "and persists a trackable course_material record.\n\n"
        "Kept for backward compatibility. File size limit remains 100 MB on this route."
    ),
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

    _CHUNK_SIZE = 1024 * 1024  # 1 MB
    chunks: list[bytes] = []
    total = 0
    while True:
        chunk = await file.read(_CHUNK_SIZE)
        if not chunk:
            break
        total += len(chunk)
        if total > _LEGACY_MAX_FILE_BYTES:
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

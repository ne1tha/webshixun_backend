"""Graph editing endpoints for teachers.

New routes:
  POST   /api/v1/kg/nodes           — Create knowledge node
  PUT    /api/v1/kg/nodes/{node_id} — Update node
  DELETE /api/v1/kg/nodes/{node_id} — Delete node
  POST   /api/v1/kg/relations        — Create relation
  DELETE /api/v1/kg/relations/{relation_id} — Delete relation
"""
from __future__ import annotations

from typing import Annotated, Literal
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
import structlog

from ..security import Principal, require_roles
from .kg_routes import _get_neo4j_driver, get_settings
from ..config import Settings

log = structlog.get_logger()
router = APIRouter(prefix="/kg", tags=["kg_edit"])


class CreateNodeRequest(BaseModel):
    course_id: str
    name: str = Field(..., min_length=1, max_length=200)
    description: str | None = None
    entity_type: Literal["KnowledgeConcept", "CodeExample", "ErrorType"] = "KnowledgeConcept"


class UpdateNodeRequest(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=200)
    description: str | None = None
    entity_type: Literal["KnowledgeConcept", "CodeExample", "ErrorType"] | None = None


class CreateRelationRequest(BaseModel):
    source_node_id: str
    target_node_id: str
    relation_type: Literal["PREREQUISITE_OF", "DEMONSTRATES", "SOLVES", "RELATED_TO"]
    weight: float = Field(1.0, ge=0.0, le=1.0)


class NodeResponse(BaseModel):
    node_id: str
    name: str
    description: str | None
    entity_type: str
    course_id: str


class RelationResponse(BaseModel):
    relation_id: str
    source_node_id: str
    target_node_id: str
    relation_type: str
    weight: float


@router.post("/nodes", response_model=NodeResponse, status_code=status.HTTP_201_CREATED)
async def create_node(
    request: CreateNodeRequest,
    principal: Principal = Depends(require_roles("teacher", "admin")),
    neo4j_driver=Depends(_get_neo4j_driver),
    settings: Settings = Depends(get_settings),
):
    """Create a new knowledge graph node (teacher/admin only)."""

    node_id = f"kg_{request.course_id}_{request.name}".replace(" ", "_")

    try:
        async with neo4j_driver.session(database=settings.NEO4J_DATABASE) as session:
            # Check if node already exists
            check_result = await session.run(
                """
                MATCH (n:KnowledgeConcept {name: $name, course_id: $course_id})
                RETURN n.name AS name
                """,
                {"name": request.name, "course_id": request.course_id}
            )
            existing = await check_result.single()

            if existing:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"Node '{request.name}' already exists in this course"
                )

            # Create node
            result = await session.run(
                """
                CREATE (n:KnowledgeConcept {
                    id: $node_id,
                    name: $name,
                    description: $description,
                    entity_type: $entity_type,
                    course_id: $course_id,
                    created_by: $teacher_id,
                    created_at: timestamp()
                })
                RETURN n.id AS node_id, n.name AS name, n.description AS description,
                       n.entity_type AS entity_type, n.course_id AS course_id
                """,
                {
                    "node_id": node_id,
                    "name": request.name,
                    "description": request.description or "",
                    "entity_type": request.entity_type,
                    "course_id": request.course_id,
                    "teacher_id": principal.student_id,
                }
            )

            record = await result.single()
            if not record:
                raise HTTPException(status_code=500, detail="Failed to create node")

            return NodeResponse(
                node_id=record["node_id"],
                name=record["name"],
                description=record["description"],
                entity_type=record["entity_type"],
                course_id=record["course_id"],
            )
    except HTTPException:
        raise
    except Exception as exc:
        log.error("create_node.failed", error=str(exc))
        raise HTTPException(status_code=503, detail="Graph database error")


@router.put("/nodes/{node_id}", response_model=NodeResponse)
async def update_node(
    node_id: str,
    request: UpdateNodeRequest,
    principal: Principal = Depends(require_roles("teacher", "admin")),
    neo4j_driver=Depends(_get_neo4j_driver),
    settings: Settings = Depends(get_settings),
):
    """Update an existing knowledge graph node."""

    try:
        async with neo4j_driver.session(database=settings.NEO4J_DATABASE) as session:
            # Build update clause dynamically
            updates = []
            params = {"node_id": node_id}

            if request.name is not None:
                updates.append("n.name = $name")
                params["name"] = request.name
            if request.description is not None:
                updates.append("n.description = $description")
                params["description"] = request.description
            if request.entity_type is not None:
                updates.append("n.entity_type = $entity_type")
                params["entity_type"] = request.entity_type

            if not updates:
                raise HTTPException(status_code=400, detail="No fields to update")

            update_clause = ", ".join(updates)

            result = await session.run(
                f"""
                MATCH (n:KnowledgeConcept {{id: $node_id}})
                SET {update_clause}, n.updated_at = timestamp()
                RETURN n.id AS node_id, n.name AS name, n.description AS description,
                       n.entity_type AS entity_type, n.course_id AS course_id
                """,
                params
            )

            record = await result.single()
            if not record:
                raise HTTPException(
                    status_code=404,
                    detail=f"Node {node_id} not found"
                )

            return NodeResponse(
                node_id=record["node_id"],
                name=record["name"],
                description=record["description"] or "",
                entity_type=record["entity_type"],
                course_id=record["course_id"],
            )
    except HTTPException:
        raise
    except Exception as exc:
        log.error("update_node.failed", error=str(exc), node_id=node_id)
        raise HTTPException(status_code=503, detail="Graph database error")


@router.delete("/nodes/{node_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_node(
    node_id: str,
    principal: Principal = Depends(require_roles("teacher", "admin")),
    neo4j_driver=Depends(_get_neo4j_driver),
    settings: Settings = Depends(get_settings),
):
    """Delete a knowledge graph node and all its relations."""

    try:
        async with neo4j_driver.session(database=settings.NEO4J_DATABASE) as session:
            result = await session.run(
                """
                MATCH (n:KnowledgeConcept {id: $node_id})
                DETACH DELETE n
                RETURN count(n) AS deleted_count
                """,
                {"node_id": node_id}
            )

            record = await result.single()
            # Idempotent - 204 even if not found
            return
    except Exception as exc:
        log.error("delete_node.failed", error=str(exc), node_id=node_id)
        raise HTTPException(status_code=503, detail="Graph database error")


@router.post("/relations", response_model=RelationResponse, status_code=status.HTTP_201_CREATED)
async def create_relation(
    request: CreateRelationRequest,
    principal: Principal = Depends(require_roles("teacher", "admin")),
    neo4j_driver=Depends(_get_neo4j_driver),
    settings: Settings = Depends(get_settings),
):
    """Create a relation between two nodes."""

    try:
        async with neo4j_driver.session(database=settings.NEO4J_DATABASE) as session:
            # Create relation (relation_id is auto-generated by Neo4j)
            result = await session.run(
                f"""
                MATCH (source:KnowledgeConcept {{id: $source_id}})
                MATCH (target:KnowledgeConcept {{id: $target_id}})
                CREATE (source)-[r:{request.relation_type} {{
                    weight: $weight,
                    created_by: $teacher_id,
                    created_at: timestamp()
                }}]->(target)
                RETURN id(r) AS relation_id, $source_id AS source_node_id,
                       $target_id AS target_node_id, type(r) AS relation_type, r.weight AS weight
                """,
                {
                    "source_id": request.source_node_id,
                    "target_id": request.target_node_id,
                    "weight": request.weight,
                    "teacher_id": principal.student_id,
                }
            )

            record = await result.single()
            if not record:
                raise HTTPException(
                    status_code=404,
                    detail="Source or target node not found"
                )

            return RelationResponse(
                relation_id=str(record["relation_id"]),
                source_node_id=record["source_node_id"],
                target_node_id=record["target_node_id"],
                relation_type=record["relation_type"],
                weight=record["weight"],
            )
    except HTTPException:
        raise
    except Exception as exc:
        log.error("create_relation.failed", error=str(exc))
        raise HTTPException(status_code=503, detail="Graph database error")


@router.delete("/relations/{relation_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_relation(
    relation_id: str,
    principal: Principal = Depends(require_roles("teacher", "admin")),
    neo4j_driver=Depends(_get_neo4j_driver),
    settings: Settings = Depends(get_settings),
):
    """Delete a relation by its ID."""

    try:
        async with neo4j_driver.session(database=settings.NEO4J_DATABASE) as session:
            # Neo4j relation IDs are integers
            try:
                rel_id_int = int(relation_id)
            except ValueError:
                raise HTTPException(status_code=400, detail="Invalid relation ID format")

            result = await session.run(
                """
                MATCH ()-[r]->()
                WHERE id(r) = $relation_id
                DELETE r
                RETURN count(r) AS deleted_count
                """,
                {"relation_id": rel_id_int}
            )

            # Idempotent - 204 even if not found
            return
    except HTTPException:
        raise
    except Exception as exc:
        log.error("delete_relation.failed", error=str(exc), relation_id=relation_id)
        raise HTTPException(status_code=503, detail="Graph database error")

from __future__ import annotations

import hashlib
import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status

from ..dependencies import get_db_session
from ..security import CurrentPrincipal, require_roles
from ..services_g import ResourceService
from sqlalchemy.ext.asyncio import AsyncSession

resources_router = APIRouter(tags=["resources"])


def _resource_service(db: AsyncSession = Depends(get_db_session)) -> ResourceService:
    return ResourceService(db)


ALLOWED_MIME_TYPES = {
    "document": {
        "application/pdf",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "application/msword",
        "text/plain",
        "text/markdown",
    },
    "video": {
        "video/mp4",
        "video/webm",
        "video/quicktime",
    },
}

MAX_FILE_SIZE_DOCUMENT = 10 * 1024 * 1024  # 10MB
MAX_FILE_SIZE_VIDEO = 100 * 1024 * 1024  # 100MB


@resources_router.post("/resources", status_code=status.HTTP_201_CREATED)
async def upload_resource(
    principal: Annotated[CurrentPrincipal, Depends(require_roles("student", "teacher", "admin"))],
    title: Annotated[str, Form()],
    type: Annotated[str, Form()],
    file: UploadFile = File(...),
    description: Annotated[str | None, Form()] = None,
    course_id: Annotated[str | None, Form()] = None,
    default_scope: Annotated[str | None, Form()] = None,
    svc: ResourceService = Depends(_resource_service),
) -> dict[str, Any]:
    """
    Upload a resource file (document or video).

    Design: G-lms-foundation-patch.md Phase 3 POST /resources
    """
    # Validate type
    if type not in ("document", "video", "pdf", "link", "code", "other"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"error": {"code": "INVALID_TYPE", "message": f"Invalid resource type: {type}"}},
        )

    # Determine MIME validation set
    if type == "video":
        allowed_mimes = ALLOWED_MIME_TYPES["video"]
        max_size = MAX_FILE_SIZE_VIDEO
        storage_prefix = "resources/videos"
    else:
        allowed_mimes = ALLOWED_MIME_TYPES["document"]
        max_size = MAX_FILE_SIZE_DOCUMENT
        storage_prefix = "resources/documents"

    # Validate MIME type
    if file.content_type not in allowed_mimes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "error": {
                    "code": "UNSUPPORTED_FILE_TYPE",
                    "message": f"File type {file.content_type} not supported for {type}",
                }
            },
        )

    # Read file content for size check and hash
    content = await file.read()
    if len(content) > max_size:
        max_mb = max_size // (1024 * 1024)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "error": {
                    "code": "FILE_TOO_LARGE",
                    "message": f"File size exceeds {max_mb}MB limit",
                }
            },
        )

    # Compute content hash
    content_hash = hashlib.sha256(content).hexdigest()

    # Generate storage path
    file_ext = file.filename.split(".")[-1] if file.filename and "." in file.filename else "bin"
    storage_key = f"{storage_prefix}/{uuid.uuid4()}.{file_ext}"

    # Determine scope and status based on role
    if principal.role == "student":
        actual_scope = "course"
        review_status = "pending"
    else:
        actual_scope = default_scope or "course"
        review_status = "approved"

    # Create resource record
    resource = await svc.create_resource(
        title=title,
        type=type,
        description=description,
        contributor_id=principal.student_id,
        content_url=storage_key,
        content_hash=content_hash,
        source_type="teacher" if principal.role in ("teacher", "admin") else "student",
        trust_level=3 if principal.role in ("teacher", "admin") else 1,
        status=review_status,
        course_id=course_id,
        default_scope=actual_scope,
        file_content=content,
    )

    return {
        "resource_id": str(resource["id"]),
        "title": resource["title"],
        "type": resource["type"],
        "status": resource["status"],
        "file_url": resource["content_url"],
        "created_at": resource["created_at"].isoformat(),
    }


@resources_router.get("/resources")
async def list_resources(
    principal: Annotated[CurrentPrincipal, Depends(require_roles("student", "teacher", "admin"))],
    page: int = 1,
    page_size: int = 20,
    type: str | None = None,
    course_id: str | None = None,
    svc: ResourceService = Depends(_resource_service),
) -> dict[str, Any]:
    """
    List resources accessible to the current user.

    Design: G-lms-foundation-patch.md Phase 3 GET /resources
    """
    return await svc.list_resources(
        user_id=principal.student_id,
        role=principal.role,
        page=page,
        page_size=page_size,
        type_filter=type,
        course_id_filter=course_id,
    )


@resources_router.get("/resources/{resource_id}")
async def get_resource(
    resource_id: str,
    principal: Annotated[CurrentPrincipal, Depends(require_roles("student", "teacher", "admin"))],
    svc: ResourceService = Depends(_resource_service),
) -> dict[str, Any]:
    """
    Get a single resource by ID.

    Design: G-lms-foundation-patch.md Phase 3 GET /resources/{id}
    """
    resource = await svc.get_resource(
        resource_id=resource_id,
        user_id=principal.student_id,
        role=principal.role,
    )
    if not resource:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error": {"code": "RESOURCE_NOT_FOUND", "message": "Resource not found"}},
        )
    return resource

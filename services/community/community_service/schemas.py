from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict


class ResourceUploadRequest(BaseModel):
    student_id: uuid.UUID
    title: str
    type: Literal["document", "video", "code", "exercise"]
    content_url: str
    related_kcs: list[uuid.UUID] | None = None
    description: str | None = None


class ResourceUploadResponse(BaseModel):
    resource_id: uuid.UUID
    status: str
    created_at: datetime


class ResourceDetailResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    resource_id: uuid.UUID
    title: str
    type: str
    status: str
    source_type: str
    trust_level: int
    contributor_id: uuid.UUID
    content_url: str
    related_kcs: list[uuid.UUID]
    description: str | None
    reviewed_by: uuid.UUID | None
    reviewed_at: datetime | None
    review_feedback: str | None
    created_at: datetime
    updated_at: datetime | None
    ai_quality_check: dict | None = None
    similarity_check: dict | None = None
    impact: dict | None = None

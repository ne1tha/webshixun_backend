from __future__ import annotations

from typing import Generic, TypeVar

from pydantic import BaseModel, ConfigDict

from .enums import (
    CourseStatus,
    HealthStatus,
    ResourceSourceType,
    ResourceStatus,
    ResourceType,
    ServiceName,
    StudentRole,
    SubmissionStatus,
    TaskType,
    TrustLevel,
    VideoEventVerb,
)

T = TypeVar("T")


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ApiEnvelope(ContractModel, Generic[T]):
    data: T
    request_id: str | None = None
    message: str | None = None


class ServiceHealth(ContractModel):
    status: HealthStatus
    service: ServiceName
    environment: str
    checks: dict[str, HealthStatus] | None = None


class ResourceDTO(ContractModel):
    id: str
    title: str
    type: ResourceType
    status: ResourceStatus
    source_type: ResourceSourceType
    trust_level: TrustLevel
    contributor_id: str
    content_url: str
    related_kcs: list[str]
    description: str
    content_hash: str | None = None
    source_platform: str | None = None
    ai_check_skipped: bool | None = None
    auto_quality_score: float | None = None
    reviewed_by: str | None = None
    reviewed_at: str | None = None
    review_feedback: str | None = None


class StudentDTO(ContractModel):
    id: str
    email: str
    role: StudentRole
    trust_level: int
    reputation_score: float
    profile_json: dict[str, object]
    created_at: str


class CourseDTO(ContractModel):
    id: str
    name: str
    teacher_id: str
    status: CourseStatus
    created_at: str


class TaskDTO(ContractModel):
    id: str
    course_id: str
    type: TaskType
    title: str
    description: str
    deadline: str | None = None
    submission_config: dict[str, object]


class SubmissionDTO(ContractModel):
    id: str
    student_id: str
    task_id: str
    content_path: str | None = None
    code_content: str | None = None
    status: SubmissionStatus
    ai_score: float | None = None
    rubric_scores: dict[str, object]
    feedback_text: str | None = None
    created_at: str
    updated_at: str


class VideoEventDTO(ContractModel):
    id: str
    student_id: str
    resource_id: str
    verb: VideoEventVerb
    time_from: float
    time_to: float
    created_at: str

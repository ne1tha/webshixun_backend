from __future__ import annotations

from datetime import datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

from packages.contracts import CourseStatus, StudentRole, TaskType, VideoEventVerb


class ApiModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class RegisterRequest(ApiModel):
    email: EmailStr
    password: str = Field(min_length=8)
    # Public registration is always student; teacher/admin accounts are created by admins only.
    role: StudentRole = "student"

    @field_validator("role")
    @classmethod
    def _only_student_on_public_register(cls, v: StudentRole) -> StudentRole:
        if v not in ("student",):
            raise ValueError("公开注册只允许 student 角色")
        return v


class LoginRequest(ApiModel):
    email: EmailStr
    password: str = Field(min_length=1)


class CourseCreateRequest(ApiModel):
    name: str = Field(min_length=1)


class CourseUpdateRequest(ApiModel):
    name: str | None = None
    status: CourseStatus | None = None


class TaskCreateRequest(ApiModel):
    course_id: UUID
    type: TaskType
    title: str
    description: str = ""
    deadline: datetime | None = None
    submission_config: dict[str, Any] = Field(default_factory=dict)


class SubmissionCreateRequest(ApiModel):
    task_type: TaskType
    content_url: str = Field(min_length=1)


class SubmissionReviewRequest(ApiModel):
    feedback_text: str | None = None
    ai_score: float | None = None
    student_viewed: bool = False
    student_acted: bool = False


class LearnerStatePatchRequest(ApiModel):
    kc_mastery_update: dict[str, float] = Field(default_factory=dict)
    misconceptions_add: list[str] = Field(default_factory=list)
    misconceptions_merge_strategy: str = "deduplicate"


class VideoEventRequest(ApiModel):
    video_id: str
    verb: VideoEventVerb
    time_from: float
    time_to: float
    timestamp: str


class BatchImportRow(ApiModel):
    email: EmailStr
    # Batch import is for student onboarding; privileged roles require admin API.
    role: StudentRole = "student"
    password: str = Field(min_length=8)

    @field_validator("role")
    @classmethod
    def _only_student_in_batch(cls, v: StudentRole) -> StudentRole:
        if v not in ("student",):
            raise ValueError("批量导入只支持 student 角色")
        return v


# ── New endpoint schemas ──────────────────────────────────────────────────────

class StudentUpdateRequest(ApiModel):
    name: str | None = None
    email: EmailStr | None = None
    trust_level: int | None = Field(default=None, ge=0, le=3)


class StudentSummary(BaseModel):
    student_id: str
    email: str
    enrollment_date: str | None
    trust_level: int
    reputation_score: float


class CourseStudentsResponse(BaseModel):
    students: list[StudentSummary]


class StudentUpdateResponse(BaseModel):
    student_id: str
    updated_at: str


class FeedbackEventRequest(ApiModel):
    submission_id: str
    event_type: str = Field(pattern="^(feedback_viewed|submission_modified|resubmitted)$")
    timestamp: str


class FeedbackEventResponse(BaseModel):
    event_id: str


class SpacedRepetitionDueItem(BaseModel):
    kc_id: str
    kc_name: str
    due_at: str | None
    stability: float | None
    retrievability: float
    review_question: str = ""


class SpacedRepetitionDueResponse(BaseModel):
    due_reviews: list[SpacedRepetitionDueItem]


class SpacedRepetitionReviewRequest(ApiModel):
    kc_id: str
    rating: int = Field(ge=1, le=4, description="FSRS: 1=Again, 2=Hard, 3=Good, 4=Easy")


class SpacedRepetitionReviewResponse(BaseModel):
    kc_id: str
    next_review_at: str | None
    new_stability: float | None
    new_difficulty: float | None

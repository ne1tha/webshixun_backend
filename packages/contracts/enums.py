from __future__ import annotations

from typing import Literal, TypeAlias

SERVICE_NAMES = (
    "gateway",
    "lms-core",
    "community",
    "discussion",
    "lightrag",
    "pykt",
    "ai-tutor",
    "ralph-lrs",
    "execution-runner",
)

ServiceName: TypeAlias = Literal[
    "gateway",
    "lms-core",
    "community",
    "discussion",
    "lightrag",
    "pykt",
    "ai-tutor",
    "ralph-lrs",
    "execution-runner",
]

RESOURCE_TYPES = (
    "document",
    "video",
    "code",
    "exercise",
)
ResourceType: TypeAlias = Literal[
    "document",
    "video",
    "code",
    "exercise",
]

RESOURCE_STATUSES = (
    "pending",
    "approved",
    "rejected",
    "withdrawn",
)
ResourceStatus: TypeAlias = Literal[
    "pending",
    "approved",
    "rejected",
    "withdrawn",
]

RESOURCE_SOURCE_TYPES = (
    "teacher",
    "student_approved",
    "student_pending",
)
ResourceSourceType: TypeAlias = Literal[
    "teacher",
    "student_approved",
    "student_pending",
]

HEALTH_STATUSES = (
    "ok",
    "ready",
    "degraded",
    "down",
    "error",
    "not_ready",
)
HealthStatus: TypeAlias = Literal["ok", "ready", "degraded", "down", "error", "not_ready"]

TrustLevel: TypeAlias = Literal[1, 2, 3]

STUDENT_ROLES = (
    "student",
    "teacher",
    "admin",
)
StudentRole: TypeAlias = Literal["student", "teacher", "admin"]

COURSE_STATUSES = (
    "draft",
    "published",
    "archived",
)
CourseStatus: TypeAlias = Literal["draft", "published", "archived"]

TASK_TYPES = (
    "assignment",
    "quiz",
    "video",
    "document",
    "report",
)
TaskType: TypeAlias = Literal["assignment", "quiz", "video", "document", "report"]

SUBMISSION_STATUSES = (
    "submitted",
    "grading",
    "graded",
    "returned",
    "failed",
)
SubmissionStatus: TypeAlias = Literal[
    "submitted",
    "grading",
    "graded",
    "returned",
    "failed",
]

VIDEO_EVENT_VERBS = (
    "played",
    "paused",
    "seeked",
    "completed",
    "progressed",
)
VideoEventVerb: TypeAlias = Literal[
    "played",
    "paused",
    "seeked",
    "completed",
    "progressed",
]

SOURCE_TYPE_TRUST_LEVEL: dict[ResourceSourceType, TrustLevel] = {
    "teacher": 3,
    "student_approved": 2,
    "student_pending": 1,
}


def trust_level_for_source_type(source_type: ResourceSourceType) -> TrustLevel:
    return SOURCE_TYPE_TRUST_LEVEL[source_type]

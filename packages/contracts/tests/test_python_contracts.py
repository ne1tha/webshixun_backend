from pydantic import ValidationError

from packages.contracts import (
    COURSE_STATUSES,
    ERROR_HTTP_STATUS,
    RESOURCE_SOURCE_TYPES,
    SERVICE_NAMES,
    STUDENT_ROLES,
    SUBMISSION_STATUSES,
    TASK_TYPES,
    VIDEO_EVENT_VERBS,
    CourseDTO,
    ErrorCode,
    ResourceDTO,
    ServiceHealth,
    StudentDTO,
    SubmissionDTO,
    TaskDTO,
    VideoEventDTO,
    create_error_response,
    trust_level_for_source_type,
)


def test_service_names_match_typescript_contract_table() -> None:
    assert SERVICE_NAMES == (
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


def test_resource_source_types_and_trust_levels_stay_synchronized() -> None:
    assert RESOURCE_SOURCE_TYPES == (
        "teacher",
        "student_approved",
        "student_pending",
    )
    assert trust_level_for_source_type("teacher") == 3
    assert trust_level_for_source_type("student_approved") == 2
    assert trust_level_for_source_type("student_pending") == 1


def test_lms_core_enums_match_design_ddl_values() -> None:
    assert STUDENT_ROLES == ("student", "teacher", "admin")
    assert COURSE_STATUSES == ("draft", "published", "archived")
    assert TASK_TYPES == ("assignment", "quiz", "video", "document", "report")
    assert SUBMISSION_STATUSES == ("submitted", "grading", "graded", "returned", "failed")
    assert VIDEO_EVENT_VERBS == ("played", "paused", "seeked", "completed", "progressed")


def test_error_http_status_mapping_matches_shared_semantics() -> None:
    assert ERROR_HTTP_STATUS[ErrorCode.AUTH_EXPIRED] == 401
    assert ERROR_HTTP_STATUS[ErrorCode.FORBIDDEN] == 403
    assert ERROR_HTTP_STATUS[ErrorCode.NOT_FOUND] == 404
    assert ERROR_HTTP_STATUS[ErrorCode.CONFLICT] == 409
    assert ERROR_HTTP_STATUS[ErrorCode.RATE_LIMIT_EXCEEDED] == 429


def test_create_error_response_uses_platform_api_field_names() -> None:
    assert create_error_response(
        ErrorCode.AUTH_EXPIRED,
        "登录已过期",
        request_id="req-1",
    ) == {
        "error_code": "AUTH_EXPIRED",
        "message": "登录已过期",
        "request_id": "req-1",
    }


def test_resource_dto_validates_contract_field_names() -> None:
    resource = ResourceDTO(
        id="res-1",
        title="Python loops",
        type="document",
        status="pending",
        source_type="student_pending",
        trust_level=1,
        contributor_id="student-1",
        content_url="s3://bucket/resource.pdf",
        related_kcs=["kc-1"],
        description="",
    )

    assert resource.source_type == "student_pending"
    assert resource.trust_level == 1


def test_service_health_uses_shared_shape() -> None:
    health = ServiceHealth(
        status="ready",
        service="lms-core",
        environment="test",
        checks={"db": "ok"},
    )

    assert health.model_dump() == {
        "status": "ready",
        "service": "lms-core",
        "environment": "test",
        "checks": {"db": "ok"},
    }


def test_lms_core_dtos_use_expected_wire_shapes() -> None:
    student = StudentDTO(
        id="student-1",
        email="student@example.com",
        role="student",
        trust_level=1,
        reputation_score=0.0,
        profile_json={},
        created_at="2026-06-25T00:00:00Z",
    )
    course = CourseDTO(
        id="course-1",
        name="Python 101",
        teacher_id="teacher-1",
        status="draft",
        created_at="2026-06-25T00:00:00Z",
    )
    task = TaskDTO(
        id="task-1",
        course_id="course-1",
        type="assignment",
        title="Loop practice",
        description="",
        submission_config={"max_attempts": 3},
    )
    submission = SubmissionDTO(
        id="sub-1",
        student_id="student-1",
        task_id="task-1",
        status="submitted",
        rubric_scores={},
        created_at="2026-06-25T00:00:00Z",
        updated_at="2026-06-25T00:00:00Z",
    )
    event = VideoEventDTO(
        id="event-1",
        student_id="student-1",
        resource_id="video-1",
        verb="played",
        time_from=0.0,
        time_to=1.0,
        created_at="2026-06-25T00:00:00Z",
    )

    assert student.role == "student"
    assert course.status == "draft"
    assert task.type == "assignment"
    assert submission.status == "submitted"
    assert event.verb == "played"


def test_resource_dto_rejects_invalid_source_type() -> None:
    try:
        ResourceDTO(
            id="res-1",
            title="Python loops",
            type="document",
            status="pending",
            source_type="invalid",
            trust_level=1,
            contributor_id="student-1",
            content_url="s3://bucket/resource.pdf",
            related_kcs=["kc-1"],
            description="",
        )
    except ValidationError:
        return

    raise AssertionError("ResourceDTO accepted an invalid source_type")

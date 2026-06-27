from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from packages.contracts import ErrorCode

from .errors import ContractHTTPError
from .models import (
    CourseModel,
    FeedbackInteractionModel,
    GradeRecordModel,
    LearnerStateModel,
    NotificationLogModel,
    RefreshTokenModel,
    StudentModel,
    SubmissionModel,
    TaskModel,
    VideoEventModel,
)


# ── students ──────────────────────────────────────────────────────────────────

async def get_student_by_id(db: AsyncSession, student_id: uuid.UUID) -> StudentModel:
    row = await db.get(StudentModel, student_id)
    if row is None:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, f"Student {student_id} not found")
    return row


async def get_student_by_email(db: AsyncSession, email: str) -> StudentModel:
    result = await db.execute(select(StudentModel).where(StudentModel.email == email))
    row = result.scalar_one_or_none()
    if row is None:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, f"Student {email} not found")
    return row


async def create_student(db: AsyncSession, **kwargs: Any) -> StudentModel:
    obj = StudentModel(**kwargs)
    db.add(obj)
    try:
        async with db.begin_nested():
            await db.flush()
    except IntegrityError as exc:
        raise ContractHTTPError(ErrorCode.CONFLICT, "Student already exists") from exc
    return obj


async def list_students(db: AsyncSession) -> list[StudentModel]:
    result = await db.execute(select(StudentModel))
    return list(result.scalars().all())


# ── courses ───────────────────────────────────────────────────────────────────

async def get_course(db: AsyncSession, course_id: uuid.UUID) -> CourseModel:
    row = await db.get(CourseModel, course_id)
    if row is None:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, f"Course {course_id} not found")
    return row


async def create_course(db: AsyncSession, **kwargs: Any) -> CourseModel:
    obj = CourseModel(**kwargs)
    db.add(obj)
    try:
        async with db.begin_nested():
            await db.flush()
    except IntegrityError as exc:
        raise ContractHTTPError(ErrorCode.CONFLICT, "Course already exists") from exc
    return obj


async def update_course(db: AsyncSession, course_id: uuid.UUID, **kwargs: Any) -> CourseModel:
    await db.execute(update(CourseModel).where(CourseModel.id == course_id).values(**kwargs))
    return await get_course(db, course_id)


async def list_courses(db: AsyncSession) -> list[CourseModel]:
    result = await db.execute(select(CourseModel))
    return list(result.scalars().all())


# ── tasks ─────────────────────────────────────────────────────────────────────

async def get_task(db: AsyncSession, task_id: uuid.UUID) -> TaskModel:
    row = await db.get(TaskModel, task_id)
    if row is None:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, f"Task {task_id} not found")
    return row


async def create_task(db: AsyncSession, **kwargs: Any) -> TaskModel:
    obj = TaskModel(**kwargs)
    db.add(obj)
    try:
        async with db.begin_nested():
            await db.flush()
    except IntegrityError as exc:
        raise ContractHTTPError(ErrorCode.CONFLICT, "Task already exists") from exc
    return obj


async def list_tasks_by_course(db: AsyncSession, course_id: uuid.UUID) -> list[TaskModel]:
    result = await db.execute(select(TaskModel).where(TaskModel.course_id == course_id))
    return list(result.scalars().all())


# ── submissions ───────────────────────────────────────────────────────────────

async def get_submission(db: AsyncSession, submission_id: uuid.UUID) -> SubmissionModel:
    row = await db.get(SubmissionModel, submission_id)
    if row is None:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, f"Submission {submission_id} not found")
    return row


async def create_submission(db: AsyncSession, **kwargs: Any) -> SubmissionModel:
    obj = SubmissionModel(**kwargs)
    db.add(obj)
    try:
        async with db.begin_nested():
            await db.flush()
    except IntegrityError as exc:
        raise ContractHTTPError(ErrorCode.CONFLICT, "Submission already exists") from exc
    return obj


async def list_submissions_by_task(db: AsyncSession, task_id: uuid.UUID) -> list[SubmissionModel]:
    result = await db.execute(select(SubmissionModel).where(SubmissionModel.task_id == task_id))
    return list(result.scalars().all())


async def update_submission_status(db: AsyncSession, submission_id: uuid.UUID, status: str, **kwargs: Any) -> SubmissionModel:
    _ALLOWED_PREV: dict[str, tuple[str, ...]] = {
        "grading": ("submitted",),
        "graded": ("grading", "returned"),
        "failed": ("grading",),
        # submitted/grading→returned is valid when a teacher manually publishes a grade
        # before the async grading Celery task completes.
        "returned": ("graded", "failed", "submitted", "grading"),
        # undo-publish reverts returned→graded; only allowed from returned state.
        # Using explicit allowlist prevents undo from overwriting in-progress grading.
    }
    allowed = _ALLOWED_PREV.get(status)
    if allowed is not None:
        stmt = (
            update(SubmissionModel)
            .where(SubmissionModel.id == submission_id, SubmissionModel.status.in_(allowed))
            .values(status=status, **kwargs)
        )
    else:
        stmt = (
            update(SubmissionModel)
            .where(SubmissionModel.id == submission_id)
            .values(status=status, **kwargs)
        )
    result = await db.execute(stmt)
    if result.rowcount == 0:
        existing = await db.get(SubmissionModel, submission_id)
        if existing is None:
            raise ContractHTTPError(ErrorCode.NOT_FOUND, f"Submission {submission_id} not found")
        raise ContractHTTPError(
            ErrorCode.CONFLICT,
            f"Cannot transition submission {submission_id} to '{status}' from '{existing.status}'",
        )
    return await get_submission(db, submission_id)


# ── learner_state ─────────────────────────────────────────────────────────────

async def get_learner_state(db: AsyncSession, student_id: uuid.UUID, kc_id: uuid.UUID) -> LearnerStateModel:
    result = await db.execute(
        select(LearnerStateModel).where(
            LearnerStateModel.student_id == student_id,
            LearnerStateModel.kc_id == kc_id,
        )
    )
    row = result.scalar_one_or_none()
    if row is None:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, f"LearnerState {student_id}/{kc_id} not found")
    return row


async def upsert_learner_state(db: AsyncSession, student_id: uuid.UUID, kc_id: uuid.UUID, **kwargs: Any) -> LearnerStateModel:
    result = await db.execute(
        select(LearnerStateModel)
        .where(
            LearnerStateModel.student_id == student_id,
            LearnerStateModel.kc_id == kc_id,
        )
        .with_for_update()
    )
    row = result.scalar_one_or_none()
    if row is None:
        row = LearnerStateModel(student_id=student_id, kc_id=kc_id, **kwargs)
        db.add(row)
    else:
        for k, v in kwargs.items():
            setattr(row, k, v)
    try:
        async with db.begin_nested():
            await db.flush()
    except IntegrityError as exc:
        raise ContractHTTPError(ErrorCode.CONFLICT, "LearnerState conflict") from exc
    return row


# ── video_event ───────────────────────────────────────────────────────────────

async def create_video_event(db: AsyncSession, **kwargs: Any) -> VideoEventModel:
    obj = VideoEventModel(**kwargs)
    db.add(obj)
    try:
        async with db.begin_nested():
            await db.flush()
    except IntegrityError as exc:
        raise ContractHTTPError(ErrorCode.CONFLICT, "VideoEvent conflict") from exc
    return obj


async def create_xapi_statement(db: AsyncSession, **kwargs: Any) -> "XAPIStatementModel":
    from .models import XAPIStatementModel
    obj = XAPIStatementModel(**kwargs)
    db.add(obj)
    try:
        async with db.begin_nested():
            await db.flush()
    except IntegrityError as exc:
        raise ContractHTTPError(ErrorCode.CONFLICT, "XAPIStatement conflict") from exc
    return obj

async def create_feedback_interaction(db: AsyncSession, **kwargs: Any) -> FeedbackInteractionModel:
    obj = FeedbackInteractionModel(**kwargs)
    db.add(obj)
    try:
        async with db.begin_nested():
            await db.flush()
    except IntegrityError as exc:
        raise ContractHTTPError(ErrorCode.CONFLICT, "FeedbackInteraction conflict") from exc
    return obj


# ── notification_log ──────────────────────────────────────────────────────────

async def create_notification_log(db: AsyncSession, **kwargs: Any) -> NotificationLogModel:
    obj = NotificationLogModel(**kwargs)
    db.add(obj)
    try:
        async with db.begin_nested():
            await db.flush()
    except IntegrityError as exc:
        raise ContractHTTPError(ErrorCode.CONFLICT, "NotificationLog conflict") from exc
    return obj


async def update_notification_status(db: AsyncSession, notification_id: uuid.UUID, status: str, **kwargs: Any) -> NotificationLogModel:
    await db.execute(
        update(NotificationLogModel).where(NotificationLogModel.id == notification_id).values(status=status, **kwargs)
    )
    result = await db.get(NotificationLogModel, notification_id)
    if result is None:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, f"Notification {notification_id} not found")
    return result


# ── refresh_token ─────────────────────────────────────────────────────────────

async def store_refresh_token(db: AsyncSession, **kwargs: Any) -> RefreshTokenModel:
    obj = RefreshTokenModel(**kwargs)
    db.add(obj)
    try:
        async with db.begin_nested():
            await db.flush()
    except IntegrityError as exc:
        raise ContractHTTPError(ErrorCode.CONFLICT, "RefreshToken conflict") from exc
    return obj


async def get_refresh_token(db: AsyncSession, token_id: str) -> RefreshTokenModel:
    row = await db.get(RefreshTokenModel, token_id)
    if row is None:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, f"RefreshToken {token_id} not found")
    return row


# ── grade_record ──────────────────────────────────────────────────────────────

async def get_grade_record_by_submission(db: AsyncSession, submission_id: uuid.UUID) -> GradeRecordModel | None:
    result = await db.execute(
        select(GradeRecordModel).where(GradeRecordModel.submission_id == submission_id)
    )
    return result.scalar_one_or_none()


async def get_grade_record(db: AsyncSession, grade_id: uuid.UUID) -> GradeRecordModel:
    row = await db.get(GradeRecordModel, grade_id)
    if row is None:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, f"GradeRecord {grade_id} not found")
    return row


async def create_grade_record(db: AsyncSession, **kwargs: Any) -> GradeRecordModel:
    obj = GradeRecordModel(**kwargs)
    db.add(obj)
    try:
        async with db.begin_nested():
            await db.flush()
    except IntegrityError as exc:
        raise ContractHTTPError(ErrorCode.CONFLICT, "GradeRecord already exists") from exc
    return obj


async def update_grade_record(db: AsyncSession, grade_id: uuid.UUID, **kwargs: Any) -> GradeRecordModel:
    await db.execute(
        update(GradeRecordModel).where(GradeRecordModel.id == grade_id).values(**kwargs)
    )
    return await get_grade_record(db, grade_id)

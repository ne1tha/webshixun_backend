from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

import structlog
from sqlalchemy import func, select, text, update as sa_update
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from packages.contracts import (
    CourseDTO,
    ErrorCode,
    StudentDTO,
    SubmissionDTO,
    TaskDTO,
    VideoEventDTO,
)
from packages.contracts import CourseStatus, StudentRole, SubmissionStatus, TaskType

from . import db_repository as repo
from .errors import ContractHTTPError
from .models import CourseModel, KnowledgeConceptModel, LearnerStateModel, SubmissionModel, StudentModel, TaskModel
from .notifications import NotificationService
from .schemas import LearnerStatePatchRequest
from .security import hash_password, issue_access_token, issue_refresh_token, verify_password
from .settings import AppSettings

log = structlog.get_logger()

GRADING_ENGINE_BY_TASK_TYPE: dict[str, str] = {
    "assignment": "otter_grader",
    "quiz": "auto_quiz",
    "video": "xapi_tracking",
    "document": "llm_assignment_grader",
    "report": "llm_assignment_grader",
}

# Stable namespace for deriving UUIDs from KC names
_KC_NAMESPACE = uuid.UUID("b3a7f123-4e5d-6789-ab01-cd23ef456789")


def isoformat(value: datetime | None) -> str | None:
    if value is None:
        return None
    # Ensure timezone-aware before formatting; treat naive as UTC.
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.replace(microsecond=0).isoformat().replace("+00:00", "Z")


def student_to_dto(s: StudentModel) -> StudentDTO:
    return StudentDTO(
        id=str(s.id),
        email=s.email,
        role=s.role,
        trust_level=s.trust_level,
        reputation_score=float(s.reputation_score),
        profile_json=s.profile_json,
        created_at=isoformat(s.created_at) or "",
    )


def course_to_dto(c: CourseModel) -> CourseDTO:
    return CourseDTO(
        id=str(c.id),
        name=c.name,
        teacher_id=str(c.teacher_id),
        status=c.status,
        created_at=isoformat(c.created_at) or "",
    )


def task_to_dto(t: TaskModel) -> TaskDTO:
    return TaskDTO(
        id=str(t.id),
        course_id=str(t.course_id),
        type=t.type,
        title=t.title,
        description=t.description or "",
        deadline=isoformat(t.deadline),
        submission_config=t.submission_config,
    )


def submission_to_dto(s: SubmissionModel) -> SubmissionDTO:
    return SubmissionDTO(
        id=str(s.id),
        student_id=str(s.student_id),
        task_id=str(s.task_id),
        content_path=s.content_path,
        code_content=s.code_content,
        status=s.status,
        ai_score=float(s.ai_score) if s.ai_score is not None else None,
        rubric_scores=s.rubric_scores,
        feedback_text=s.feedback_text,
        created_at=isoformat(s.created_at) or "",
        updated_at=isoformat(s.updated_at) or "",
    )


class AuthService:
    def __init__(self, db: AsyncSession, settings: AppSettings) -> None:
        self.db = db
        self.settings = settings

    async def register(self, *, email: str, password: str, role: StudentRole) -> StudentDTO:
        student = await repo.create_student(
            self.db,
            email=email,
            password_hash=hash_password(password),
            role=role,
            trust_level=1 if role == "student" else 3,
            reputation_score=0.0,
            profile_json={},
        )
        return student_to_dto(student)

    async def login(self, *, email: str, password: str) -> dict[str, str]:
        try:
            student = await repo.get_student_by_email(self.db, email)
        except ContractHTTPError:
            raise ContractHTTPError(ErrorCode.AUTH_INVALID_CREDENTIALS, "邮箱不存在或密码错误")
        if not verify_password(password, student.password_hash):
            raise ContractHTTPError(ErrorCode.AUTH_INVALID_CREDENTIALS, "邮箱不存在或密码错误")
        student_id = str(student.id)
        access_token = issue_access_token(
            self.settings, student_id=student_id, role=student.role, email=student.email
        )
        refresh_token = await issue_refresh_token(
            self.settings, self.db, student_id=student_id, role=student.role, email=student.email
        )
        return {
            "access_token": access_token,
            "refresh_token": refresh_token,
            "role": student.role,
            "student_id": student_id,
        }


class CourseService:
    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def create(self, *, teacher_id: str, name: str) -> CourseDTO:
        course = await repo.create_course(self.db, name=name, teacher_id=uuid.UUID(teacher_id))
        return course_to_dto(course)

    async def list(self, *, principal_id: str, role: str) -> list[CourseDTO]:
        from sqlalchemy import select
        from .models import CourseModel
        if role in ("teacher", "admin"):
            # Teachers see only their own courses; admins see all
            if role == "teacher":
                result = await self.db.execute(
                    select(CourseModel).where(CourseModel.teacher_id == uuid.UUID(principal_id))
                )
            else:
                result = await self.db.execute(select(CourseModel))
            courses = list(result.scalars().all())
        else:
            # Students see only published courses
            result = await self.db.execute(
                select(CourseModel).where(CourseModel.status == "published")
            )
            courses = list(result.scalars().all())
        return [course_to_dto(c) for c in courses]

    async def get(self, course_id: str) -> CourseDTO:
        course = await repo.get_course(self.db, uuid.UUID(course_id))
        return course_to_dto(course)

    async def update(self, course_id: str, *, principal_id: str, name: str | None, status: CourseStatus | None) -> CourseDTO:
        course = await repo.get_course(self.db, uuid.UUID(course_id))
        if str(course.teacher_id) != principal_id:
            raise ContractHTTPError(ErrorCode.FORBIDDEN, "只能修改自己的课程")
        kwargs: dict[str, Any] = {}
        if name is not None:
            kwargs["name"] = name
        if status is not None:
            kwargs["status"] = status
        if kwargs:
            course = await repo.update_course(self.db, uuid.UUID(course_id), **kwargs)
        return course_to_dto(course)

    async def publish(self, course_id: str, *, principal_id: str) -> CourseDTO:
        course = await repo.get_course(self.db, uuid.UUID(course_id))
        if str(course.teacher_id) != principal_id:
            raise ContractHTTPError(ErrorCode.FORBIDDEN, "只能发布自己的课程")
        if course.status not in {"draft", "published"}:
            raise ContractHTTPError(ErrorCode.CONFLICT, "课程状态不允许发布")
        course = await repo.update_course(self.db, uuid.UUID(course_id), status="published")
        return course_to_dto(course)

    async def batch_import_students(self, rows: list[dict[str, str]]) -> dict[str, int]:
        import re
        _VALID_ROLES = {"student"}  # batch import is student-only; privileged roles via admin API
        _EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
        imported = 0
        failed = 0
        for row in rows:
            email = (row.get("email") or "").strip()
            password = (row.get("password") or "").strip()
            role = (row.get("role") or "student").strip()

            if not email or not _EMAIL_RE.match(email):
                log.warning("batch_import_invalid_email", email=email)
                failed += 1
                continue
            if role not in _VALID_ROLES:
                log.warning("batch_import_invalid_role", role=role, email=email)
                failed += 1
                continue
            if not password:
                log.warning("batch_import_missing_password", email=email)
                failed += 1
                continue
            # bcrypt silently truncates at 72 bytes; reject longer passwords at ingest
            if len(password.encode("utf-8")) > 72:
                log.warning("batch_import_password_too_long", email=email)
                failed += 1
                continue
            try:
                await repo.create_student(
                    self.db,
                    email=email,
                    password_hash=hash_password(password),
                    role=role,
                    trust_level=1,
                    reputation_score=0.0,
                    profile_json={},
                )
                imported += 1
            except ContractHTTPError:
                failed += 1
        return {"imported_count": imported, "failed_rows": failed}

    async def list_course_students(self, course_id: str, *, principal_id: str, role: str) -> list:
        from sqlalchemy import select
        from .models import SubmissionModel, TaskModel
        from .schemas import StudentSummary

        course = await repo.get_course(self.db, uuid.UUID(course_id))
        if role == "teacher" and str(course.teacher_id) != principal_id:
            raise ContractHTTPError(ErrorCode.FORBIDDEN, "只能查看自己课程的学生名单")
        task_result = await self.db.execute(
            select(TaskModel.id).where(TaskModel.course_id == uuid.UUID(course_id))
        )
        task_ids = [row[0] for row in task_result.all()]
        if not task_ids:
            return []

        sub_result = await self.db.execute(
            select(SubmissionModel.student_id).where(
                SubmissionModel.task_id.in_(task_ids)
            ).distinct()
        )
        student_ids = [row[0] for row in sub_result.all()]
        if not student_ids:
            return []

        batch_result = await self.db.execute(
            select(StudentModel).where(StudentModel.id.in_(student_ids))
        )
        students_by_id = {s.id: s for s in batch_result.scalars().all()}

        return [
            StudentSummary(
                student_id=str(sid),
                email=students_by_id[sid].email,
                enrollment_date=isoformat(students_by_id[sid].created_at),
                trust_level=students_by_id[sid].trust_level,
                reputation_score=float(students_by_id[sid].reputation_score),
            )
            for sid in student_ids
            if sid in students_by_id
        ]

    async def update_student(self, student_id: str, request, *, principal_id: str, role: str) -> dict:
        from datetime import datetime, timezone
        from .schemas import StudentUpdateResponse

        student = await repo.get_student_by_id(self.db, uuid.UUID(student_id))

        # Students can only update themselves; teachers can only update students in their courses
        if role == "student" and student_id != principal_id:
            raise ContractHTTPError(ErrorCode.FORBIDDEN, "学生只能修改自己的信息")
        if role == "teacher":
            # Verify the student has submitted to at least one of this teacher's courses
            enrolled = await self.db.scalar(
                select(SubmissionModel.id)
                .join(TaskModel, TaskModel.id == SubmissionModel.task_id)
                .join(CourseModel, CourseModel.id == TaskModel.course_id)
                .where(
                    SubmissionModel.student_id == uuid.UUID(student_id),
                    CourseModel.teacher_id == uuid.UUID(principal_id),
                )
                .limit(1)
            )
            if enrolled is None:
                raise ContractHTTPError(ErrorCode.FORBIDDEN, "只能修改自己课程内的学生信息")
        kwargs: dict[str, Any] = {}
        if request.name is not None:
            kwargs["profile_json"] = {**student.profile_json, "name": request.name}
        if request.email is not None:
            kwargs["email"] = str(request.email)
        # Only admins may change trust_level; students and teachers cannot escalate trust.
        if request.trust_level is not None:
            if role != "admin":
                raise ContractHTTPError(ErrorCode.FORBIDDEN, "只有管理员可以修改信任等级")
            kwargs["trust_level"] = request.trust_level
        if kwargs:
            from sqlalchemy import update as sa_update
            await self.db.execute(
                sa_update(StudentModel).where(StudentModel.id == uuid.UUID(student_id)).values(**kwargs)
            )
            await self.db.flush()
        return StudentUpdateResponse(
            student_id=student_id,
            updated_at=isoformat(datetime.now(timezone.utc)) or "",
        )


class TaskService:
    def __init__(self, db: AsyncSession, notifications: NotificationService) -> None:
        self.db = db
        self.notifications = notifications

    async def create(self, payload: dict[str, Any]) -> TaskDTO:
        # course_id may come as uuid.UUID (from Pydantic schema) or str; normalize to uuid.UUID.
        cid = payload["course_id"] if isinstance(payload["course_id"], uuid.UUID) else uuid.UUID(str(payload["course_id"]))
        await repo.get_course(self.db, cid)
        task = await repo.create_task(
            self.db,
            course_id=cid,
            type=payload["type"],
            title=payload["title"],
            description=payload.get("description", ""),
            submission_config=payload.get("submission_config", {}),
        )
        return task_to_dto(task)

    async def get(self, task_id: str) -> TaskDTO:
        task = await repo.get_task(self.db, uuid.UUID(task_id))
        return task_to_dto(task)

    async def list(self, course_id: str | None = None) -> list[TaskDTO]:
        if course_id is not None:
            tasks = await repo.list_tasks_by_course(self.db, uuid.UUID(course_id))
        else:
            # Require course_id — returning all tasks across all courses is a data leak
            raise ContractHTTPError(ErrorCode.VALIDATION_ERROR, "course_id 参数必填")
        return [task_to_dto(t) for t in tasks]

    async def submit(self, *, task_id: str, student_id: str, task_type: str, content_url: str) -> dict[str, str]:
        task_uuid = uuid.UUID(task_id)
        student_uuid = uuid.UUID(student_id)
        locked_task_result = await self.db.execute(
            select(TaskModel).where(TaskModel.id == task_uuid).with_for_update()
        )
        task = locked_task_result.scalar_one_or_none()
        if task is None:
            raise ContractHTTPError(ErrorCode.NOT_FOUND, f"Task {task_id} not found")
        if task.type != task_type:
            raise ContractHTTPError(ErrorCode.BAD_REQUEST, "task_type 与任务类型不匹配")

        # Verify student has submitted to this course before (enrollment proxy) OR
        # simply check the course is published — a stricter enrollment table is C-package scope.
        course = await repo.get_course(self.db, task.course_id)
        if course.status != "published":
            raise ContractHTTPError(ErrorCode.FORBIDDEN, "课程未发布，不接受提交")

        result = await self.db.execute(
            select(SubmissionModel)
            .where(
                SubmissionModel.task_id == task_uuid,
                SubmissionModel.student_id == student_uuid,
            )
            .with_for_update()
        )
        attempts = list(result.scalars().all())
        max_attempts = int(task.submission_config.get("max_attempts", 999))
        if len(attempts) >= max_attempts:
            raise ContractHTTPError(ErrorCode.CONFLICT, "已达到最大提交次数")

        grading_engine = GRADING_ENGINE_BY_TASK_TYPE.get(task.type, "llm_assignment_grader")
        try:
            submission = await repo.create_submission(
                self.db,
                student_id=student_uuid,
                task_id=task_uuid,
                content_path=content_url,
                status="submitted",
                rubric_scores={},
            )
        except SQLAlchemyError as exc:
            log.error("submit_db_error", exc_info=True)
            raise ContractHTTPError(ErrorCode.INTERNAL_ERROR, "提交失败") from exc

        from . import celery_tasks
        from .main import GRADING_JOBS_TOTAL
        celery_result = celery_tasks.grade_submission.apply_async(
            args=[str(submission.id), grading_engine]
        )
        GRADING_JOBS_TOTAL.labels(grading_engine=grading_engine).inc()

        return {
            "submission_id": str(submission.id),
            "status": submission.status,
            "celery_task_id": celery_result.id,
            "grading_engine": grading_engine,
        }

    async def list_submissions(self, task_id: str, student_id: str | None = None) -> dict[str, list[dict[str, Any]]]:
        stmt = select(SubmissionModel).where(SubmissionModel.task_id == uuid.UUID(task_id))
        if student_id is not None:
            stmt = stmt.where(SubmissionModel.student_id == uuid.UUID(student_id))
        result = await self.db.execute(stmt)
        items = list(result.scalars().all())
        return {
            "submissions": [
                {
                    "submission_id": str(s.id),
                    "student_id": str(s.student_id),
                    "submitted_at": isoformat(s.created_at),
                    "status": s.status,
                    "ai_score": float(s.ai_score) if s.ai_score is not None else None,
                    "content_url": s.content_path,
                }
                for s in items
            ]
        }

    async def review_submission(
        self,
        submission_id: str,
        *,
        principal_id: str,
        principal_role: str,
        feedback_text: str | None,
        ai_score: float | None,
        student_viewed: bool,
        student_acted: bool,
    ) -> dict[str, Any]:
        submission = await repo.get_submission(self.db, uuid.UUID(submission_id))

        # Teachers may only review submissions belonging to their own courses.
        if principal_role == "teacher":
            owned = await self.db.scalar(
                select(CourseModel.id)
                .join(TaskModel, TaskModel.course_id == CourseModel.id)
                .where(
                    TaskModel.id == submission.task_id,
                    CourseModel.teacher_id == uuid.UUID(principal_id),
                )
            )
            if owned is None:
                raise ContractHTTPError(ErrorCode.FORBIDDEN, "只能审阅自己课程的提交")
        kwargs: dict[str, Any] = {}
        if ai_score is not None:
            kwargs["ai_score"] = ai_score
        if feedback_text is not None:
            kwargs["feedback_text"] = feedback_text
        submission = await repo.update_submission_status(
            self.db, uuid.UUID(submission_id), "returned", **kwargs
        )
        try:
            interaction = await repo.create_feedback_interaction(
                self.db,
                submission_id=submission.id,
                student_viewed_at=datetime.now(timezone.utc) if student_viewed else None,
                student_acted=student_acted,
                acted_at=datetime.now(timezone.utc) if student_acted else None,
            )
        except SQLAlchemyError as exc:
            log.error("feedback_interaction_error", exc_info=True)
            raise ContractHTTPError(ErrorCode.INTERNAL_ERROR, "反馈记录失败") from exc

        self.notifications.queue_notification(
            student_id=str(submission.student_id),
            kind="grading_returned",
            payload={"submission_id": submission_id},
        )
        return {
            "submission_id": submission_id,
            "status": submission.status,
            "feedback_interaction_id": str(interaction.id),
        }


class LearnerStateService:
    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    # ── typed write helpers ───────────────────────────────────────────────────

    async def update_mastery_prob(
        self,
        student_id: uuid.UUID,
        kc_id: uuid.UUID,
        mastery_prob: float,
        confidence: float = 1.0,
        last_review_at: datetime | None = None,
    ) -> None:
        """Update mastery_prob using GREATEST semantics (never go backward).

        Optionally writes last_review_at when provided.
        """
        from datetime import timedelta

        now = datetime.now(timezone.utc)
        initial_review_at = last_review_at
        result = await self.db.execute(
            select(LearnerStateModel)
            .where(
                LearnerStateModel.student_id == student_id,
                LearnerStateModel.kc_id == kc_id,
            )
            .with_for_update()
        )
        row = result.scalar_one_or_none()
        if row is None:
            self.db.add(
                LearnerStateModel(
                    student_id=student_id,
                    kc_id=kc_id,
                    mastery_prob=mastery_prob,
                    misconceptions=[],
                    last_review_at=initial_review_at,
                    next_review_at=(initial_review_at or now) + timedelta(days=1),
                )
            )
            return

        update_values: dict[str, Any] = {
            "mastery_prob": func.greatest(LearnerStateModel.mastery_prob, mastery_prob),
        }
        if last_review_at is not None:
            update_values["last_review_at"] = last_review_at
        await self.db.execute(
            sa_update(LearnerStateModel)
            .where(
                LearnerStateModel.student_id == student_id,
                LearnerStateModel.kc_id == kc_id,
            )
            .values(**update_values)
        )

    async def update_fsrs_fields(
        self,
        student_id: uuid.UUID,
        kc_id: uuid.UUID,
        fsrs_stability: float,
        fsrs_difficulty: float,
        fsrs_due: datetime,
        review_count: int,
    ) -> None:
        """Update FSRS scheduling fields only."""
        result = await self.db.execute(
            select(LearnerStateModel)
            .where(
                LearnerStateModel.student_id == student_id,
                LearnerStateModel.kc_id == kc_id,
            )
            .with_for_update()
        )
        row = result.scalar_one_or_none()
        if row is None:
            row = LearnerStateModel(
                student_id=student_id,
                kc_id=kc_id,
                mastery_prob=0.0,
                misconceptions=[],
                stability=fsrs_stability,
                difficulty=fsrs_difficulty,
                next_review_at=fsrs_due,
                reps=review_count,
            )
            self.db.add(row)
        else:
            row.stability = fsrs_stability
            row.difficulty = fsrs_difficulty
            row.next_review_at = fsrs_due
            row.reps = review_count

    async def update_misconceptions(
        self,
        student_id: uuid.UUID,
        kc_id: uuid.UUID,
        misconceptions: list[str],
        merge_strategy: str = "deduplicate",
    ) -> None:
        """Update misconceptions field only."""
        result = await self.db.execute(
            select(LearnerStateModel)
            .where(
                LearnerStateModel.student_id == student_id,
                LearnerStateModel.kc_id == kc_id,
            )
            .with_for_update()
        )
        row = result.scalar_one_or_none()
        if row is None:
            row = LearnerStateModel(
                student_id=student_id,
                kc_id=kc_id,
                mastery_prob=0.0,
                misconceptions=list(misconceptions),
            )
            self.db.add(row)
        else:
            if merge_strategy == "replace":
                row.misconceptions = list(misconceptions)
            elif merge_strategy == "append":
                row.misconceptions = list(row.misconceptions) + list(misconceptions)
            elif merge_strategy == "fifo_20":
                # New items prepended so they appear first; deduplicate preserving new order
                combined = list(misconceptions) + list(row.misconceptions)
                seen: set[str] = set()
                unique: list[str] = []
                for item in combined:
                    if item not in seen:
                        seen.add(item)
                        unique.append(item)
                row.misconceptions = unique[:20]  # keep most recent 20 (new items at front)
            else:  # deduplicate (default)
                new_list = list(
                    dict.fromkeys(list(row.misconceptions) + list(misconceptions))
                )
                # After deduplication, apply FIFO 20-item limit
                if len(new_list) > 20:
                    new_list = new_list[-20:]  # keep most recent 20
                row.misconceptions = new_list

    # ── orchestrator ─────────────────────────────────────────────────────────

    async def patch(self, student_id: str, course_id: str, request: LearnerStatePatchRequest) -> dict[str, Any]:
        now = datetime.now(timezone.utc)
        sid = uuid.UUID(student_id)
        cid = uuid.UUID(course_id)
        await self.db.execute(text("LOCK TABLE learner_state IN SHARE ROW EXCLUSIVE MODE"))
        for kc_name, mastery in request.kc_mastery_update.items():
            # Include course_id in UUID derivation so each course gets its own KC namespace
            kc_id = uuid.uuid5(_KC_NAMESPACE, f"{course_id}:{kc_name}")

            # Ensure the KnowledgeConcept record exists (FK requirement in real DB).
            # Use a savepoint so a conflict on KC insert doesn't abort the whole transaction.
            kc_result = await self.db.execute(
                select(KnowledgeConceptModel).where(KnowledgeConceptModel.id == kc_id)
            )
            if kc_result.scalar_one_or_none() is None:
                # Try to find or create the course (may not exist if called from AI service)
                course_result = await self.db.execute(
                    select(CourseModel).where(CourseModel.id == cid)
                )
                if course_result.scalar_one_or_none() is not None:
                    # Course exists — safe to create KC with proper FK
                    kc = KnowledgeConceptModel(
                        id=kc_id,
                        name=kc_name,
                        course_id=cid,
                        bloom_level="remember",
                        difficulty_level="medium",
                        confidence=1.0,
                    )
                    self.db.add(kc)
                    try:
                        async with self.db.begin_nested():
                            await self.db.flush()
                    except IntegrityError:
                        pass  # Already created by a concurrent request — savepoint rolled back, outer tx intact

            # Delegate to typed write functions
            await self.update_mastery_prob(sid, kc_id, mastery)

            if request.misconceptions_add:
                await self.update_misconceptions(
                    sid, kc_id,
                    list(request.misconceptions_add),
                    merge_strategy=request.misconceptions_merge_strategy,
                )

        try:
            await self.db.flush()
        except IntegrityError as exc:
            raise ContractHTTPError(ErrorCode.CONFLICT, "LearnerState conflict") from exc

        return {
            "student_id": student_id,
            "course_id": course_id,
            "kcMastery": {name: val for name, val in request.kc_mastery_update.items()},
            "misconceptions": list(request.misconceptions_add),
            "updated_at": isoformat(now),
        }


class VideoService:
    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def record_event(
        self,
        *,
        student_id: str,
        video_id: str,
        verb: str,
        time_from: float,
        time_to: float,
        timestamp: str,
    ) -> dict[str, str]:
        # Only set resource_id when video_id is a UUID that exists in the resource table
        resource_uuid: uuid.UUID | None = None
        if _is_uuid(video_id):
            candidate = uuid.UUID(video_id)
            from .models import ResourceModel
            resource_row = await self.db.get(ResourceModel, candidate)
            if resource_row is not None:
                resource_uuid = candidate

        try:
            event = await repo.create_video_event(
                self.db,
                student_id=uuid.UUID(student_id),
                resource_id=resource_uuid,
                verb=verb,
                time_from=time_from,
                time_to=time_to,
            )
        except SQLAlchemyError as exc:
            log.error("video_event_db_error", exc_info=True)
            raise ContractHTTPError(ErrorCode.INTERNAL_ERROR, "视频事件记录失败") from exc

        statement = {
            "actor": {"account": {"name": student_id}},
            "verb": {"id": verb, "display": {"en-US": verb}},
            "object": {"id": video_id},
            "result": {"extensions": {"time_from": time_from, "time_to": time_to}},
            "timestamp": timestamp,
        }
        statement_id = str(event.id)
        try:
            await repo.create_xapi_statement(
                self.db, statement_id=statement_id, statement=statement
            )
        except ContractHTTPError:
            pass  # duplicate dispatch; statement already stored

        from . import celery_tasks
        celery_tasks.dispatch_video_event.apply_async(args=[statement])

        return {"event_id": str(event.id), "status": "recorded"}


def _is_uuid(value: str) -> bool:
    try:
        uuid.UUID(value)
        return True
    except ValueError:
        return False


# ── VideoHeatmapService ────────────────────────────────────────────────────────

_BUCKET_SECONDS = 10  # Heatmap bucket width in seconds
_HOTSPOT_RATIO = 1.5  # Ratio above average to mark as hotspot
_MAX_HOTSPOTS = 5     # Per G-web-ux.md §4.2: at most 5 markers on progress bar


class VideoHeatmapService:
    """Aggregates video_event rows into bucket-level hotspot data.

    The heatmap covers paused + seeked events (moments where students stopped
    or re-watched), buckets them into 10-second intervals, then flags buckets
    whose count exceeds 1.5× the per-resource average as hotspots.

    Results are cached in Kvrocks for 1 hour to avoid re-scanning all events
    on every page load.
    """

    def __init__(self, db: AsyncSession, settings: AppSettings) -> None:
        self.db = db
        self.settings = settings

    async def _get_cache(self, key: str) -> dict[str, Any] | None:
        """Retrieve a cached heatmap payload from Kvrocks, or None on miss/error."""
        if not self.settings.REDIS_URL:
            return None
        try:
            import json as _json
            import redis.asyncio as aioredis
            r = aioredis.from_url(self.settings.REDIS_URL, decode_responses=True, socket_timeout=1.0)
            raw = await r.get(key)
            await r.aclose()
            if raw:
                return _json.loads(raw)
        except Exception:
            pass
        return None

    async def _set_cache(self, key: str, payload: dict[str, Any]) -> None:
        """Write heatmap payload to Kvrocks with 1-hour TTL. Silent on error."""
        if not self.settings.REDIS_URL:
            return
        try:
            import json as _json
            import redis.asyncio as aioredis
            r = aioredis.from_url(self.settings.REDIS_URL, decode_responses=True, socket_timeout=1.0)
            await r.set(key, _json.dumps(payload), ex=3600)
            await r.aclose()
        except Exception:
            pass

    async def get_heatmap(
        self,
        resource_id: str,
        principal_role: str,
        principal_student_id: str | None = None,
    ) -> dict[str, Any]:
        """Return heatmap for resource_id.

        Students see hotspots derived from all enrolled students' events for
        the same resource (class-level density).  Teachers see the same data
        but the endpoint is not gated to a specific section.
        """
        rid = uuid.UUID(resource_id)

        # Permission: resource must exist
        from .models import ResourceModel
        resource_row = await self.db.get(ResourceModel, rid)
        if resource_row is None:
            raise ContractHTTPError(ErrorCode.NOT_FOUND, f"Resource {resource_id} not found")

        cache_key = f"video_heatmap:{resource_id}"
        cached = await self._get_cache(cache_key)
        if cached:
            return cached

        payload = await self._compute_heatmap(rid, resource_row)
        await self._set_cache(cache_key, payload)
        return payload

    async def _compute_heatmap(
        self, rid: uuid.UUID, resource_row: Any
    ) -> dict[str, Any]:
        from .models import VideoEventModel
        from sqlalchemy import cast, Integer
        from decimal import Decimal

        # Query all paused/seeked events for this resource
        result = await self.db.execute(
            select(VideoEventModel.time_from)
            .where(
                VideoEventModel.resource_id == rid,
                VideoEventModel.verb.in_(["paused", "seeked"]),
            )
        )
        raw_times: list[float] = [float(row[0]) for row in result.all()]

        if not raw_times:
            return {
                "resource_id": str(rid),
                "duration_seconds": 0,
                "hotspots": [],
            }

        # Bucket counts: key = bucket_index, value = count
        bucket_counts: dict[int, int] = {}
        for t in raw_times:
            bucket = int(t) // _BUCKET_SECONDS
            bucket_counts[bucket] = bucket_counts.get(bucket, 0) + 1

        total = sum(bucket_counts.values())
        num_buckets = len(bucket_counts)
        avg = total / num_buckets if num_buckets else 0

        # Determine video duration: use max event time + one bucket
        max_time = max(raw_times)
        duration_seconds = int(max_time) + _BUCKET_SECONDS

        # Identify hotspot buckets, sorted by count descending, capped at MAX_HOTSPOTS
        threshold = avg * _HOTSPOT_RATIO
        hotspot_buckets = sorted(
            [(idx, cnt) for idx, cnt in bucket_counts.items() if cnt >= threshold],
            key=lambda x: -x[1],
        )[:_MAX_HOTSPOTS]

        hotspots = [
            {
                "time_seconds": idx * _BUCKET_SECONDS,
                "event_count": cnt,
                "ratio": round(cnt / avg, 2) if avg else 0.0,
            }
            for idx, cnt in sorted(hotspot_buckets, key=lambda x: x[0])
        ]

        return {
            "resource_id": str(rid),
            "duration_seconds": duration_seconds,
            "hotspots": hotspots,
        }


class AnalyticsService:
    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def student_analytics(self, student_id: str, course_id: str, *, limit: int = 200, offset: int = 0) -> dict[str, Any]:
        sid = uuid.UUID(student_id)
        cid = uuid.UUID(course_id)

        # 404 if course does not exist
        course_row = await self.db.execute(select(CourseModel).where(CourseModel.id == cid))
        if course_row.scalar_one_or_none() is None:
            raise ContractHTTPError(ErrorCode.NOT_FOUND, f"Course {course_id} not found")

        # Compute overall score across ALL submissions first (not paginated), then page for per_task list.
        all_result = await self.db.execute(
            select(SubmissionModel)
            .join(TaskModel, SubmissionModel.task_id == TaskModel.id)
            .where(SubmissionModel.student_id == sid, TaskModel.course_id == cid)
        )
        all_submissions = list(all_result.scalars().all())
        graded_scores = [float(s.ai_score) for s in all_submissions if s.ai_score is not None]
        overall_score = round(sum(graded_scores) / len(graded_scores), 2) if graded_scores else 0.0

        # Paginated per_task view
        result = await self.db.execute(
            select(SubmissionModel)
            .join(TaskModel, SubmissionModel.task_id == TaskModel.id)
            .where(SubmissionModel.student_id == sid, TaskModel.course_id == cid)
            .order_by(SubmissionModel.created_at.desc())
            .limit(limit)
            .offset(offset)
        )
        submissions = list(result.scalars().all())

        # Rank percentile: compare this student's overall_score against all students.
        # Use avg per student across ALL submissions (not paginated) for a fair comparison.
        all_scores_result = await self.db.execute(
            select(SubmissionModel.student_id, func.avg(SubmissionModel.ai_score).label("avg_score"))
            .join(TaskModel, SubmissionModel.task_id == TaskModel.id)
            .where(TaskModel.course_id == cid, SubmissionModel.ai_score.isnot(None))
            .group_by(SubmissionModel.student_id)
        )
        all_rows = all_scores_result.all()
        all_student_scores = [float(r.avg_score) for r in all_rows if r.avg_score is not None]
        if len(all_student_scores) <= 1:
            rank_percentile = 100.0
        else:
            # Percentile = fraction of other students whose score is strictly below this student.
            below = sum(1 for s in all_student_scores if s < overall_score)
            rank_percentile = round(below / (len(all_student_scores) - 1) * 100, 1)

        # Student's KC mastery in this course
        kc_result = await self.db.execute(
            select(LearnerStateModel, KnowledgeConceptModel.name)
            .join(KnowledgeConceptModel, LearnerStateModel.kc_id == KnowledgeConceptModel.id)
            .where(
                LearnerStateModel.student_id == sid,
                KnowledgeConceptModel.course_id == cid,
            )
        )
        kc_rows = kc_result.all()
        kc_mastery_summary = {name: round(float(ls.mastery_prob), 4) for ls, name in kc_rows}
        weak_kc_names = [name for ls, name in kc_rows if float(ls.mastery_prob) < 0.6]

        return {
            "student_id": student_id,
            "overall_score": overall_score,
            "rank_percentile": rank_percentile,
            "weak_kcs": weak_kc_names,
            "per_task": [
                {
                    "task_id": str(s.task_id),
                    "score": float(s.ai_score) if s.ai_score is not None else 0.0,
                    "possible": 100.0,
                    "feedback_summary": s.feedback_text or "",
                }
                for s in submissions
            ],
            "kcMastery_summary": kc_mastery_summary,
        }

    async def class_analytics(self, course_id: str, *, limit: int = 200, offset: int = 0, principal_id: str | None = None, principal_role: str | None = None) -> dict[str, Any]:
        cid = uuid.UUID(course_id)

        # 404 if course does not exist; also provides ownership check for teachers.
        course_row = await self.db.execute(select(CourseModel).where(CourseModel.id == cid))
        course = course_row.scalar_one_or_none()
        if course is None:
            raise ContractHTTPError(ErrorCode.NOT_FOUND, f"Course {course_id} not found")
        if principal_role == "teacher" and principal_id is not None:
            if str(course.teacher_id) != principal_id:
                raise ContractHTTPError(ErrorCode.FORBIDDEN, "只能查看自己课程的班级数据")

        # Paginate over distinct student_ids who have submissions in this course
        student_ids_result = await self.db.execute(
            select(SubmissionModel.student_id)
            .join(TaskModel, SubmissionModel.task_id == TaskModel.id)
            .where(TaskModel.course_id == cid)
            .distinct()
            .order_by(SubmissionModel.student_id)
            .limit(limit)
            .offset(offset)
        )
        paged_student_ids = [row[0] for row in student_ids_result.all()]

        # Fetch all submissions for these students (not globally paginated)
        if paged_student_ids:
            result = await self.db.execute(
                select(SubmissionModel)
                .join(TaskModel, SubmissionModel.task_id == TaskModel.id)
                .where(TaskModel.course_id == cid, SubmissionModel.student_id.in_(paged_student_ids))
            )
            submissions = list(result.scalars().all())
        else:
            submissions = []

        task_count_result = await self.db.execute(
            select(func.count()).select_from(TaskModel).where(TaskModel.course_id == cid)
        )
        task_count = task_count_result.scalar() or 1

        by_student: dict[str, list[SubmissionModel]] = {}
        for s in submissions:
            by_student.setdefault(str(s.student_id), []).append(s)

        # Collect learner states scoped to this course only (for paged students)
        if paged_student_ids:
            ls_result = await self.db.execute(
                select(LearnerStateModel, KnowledgeConceptModel.name)
                .join(KnowledgeConceptModel, LearnerStateModel.kc_id == KnowledgeConceptModel.id)
                .where(
                    KnowledgeConceptModel.course_id == cid,
                    LearnerStateModel.student_id.in_(paged_student_ids),
                )
            )
        else:
            ls_result = await self.db.execute(
                select(LearnerStateModel, KnowledgeConceptModel.name)
                .join(KnowledgeConceptModel, LearnerStateModel.kc_id == KnowledgeConceptModel.id)
                .where(KnowledgeConceptModel.course_id == cid)
            )
        ls_rows = ls_result.all()
        ls_by_student: dict[str, list[LearnerStateModel]] = {}
        kc_students: dict[str, dict[str, float]] = {}
        for ls, kc_name in ls_rows:
            ls_by_student.setdefault(str(ls.student_id), []).append(ls)
            kc_students.setdefault(kc_name, {})[str(ls.student_id)] = round(float(ls.mastery_prob), 4)

        all_student_ids = set(by_student.keys()) | set(ls_by_student.keys())

        scores: list[float] = []
        at_risk_students: list[dict[str, Any]] = []
        for sid in all_student_ids:
            subs = by_student.get(sid, [])
            graded_subs = [s for s in subs if s.ai_score is not None]
            student_avg = round(sum(float(s.ai_score) for s in graded_subs) / len(graded_subs), 2) if graded_subs else 0.0
            scores.append(student_avg)
            completion_rate = len(subs) / task_count

            ls_rows_s = ls_by_student.get(sid, [])
            mastery_values = [float(r.mastery_prob) for r in ls_rows_s]
            avg_mastery = sum(mastery_values) / len(mastery_values) if mastery_values else 0.0

            risk_level = None
            reasons: list[str] = []
            if avg_mastery < 0.4 and completion_rate < 0.5:
                risk_level = "high"
                reasons = ["avg_kcMastery < 0.4", "submission_completion_rate < 0.5"]
            elif avg_mastery < 0.6 or completion_rate < 0.7:
                risk_level = "medium"
                if avg_mastery < 0.6:
                    reasons.append("avg_kcMastery < 0.6")
                if completion_rate < 0.7:
                    reasons.append("submission_completion_rate < 0.7")

            if risk_level is not None:
                at_risk_students.append({
                    "student_id": sid,
                    "risk_level": risk_level,
                    "warning_reasons": reasons,
                })

        average_score = round(sum(scores) / len(scores), 2) if scores else 0.0
        distribution = [
            {"bucket": "0-59", "count": sum(1 for s in scores if s < 60)},
            {"bucket": "60-79", "count": sum(1 for s in scores if 60 <= s < 80)},
            {"bucket": "80-100", "count": sum(1 for s in scores if s >= 80)},
        ]
        kc_heatmap = [
            {"kc_name": kc_name, "mastery_by_student": mastery_map}
            for kc_name, mastery_map in sorted(kc_students.items())
        ]

        # last_week_score_distribution: scores from submissions 7-14 days ago
        now = datetime.now(timezone.utc)
        week_start = now - timedelta(days=14)
        week_end = now - timedelta(days=7)
        last_week_result = await self.db.execute(
            select(SubmissionModel)
            .join(TaskModel, SubmissionModel.task_id == TaskModel.id)
            .where(
                TaskModel.course_id == cid,
                SubmissionModel.created_at >= week_start,
                SubmissionModel.created_at < week_end,
            )
        )
        last_week_subs = list(last_week_result.scalars().all())
        last_week_by_student: dict[str, list[SubmissionModel]] = {}
        for s in last_week_subs:
            last_week_by_student.setdefault(str(s.student_id), []).append(s)
        last_week_scores: list[float] = []
        for sid, subs in last_week_by_student.items():
            graded = [s for s in subs if s.ai_score is not None]
            if graded:
                last_week_scores.append(
                    round(sum(float(s.ai_score) for s in graded) / len(graded), 2)
                )
        if last_week_scores:
            last_week_distribution = [
                {"bucket": "0-59", "count": sum(1 for s in last_week_scores if s < 60)},
                {"bucket": "60-79", "count": sum(1 for s in last_week_scores if 60 <= s < 80)},
                {"bucket": "80-100", "count": sum(1 for s in last_week_scores if s >= 80)},
            ]
        else:
            last_week_distribution = []

        return {
            "average_score": average_score,
            "score_distribution": distribution,
            "last_week_score_distribution": last_week_distribution,
            "at_risk_students": at_risk_students,
            "kc_heatmap": kc_heatmap,
        }

    async def fogg_trigger(
        self,
        student_id: str,
        course_id: str,
        current_task_id: str | None,
    ) -> dict[str, object]:
        """Fogg B=MAP motivation trigger analysis for a student in a course."""
        sid = uuid.UUID(student_id)
        cid = uuid.UUID(course_id)

        # 1. Compute ability_level from KC mastery for this student+course
        ls_result = await self.db.execute(
            select(LearnerStateModel.mastery_prob)
            .join(KnowledgeConceptModel, LearnerStateModel.kc_id == KnowledgeConceptModel.id)
            .where(
                LearnerStateModel.student_id == sid,
                KnowledgeConceptModel.course_id == cid,
            )
        )
        mastery_values = [float(row[0]) for row in ls_result.all()]
        avg_mastery = sum(mastery_values) / len(mastery_values) if mastery_values else 0.0
        if avg_mastery < 0.4:
            ability_level = "low"
        elif avg_mastery <= 0.7:
            ability_level = "medium"
        else:
            ability_level = "high"

        # 2. Compute motivation signal: submissions in last 7 days
        cutoff = datetime.now(timezone.utc) - timedelta(days=7)
        recent_result = await self.db.execute(
            select(func.count())
            .select_from(SubmissionModel)
            .join(TaskModel, SubmissionModel.task_id == TaskModel.id)
            .where(
                SubmissionModel.student_id == sid,
                TaskModel.course_id == cid,
                SubmissionModel.created_at >= cutoff,
            )
        )
        recent_count = recent_result.scalar() or 0
        motivation_signal = "high" if recent_count >= 3 else "low"

        # 3. Map ability×motivation to fogg_recommendation
        if ability_level == "low" and motivation_signal == "low":
            action = "simplify_task"
            message: str | None = "这道题有难度，先试试基础版本"
        elif ability_level == "low" and motivation_signal == "high":
            action = "positive_reinforcement"
            message = "你最近很活跃！坚持下去"
        elif ability_level in ("medium", "high") and motivation_signal == "low":
            action = "community_prompt"
            message = "试试在讨论区分享你的思路？"
        else:
            action = "continue"
            message = None

        return {
            "student_id": student_id,
            "course_id": course_id,
            "current_task_id": current_task_id,
            "ability_level": ability_level,
            "avg_mastery": round(avg_mastery, 4),
            "motivation_signal": motivation_signal,
            "recent_submission_count": recent_count,
            "fogg_recommendation": {
                "action": action,
                "message": message,
            },
        }

    async def kc_at_risk(self, kc_id: str, course_id: str) -> dict[str, object]:
        """Return students with mastery_prob < 0.4 for a given KC, with risk level."""
        kid = uuid.UUID(kc_id)
        cid = uuid.UUID(course_id)

        # Verify the KC exists and belongs to the course
        kc_row = await self.db.execute(
            select(KnowledgeConceptModel).where(
                KnowledgeConceptModel.id == kid,
                KnowledgeConceptModel.course_id == cid,
            )
        )
        kc = kc_row.scalar_one_or_none()
        if kc is None:
            raise ContractHTTPError(ErrorCode.NOT_FOUND, f"KC {kc_id} not found in course {course_id}")

        # 1. Find students with mastery_prob < 0.4 for this KC
        at_risk_result = await self.db.execute(
            select(LearnerStateModel.student_id, LearnerStateModel.mastery_prob)
            .where(
                LearnerStateModel.kc_id == kid,
                LearnerStateModel.mastery_prob < 0.4,
            )
        )
        at_risk_rows = at_risk_result.all()

        if not at_risk_rows:
            return {"kc_id": kc_id, "kc_name": kc.name, "students": []}

        at_risk_student_ids = [row[0] for row in at_risk_rows]
        mastery_by_student = {str(row[0]): float(row[1]) for row in at_risk_rows}

        # 2. Compute completion_rate per student (submitted tasks / total tasks)
        task_count_result = await self.db.execute(
            select(func.count()).select_from(TaskModel).where(TaskModel.course_id == cid)
        )
        task_count = task_count_result.scalar() or 1

        sub_count_result = await self.db.execute(
            select(SubmissionModel.student_id, func.count().label("cnt"))
            .join(TaskModel, SubmissionModel.task_id == TaskModel.id)
            .where(
                TaskModel.course_id == cid,
                SubmissionModel.student_id.in_(at_risk_student_ids),
            )
            .group_by(SubmissionModel.student_id)
        )
        sub_counts = {str(row[0]): int(row[1]) for row in sub_count_result.all()}

        # 3. Build result list with risk_level
        students = []
        for sid in at_risk_student_ids:
            sid_str = str(sid)
            mastery = mastery_by_student[sid_str]
            completion_rate = round(sub_counts.get(sid_str, 0) / task_count, 4)
            if mastery < 0.3 and completion_rate < 0.5:
                risk_level = "high"
            else:
                risk_level = "medium"
            students.append({
                "student_id": sid_str,
                "mastery_prob": round(mastery, 4),
                "completion_rate": completion_rate,
                "risk_level": risk_level,
            })

        # Sort by mastery_prob ascending (worst first)
        students.sort(key=lambda x: x["mastery_prob"])

        return {"kc_id": kc_id, "kc_name": kc.name, "students": students}

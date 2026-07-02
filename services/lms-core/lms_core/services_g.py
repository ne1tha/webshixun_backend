from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

import structlog
from sqlalchemy import func, select, update as sa_update
from sqlalchemy.ext.asyncio import AsyncSession

from packages.contracts import ErrorCode

from .errors import ContractHTTPError
from .models import (
    AcademicYearModel,
    AdministrativeClassModel,
    AttendanceAmendmentRequestModel,
    AttendanceRecordModel,
    AttendanceSessionModel,
    DeadLetterLogModel,
    EnrollmentBanLogModel,
    EnrollmentModel,
    GradeComponentModel,
    GradeComponentRecordModel,
    GradingSchemeModel,
    GroupMembershipModel,
    GroupModel,
    LearnerCourseStateModel,
    NotificationLogModel,
    QuestionBankModel,
    QuestionModel,
    RemedialRecordModel,
    SectionModel,
    SemesterModel,
    StudentProfileModel,
    StudentModel,
)
from .notifications import NotificationService

log = structlog.get_logger()


def _now() -> datetime:
    return datetime.now(timezone.utc)


# ── Academic Year ───────────────────────────────────────────────────────────────

class AcademicYearService:
    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def list(self, *, page: int = 1, page_size: int = 20) -> dict[str, Any]:
        offset = (page - 1) * page_size
        q = select(AcademicYearModel).order_by(AcademicYearModel.start_date.desc())
        total_q = select(func.count()).select_from(AcademicYearModel)
        total = (await self.db.execute(total_q)).scalar_one()
        rows = (await self.db.execute(q.offset(offset).limit(page_size))).scalars().all()
        return {"data": [_ay_to_dict(r) for r in rows], "total": total, "page": page, "page_size": page_size}

    async def create(self, *, name: str, start_date: Any, end_date: Any, is_current: bool = False) -> dict[str, Any]:
        if end_date <= start_date:
            raise ContractHTTPError(ErrorCode.INVALID_DATE_RANGE, "end_date 必须晚于 start_date")
        existing = (await self.db.execute(select(AcademicYearModel).where(AcademicYearModel.name == name))).scalar_one_or_none()
        if existing:
            raise ContractHTTPError(ErrorCode.ACADEMIC_YEAR_NAME_DUPLICATE, f"学年名称 {name!r} 已存在")
        if is_current:
            await self.db.execute(sa_update(AcademicYearModel).values(is_current=False))
        ay = AcademicYearModel(id=uuid.uuid4(), name=name, start_date=start_date, end_date=end_date, is_current=is_current)
        self.db.add(ay)
        await self.db.flush()
        return _ay_to_dict(ay)

    async def get(self, ay_id: str) -> AcademicYearModel:
        obj = (await self.db.execute(select(AcademicYearModel).where(AcademicYearModel.id == uuid.UUID(ay_id)))).scalar_one_or_none()
        if not obj:
            raise ContractHTTPError(ErrorCode.ACADEMIC_YEAR_NOT_FOUND, "学年不存在")
        return obj

    async def patch(self, ay_id: str, updates: dict[str, Any]) -> dict[str, Any]:
        ay = await self.get(ay_id)
        if "start_date" in updates:
            ay.start_date = updates["start_date"]
        if "end_date" in updates:
            ay.end_date = updates["end_date"]
        if ay.end_date <= ay.start_date:
            raise ContractHTTPError(ErrorCode.INVALID_DATE_RANGE, "end_date 必须晚于 start_date")
        if "is_current" in updates and updates["is_current"] and not ay.is_current:
            await self.db.execute(sa_update(AcademicYearModel).values(is_current=False))
            ay.is_current = True
        await self.db.flush()
        return _ay_to_dict(ay)

    async def delete(self, ay_id: str) -> dict[str, Any]:
        ay = await self.get(ay_id)
        sem_count = (await self.db.execute(
            select(func.count()).select_from(SemesterModel).where(SemesterModel.academic_year_id == ay.id)
        )).scalar_one()
        if sem_count > 0:
            raise ContractHTTPError(ErrorCode.ACADEMIC_YEAR_HAS_SEMESTERS, f"该学年下有 {sem_count} 个学期，请先删除学期")
        await self.db.delete(ay)
        await self.db.flush()
        return {"message": "学年已删除"}


# ── Semester ────────────────────────────────────────────────────────────────────

class SemesterService:
    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def list_by_year(self, ay_id: str, *, page: int = 1, page_size: int = 20) -> dict[str, Any]:
        ay_uuid = uuid.UUID(ay_id)
        ay = (await self.db.execute(select(AcademicYearModel).where(AcademicYearModel.id == ay_uuid))).scalar_one_or_none()
        if not ay:
            raise ContractHTTPError(ErrorCode.ACADEMIC_YEAR_NOT_FOUND, "学年不存在")
        offset = (page - 1) * page_size
        q = select(SemesterModel).where(SemesterModel.academic_year_id == ay_uuid).order_by(SemesterModel.term_order)
        total = (await self.db.execute(select(func.count()).select_from(SemesterModel).where(SemesterModel.academic_year_id == ay_uuid))).scalar_one()
        rows = (await self.db.execute(q.offset(offset).limit(page_size))).scalars().all()
        return {"data": [_sem_to_dict(r) for r in rows], "total": total, "page": page, "page_size": page_size}

    async def create(self, *, academic_year_id: str, name: str, term_order: int,
                     start_date: Any, end_date: Any, enrollment_start: Any, enrollment_end: Any,
                     is_current: bool = False) -> dict[str, Any]:
        ay_uuid = uuid.UUID(academic_year_id)
        ay = (await self.db.execute(select(AcademicYearModel).where(AcademicYearModel.id == ay_uuid))).scalar_one_or_none()
        if not ay:
            raise ContractHTTPError(ErrorCode.ACADEMIC_YEAR_NOT_FOUND, "学年不存在")
        if end_date <= start_date or enrollment_end > start_date:
            raise ContractHTTPError(ErrorCode.INVALID_DATE_RANGE, "日期区间不合法")
        dup = (await self.db.execute(
            select(SemesterModel).where(SemesterModel.academic_year_id == ay_uuid, SemesterModel.term_order == term_order)
        )).scalar_one_or_none()
        if dup:
            raise ContractHTTPError(ErrorCode.SEMESTER_ORDER_DUPLICATE, "同学年内 term_order 重复")
        if is_current:
            await self.db.execute(sa_update(SemesterModel).where(SemesterModel.academic_year_id == ay_uuid).values(is_current=False))
        sem = SemesterModel(
            id=uuid.uuid4(), academic_year_id=ay_uuid, name=name, term_order=term_order,
            start_date=start_date, end_date=end_date, enrollment_start=enrollment_start,
            enrollment_end=enrollment_end, is_current=is_current,
        )
        self.db.add(sem)
        await self.db.flush()
        return _sem_to_dict(sem)

    async def patch(self, sem_id: str, updates: dict[str, Any]) -> dict[str, Any]:
        sem = await self._get_or_404(sem_id)
        if "start_date" in updates or "end_date" in updates:
            has_sections = (await self.db.execute(
                select(func.count()).select_from(SectionModel).where(SectionModel.semester_id == sem.id, SectionModel.status.in_(["open", "closed"]))
            )).scalar_one()
            if has_sections:
                raise ContractHTTPError(ErrorCode.SEMESTER_HAS_ACTIVE_SECTIONS, "有正在进行的教学班，不可修改日期")
        new_start = updates.get("start_date", sem.start_date)
        new_end = updates.get("end_date", sem.end_date)
        new_enroll_end = updates.get("enrollment_end", sem.enrollment_end)
        if new_end <= new_start or new_enroll_end > new_start:
            raise ContractHTTPError(ErrorCode.INVALID_DATE_RANGE, "日期区间不合法")
        if updates.get("is_current"):
            await self.db.execute(sa_update(SemesterModel).where(SemesterModel.academic_year_id == sem.academic_year_id).values(is_current=False))
        for k, v in updates.items():
            setattr(sem, k, v)
        await self.db.flush()
        return _sem_to_dict(sem)

    async def get_current(self) -> dict[str, Any]:
        sem = (await self.db.execute(select(SemesterModel).where(SemesterModel.is_current.is_(True)))).scalar_one_or_none()
        if not sem:
            raise ContractHTTPError(ErrorCode.NO_CURRENT_SEMESTER, "尚未设置当前学期")
        ay = (await self.db.execute(select(AcademicYearModel).where(AcademicYearModel.id == sem.academic_year_id))).scalar_one()
        d = _sem_to_dict(sem)
        d["academic_year"] = {"academic_year_id": str(ay.id), "name": ay.name}
        return d

    async def list_all(self, *, is_current: bool | None = None, page: int = 1, page_size: int = 20) -> dict[str, Any]:
        q = select(SemesterModel).order_by(SemesterModel.start_date.desc())
        if is_current is not None:
            q = q.where(SemesterModel.is_current == is_current)
        offset = (page - 1) * page_size
        total_q = select(func.count()).select_from(SemesterModel)
        if is_current is not None:
            total_q = total_q.where(SemesterModel.is_current == is_current)
        total = (await self.db.execute(total_q)).scalar_one()
        rows = (await self.db.execute(q.offset(offset).limit(page_size))).scalars().all()
        return {"data": [_sem_to_dict(r) for r in rows], "total": total, "page": page, "page_size": page_size}

    async def delete(self, sem_id: str) -> dict[str, Any]:
        sem = await self._get_or_404(sem_id)
        section_count = (await self.db.execute(
            select(func.count()).select_from(SectionModel).where(SectionModel.semester_id == sem.id)
        )).scalar_one()
        if section_count > 0:
            raise ContractHTTPError(ErrorCode.SEMESTER_HAS_SECTIONS, f"该学期下有 {section_count} 个教学班，请先删除教学班")
        await self.db.delete(sem)
        await self.db.flush()
        return {"message": "学期已删除"}

    async def _get_or_404(self, sem_id: str) -> SemesterModel:
        obj = (await self.db.execute(select(SemesterModel).where(SemesterModel.id == uuid.UUID(sem_id)))).scalar_one_or_none()
        if not obj:
            raise ContractHTTPError(ErrorCode.SEMESTER_NOT_FOUND, "学期不存在")
        return obj


# ── Section ─────────────────────────────────────────────────────────────────────

class SectionService:
    def __init__(self, db: AsyncSession, notifications: NotificationService | None = None) -> None:
        self.db = db
        self.notifications = notifications

    async def create(self, *, course_id: str, semester_id: str, teacher_id: str,
                     section_code: str, max_capacity: int = 60, **kwargs: Any) -> dict[str, Any]:
        sem = (await self.db.execute(select(SemesterModel).where(SemesterModel.id == uuid.UUID(semester_id)))).scalar_one_or_none()
        if not sem:
            raise ContractHTTPError(ErrorCode.SEMESTER_NOT_FOUND, "学期不存在")
        section = SectionModel(
            id=uuid.uuid4(),
            course_id=uuid.UUID(course_id),
            semester_id=uuid.UUID(semester_id),
            teacher_id=uuid.UUID(teacher_id),
            section_code=section_code,
            max_capacity=max_capacity,
            **{k: v for k, v in kwargs.items() if hasattr(SectionModel, k)},
        )
        self.db.add(section)
        await self.db.flush()
        return _section_to_dict(section)

    async def get(self, section_id: str) -> SectionModel:
        obj = (await self.db.execute(select(SectionModel).where(SectionModel.id == uuid.UUID(section_id)))).scalar_one_or_none()
        if not obj:
            raise ContractHTTPError(ErrorCode.SECTION_NOT_FOUND, "教学班不存在")
        return obj

    async def list_by_course(self, course_id: str, *, semester_id: str | None = None,
                              page: int = 1, page_size: int = 20) -> dict[str, Any]:
        q = select(SectionModel).where(SectionModel.course_id == uuid.UUID(course_id))
        if semester_id:
            q = q.where(SectionModel.semester_id == uuid.UUID(semester_id))
        offset = (page - 1) * page_size
        total = (await self.db.execute(select(func.count()).select_from(q.subquery()))).scalar_one()
        rows = (await self.db.execute(q.offset(offset).limit(page_size))).scalars().all()
        return {"data": [_section_to_dict(r) for r in rows], "total": total, "page": page, "page_size": page_size}

    async def patch(self, section_id: str, principal_id: str, role: str, updates: dict[str, Any]) -> dict[str, Any]:
        section = await self.get(section_id)
        if role == "teacher" and str(section.teacher_id) != principal_id:
            raise ContractHTTPError(ErrorCode.FORBIDDEN, "仅任课教师可修改本班信息")
        for k, v in updates.items():
            if hasattr(SectionModel, k):
                setattr(section, k, v)
        await self.db.flush()
        return _section_to_dict(section)


# ── Enrollment ──────────────────────────────────────────────────────────────────

class EnrollmentService:
    def __init__(self, db: AsyncSession, notifications: NotificationService | None = None) -> None:
        self.db = db
        self.notifications = notifications

    async def enroll(self, *, student_id: str, section_id: str) -> dict[str, Any]:
        sec_uuid = uuid.UUID(section_id)
        stu_uuid = uuid.UUID(student_id)
        section = (await self.db.execute(select(SectionModel).where(SectionModel.id == sec_uuid))).scalar_one_or_none()
        if not section:
            raise ContractHTTPError(ErrorCode.SECTION_NOT_FOUND, "教学班不存在")
        existing = (await self.db.execute(
            select(EnrollmentModel).where(
                EnrollmentModel.student_id == stu_uuid,
                EnrollmentModel.section_id == sec_uuid,
                EnrollmentModel.status != "dropped",
            )
        )).scalar_one_or_none()
        if existing:
            return _enrollment_to_dict(existing)
        if section.current_enrollment >= section.max_capacity:
            waitlist_count = (await self.db.execute(
                select(func.count()).select_from(EnrollmentModel).where(
                    EnrollmentModel.section_id == sec_uuid,
                    EnrollmentModel.waitlist_position.isnot(None),
                )
            )).scalar_one()
            if waitlist_count >= section.max_waitlist:
                raise ContractHTTPError(ErrorCode.WAITLIST_FULL, "候补名单已满")
            max_pos = (await self.db.execute(
                select(func.max(EnrollmentModel.waitlist_position)).where(
                    EnrollmentModel.section_id == sec_uuid,
                    EnrollmentModel.waitlist_position.isnot(None),
                )
            )).scalar_one() or 0
            status = "pending" if section.requires_approval else "enrolled"
            enroll = EnrollmentModel(
                id=uuid.uuid4(), student_id=stu_uuid, section_id=sec_uuid,
                status=status, waitlist_position=max_pos + 1,
            )
        else:
            status = "pending" if section.requires_approval else "enrolled"
            enroll = EnrollmentModel(id=uuid.uuid4(), student_id=stu_uuid, section_id=sec_uuid, status=status)
            if status == "enrolled":
                await self.db.execute(
                    sa_update(SectionModel).where(SectionModel.id == sec_uuid).values(
                        current_enrollment=SectionModel.current_enrollment + 1
                    )
                )
        self.db.add(enroll)
        await self.db.flush()
        if enroll.status == "enrolled":
            from .celery_tasks import init_learner_state as _ils_task
            _ils_task.apply_async(args=[str(enroll.id)], countdown=0)
        return _enrollment_to_dict(enroll)

    async def approve(self, *, section_id: str, enrollment_id: str, teacher_id: str) -> dict[str, Any]:
        enroll = await self._get_enrollment(enrollment_id)
        section = await self._check_teacher_owns_section(section_id, teacher_id)
        if enroll.status != "pending":
            raise ContractHTTPError(ErrorCode.INVALID_STATUS_TRANSITION, "只能审批 pending 状态的选课申请")
        enroll.status = "enrolled"
        await self.db.execute(
            sa_update(SectionModel).where(SectionModel.id == section.id).values(
                current_enrollment=SectionModel.current_enrollment + 1
            )
        )
        await self.db.flush()
        return _enrollment_to_dict(enroll)

    async def drop(self, *, section_id: str, enrollment_id: str, student_id: str, role: str) -> dict[str, Any]:
        enroll = await self._get_enrollment(enrollment_id)
        if role == "student" and str(enroll.student_id) != student_id:
            raise ContractHTTPError(ErrorCode.FORBIDDEN, "仅能操作自己的选课记录")
        if enroll.status not in ("enrolled", "pending"):
            raise ContractHTTPError(ErrorCode.INVALID_STATUS_TRANSITION, "当前状态不可退课")
        section = (await self.db.execute(select(SectionModel).where(SectionModel.id == enroll.section_id))).scalar_one()
        if role == "student" and section.drop_deadline and _now() > section.drop_deadline:
            raise ContractHTTPError(ErrorCode.DROP_DEADLINE_PASSED, "已超过退课截止时间")
        enroll.status = "dropped"
        enroll.dropped_at = _now()
        if enroll.waitlist_position is None:
            await self.db.execute(
                sa_update(SectionModel).where(SectionModel.id == section.id).values(
                    current_enrollment=SectionModel.current_enrollment - 1
                )
            )
        await self.db.flush()
        return _enrollment_to_dict(enroll)

    async def ban(self, *, section_id: str, enrollment_id: str, actor_id: str, reason: str) -> dict[str, Any]:
        if not reason or not reason.strip():
            raise ContractHTTPError(ErrorCode.BAD_REQUEST, "禁课原因不可为空")
        enroll = await self._get_enrollment(enrollment_id)
        if enroll.status not in ("enrolled",):
            raise ContractHTTPError(ErrorCode.INVALID_STATUS_TRANSITION, "只能禁止已注册学生")
        enroll.status = "banned" if hasattr(EnrollmentModel, "_status_banned") else "dropped"
        enroll.status = "banned"
        log_entry = EnrollmentBanLogModel(
            id=uuid.uuid4(), enrollment_id=enroll.id, action="banned",
            reason=reason, actor_id=uuid.UUID(actor_id),
        )
        self.db.add(log_entry)
        await self.db.flush()
        return _enrollment_to_dict(enroll)

    async def lift_exam_ban(self, *, enrollment_id: str, actor_id: str, reason: str, is_override: bool = False) -> dict[str, Any]:
        if not reason or not reason.strip():
            raise ContractHTTPError(ErrorCode.BAD_REQUEST, "解除禁考原因不可为空")
        enroll = await self._get_enrollment(enrollment_id)
        enroll.is_exam_banned = False
        enroll.ban_lifted_at = _now()
        if is_override:
            enroll.exam_ban_override = True
        log_entry = EnrollmentBanLogModel(
            id=uuid.uuid4(), enrollment_id=enroll.id, action="exam_ban_lifted",
            reason=reason, actor_id=uuid.UUID(actor_id),
        )
        self.db.add(log_entry)
        await self.db.flush()
        return _enrollment_to_dict(enroll)

    async def get_enrollment(self, enrollment_id: str) -> dict[str, Any]:
        return _enrollment_to_dict(await self._get_enrollment(enrollment_id))

    async def list_by_section(self, section_id: str, *, status: str | None = None,
                               page: int = 1, page_size: int = 20) -> dict[str, Any]:
        q = select(EnrollmentModel).where(EnrollmentModel.section_id == uuid.UUID(section_id))
        if status:
            q = q.where(EnrollmentModel.status == status)
        offset = (page - 1) * page_size
        total = (await self.db.execute(select(func.count()).select_from(q.subquery()))).scalar_one()
        rows = (await self.db.execute(q.offset(offset).limit(page_size))).scalars().all()
        return {"data": [_enrollment_to_dict(r) for r in rows], "total": total, "page": page, "page_size": page_size}

    async def _get_enrollment(self, enrollment_id: str) -> EnrollmentModel:
        enroll = (await self.db.execute(
            select(EnrollmentModel).where(EnrollmentModel.id == uuid.UUID(enrollment_id))
        )).scalar_one_or_none()
        if not enroll:
            raise ContractHTTPError(ErrorCode.ENROLLMENT_NOT_FOUND, "选课记录不存在")
        return enroll

    async def _check_teacher_owns_section(self, section_id: str, teacher_id: str) -> SectionModel:
        section = (await self.db.execute(select(SectionModel).where(SectionModel.id == uuid.UUID(section_id)))).scalar_one_or_none()
        if not section:
            raise ContractHTTPError(ErrorCode.SECTION_NOT_FOUND, "教学班不存在")
        if str(section.teacher_id) != teacher_id:
            raise ContractHTTPError(ErrorCode.FORBIDDEN, "仅任课教师可操作本班选课")
        return section


# ── Attendance ──────────────────────────────────────────────────────────────────

class AttendanceService:
    def __init__(self, db: AsyncSession, notifications: NotificationService | None = None) -> None:
        self.db = db
        self.notifications = notifications

    async def create_session(self, *, section_id: str, teacher_id: str, session_date: Any,
                              check_in_method: str = "manual", **kwargs: Any) -> dict[str, Any]:
        section = (await self.db.execute(select(SectionModel).where(SectionModel.id == uuid.UUID(section_id)))).scalar_one_or_none()
        if not section:
            raise ContractHTTPError(ErrorCode.SECTION_NOT_FOUND, "教学班不存在")
        if str(section.teacher_id) != teacher_id:
            raise ContractHTTPError(ErrorCode.FORBIDDEN, "仅任课教师可创建签到会话")
        sess = AttendanceSessionModel(
            id=uuid.uuid4(), section_id=uuid.UUID(section_id),
            created_by_id=uuid.UUID(teacher_id), session_date=session_date,
            check_in_method=check_in_method,
            **{k: v for k, v in kwargs.items() if hasattr(AttendanceSessionModel, k)},
        )
        self.db.add(sess)
        await self.db.flush()
        return _session_to_dict(sess)

    async def close_session(self, *, session_id: str, actor_id: str) -> dict[str, Any]:
        sess = await self._get_session(session_id)
        if sess.status != "open":
            raise ContractHTTPError(ErrorCode.BAD_REQUEST, "签到会话已关闭或已取消")
        sess.status = "closed"
        await self.db.flush()
        return _session_to_dict(sess)

    async def check_in(self, *, session_id: str, student_id: str,
                        method: str = "manual", **kwargs: Any) -> dict[str, Any]:
        sess = await self._get_session(session_id)
        now = _now()
        if sess.status == "cancelled":
            raise ContractHTTPError(ErrorCode.SESSION_CANCELLED, "签到会话已取消")
        if sess.status == "closed":
            raise ContractHTTPError(ErrorCode.SESSION_CLOSED, "签到会话已关闭")
        if sess.check_in_open_at and now < sess.check_in_open_at:
            raise ContractHTTPError(ErrorCode.SESSION_NOT_STARTED, "签到尚未开始")
        if sess.check_in_close_at and now > sess.check_in_close_at:
            raise ContractHTTPError(ErrorCode.SESSION_CLOSED, "签到窗口已关闭")
        existing = (await self.db.execute(
            select(AttendanceRecordModel).where(
                AttendanceRecordModel.session_id == sess.id,
                AttendanceRecordModel.student_id == uuid.UUID(student_id),
            )
        )).scalar_one_or_none()
        if existing:
            return _attendance_record_to_dict(existing)
        status = "present"
        if sess.check_in_open_at:
            elapsed = (now - sess.check_in_open_at).total_seconds() / 60
            if elapsed > sess.late_threshold_minutes:
                status = "late"
        record = AttendanceRecordModel(
            id=uuid.uuid4(), session_id=sess.id, student_id=uuid.UUID(student_id),
            status=status, checked_in_at=now,
            **{k: v for k, v in kwargs.items() if hasattr(AttendanceRecordModel, k)},
        )
        self.db.add(record)
        await self.db.flush()
        return _attendance_record_to_dict(record)

    async def update_record(self, *, record_id: str, teacher_id: str, new_status: str, reason: str) -> dict[str, Any]:
        if not reason or not reason.strip():
            raise ContractHTTPError(ErrorCode.BAD_REQUEST, "修改原因不可为空")
        record = (await self.db.execute(select(AttendanceRecordModel).where(AttendanceRecordModel.id == uuid.UUID(record_id)))).scalar_one_or_none()
        if not record:
            raise ContractHTTPError(ErrorCode.NOT_FOUND, "出勤记录不存在")
        record.status = new_status
        record.recorded_by_id = uuid.UUID(teacher_id)
        record.note = reason
        await self.db.flush()
        return _attendance_record_to_dict(record)

    async def submit_amendment(self, *, record_id: str, student_id: str, reason: str) -> dict[str, Any]:
        record = (await self.db.execute(select(AttendanceRecordModel).where(AttendanceRecordModel.id == uuid.UUID(record_id)))).scalar_one_or_none()
        if not record:
            raise ContractHTTPError(ErrorCode.NOT_FOUND, "出勤记录不存在")
        if str(record.student_id) != student_id:
            raise ContractHTTPError(ErrorCode.FORBIDDEN, "只能为自己的出勤记录提交补签")
        session = await self._get_session(str(record.session_id))
        if session.check_in_close_at:
            window = session.check_in_close_at + timedelta(hours=72)
            if _now() > window:
                raise ContractHTTPError(ErrorCode.AMENDMENT_WINDOW_CLOSED, "补签申请窗口已关闭（72小时）")
        pending = (await self.db.execute(
            select(AttendanceAmendmentRequestModel).where(
                AttendanceAmendmentRequestModel.record_id == record.id,
                AttendanceAmendmentRequestModel.status == "pending",
            )
        )).scalar_one_or_none()
        if pending:
            raise ContractHTTPError(ErrorCode.AMENDMENT_ALREADY_PENDING, "该记录已有待审核的补签申请")
        amendment = AttendanceAmendmentRequestModel(
            id=uuid.uuid4(), record_id=record.id,
            student_id=uuid.UUID(student_id), reason=reason, status="pending",
        )
        self.db.add(amendment)
        await self.db.flush()
        return _amendment_to_dict(amendment)

    async def review_amendment(self, *, amendment_id: str, teacher_id: str, action: str, note: str | None = None) -> dict[str, Any]:
        amendment = (await self.db.execute(
            select(AttendanceAmendmentRequestModel).where(AttendanceAmendmentRequestModel.id == uuid.UUID(amendment_id))
        )).scalar_one_or_none()
        if not amendment:
            raise ContractHTTPError(ErrorCode.NOT_FOUND, "补签申请不存在")
        if amendment.status != "pending":
            raise ContractHTTPError(ErrorCode.INVALID_STATUS_TRANSITION, "该申请已被处理")
        if action not in ("approve", "reject"):
            raise ContractHTTPError(ErrorCode.BAD_REQUEST, "action 必须为 approve 或 reject")
        amendment.status = "approved" if action == "approve" else "rejected"
        amendment.reviewer_id = uuid.UUID(teacher_id)
        amendment.reviewer_comment = note
        amendment.reviewed_at = _now()
        if action == "approve":
            record = (await self.db.execute(
                select(AttendanceRecordModel).where(AttendanceRecordModel.id == amendment.record_id)
            )).scalar_one()
            record.status = "excused"
            record.is_excused = True
        await self.db.flush()
        return _amendment_to_dict(amendment)

    async def _get_session(self, session_id: str) -> AttendanceSessionModel:
        sess = (await self.db.execute(
            select(AttendanceSessionModel).where(AttendanceSessionModel.id == uuid.UUID(session_id))
        )).scalar_one_or_none()
        if not sess:
            raise ContractHTTPError(ErrorCode.NOT_FOUND, "签到会话不存在")
        return sess


# ── Attendance Rate Calculation (called from Celery task) ───────────────────────

async def calculate_attendance_rate(db: AsyncSession, section_id: uuid.UUID, student_id: uuid.UUID) -> float:
    total_q = select(func.count()).select_from(AttendanceSessionModel).where(
        AttendanceSessionModel.section_id == section_id,
        AttendanceSessionModel.status == "closed",
    )
    total_sessions = (await db.execute(total_q)).scalar_one()
    if total_sessions == 0:
        return 1.0
    present_q = select(func.count()).select_from(AttendanceRecordModel).join(
        AttendanceSessionModel, AttendanceRecordModel.session_id == AttendanceSessionModel.id
    ).where(
        AttendanceSessionModel.section_id == section_id,
        AttendanceRecordModel.student_id == student_id,
        AttendanceRecordModel.status.in_(["present", "late"]),
    )
    excused_q = select(func.count()).select_from(AttendanceRecordModel).join(
        AttendanceSessionModel, AttendanceRecordModel.session_id == AttendanceSessionModel.id
    ).where(
        AttendanceSessionModel.section_id == section_id,
        AttendanceRecordModel.student_id == student_id,
        AttendanceRecordModel.status == "excused",
    )
    attended = (await db.execute(present_q)).scalar_one()
    excused = (await db.execute(excused_q)).scalar_one()
    denominator = total_sessions - excused
    if denominator <= 0:
        return 1.0
    return round(attended / denominator, 3)


async def update_exam_ban(db: AsyncSession, section_id: uuid.UUID, student_id: uuid.UUID) -> None:
    section = (await db.execute(select(SectionModel).where(SectionModel.id == section_id))).scalar_one_or_none()
    if not section:
        return
    enroll = (await db.execute(
        select(EnrollmentModel).where(
            EnrollmentModel.section_id == section_id,
            EnrollmentModel.student_id == student_id,
            EnrollmentModel.status == "enrolled",
        )
    )).scalar_one_or_none()
    if not enroll:
        return
    if enroll.exam_ban_override:
        return
    rate = await calculate_attendance_rate(db, section_id, student_id)
    enroll.attendance_rate = rate
    threshold = float(section.attendance_threshold)
    new_ban = rate < threshold
    if enroll.is_exam_banned == new_ban:
        return
    enroll.is_exam_banned = new_ban
    if new_ban:
        enroll.ban_reason = f"出勤率 {rate:.0%} 低于要求 {threshold:.0%}"
    else:
        enroll.ban_lifted_at = _now()
    from .celery_tasks import send_exam_ban_xapi as _xapi_task
    _xapi_task.apply_async(
        args=[
            str(student_id),
            str(section_id),
            str(section.course_id),
            new_ban,
            rate,
            threshold,
        ],
        countdown=0,
    )


# ── Grading Scheme ──────────────────────────────────────────────────────────────

class GradingSchemeService:
    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def create_scheme(self, *, section_id: str, name: str = "标准成绩方案",
                             notes: str | None = None) -> dict[str, Any]:
        existing = (await self.db.execute(
            select(GradingSchemeModel).where(GradingSchemeModel.section_id == uuid.UUID(section_id))
        )).scalar_one_or_none()
        if existing:
            raise ContractHTTPError(ErrorCode.CONFLICT, "该教学班已有成绩方案")
        scheme = GradingSchemeModel(
            id=uuid.uuid4(), section_id=uuid.UUID(section_id), name=name, notes=notes,
        )
        self.db.add(scheme)
        await self.db.flush()
        return _scheme_to_dict(scheme)

    async def publish_scheme(self, *, scheme_id: str, teacher_id: str) -> dict[str, Any]:
        scheme = await self._get_scheme(scheme_id)
        if scheme.is_published:
            raise ContractHTTPError(ErrorCode.SCHEME_ALREADY_PUBLISHED, "方案已发布，不可重复发布")
        total_weight = (await self.db.execute(
            select(func.sum(GradeComponentModel.weight)).where(
                GradeComponentModel.scheme_id == scheme.id,
                GradeComponentModel.parent_id.is_(None),
            )
        )).scalar_one() or 0.0
        if abs(float(total_weight) - 1.0) > 0.001:
            raise ContractHTTPError(ErrorCode.BAD_REQUEST, f"顶层分项权重之和须为 1.0，当前为 {total_weight}")
        scheme.is_published = True
        scheme.published_at = _now()
        scheme.total_weight_check = float(total_weight)
        await self.db.flush()
        return _scheme_to_dict(scheme)

    async def add_component(self, *, scheme_id: str, name: str, weight: float,
                             source_type: str = "manual", parent_id: str | None = None,
                             **kwargs: Any) -> dict[str, Any]:
        scheme = await self._get_scheme(scheme_id)
        if scheme.is_published:
            raise ContractHTTPError(ErrorCode.SCHEME_ALREADY_PUBLISHED, "方案已发布，不可添加分项")
        comp = GradeComponentModel(
            id=uuid.uuid4(), scheme_id=scheme.id, name=name, weight=weight,
            source_type=source_type,
            parent_id=uuid.UUID(parent_id) if parent_id else None,
            **{k: v for k, v in kwargs.items() if hasattr(GradeComponentModel, k)},
        )
        self.db.add(comp)
        await self.db.flush()
        return _component_to_dict(comp)

    async def upsert_component_record(self, *, component_id: str, enrollment_id: str,
                                       score: float | None = None, grader_id: str | None = None) -> dict[str, Any]:
        comp_uuid = uuid.UUID(component_id)
        enroll_uuid = uuid.UUID(enrollment_id)
        existing = (await self.db.execute(
            select(GradeComponentRecordModel).where(
                GradeComponentRecordModel.component_id == comp_uuid,
                GradeComponentRecordModel.enrollment_id == enroll_uuid,
            )
        )).scalar_one_or_none()
        if existing:
            if score is not None:
                existing.score = score
            if grader_id:
                existing.grader_id = uuid.UUID(grader_id)
            existing.version += 1
            await self.db.flush()
            result = _gcr_to_dict(existing)
        else:
            record = GradeComponentRecordModel(
                id=uuid.uuid4(), component_id=comp_uuid, enrollment_id=enroll_uuid,
                score=score, grader_id=uuid.UUID(grader_id) if grader_id else None,
            )
            self.db.add(record)
            await self.db.flush()
            result = _gcr_to_dict(record)
        comp = (await self.db.execute(
            select(GradeComponentModel).where(GradeComponentModel.id == comp_uuid)
        )).scalar_one_or_none()
        if comp is not None:
            scheme = (await self.db.execute(
                select(GradingSchemeModel).where(GradingSchemeModel.id == comp.scheme_id)
            )).scalar_one_or_none()
            if scheme is not None and scheme.is_published:
                from .celery_tasks import calculate_final_score as _task
                _task.apply_async(args=[enrollment_id], countdown=0)
        return result

    async def calculate_final_score(self, enrollment_id: str) -> dict[str, Any]:
        enroll_uuid = uuid.UUID(enrollment_id)
        enroll = (await self.db.execute(
            select(EnrollmentModel).where(EnrollmentModel.id == enroll_uuid)
        )).scalar_one_or_none()
        if not enroll:
            raise ContractHTTPError(ErrorCode.ENROLLMENT_NOT_FOUND, "选课记录不存在")
        section = (await self.db.execute(
            select(SectionModel).where(SectionModel.id == enroll.section_id)
        )).scalar_one_or_none()
        if not section:
            raise ContractHTTPError(ErrorCode.SECTION_NOT_FOUND, "教学班不存在")
        scheme = (await self.db.execute(
            select(GradingSchemeModel).where(GradingSchemeModel.section_id == section.id)
        )).scalar_one_or_none()
        if not scheme or not scheme.is_published:
            return {"enrollment_id": enrollment_id, "final_score": None, "message": "成绩方案未发布"}
        components = (await self.db.execute(
            select(GradeComponentModel).where(
                GradeComponentModel.scheme_id == scheme.id,
                GradeComponentModel.is_leaf.is_(True),
            )
        )).scalars().all()
        final = 0.0
        for comp in components:
            gcr = (await self.db.execute(
                select(GradeComponentRecordModel).where(
                    GradeComponentRecordModel.component_id == comp.id,
                    GradeComponentRecordModel.enrollment_id == enroll_uuid,
                    GradeComponentRecordModel.is_released.is_(True),
                )
            )).scalar_one_or_none()
            if gcr is None:
                continue
            effective = float(gcr.override_score) if gcr.override_score is not None else (float(gcr.score) if gcr.score is not None else 0.0)
            final += float(comp.weight) * effective
        enroll.final_score = final
        lcs = (await self.db.execute(
            select(LearnerCourseStateModel).where(
                LearnerCourseStateModel.enrollment_id == enroll_uuid,
            )
        )).scalar_one_or_none()
        if lcs is not None:
            lcs.overall_score = final
        await self.db.flush()
        return {"enrollment_id": enrollment_id, "final_score": final}

    async def _get_scheme(self, scheme_id: str) -> GradingSchemeModel:
        obj = (await self.db.execute(select(GradingSchemeModel).where(GradingSchemeModel.id == uuid.UUID(scheme_id)))).scalar_one_or_none()
        if not obj:
            raise ContractHTTPError(ErrorCode.NOT_FOUND, "成绩方案不存在")
        return obj


# ── Question Bank ──────────────────────────────────────────────────────────────

class QuestionBankService:
    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def list(self, *, owner_id: str, page: int = 1, page_size: int = 20) -> dict[str, Any]:
        owner_uuid = uuid.UUID(owner_id)
        q = (
            select(QuestionBankModel)
            .where(QuestionBankModel.owner_id == owner_uuid, QuestionBankModel.deleted_at.is_(None))
            .order_by(QuestionBankModel.created_at.desc())
        )
        offset = (page - 1) * page_size
        total_q = select(func.count()).select_from(QuestionBankModel).where(
            QuestionBankModel.owner_id == owner_uuid, QuestionBankModel.deleted_at.is_(None)
        )
        total = (await self.db.execute(total_q)).scalar_one()
        rows = (await self.db.execute(q.offset(offset).limit(page_size))).scalars().all()
        return {"data": [_qb_to_dict(r) for r in rows], "total": total, "page": page, "page_size": page_size}

    async def create(self, *, course_id: str, owner_id: str, name: str,
                     description: str | None = None, visibility: str = "private",
                     owner_section_id: str | None = None) -> dict[str, Any]:
        bank = QuestionBankModel(
            id=uuid.uuid4(),
            course_id=uuid.UUID(course_id),
            owner_id=uuid.UUID(owner_id),
            name=name,
            description=description,
            visibility=visibility,
            owner_section_id=uuid.UUID(owner_section_id) if owner_section_id else None,
        )
        self.db.add(bank)
        await self.db.flush()
        return _qb_to_dict(bank)

    async def get(self, bank_id: str) -> QuestionBankModel:
        obj = (await self.db.execute(
            select(QuestionBankModel).where(QuestionBankModel.id == uuid.UUID(bank_id), QuestionBankModel.deleted_at.is_(None))
        )).scalar_one_or_none()
        if not obj:
            raise ContractHTTPError(ErrorCode.QUESTION_BANK_NOT_FOUND, "题库不存在")
        return obj

    async def delete(self, bank_id: str) -> dict[str, Any]:
        bank = await self.get(bank_id)
        question_count = (await self.db.execute(
            select(func.count()).select_from(QuestionModel).where(QuestionModel.bank_id == bank.id)
        )).scalar_one()
        if question_count > 0:
            return {"message": f"该题库中有 {question_count} 道题目已被引用到试卷，删除题库不会影响已组卷试卷", "deleted": False}
        bank.deleted_at = _now()
        await self.db.flush()
        return {"message": "题库已删除", "deleted": True}


def _qb_to_dict(qb: QuestionBankModel) -> dict[str, Any]:
    return {
        "question_bank_id": str(qb.id),
        "course_id": str(qb.course_id),
        "owner_id": str(qb.owner_id),
        "name": qb.name,
        "description": qb.description,
        "visibility": qb.visibility,
        "owner_section_id": str(qb.owner_section_id) if qb.owner_section_id else None,
        "question_count": qb.question_count,
        "created_at": qb.created_at.isoformat() if qb.created_at else None,
        "updated_at": qb.updated_at.isoformat() if qb.updated_at else None,
    }


# ── Question Lifecycle ──────────────────────────────────────────────────────────

class QuestionService:
    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def list_by_bank(
        self,
        *,
        bank_id: str,
        page: int = 1,
        page_size: int = 20,
        question_type: str | None = None,
        status: str | None = None,
    ) -> dict[str, Any]:
        q = select(QuestionModel).where(
            QuestionModel.bank_id == uuid.UUID(bank_id),
            QuestionModel.deleted_at.is_(None),
        )
        if question_type:
            q = q.where(QuestionModel.question_type == question_type)
        if status:
            q = q.where(QuestionModel.status == status)
        q = q.order_by(QuestionModel.created_at.desc())
        offset = (page - 1) * page_size
        total_q = select(func.count()).select_from(q.subquery())
        total = (await self.db.execute(total_q)).scalar_one()
        rows = (await self.db.execute(q.offset(offset).limit(page_size))).scalars().all()
        return {
            "data": [_question_to_dict(q) for q in rows],
            "total": total,
            "page": page,
            "page_size": page_size,
        }

    async def get(self, question_id: str) -> dict[str, Any]:
        q = await self._get_question(question_id)
        result = _question_to_dict(q)
        result["content_json"] = q.content_json
        result["explanation_md"] = q.explanation_md
        return result

    async def create(self, *, bank_id: str, created_by_id: str, question_type: str,
                     title: str, content_json: dict, **kwargs: Any) -> dict[str, Any]:
        q = QuestionModel(
            id=uuid.uuid4(), bank_id=uuid.UUID(bank_id),
            created_by_id=uuid.UUID(created_by_id),
            question_type=question_type, title=title, content_json=content_json,
            **{k: v for k, v in kwargs.items() if hasattr(QuestionModel, k)},
        )
        self.db.add(q)
        await self.db.execute(
            sa_update(QuestionBankModel).where(QuestionBankModel.id == uuid.UUID(bank_id)).values(
                question_count=QuestionBankModel.question_count + 1
            )
        )
        await self.db.flush()
        return _question_to_dict(q)

    async def delete(self, question_id: str, actor_id: str) -> dict[str, Any]:
        q = await self._get_question(question_id)
        if q.is_in_use:
            return {
                "deleted": False,
                "message": f"该题目已被引用到试卷，删除后试卷快照仍保留此题",
                "is_in_use": True,
            }
        q.deleted_at = _now()
        await self.db.execute(
            sa_update(QuestionBankModel).where(QuestionBankModel.id == q.bank_id).values(
                question_count=QuestionBankModel.question_count - 1
            )
        )
        await self.db.flush()
        return {"deleted": True, "question_id": question_id}

    async def submit_for_review(self, question_id: str, actor_id: str) -> dict[str, Any]:
        q = await self._get_question(question_id)
        if q.status != "draft":
            raise ContractHTTPError(ErrorCode.INVALID_STATUS_TRANSITION, "只有 draft 状态的题目可提交审核")
        q.status = "review"
        await self.db.flush()
        return _question_to_dict(q)

    async def approve(self, question_id: str, actor_id: str, version: int) -> dict[str, Any]:
        q = await self._get_question(question_id)
        if q.status not in ("review", "draft"):
            raise ContractHTTPError(ErrorCode.INVALID_STATUS_TRANSITION, "只有 review/draft 状态可审核通过")
        if q.version != version:
            raise ContractHTTPError(ErrorCode.CONFLICT, "题目版本冲突，请刷新后重试")
        if q.is_ai_generated and q.status != "review":
            raise ContractHTTPError(ErrorCode.BAD_REQUEST, "AI 生成题目必须经过 review 状态才可通过")
        q.status = "active"
        q.version += 1
        await self.db.flush()
        return _question_to_dict(q)

    async def reject(self, question_id: str, actor_id: str) -> dict[str, Any]:
        q = await self._get_question(question_id)
        if q.status != "review":
            raise ContractHTTPError(ErrorCode.INVALID_STATUS_TRANSITION, "只有 review 状态可拒绝")
        q.status = "draft"
        if q.is_ai_generated:
            q.ai_review_rejected = True
        q.version += 1
        await self.db.flush()
        return _question_to_dict(q)

    async def deprecate(self, question_id: str, actor_id: str) -> dict[str, Any]:
        q = await self._get_question(question_id)
        if q.status != "active":
            raise ContractHTTPError(ErrorCode.INVALID_STATUS_TRANSITION, "只有 active 状态可废弃")
        q.status = "deprecated"
        q.version += 1
        await self.db.flush()
        return _question_to_dict(q)

    async def update(self, question_id: str, actor_id: str, updates: dict[str, Any]) -> dict[str, Any]:
        q = await self._get_question(question_id)
        if "content_json" in updates and q.is_in_use:
            raise ContractHTTPError(ErrorCode.QUESTION_IN_USE, "题目已被试卷引用，不可修改内容")
        for k, v in updates.items():
            if hasattr(QuestionModel, k):
                setattr(q, k, v)
        if "difficulty_score" in updates:
            q.difficulty_manually_set = True
        q.version += 1
        await self.db.flush()
        return _question_to_dict(q)

    async def _get_question(self, question_id: str) -> QuestionModel:
        q = (await self.db.execute(
            select(QuestionModel).where(QuestionModel.id == uuid.UUID(question_id), QuestionModel.deleted_at.is_(None))
        )).scalar_one_or_none()
        if not q:
            raise ContractHTTPError(ErrorCode.QUESTION_NOT_FOUND, "题目不存在")
        return q


# ── DTO serializers ─────────────────────────────────────────────────────────────

def _ay_to_dict(ay: AcademicYearModel) -> dict[str, Any]:
    return {
        "academic_year_id": str(ay.id), "name": ay.name,
        "start_date": str(ay.start_date), "end_date": str(ay.end_date),
        "is_current": ay.is_current,
        "created_at": ay.created_at.isoformat() if ay.created_at else None,
    }


def _sem_to_dict(sem: SemesterModel) -> dict[str, Any]:
    return {
        "semester_id": str(sem.id), "academic_year_id": str(sem.academic_year_id),
        "name": sem.name, "term_order": sem.term_order,
        "start_date": str(sem.start_date), "end_date": str(sem.end_date),
        "enrollment_start": str(sem.enrollment_start), "enrollment_end": str(sem.enrollment_end),
        "is_current": sem.is_current,
    }


def _section_to_dict(s: SectionModel) -> dict[str, Any]:
    return {
        "section_id": str(s.id), "course_id": str(s.course_id),
        "semester_id": str(s.semester_id), "teacher_id": str(s.teacher_id),
        "section_code": s.section_code, "max_capacity": s.max_capacity,
        "max_waitlist": s.max_waitlist, "current_enrollment": s.current_enrollment,
        "location": s.location, "status": s.status,
        "attendance_threshold": float(s.attendance_threshold),
        "requires_approval": s.requires_approval,
        "drop_deadline": s.drop_deadline.isoformat() if s.drop_deadline else None,
        "created_at": s.created_at.isoformat() if s.created_at else None,
    }


def _enrollment_to_dict(e: EnrollmentModel) -> dict[str, Any]:
    return {
        "enrollment_id": str(e.id), "student_id": str(e.student_id),
        "section_id": str(e.section_id), "status": e.status,
        "waitlist_position": e.waitlist_position,
        "attendance_rate": float(e.attendance_rate),
        "is_exam_banned": e.is_exam_banned, "is_failing": e.is_failing,
        "final_score": float(e.final_score) if e.final_score is not None else None,
        "final_grade": e.final_grade,
        "enrolled_at": e.enrolled_at.isoformat() if e.enrolled_at else None,
        "dropped_at": e.dropped_at.isoformat() if e.dropped_at else None,
    }


def _session_to_dict(s: AttendanceSessionModel) -> dict[str, Any]:
    return {
        "session_id": str(s.id), "section_id": str(s.section_id),
        "session_date": str(s.session_date), "status": s.status,
        "check_in_method": s.check_in_method,
        "check_in_open_at": s.check_in_open_at.isoformat() if s.check_in_open_at else None,
        "check_in_close_at": s.check_in_close_at.isoformat() if s.check_in_close_at else None,
        "topic": s.topic, "weight": float(s.weight),
    }


def _attendance_record_to_dict(r: AttendanceRecordModel) -> dict[str, Any]:
    return {
        "record_id": str(r.id), "session_id": str(r.session_id),
        "student_id": str(r.student_id), "status": r.status,
        "is_excused": r.is_excused,
        "checked_in_at": r.checked_in_at.isoformat() if r.checked_in_at else None,
        "note": r.note,
    }


def _amendment_to_dict(a: AttendanceAmendmentRequestModel) -> dict[str, Any]:
    return {
        "amendment_id": str(a.id), "record_id": str(a.record_id),
        "student_id": str(a.student_id), "reason": a.reason, "status": a.status,
        "reviewer_id": str(a.reviewer_id) if a.reviewer_id else None,
        "reviewer_comment": a.reviewer_comment,
        "reviewed_at": a.reviewed_at.isoformat() if a.reviewed_at else None,
        "created_at": a.created_at.isoformat() if a.created_at else None,
    }


def _scheme_to_dict(s: GradingSchemeModel) -> dict[str, Any]:
    return {
        "scheme_id": str(s.id), "section_id": str(s.section_id),
        "name": s.name, "is_published": s.is_published,
        "total_weight_check": float(s.total_weight_check),
        "notes": s.notes,
        "published_at": s.published_at.isoformat() if s.published_at else None,
    }


def _component_to_dict(c: GradeComponentModel) -> dict[str, Any]:
    return {
        "component_id": str(c.id), "scheme_id": str(c.scheme_id),
        "parent_id": str(c.parent_id) if c.parent_id else None,
        "name": c.name, "weight": float(c.weight), "max_score": float(c.max_score),
        "source_type": c.source_type, "is_leaf": c.is_leaf, "display_order": c.display_order,
    }


def _gcr_to_dict(r: GradeComponentRecordModel) -> dict[str, Any]:
    effective_score = float(r.override_score) if r.override_score is not None else (float(r.score) if r.score is not None else None)
    return {
        "record_id": str(r.id), "component_id": str(r.component_id),
        "enrollment_id": str(r.enrollment_id),
        "score": float(r.score) if r.score is not None else None,
        "effective_score": effective_score,
        "is_released": r.is_released, "version": r.version,
    }


def _question_to_dict(q: QuestionModel) -> dict[str, Any]:
    return {
        "question_id": str(q.id), "bank_id": str(q.bank_id),
        "question_type": q.question_type, "title": q.title,
        "status": q.status, "source": q.source,
        "difficulty_score": float(q.difficulty_score) if q.difficulty_score is not None else None,
        "bloom_level": q.bloom_level, "max_score": float(q.max_score),
        "is_in_use": q.is_in_use, "is_ai_generated": q.is_ai_generated,
        "knowledge_concept_ids": q.knowledge_concept_ids,
        "version": q.version,
        "created_at": q.created_at.isoformat() if q.created_at else None,
    }


# ── Resource ────────────────────────────────────────────────────────────────────

class ResourceService:
    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def create_resource(
        self,
        *,
        title: str,
        type: str,
        contributor_id: str,
        content_url: str,
        content_hash: str,
        source_type: str,
        trust_level: int,
        status: str,
        description: str | None = None,
        course_id: str | None = None,
        default_scope: str = "course",
        file_content: bytes | None = None,
    ) -> dict[str, Any]:
        from .models import ResourceModel

        resource = ResourceModel(
            id=uuid.uuid4(),
            title=title,
            type=type,
            status=status,
            source_type=source_type,
            trust_level=trust_level,
            contributor_id=uuid.UUID(contributor_id),
            content_url=content_url,
            content_hash=content_hash,
            description=description,
            related_kcs=[],
        )
        self.db.add(resource)
        await self.db.flush()

        # TODO: Upload file_content to OBS storage at content_url
        # For now, we're just storing the URL path

        return {
            "id": resource.id,
            "title": resource.title,
            "type": resource.type,
            "status": resource.status,
            "content_url": resource.content_url,
            "created_at": resource.created_at,
        }

    async def list_resources(
        self,
        *,
        user_id: str,
        role: str,
        page: int = 1,
        page_size: int = 20,
        type_filter: str | None = None,
        course_id_filter: str | None = None,
    ) -> dict[str, Any]:
        from .models import ResourceModel

        q = select(ResourceModel)

        # Filter by status based on role
        if role == "student":
            q = q.where(ResourceModel.status == "approved")
        elif role in ("teacher", "admin"):
            # Teachers/admins see all resources they have access to
            pass

        if type_filter:
            q = q.where(ResourceModel.type == type_filter)

        q = q.order_by(ResourceModel.created_at.desc())
        offset = (page - 1) * page_size

        total_q = select(func.count()).select_from(q.subquery())
        total = (await self.db.execute(total_q)).scalar_one()
        rows = (await self.db.execute(q.offset(offset).limit(page_size))).scalars().all()

        return {
            "data": [_resource_to_dict(r) for r in rows],
            "total": total,
            "page": page,
            "page_size": page_size,
        }

    async def get_resource(
        self, *, resource_id: str, user_id: str, role: str
    ) -> dict[str, Any] | None:
        from .models import ResourceModel

        resource = (
            await self.db.execute(
                select(ResourceModel).where(ResourceModel.id == uuid.UUID(resource_id))
            )
        ).scalar_one_or_none()

        if not resource:
            return None

        # Access control
        if role == "student" and resource.status != "approved":
            return None

        return _resource_to_dict(resource)


def _resource_to_dict(r: Any) -> dict[str, Any]:
    return {
        "resource_id": str(r.id),
        "title": r.title,
        "type": r.type,
        "status": r.status,
        "source_type": r.source_type,
        "trust_level": r.trust_level,
        "contributor_id": str(r.contributor_id),
        "content_url": r.content_url,
        "description": r.description,
        "created_at": r.created_at.isoformat() if r.created_at else None,
    }


# ── Administrative Class ─────────────────────────────────────────────────────────

class AdministrativeClassService:
    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def list(self, *, department: str | None = None, grade_year: int | None = None,
                   page: int = 1, page_size: int = 20) -> dict[str, Any]:
        q = select(AdministrativeClassModel).where(AdministrativeClassModel.deleted_at.is_(None))
        if department:
            q = q.where(AdministrativeClassModel.department == department)
        if grade_year:
            q = q.where(AdministrativeClassModel.grade_year == grade_year)
        q = q.order_by(AdministrativeClassModel.grade_year.desc(), AdministrativeClassModel.name)
        offset = (page - 1) * page_size
        total_q = select(func.count()).select_from(q.subquery())
        total = (await self.db.execute(total_q)).scalar_one()
        rows = (await self.db.execute(q.offset(offset).limit(page_size))).scalars().all()
        return {"data": [_ac_to_dict(r) for r in rows], "total": total, "page": page, "page_size": page_size}

    async def create(self, *, name: str, short_code: str, department: str,
                     grade_year: int, advisor_id: str | None = None) -> dict[str, Any]:
        dup = (await self.db.execute(
            select(AdministrativeClassModel).where(AdministrativeClassModel.short_code == short_code)
        )).scalar_one_or_none()
        if dup:
            raise ContractHTTPError(ErrorCode.CONFLICT, f"行政班简码 {short_code!r} 已存在")
        ac = AdministrativeClassModel(
            id=uuid.uuid4(), name=name, short_code=short_code,
            department=department, grade_year=grade_year,
            advisor_id=uuid.UUID(advisor_id) if advisor_id else None,
        )
        self.db.add(ac)
        await self.db.flush()
        return _ac_to_dict(ac)

    async def list_students(self, ac_id: str, *, page: int = 1, page_size: int = 50) -> dict[str, Any]:
        ac_uuid = uuid.UUID(ac_id)
        ac = (await self.db.execute(
            select(AdministrativeClassModel).where(AdministrativeClassModel.id == ac_uuid, AdministrativeClassModel.deleted_at.is_(None))
        )).scalar_one_or_none()
        if not ac:
            raise ContractHTTPError(ErrorCode.NOT_FOUND, "行政班不存在")
        q = (
            select(StudentProfileModel, StudentModel.name, StudentModel.email)
            .join(StudentModel, StudentProfileModel.student_id == StudentModel.id)
            .where(
                StudentProfileModel.administrative_class_id == ac_uuid,
                StudentProfileModel.enrollment_status == "enrolled",
            )
            .order_by(StudentProfileModel.student_number.nulls_last(), StudentModel.name)
        )
        offset = (page - 1) * page_size
        total_q = select(func.count()).select_from(
            select(StudentProfileModel.id).where(
                StudentProfileModel.administrative_class_id == ac_uuid,
                StudentProfileModel.enrollment_status == "enrolled",
            ).subquery()
        )
        total = (await self.db.execute(total_q)).scalar_one()
        rows = (await self.db.execute(q.offset(offset).limit(page_size))).all()
        return {
            "data": [
                {
                    "student_id": str(sp.student_id),
                    "student_number": sp.student_number,
                    "real_name": sp.real_name or name,
                    "email": email,
                    "department": sp.department,
                    "prior_knowledge_level": sp.prior_knowledge_level,
                }
                for sp, name, email in rows
            ],
            "total": total,
            "page": page,
            "page_size": page_size,
        }

    async def assign_students(self, ac_id: str, *, student_ids: list[str]) -> dict[str, Any]:
        ac_uuid = uuid.UUID(ac_id)
        ac = (await self.db.execute(
            select(AdministrativeClassModel).where(AdministrativeClassModel.id == ac_uuid, AdministrativeClassModel.deleted_at.is_(None))
        )).scalar_one_or_none()
        if not ac:
            raise ContractHTTPError(ErrorCode.NOT_FOUND, "行政班不存在")
        if not student_ids:
            raise ContractHTTPError(ErrorCode.BAD_REQUEST, "student_ids 不可为空")
        assigned_count = 0
        for sid in student_ids:
            stu_uuid = uuid.UUID(sid)
            profile = (await self.db.execute(
                select(StudentProfileModel).where(StudentProfileModel.student_id == stu_uuid)
            )).scalar_one_or_none()
            if profile is None:
                continue
            profile.administrative_class_id = ac_uuid
            assigned_count += 1
        await self.db.execute(
            sa_update(AdministrativeClassModel)
            .where(AdministrativeClassModel.id == ac_uuid)
            .values(student_count=AdministrativeClassModel.student_count + assigned_count)
        )
        await self.db.flush()
        return {"assigned": assigned_count, "administrative_class_id": ac_id}


def _ac_to_dict(ac: AdministrativeClassModel) -> dict[str, Any]:
    return {
        "administrative_class_id": str(ac.id),
        "name": ac.name,
        "short_code": ac.short_code,
        "department": ac.department,
        "grade_year": ac.grade_year,
        "advisor_id": str(ac.advisor_id) if ac.advisor_id else None,
        "student_count": ac.student_count,
        "created_at": ac.created_at.isoformat() if ac.created_at else None,
    }

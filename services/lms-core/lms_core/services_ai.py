from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

import httpx
import structlog
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from packages.contracts import ErrorCode

from .errors import ContractHTTPError
from .models import (
    EnrollmentModel,
    KnowledgeConceptModel,
    LearnerCourseStateModel,
    LearnerStateModel,
    QuestionBankModel,
    QuestionModel,
    SectionModel,
    SectionTeachingSuggestionLogModel,
)
from .settings import AppSettings

log = structlog.get_logger()


def _now() -> datetime:
    return datetime.now(timezone.utc)


# ── Question Recommendation ──────────────────────────────────────────────────────

class QuestionRecommendService:
    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def recommend(
        self,
        *,
        kc_ids: list[str] | None = None,
        difficulty_min: float = 0.0,
        difficulty_max: float = 1.0,
        exclude_ids: list[str] | None = None,
        limit: int = 5,
        source_filter: list[str] | None = None,
        student_ids: list[str] | None = None,
    ) -> dict[str, Any]:
        q = select(QuestionModel).where(
            QuestionModel.status == "active",
            QuestionModel.deleted_at.is_(None),
        )
        if kc_ids:
            q = q.where(
                QuestionModel.knowledge_concept_ids.op("@>")(
                    f'[{", ".join(repr(kid) for kid in kc_ids)}]'
                )
            )
        if difficulty_min > 0:
            q = q.where(QuestionModel.difficulty_score >= difficulty_min)
        if difficulty_max < 1:
            q = q.where(QuestionModel.difficulty_score <= difficulty_max)
        if exclude_ids:
            q = q.where(QuestionModel.id.notin_([uuid.UUID(i) for i in exclude_ids]))
        if source_filter:
            q = q.where(QuestionModel.source.in_(source_filter))
        q = q.limit(limit)
        rows = (await self.db.execute(q)).scalars().all()
        suitable_map: dict[str, list[str]] = {}
        if student_ids:
            suitable_map = await self._compute_suitable_for(rows, student_ids)
        questions = []
        for qm in rows:
            d = {
                "id": str(qm.id),
                "question_type": qm.question_type,
                "title": qm.title,
                "difficulty_score": float(qm.difficulty_score) if qm.difficulty_score is not None else None,
                "knowledge_concept_ids": qm.knowledge_concept_ids,
                "source": qm.source,
            }
            if student_ids:
                d["suitable_for"] = suitable_map.get(str(qm.id), [])
            questions.append(d)
        return {"questions": questions}

    async def _compute_suitable_for(self, questions: list[QuestionModel], student_ids: list[str]) -> dict[str, list[str]]:
        suitable: dict[str, list[str]] = {str(q.id): [] for q in questions}
        for sid in student_ids:
            try:
                stu_uuid = uuid.UUID(sid)
            except ValueError:
                continue
            mastery_vals = (await self.db.execute(
                select(LearnerStateModel.mastery_prob).where(LearnerStateModel.student_id == stu_uuid)
            )).scalars().all()
            if not mastery_vals:
                continue
            avg_mastery = float(sum(mastery_vals) / len(mastery_vals))
            diff_min = max(0.1, avg_mastery - 0.15)
            diff_max = min(0.9, avg_mastery + 0.15)
            for qm in questions:
                if qm.difficulty_score is None:
                    suitable[str(qm.id)].append(sid)
                elif diff_min <= float(qm.difficulty_score) <= diff_max:
                    suitable[str(qm.id)].append(sid)
        return suitable


# ── KC Mastery Distribution ──────────────────────────────────────────────────────

class KCMasteryDistributionService:
    def __init__(self, db: AsyncSession, settings: AppSettings | None = None) -> None:
        self.db = db
        self.settings = settings

    async def get_distribution(self, section_id: str) -> dict[str, Any]:
        sec_uuid = uuid.UUID(section_id)
        enrolled_students = (await self.db.execute(
            select(EnrollmentModel.student_id).where(
                EnrollmentModel.section_id == sec_uuid,
                EnrollmentModel.status == "enrolled",
            )
        )).scalars().all()
        if not enrolled_students:
            return {"section_id": section_id, "distribution": [], "total_students": 0, "computed_at": _now().isoformat()}
        section = (await self.db.execute(select(SectionModel).where(SectionModel.id == sec_uuid))).scalar_one_or_none()
        if not section:
            raise ContractHTTPError(ErrorCode.SECTION_NOT_FOUND, "教学班不存在")
        kcs = (await self.db.execute(
            select(KnowledgeConceptModel).where(KnowledgeConceptModel.course_id == section.course_id)
        )).scalars().all()
        distribution = []
        for kc in kcs:
            mastery_vals = (await self.db.execute(
                select(LearnerStateModel.mastery_prob).where(
                    LearnerStateModel.kc_id == kc.id,
                    LearnerStateModel.student_id.in_(enrolled_students),
                )
            )).scalars().all()
            if not mastery_vals:
                continue
            floats = [float(v) for v in mastery_vals]
            floats.sort()
            n = len(floats)
            mean = sum(floats) / n
            p25 = floats[max(0, int(n * 0.25) - 1)]
            p50 = floats[max(0, int(n * 0.50) - 1)]
            p75 = floats[max(0, int(n * 0.75) - 1)]
            at_risk = sum(1 for v in floats if v < 0.4)
            proficient = sum(1 for v in floats if v >= 0.8)
            distribution.append({
                "kc_id": str(kc.id),
                "kc_name": kc.name,
                "mean_mastery": round(mean, 4),
                "p25": round(p25, 4),
                "p50": round(p50, 4),
                "p75": round(p75, 4),
                "at_risk_count": at_risk,
                "proficient_count": proficient,
            })
        return {
            "section_id": section_id,
            "computed_at": _now().isoformat(),
            "distribution": distribution,
            "total_students": len(enrolled_students),
        }


# ── LearnerCourseState ───────────────────────────────────────────────────────────

class LearnerCourseStateService:
    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def get(self, student_id: str, course_id: str) -> dict[str, Any] | None:
        row = (await self.db.execute(
            select(LearnerCourseStateModel).where(
                LearnerCourseStateModel.student_id == uuid.UUID(student_id),
                LearnerCourseStateModel.course_id == uuid.UUID(course_id),
            ).order_by(LearnerCourseStateModel.created_at.desc()).limit(1)
        )).scalar_one_or_none()
        if not row:
            return None
        return {
            "student_id": student_id,
            "course_id": course_id,
            "overall_score": float(row.overall_score) if row.overall_score is not None else None,
            "grade_letter": row.grade_letter,
            "grade_published_at": row.grade_published_at.isoformat() if row.grade_published_at else None,
            "is_honor_student": row.is_honor_student,
            "prior_for_next_sem": float(row.prior_for_next_sem) if row.prior_for_next_sem is not None else None,
        }

    async def upsert(self, *, student_id: str, enrollment_id: str, course_id: str,
                     overall_score: float, grade_letter: str | None, attendance_rate: float) -> dict[str, Any]:
        stu_uuid = uuid.UUID(student_id)
        enroll_uuid = uuid.UUID(enrollment_id)
        course_uuid = uuid.UUID(course_id)
        existing = (await self.db.execute(
            select(LearnerCourseStateModel).where(
                LearnerCourseStateModel.student_id == stu_uuid,
                LearnerCourseStateModel.enrollment_id == enroll_uuid,
            )
        )).scalar_one_or_none()
        is_honor = overall_score >= 90.0 and attendance_rate >= 0.95
        if existing:
            existing.overall_score = overall_score
            existing.grade_letter = grade_letter
            existing.grade_published_at = _now()
            existing.is_honor_student = is_honor
            await self.db.flush()
            row = existing
        else:
            row = LearnerCourseStateModel(
                id=uuid.uuid4(), student_id=stu_uuid, enrollment_id=enroll_uuid,
                course_id=course_uuid, overall_score=overall_score,
                grade_letter=grade_letter, grade_published_at=_now(), is_honor_student=is_honor,
            )
            self.db.add(row)
            await self.db.flush()
        return {"student_id": student_id, "overall_score": overall_score, "is_honor_student": is_honor}


# ── Section Teaching Suggestion ──────────────────────────────────────────────────

async def should_send_teaching_suggestion(
    db: AsyncSession, section_id: uuid.UUID, kc_id: uuid.UUID
) -> bool:
    cutoff = _now() - timedelta(days=7)
    recent = (await db.execute(
        select(SectionTeachingSuggestionLogModel).where(
            SectionTeachingSuggestionLogModel.section_id == section_id,
            SectionTeachingSuggestionLogModel.kc_id == kc_id,
            SectionTeachingSuggestionLogModel.suggested_at >= cutoff,
        )
    )).scalar_one_or_none()
    return recent is None


async def record_teaching_suggestion(
    db: AsyncSession, section_id: uuid.UUID, kc_id: uuid.UUID
) -> None:
    entry = SectionTeachingSuggestionLogModel(
        id=uuid.uuid4(), section_id=section_id, kc_id=kc_id,
    )
    db.add(entry)


# ── LightRAG scope filter helper ─────────────────────────────────────────────────

async def get_section_rag_scope(settings: AppSettings, section_id: str) -> dict[str, Any]:
    endpoint = settings.AI_SERVICE_ENDPOINT
    if not endpoint:
        return {"section_id": section_id, "scope": "section", "trust_weights": {"teacher": 1.0, "approved_student": 0.7, "pending": 0.3}}
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.get(f"{endpoint}/api/v1/rag/scope?section_id={section_id}")
            if resp.status_code == 200:
                return resp.json()
    except Exception:
        pass
    return {"section_id": section_id, "scope": "section", "trust_weights": {"teacher": 1.0, "approved_student": 0.7, "pending": 0.3}}

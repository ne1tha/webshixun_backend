from __future__ import annotations

import asyncio
import json

import structlog

from .celery_app import app
from .settings import AppSettings

log = structlog.get_logger()

# Module-level engine/factory cache — shared across all grading tasks in the same worker process.
# Avoids creating a new connection pool for every grade_submission invocation.
_grading_engine = None
_grading_factory = None
_grading_lock = None


def _get_grading_factory():
    global _grading_engine, _grading_factory, _grading_lock
    import threading
    if _grading_lock is None:
        _grading_lock = threading.Lock()
    with _grading_lock:
        if _grading_factory is not None:
            return _grading_factory
        from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker
        settings = AppSettings()
        if not settings.DATABASE_URL:
            return None
        _grading_engine = create_async_engine(
            settings.DATABASE_URL, future=True, pool_size=5, max_overflow=10, pool_pre_ping=True,
        )
        _grading_factory = async_sessionmaker(_grading_engine, expire_on_commit=False)
        return _grading_factory


# ── Notification tasks ─────────────────────────────────────────────────────────

@app.task(
    bind=True,
    max_retries=3,
    autoretry_for=(Exception,),
    retry_backoff=True,
    name="lms_core.celery_tasks.send_apns_notification",
)
def send_apns_notification(self, student_id: str, payload: dict, notification_id: str) -> None:  # pragma: no cover
    import httpx
    settings = AppSettings()
    if not settings.APNS_ENDPOINT:
        log.info("apns_skipped_no_endpoint", notification_id=notification_id)
        return
    with httpx.Client(timeout=10) as client:
        client.post(settings.APNS_ENDPOINT, json={"student_id": student_id, "payload": payload})
    log.info("apns_sent", notification_id=notification_id)


@app.task(
    bind=True,
    max_retries=3,
    autoretry_for=(Exception,),
    retry_backoff=True,
    name="lms_core.celery_tasks.send_fcm_notification",
)
def send_fcm_notification(self, student_id: str, payload: dict, notification_id: str) -> None:  # pragma: no cover
    import httpx
    settings = AppSettings()
    if not settings.FCM_ENDPOINT:
        log.info("fcm_skipped_no_endpoint", notification_id=notification_id)
        return
    with httpx.Client(timeout=10) as client:
        client.post(settings.FCM_ENDPOINT, json={"student_id": student_id, "payload": payload})
    log.info("fcm_sent", notification_id=notification_id)


@app.task(
    bind=True,
    max_retries=3,
    autoretry_for=(Exception,),
    retry_backoff=True,
    name="lms_core.celery_tasks.send_pushkit_notification",
)
def send_pushkit_notification(self, student_id: str, payload: dict, notification_id: str) -> None:  # pragma: no cover
    import httpx
    settings = AppSettings()
    if not settings.PUSHKIT_ENDPOINT:
        log.info("pushkit_skipped_no_endpoint", notification_id=notification_id)
        return
    with httpx.Client(timeout=10) as client:
        client.post(settings.PUSHKIT_ENDPOINT, json={"student_id": student_id, "payload": payload})
    log.info("pushkit_sent", notification_id=notification_id)


# ── xAPI tasks ─────────────────────────────────────────────────────────────────

@app.task(
    bind=True,
    max_retries=3,
    autoretry_for=(Exception,),
    retry_backoff=True,
    name="lms_core.celery_tasks.retry_xapi_statement",
)
def retry_xapi_statement(self, statement: dict) -> None:  # pragma: no cover
    import httpx
    settings = AppSettings()
    log.info("xapi_retry_attempt", statement_id=statement.get("id"), attempt=self.request.retries + 1)
    with httpx.Client(timeout=settings.RALPH_TIMEOUT_SECONDS) as client:
        response = client.post(settings.RALPH_STATEMENTS_ENDPOINT, json=statement)
        response.raise_for_status()
    log.info("xapi_statement_retry_delivered", statement_id=statement.get("id"))


@app.task(
    bind=True,
    max_retries=3,
    autoretry_for=(Exception,),
    retry_backoff=True,
    name="lms_core.celery_tasks.dispatch_video_event",
)
def dispatch_video_event(self, statement: dict) -> None:  # pragma: no cover
    import httpx
    settings = AppSettings()
    log.info("xapi_dispatch", attempt=self.request.retries + 1)
    with httpx.Client(timeout=settings.RALPH_TIMEOUT_SECONDS) as client:
        response = client.post(settings.RALPH_STATEMENTS_ENDPOINT, json=statement)
        response.raise_for_status()
    log.info("xapi_dispatched")


# ── Grading task ───────────────────────────────────────────────────────────────

@app.task(
    bind=True,
    max_retries=3,
    autoretry_for=(Exception,),
    retry_backoff=True,
    name="lms_core.celery_tasks.grade_submission",
)
def grade_submission(self, submission_id: str, grading_engine: str) -> None:  # pragma: no cover
    asyncio.run(_grade_submission(submission_id, grading_engine))


async def _grade_submission(submission_id: str, grading_engine: str) -> None:
    from . import db_repository as repo
    import uuid

    factory = _get_grading_factory()
    if factory is None:
        log.warning("grade_submission_no_db", submission_id=submission_id)
        return

    try:
        sid = uuid.UUID(submission_id)

        async with factory() as session:
            async with session.begin():
                await repo.update_submission_status(session, sid, "grading")
        log.info("grade_submission_started", submission_id=submission_id, engine=grading_engine)

        result = await _run_grading_engine(factory, sid, grading_engine)

        async with factory() as session:
            async with session.begin():
                await repo.update_submission_status(
                    session,
                    sid,
                    "graded",
                    ai_score=result["ai_score"],
                    rubric_scores=result["rubric_scores"],
                    feedback_text=result.get("feedback_text"),
                )
        log.info("grade_submission_done", submission_id=submission_id, ai_score=result["ai_score"])

    except Exception:
        log.error("grade_submission_failed", submission_id=submission_id, exc_info=True)
        try:
            async with factory() as session:
                async with session.begin():
                    await repo.update_submission_status(session, sid, "failed")
        except Exception:
            log.error("grade_submission_failed_status_update_failed", submission_id=submission_id, exc_info=True)
        raise


async def _run_grading_engine(factory, submission_id, grading_engine: str) -> dict:  # pragma: no cover
    """Dispatch to the appropriate grading engine and return scoring result."""
    from sqlalchemy.ext.asyncio import async_sessionmaker
    from . import db_repository as repo
    from sqlalchemy.ext.asyncio import AsyncSession
    from sqlalchemy import select
    from .models import SubmissionModel, TaskModel

    async with factory() as session:
        submission = await repo.get_submission(session, submission_id)
        task = await repo.get_task(session, submission.task_id)

    if grading_engine == "auto_quiz":
        return _grade_auto_quiz(submission, task)
    elif grading_engine == "otter_grader":
        return await _grade_otter(factory, submission_id)
    elif grading_engine == "llm_assignment_grader":
        return await _grade_llm_assignment(factory, submission_id)
    elif grading_engine == "xapi_tracking":
        # Video/document tasks: check if student completed the video (verb='completed')
        return await _grade_xapi_tracking(factory, submission_id)
    else:
        log.error("unknown_grading_engine", engine=grading_engine)
        return {"ai_score": None, "rubric_scores": {}}


async def _grade_otter(factory, submission_id) -> dict:  # pragma: no cover
    """
    Otter-Grader stub — calls the execution-runner code sandbox.
    External dependency: execution-runner service (see design/adr-code-sandbox-and-kt-coldstart.md).
    Contract: POST /grade/code with {submission_id, notebook_path, ag_zip_path}.
    Raises httpx errors (503/timeout) on sandbox unavailability.
    """
    import httpx
    from .models import SubmissionModel, TaskModel

    settings = AppSettings()
    endpoint = settings.EXECUTION_RUNNER_ENDPOINT

    async with factory() as session:
        from sqlalchemy.ext.asyncio import AsyncSession
        from sqlalchemy import select
        submission = await session.get(SubmissionModel, submission_id)
        if submission is None:
            raise ValueError(f"Submission {submission_id} not found")
        task = await session.get(TaskModel, submission.task_id)
        ag_zip_path = task.submission_config.get("ag_zip_path", "") if task else ""
        notebook_path = submission.content_path or ""

    if not endpoint:
        log.warning(
            "otter_grader_no_endpoint",
            submission_id=str(submission_id),
            note="EXECUTION_RUNNER_ENDPOINT not configured; blocked by external dependency.",
        )
        raise RuntimeError("execution-runner endpoint not configured (external dependency blocked)")

    try:
        async with httpx.AsyncClient(timeout=300.0) as client:
            response = await client.post(
                f"{endpoint}/grade/code",
                json={
                    "submission_id": str(submission_id),
                    "notebook_path": notebook_path,
                    "ag_zip_path": ag_zip_path,
                    "timeout": 300,
                },
            )
            response.raise_for_status()
            data = response.json()
    except httpx.TimeoutException as exc:
        log.error("otter_grader_timeout", submission_id=str(submission_id), error=str(exc))
        raise RuntimeError(f"execution-runner timeout: {exc}") from exc
    except httpx.HTTPStatusError as exc:
        log.error("otter_grader_http_error", submission_id=str(submission_id), status=exc.response.status_code)
        raise RuntimeError(f"execution-runner HTTP {exc.response.status_code}") from exc
    except httpx.RequestError as exc:
        log.error("otter_grader_request_error", submission_id=str(submission_id), error=str(exc))
        raise RuntimeError(f"execution-runner unreachable: {exc}") from exc

    total = data.get("total_score", 0.0)
    possible = data.get("possible_score", 100.0)
    ai_score = round(total / possible * 100, 2) if possible else 0.0
    return {
        "ai_score": ai_score,
        "rubric_scores": data.get("scores", {}),
        "feedback_text": data.get("error"),
    }


async def _grade_llm_assignment(factory, submission_id) -> dict:  # pragma: no cover
    """
    LLM assignment grader stub — calls the AI service (C package).
    External dependency: AI service POST /api/v1/grade/report.
    Contract: {submission_id, content_path, rubric_md, model}.
    """
    import httpx
    from .models import SubmissionModel, TaskModel

    settings = AppSettings()
    endpoint = settings.AI_SERVICE_ENDPOINT

    async with factory() as session:
        submission = await session.get(SubmissionModel, submission_id)
        if submission is None:
            raise ValueError(f"Submission {submission_id} not found")
        task = await session.get(TaskModel, submission.task_id)
        rubric_md = task.submission_config.get("rubric_md", "") if task else ""
        content_path = submission.content_path or ""

    if not endpoint:
        log.warning(
            "llm_grader_no_endpoint",
            submission_id=str(submission_id),
            note="AI_SERVICE_ENDPOINT not configured; C-package dependency blocked.",
        )
        raise RuntimeError("AI service endpoint not configured (C-package dependency blocked)")

    try:
        async with httpx.AsyncClient(timeout=120.0) as client:
            response = await client.post(
                f"{endpoint}/api/v1/grade/report",
                json={
                    "submission_id": str(submission_id),
                    "content_path": content_path,
                    "rubric_md": rubric_md,
                    "model": settings.LLM_GRADING_MODEL,
                },
            )
            response.raise_for_status()
            data = response.json()
    except httpx.TimeoutException as exc:
        log.error("llm_grader_timeout", submission_id=str(submission_id), error=str(exc))
        raise RuntimeError(f"AI service timeout: {exc}") from exc
    except httpx.HTTPStatusError as exc:
        log.error("llm_grader_http_error", submission_id=str(submission_id), status=exc.response.status_code)
        raise RuntimeError(f"AI service HTTP {exc.response.status_code}") from exc
    except httpx.RequestError as exc:
        log.error("llm_grader_request_error", submission_id=str(submission_id), error=str(exc))
        raise RuntimeError(f"AI service unreachable: {exc}") from exc

    total = data.get("total_score", 0.0)
    return {
        "ai_score": float(total),
        "rubric_scores": data.get("rubric_scores", {}),
        "feedback_text": None,
    }


async def _grade_xapi_tracking(factory, submission_id) -> dict:
    """Grade video/document tasks by computing covered interval ratio."""
    from sqlalchemy import select
    from .models import SubmissionModel, TaskModel, VideoEventModel
    import uuid as _uuid

    async with factory() as session:
        submission = await session.get(SubmissionModel, submission_id)
        if submission is None:
            return {"ai_score": 0.0, "rubric_scores": {"completion": {"score": 0, "max": 1, "feedback_zh": "提交记录不存在"}}}

        task = await session.get(TaskModel, submission.task_id)
        config: dict = task.submission_config if task else {}

        duration_seconds: float | None = None
        raw_duration = config.get("duration_seconds")
        if raw_duration is not None:
            try:
                duration_seconds = float(raw_duration)
            except (TypeError, ValueError):
                duration_seconds = None

        raw_resource_id = config.get("resource_id")

        if duration_seconds is None or duration_seconds <= 0:
            log.error(
                "xapi_tracking_no_duration",
                submission_id=str(submission_id),
            )
            raise ValueError(f"duration_seconds not configured for task {submission.task_id}")

        if raw_resource_id is None:
            log.error(
                "xapi_tracking_no_resource_id",
                submission_id=str(submission_id),
            )
            raise ValueError(f"resource_id not configured for task {submission.task_id}")

        try:
            resource_uuid = _uuid.UUID(str(raw_resource_id))
        except (ValueError, AttributeError) as exc:
            raise ValueError(f"resource_id is not a valid UUID: {raw_resource_id}") from exc

        result = await session.execute(
            select(VideoEventModel).where(
                VideoEventModel.student_id == submission.student_id,
                VideoEventModel.resource_id == resource_uuid,
            ).order_by(VideoEventModel.time_from)
        )
        events = list(result.scalars().all())

    if not events:
        return {
            "ai_score": 0.0,
            "rubric_scores": {"completion": {"score": 0, "max": 1, "feedback_zh": "未检测到视频播放事件"}},
        }

    intervals: list[tuple[float, float]] = [
        (float(e.time_from), float(e.time_to))
        for e in events
        if float(e.time_to) > float(e.time_from)
    ]
    intervals.sort()

    covered = 0.0
    if intervals:
        cur_start, cur_end = intervals[0]
        for start, end in intervals[1:]:
            if start <= cur_end:
                cur_end = max(cur_end, end)
            else:
                covered += cur_end - cur_start
                cur_start, cur_end = start, end
        covered += cur_end - cur_start

    ratio = min(1.0, covered / duration_seconds)
    ai_score = round(ratio * 100, 2)
    return {
        "ai_score": ai_score,
        "rubric_scores": {
            "completion": {
                "score": round(ratio, 4),
                "max": 1,
                "feedback_zh": f"视频覆盖率 {ai_score}%（{covered:.1f}s / {duration_seconds:.1f}s）",
            }
        },
    }


def _grade_auto_quiz(submission, task) -> dict:
    """Weighted quiz grading with optional partial_credit fuzzy matching.

    submission_config supports two formats:
      Legacy: {"answers": {"q1": "A", ...}}
      Weighted: {"questions": [{"id": "q1", "answer": "A", "weight": 2}, ...], "partial_credit": true}
    """
    config: dict = task.submission_config or {}

    # Build weighted answer map and total weight
    questions_list = config.get("questions")
    legacy_answers = config.get("answers", {})
    partial_credit: bool = bool(config.get("partial_credit", False))

    if questions_list:
        answer_map: dict[str, tuple[str, float]] = {}
        for q in questions_list:
            qid = str(q.get("id", ""))
            ans = str(q.get("answer", ""))
            weight = float(q.get("weight", 1.0))
            if qid:
                answer_map[qid] = (ans, weight)
    elif legacy_answers:
        answer_map = {qid: (str(ans), 1.0) for qid, ans in legacy_answers.items()}
    else:
        log.warning("auto_quiz_no_answer_key", task_id=str(task.id))
        return {"ai_score": 0.0, "rubric_scores": {}, "feedback_text": "题目未配置答案，无法自动评分"}

    student_answers: dict = {}
    if submission.code_content:
        try:
            student_answers = json.loads(submission.code_content)
        except (json.JSONDecodeError, ValueError):
            log.warning("auto_quiz_malformed_answer", submission_id=str(submission.id))
            return {"ai_score": 0.0, "rubric_scores": {}, "feedback_text": "答题内容格式错误"}

    total_weight = sum(w for _, w in answer_map.values())
    if total_weight == 0:
        return {"ai_score": 0.0, "rubric_scores": {}}

    rubric_scores: dict = {}
    earned_weight = 0.0
    for qid, (correct, weight) in answer_map.items():
        student = str(student_answers.get(qid, "")).strip().lower()
        correct_norm = correct.strip().lower()
        if student == correct_norm:
            q_score = weight
            feedback = "正确"
        elif partial_credit and _fuzzy_match(student, correct_norm):
            q_score = weight * 0.5
            feedback = "部分正确"
        else:
            q_score = 0.0
            feedback = "错误"
        earned_weight += q_score
        rubric_scores[qid] = {
            "score": round(q_score, 4),
            "max": weight,
            "feedback_zh": feedback,
        }

    ai_score = round(earned_weight / total_weight * 100, 2)
    correct_count = sum(1 for qid, (correct, _) in answer_map.items()
                        if str(student_answers.get(qid, "")).strip().lower() == correct.strip().lower())
    feedback = f"加权得分 {round(earned_weight, 2)}/{round(total_weight, 2)}，正确率 {ai_score}%"
    return {"ai_score": ai_score, "rubric_scores": rubric_scores, "feedback_text": feedback}


def _fuzzy_match(student: str, correct: str) -> bool:
    """Return True if student answer is a close-enough partial match for 0.5 credit."""
    if not student or not correct:
        return False
    # Single-char answer must never match a multi-word correct answer
    if len(student) == 1 and len(correct.split()) > 1:
        return False
    # Allow if student answer contains or is contained by correct (for short answers)
    if student in correct or correct in student:
        return True
    # Allow common abbreviation: first characters match for multi-word answers
    s_words = student.split()
    c_words = correct.split()
    if s_words and c_words and s_words[0] == c_words[0] and len(s_words) >= len(c_words) // 2:
        return True
    return False


# ── G-package Celery tasks ──────────────────────────────────────────────────────

@app.task(
    bind=True,
    max_retries=3,
    default_retry_delay=5,
    name="lms_core.celery_tasks.init_learner_state",
)
def init_learner_state(self, enrollment_id: str) -> None:
    """Initialize learner_state records and set learner_state_initialized=True."""
    import asyncio
    asyncio.run(_do_init_learner_state(enrollment_id))


async def _do_init_learner_state(enrollment_id: str) -> None:
    import uuid
    import os
    import asyncpg

    db_url = os.environ.get("DATABASE_URL", "")
    if not db_url:
        return
    pg_url = db_url.replace("postgresql+asyncpg://", "postgresql://")
    conn = await asyncpg.connect(dsn=pg_url)
    try:
        row = await conn.fetchrow(
            "SELECT id, section_id, student_id, learner_state_initialized"
            " FROM enrollment WHERE id = $1",
            uuid.UUID(enrollment_id),
        )
        if not row or row["learner_state_initialized"]:
            return
        section = await conn.fetchrow(
            "SELECT course_id FROM section WHERE id = $1", row["section_id"]
        )
        if not section:
            return
        kcs = await conn.fetch(
            "SELECT id FROM knowledge_concept WHERE course_id = $1", section["course_id"]
        )
        student_id = row["student_id"]
        for kc in kcs:
            existing = await conn.fetchrow(
                "SELECT id FROM learner_state WHERE student_id = $1 AND kc_id = $2",
                student_id, kc["id"],
            )
            if existing:
                continue
            await conn.execute(
                "INSERT INTO learner_state (id, student_id, kc_id, mastery_prob,"
                " misconceptions, reps, lapses, elapse_days)"
                " VALUES ($1, $2, $3, $4, '[]'::json, 0, 0, 0)",
                uuid.uuid4(), student_id, kc["id"], 0.2,
            )
        await conn.execute(
            "UPDATE enrollment SET learner_state_initialized = true WHERE id = $1",
            uuid.UUID(enrollment_id),
        )
    finally:
        await conn.close()


async def _do_init_learner_state(enrollment_id: str) -> None:
    import uuid
    import os
    from sqlalchemy import select, update as sa_update
    from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession
    from sqlalchemy.orm import sessionmaker

    db_url = os.environ.get("DATABASE_URL", "")
    if not db_url:
        return
    engine = create_async_engine(db_url, pool_pre_ping=True)
    factory = sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    try:
        async with factory() as db:
            async with db.begin():
                from .models import EnrollmentModel, SectionModel, KnowledgeConceptModel, LearnerStateModel
                enroll = (await db.execute(
                    select(EnrollmentModel).where(EnrollmentModel.id == uuid.UUID(enrollment_id))
                )).scalar_one_or_none()
                if not enroll or enroll.learner_state_initialized:
                    return
                section = (await db.execute(
                    select(SectionModel).where(SectionModel.id == enroll.section_id)
                )).scalar_one_or_none()
                if not section:
                    return
                kcs = (await db.execute(
                    select(KnowledgeConceptModel).where(KnowledgeConceptModel.course_id == section.course_id)
                )).scalars().all()
                for kc in kcs:
                    existing = (await db.execute(
                        select(LearnerStateModel).where(
                            LearnerStateModel.student_id == enroll.student_id,
                            LearnerStateModel.kc_id == kc.id,
                        )
                    )).scalar_one_or_none()
                    if existing:
                        continue
                    ls = LearnerStateModel(
                        id=uuid.uuid4(),
                        student_id=enroll.student_id,
                        kc_id=kc.id,
                        mastery_prob=0.2,
                    )
                    db.add(ls)
                await db.execute(
                    sa_update(EnrollmentModel)
                    .where(EnrollmentModel.id == uuid.UUID(enrollment_id))
                    .values(learner_state_initialized=True)
                )
    finally:
        await engine.dispose()


@app.task(
    bind=True,
    max_retries=3,
    default_retry_delay=5,
    name="lms_core.celery_tasks.calculate_final_score",
)
def calculate_final_score(self, enrollment_id: str) -> None:
    import asyncio
    asyncio.run(_do_calculate_final_score(enrollment_id))


async def _do_calculate_final_score(enrollment_id: str) -> None:
    import uuid
    import os
    import asyncpg

    db_url = os.environ.get("DATABASE_URL", "")
    if not db_url:
        return
    pg_url = db_url.replace("postgresql+asyncpg://", "postgresql://")
    conn = await asyncpg.connect(dsn=pg_url)
    try:
        enroll = await conn.fetchrow(
            "SELECT id, section_id FROM enrollment WHERE id = $1",
            uuid.UUID(enrollment_id),
        )
        if not enroll:
            return
        scheme = await conn.fetchrow(
            "SELECT id, is_published FROM grading_scheme WHERE section_id = $1",
            enroll["section_id"],
        )
        if not scheme or not scheme["is_published"]:
            return
        components = await conn.fetch(
            "SELECT id, weight FROM grade_component WHERE scheme_id = $1 AND is_leaf = true",
            scheme["id"],
        )
        final = 0.0
        for comp in components:
            gcr = await conn.fetchrow(
                "SELECT score, override_score FROM grade_component_record"
                " WHERE component_id = $1 AND enrollment_id = $2 AND is_released = true",
                comp["id"], uuid.UUID(enrollment_id),
            )
            if not gcr:
                continue
            effective = float(gcr["override_score"]) if gcr["override_score"] is not None else (
                float(gcr["score"]) if gcr["score"] is not None else 0.0
            )
            final += float(comp["weight"]) * effective
        await conn.execute(
            "UPDATE enrollment SET final_score = $1 WHERE id = $2",
            final, uuid.UUID(enrollment_id),
        )
    finally:
        await conn.close()


@app.task(
    bind=True,
    max_retries=3,
    default_retry_delay=5,
    name="lms_core.celery_tasks.send_exam_ban_xapi",
)
def send_exam_ban_xapi(
    self,
    student_id: str,
    section_id: str,
    course_id: str,
    is_banned: bool,
    attendance_rate: float,
    threshold: float,
) -> None:
    pass


@app.task(
    bind=True,
    max_retries=3,
    default_retry_delay=5,
    name="lms_core.celery_tasks.check_exam_ban",
)
def check_exam_ban(self, section_id: str, student_id: str) -> None:
    import asyncio
    asyncio.run(_do_check_exam_ban(section_id, student_id))


async def _do_check_exam_ban(section_id: str, student_id: str) -> None:
    import uuid
    import os
    import asyncpg

    db_url = os.environ.get("DATABASE_URL", "")
    if not db_url:
        return
    pg_url = db_url.replace("postgresql+asyncpg://", "postgresql://")
    conn = await asyncpg.connect(dsn=pg_url)
    try:
        section = await conn.fetchrow(
            "SELECT attendance_threshold FROM section WHERE id = $1",
            uuid.UUID(section_id),
        )
        if not section:
            return
        enroll = await conn.fetchrow(
            "SELECT id, is_exam_banned, exam_ban_override"
            " FROM enrollment WHERE section_id = $1 AND student_id = $2"
            " AND status NOT IN ('dropped', 'withdrawn')",
            uuid.UUID(section_id), uuid.UUID(student_id),
        )
        if not enroll or enroll["exam_ban_override"]:
            return
        # Compute actual attendance rate from records
        total = await conn.fetchval(
            "SELECT COUNT(*) FROM attendance_session"
            " WHERE section_id = $1 AND status = 'closed'",
            uuid.UUID(section_id),
        )
        if total == 0:
            return
        attended = await conn.fetchval(
            "SELECT COUNT(*) FROM attendance_record ar"
            " JOIN attendance_session s ON ar.session_id = s.id"
            " WHERE s.section_id = $1 AND ar.student_id = $2"
            " AND ar.status IN ('present', 'late')",
            uuid.UUID(section_id), uuid.UUID(student_id),
        )
        excused = await conn.fetchval(
            "SELECT COUNT(*) FROM attendance_record ar"
            " JOIN attendance_session s ON ar.session_id = s.id"
            " WHERE s.section_id = $1 AND ar.student_id = $2"
            " AND ar.status = 'excused'",
            uuid.UUID(section_id), uuid.UUID(student_id),
        )
        denominator = total - excused
        if denominator <= 0:
            return
        rate = round(attended / denominator, 3)
        threshold = float(section["attendance_threshold"])
        new_ban = rate < threshold
        if enroll["is_exam_banned"] == new_ban:
            return
        ban_reason = f"出勤率 {rate:.0%} 低于要求 {threshold:.0%}" if new_ban else None
        await conn.execute(
            "UPDATE enrollment SET is_exam_banned = $1, ban_reason = $2, attendance_rate = $3"
            " WHERE id = $4",
            new_ban, ban_reason, rate, enroll["id"],
        )
        send_exam_ban_xapi.apply_async(
            args=[student_id, section_id, "", new_ban, rate, threshold],
            countdown=0,
        )
    finally:
        await conn.close()

from __future__ import annotations

"""Exam router — E4 exam-assessment-flow endpoints.

Implements:
  POST /exam/generate          — teacher-only exam paper generation
  POST /exam/judge-run         — student run sample test cases (no grade)
  POST /exam/judge-submit      — student formal submission → Execution Runner async
  PUT  /internal/execution-callback — Execution Runner callback (internal key)
  POST /exam/{session_id}/reflection      — student post-exam reflection
  GET  /exam/{session_id}/reflection      — fetch existing reflection
  POST /exam/{session_id}/monitor/extend  — teacher: extend time
  POST /exam/{session_id}/monitor/force-submit — teacher: force-submit
  POST /exam/{session_id}/monitor/notify  — teacher: send notification to student
"""

import uuid
from datetime import datetime, timedelta, timezone
from typing import Annotated

import httpx
import structlog
from fastapi import APIRouter, Depends, Request, status
from pydantic import BaseModel, Field

from packages.contracts import ErrorCode

from ..dependencies import get_db_session, get_settings
from ..errors import ContractHTTPError
from ..models import (
    ExamAnswerModel,
    ExamReflectionModel,
    ExamSessionModel,
    NotificationLogModel,
    TaskModel,
)
from ..security import CurrentPrincipal, require_roles
from ..settings import AppSettings

log = structlog.get_logger()

exam_router = APIRouter(tags=["exam"])

# ── Judge0 status constants ───────────────────────────────────────────────────
_JUDGE_STATUS_ACCEPTED = 3          # Judge0: Accepted
_JUDGE_STATUS_PROCESSING = {1, 2}   # In Queue / Processing


# ── Request / response schemas ────────────────────────────────────────────────

class DifficultyRange(BaseModel):
    min: float = Field(default=-2.0, ge=-3.0, le=3.0)
    max: float = Field(default=2.0, ge=-3.0, le=3.0)


class GenerateExamRequest(BaseModel):
    course_id: uuid.UUID
    mode: str = Field(..., pattern="^(manual|random|intelligent)$")
    kc_ids: list[uuid.UUID] = []
    difficulty_range: DifficultyRange = DifficultyRange()
    question_types: list[str] = []
    total_questions: int = Field(..., ge=1, le=200)
    target_student_id: uuid.UUID | None = None


class GenerateExamResponse(BaseModel):
    exam_id: str
    questions: list[dict]


class JudgeRunRequest(BaseModel):
    exam_session_id: uuid.UUID
    question_id: uuid.UUID
    source_code: str
    language: str = Field(default="python", pattern="^python$")
    stdin: str | None = None


class JudgeExecuteRequest(BaseModel):
    source_code: str = Field(..., min_length=1)
    language: str = Field(default="python", pattern="^python$")
    stdin: str | None = None


class JudgeRunResponse(BaseModel):
    stdout: str | None
    stderr: str | None
    compile_output: str | None
    status: dict
    time: str | None
    memory: int | None


class JudgeSubmitRequest(BaseModel):
    exam_session_id: uuid.UUID
    question_id: uuid.UUID
    source_code: str
    language: str = Field(default="python", pattern="^python$")


class JudgeSubmitResponse(BaseModel):
    execution_submission_id: str
    question_id: str
    queued_at: str


class ExecutionCallbackRequest(BaseModel):
    token: str
    status: dict
    stdout: str | None = None
    stderr: str | None = None
    compile_output: str | None = None
    time: str | None = None
    memory: int | None = None


class ReflectionSubmitRequest(BaseModel):
    q1_hardest: str | None = None
    q2_strategy: str | None = None
    q3_resources_needed: str | None = None


class ReflectionResponse(BaseModel):
    reflection_id: str
    session_id: str
    submitted_at: str
    q1_hardest: str | None
    q2_strategy: str | None
    q3_resources_needed: str | None


class ExtendTimeRequest(BaseModel):
    extra_minutes: int = Field(..., ge=1, le=30)


class NotifyRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=500)


# ── Helpers ───────────────────────────────────────────────────────────────────

def _execution_runner_url(settings: AppSettings) -> str:
    return settings.EXECUTION_RUNNER_URL


async def _assert_session_belongs_to_student(
    session: ExamSessionModel,
    principal: CurrentPrincipal,
) -> None:
    """BOLA guard: students may only access their own sessions."""
    if principal.role == "student" and str(session.student_id) != principal.student_id:
        raise ContractHTTPError(ErrorCode.FORBIDDEN, "exam_session 不属于当前学生")


def _session_is_active(session: ExamSessionModel) -> bool:
    """Return True only if the session is still within its time window."""
    now = datetime.now(timezone.utc)
    ends_at = session.ends_at
    if ends_at.tzinfo is None:
        ends_at = ends_at.replace(tzinfo=timezone.utc)
    return session.status == "active" and now <= ends_at


# ── POST /exam/generate ───────────────────────────────────────────────────────

@exam_router.post(
    "/exam/generate",
    response_model=GenerateExamResponse,
    summary="智能组卷（teacher only）",
)
async def generate_exam(
    req: GenerateExamRequest,
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    db=Depends(get_db_session),
) -> GenerateExamResponse:
    """Generate an exam paper (question list) for a course.

    For manual/random modes this returns a fixed or randomly ordered question set.
    Intelligent mode would call a ranking service; currently falls back to random.
    The returned exam_id is a stable identifier for the question configuration,
    not a session — individual student sessions are created when they start.
    """
    from sqlalchemy import select
    from ..models import KnowledgeConceptModel

    course_uuid = req.course_id

    # kc_ids are already uuid.UUID — no conversion needed
    resolved_kcs: list[uuid.UUID] = req.kc_ids

    # Fetch KCs for the course
    stmt = select(KnowledgeConceptModel).where(
        KnowledgeConceptModel.course_id == course_uuid
    )
    if resolved_kcs:
        stmt = stmt.where(KnowledgeConceptModel.id.in_(resolved_kcs))
    result = await db.execute(stmt.limit(req.total_questions * 5))
    kcs = result.scalars().all()

    if not kcs:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, "指定课程/KC下未找到知识点，无法组卷")

    # Build question snapshots from KCs (in production this would query a question bank)
    import random

    selected_kcs = kcs[: req.total_questions]
    if req.mode in ("random", "intelligent"):
        random.shuffle(list(selected_kcs))
        selected_kcs = selected_kcs[: req.total_questions]

    questions = []
    for kc in selected_kcs:
        bloom = kc.bloom_level or "remember"
        diff_b = {"easy": -1.0, "medium": 0.0, "hard": 1.0, "expert": 2.0}.get(
            (kc.difficulty_level or "medium").lower(), 0.0
        )
        questions.append(
            {
                "question_id": str(kc.id),  # KC id as question id placeholder
                "type": (req.question_types[0] if req.question_types else "short_answer"),
                "content": f"请回答与知识点「{kc.name}」相关的问题",
                "kc_id": str(kc.id),
                "difficulty_b": diff_b,
                "bloom_level": bloom,
            }
        )

    exam_id = str(uuid.uuid4())
    log.info("exam_generated", exam_id=exam_id, question_count=len(questions))
    return GenerateExamResponse(exam_id=exam_id, questions=questions)


# ── POST /exam/judge-run ──────────────────────────────────────────────────────

@exam_router.post(
    "/exam/judge-run",
    response_model=JudgeRunResponse,
    summary="考试代码题「运行样例」（不计分）",
)
async def judge_run(
    req: JudgeRunRequest,
    principal: CurrentPrincipal,
    db=Depends(get_db_session),
    settings: AppSettings = Depends(get_settings),
) -> JudgeRunResponse:
    """Forward code to Execution Runner for sample test case execution only.

    Does NOT write to exam_answer and does NOT affect grading.
    """
    session = await db.get(ExamSessionModel, req.exam_session_id)
    if session is None:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, "exam_session 不存在")

    await _assert_session_belongs_to_student(session, principal)

    if not _session_is_active(session):
        raise ContractHTTPError(ErrorCode.FORBIDDEN, "考试已结束，无法运行代码")

    runner_url = _execution_runner_url(settings)
    payload = {
        "source_code": req.source_code,
        "language_id": 71,  # Python 3 in Judge0-compatible runner
        "stdin": req.stdin or "",
    }

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(f"{runner_url}/submissions?wait=true", json=payload)
    except httpx.ConnectError:
        raise ContractHTTPError(
            ErrorCode.SERVICE_UNAVAILABLE, "Execution Runner 服务不可用"
        )
    except httpx.TimeoutException:
        raise ContractHTTPError(
            ErrorCode.SERVICE_UNAVAILABLE, "Execution Runner 响应超时"
        )

    if resp.status_code == 503:
        raise ContractHTTPError(
            ErrorCode.SERVICE_UNAVAILABLE, "Execution Runner 服务不可用"
        )

    data = resp.json()
    return JudgeRunResponse(
        stdout=data.get("stdout"),
        stderr=data.get("stderr"),
        compile_output=data.get("compile_output"),
        status=data.get("status", {"id": 0, "description": "Unknown"}),
        time=data.get("time"),
        memory=data.get("memory"),
    )


@exam_router.post(
    "/judge/execute",
    response_model=JudgeRunResponse,
    summary="通用代码执行兼容端点（不计分）",
)
async def judge_execute(
    req: JudgeExecuteRequest,
    principal: CurrentPrincipal,
    settings: AppSettings = Depends(get_settings),
) -> JudgeRunResponse:
    """Compatibility facade for BFF /api/lms/judge/execute.

    This route intentionally performs no grading and writes no exam state.  It
    only forwards authenticated Python code-run requests to the configured
    Execution Runner and returns the runner result, matching the mobile/web
    code-runner contract without requiring an exam_session_id.
    """
    runner_url = _execution_runner_url(settings)
    payload = {
        "source_code": req.source_code,
        "language_id": 71,
        "stdin": req.stdin or "",
    }

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(f"{runner_url}/submissions?wait=true", json=payload)
    except httpx.ConnectError:
        raise ContractHTTPError(
            ErrorCode.SERVICE_UNAVAILABLE, "Execution Runner 服务不可用"
        )
    except httpx.TimeoutException:
        raise ContractHTTPError(
            ErrorCode.SERVICE_UNAVAILABLE, "Execution Runner 响应超时"
        )

    if resp.status_code == 503:
        raise ContractHTTPError(
            ErrorCode.SERVICE_UNAVAILABLE, "Execution Runner 服务不可用"
        )

    data = resp.json()
    return JudgeRunResponse(
        stdout=data.get("stdout"),
        stderr=data.get("stderr"),
        compile_output=data.get("compile_output"),
        status=data.get("status", {"id": 0, "description": "Unknown"}),
        time=data.get("time"),
        memory=data.get("memory"),
    )


def _exam_grading_not_implemented() -> None:
    raise ContractHTTPError(
        ErrorCode.SERVICE_UNAVAILABLE,
        "Exam grading dashboard facade is not implemented on this backend runtime",
        details={
            "capability": "exam_grading_dashboard",
            "status": "not_implemented",
            "safe_fallback": "hide_or_mark_unavailable",
        },
    )


@exam_router.get("/exam/{exam_id}/grading/overview")
async def grading_overview_facade(
    exam_id: str,
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
) -> dict[str, object]:
    _exam_grading_not_implemented()


@exam_router.post("/exam/{exam_id}/grading/publish")
async def grading_publish_facade(
    exam_id: str,
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
) -> dict[str, object]:
    _exam_grading_not_implemented()


@exam_router.post("/exam/{exam_id}/grading/delegate")
async def grading_delegate_facade(
    exam_id: str,
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
) -> dict[str, object]:
    _exam_grading_not_implemented()


@exam_router.delete("/exam/{exam_id}/grading/delegate/{question_id}")
async def grading_delegate_delete_facade(
    exam_id: str,
    question_id: str,
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
) -> dict[str, object]:
    _exam_grading_not_implemented()


@exam_router.post("/exam/{exam_id}/grading/question/{question_id}/grade")
async def grading_question_grade_facade(
    exam_id: str,
    question_id: str,
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
) -> dict[str, object]:
    _exam_grading_not_implemented()


@exam_router.get("/exam/{exam_id}/grading/question/{question_id}/submissions")
async def grading_question_submissions_facade(
    exam_id: str,
    question_id: str,
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
) -> dict[str, object]:
    _exam_grading_not_implemented()


# ── POST /exam/judge-submit ───────────────────────────────────────────────────

@exam_router.post(
    "/exam/judge-submit",
    status_code=status.HTTP_202_ACCEPTED,
    response_model=JudgeSubmitResponse,
    summary="考试代码题「正式提交评分」",
)
async def judge_submit(
    req: JudgeSubmitRequest,
    principal: CurrentPrincipal,
    db=Depends(get_db_session),
    settings: AppSettings = Depends(get_settings),
) -> JudgeSubmitResponse:
    """Submit code for grading.

    - Checks that this question has not already been formally submitted (409).
    - Sends to Execution Runner with callback_url pointing to /internal/execution-callback.
    - Creates an ExamAnswer record in 'pending' state.
    - Returns 202 with the execution_submission_id for polling.
    """
    from sqlalchemy import select

    session = await db.get(ExamSessionModel, req.exam_session_id)
    if session is None:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, "exam_session 不存在")

    await _assert_session_belongs_to_student(session, principal)

    if not _session_is_active(session):
        raise ContractHTTPError(ErrorCode.FORBIDDEN, "考试已结束，无法提交")

    q_uuid = req.question_id

    # Check idempotency: only one formal submission per question per session
    existing = await db.execute(
        select(ExamAnswerModel).where(
            ExamAnswerModel.session_id == session.id,
            ExamAnswerModel.question_id == q_uuid,
        )
    )
    if existing.scalar_one_or_none() is not None:
        raise ContractHTTPError(
            ErrorCode.CONFLICT, "该题已正式提交，考试期间每题仅允许一次正式提交"
        )

    # Determine callback URL
    lms_internal = settings.LMS_INTERNAL_SELF_URL
    callback_url = f"{lms_internal}/internal/execution-callback"

    runner_url = _execution_runner_url(settings)
    payload = {
        "source_code": req.source_code,
        "language_id": 71,
        "stdin": "",
        "callback_url": callback_url,
    }

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(f"{runner_url}/submissions", json=payload)
    except (httpx.ConnectError, httpx.TimeoutException):
        raise ContractHTTPError(
            ErrorCode.SERVICE_UNAVAILABLE, "Execution Runner 不可用"
        )

    if resp.status_code == 503:
        raise ContractHTTPError(
            ErrorCode.SERVICE_UNAVAILABLE, "Execution Runner 不可用"
        )

    runner_data = resp.json()
    execution_token = runner_data.get("token") or str(uuid.uuid4())

    now = datetime.now(timezone.utc)
    answer = ExamAnswerModel(
        id=uuid.uuid4(),
        session_id=session.id,
        question_id=q_uuid,
        execution_token=execution_token,
        source_code=req.source_code,
        submitted_at=now,
    )
    db.add(answer)
    await db.flush()

    log.info(
        "exam_judge_submit_queued",
        session_id=str(session.id),
        question_id=str(q_uuid),
        token=execution_token,
    )
    return JudgeSubmitResponse(
        execution_submission_id=execution_token,
        question_id=str(q_uuid),
        queued_at=now.isoformat(),
    )


# ── PUT /internal/execution-callback ─────────────────────────────────────────

@exam_router.put(
    "/internal/execution-callback",
    summary="Execution Runner 评测完成回调（内部端点）",
)
async def execution_callback(
    req: ExecutionCallbackRequest,
    request: Request,
    db=Depends(get_db_session),
    settings: AppSettings = Depends(get_settings),
) -> dict:
    """Idempotent callback from Execution Runner.

    Writes is_correct + points_earned to exam_answer, then triggers
    exam_session total score recalculation.
    """
    from sqlalchemy import select

    # Internal key auth — same pattern as analytics.py _require_internal_key
    incoming = request.headers.get("x-internal-key", "")
    if not settings.INTERNAL_API_KEY:
        raise ContractHTTPError(ErrorCode.FORBIDDEN, "Internal API key not configured on server")
    if incoming != settings.INTERNAL_API_KEY:
        raise ContractHTTPError(ErrorCode.FORBIDDEN, "Invalid internal API key")

    result = await db.execute(
        select(ExamAnswerModel).where(ExamAnswerModel.execution_token == req.token)
    )
    answer = result.scalar_one_or_none()
    if answer is None:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, f"token {req.token} 对应的评测记录不存在")

    # Idempotent: if already filled, return success without re-writing
    if answer.is_correct is not None:
        return {"status": "already_processed"}

    status_id = (req.status or {}).get("id", 0)
    is_correct = status_id == _JUDGE_STATUS_ACCEPTED
    # Simple scoring: correct = full marks (10 pts default), wrong = 0
    max_score_val = float(answer.max_score) if answer.max_score is not None else 10.0
    points = max_score_val if is_correct else 0.0

    answer.is_correct = is_correct
    answer.points_earned = points
    answer.max_score = max_score_val
    answer.test_results = [
        {
            "stdout": req.stdout,
            "stderr": req.stderr,
            "compile_output": req.compile_output,
            "status": req.status,
            "time": req.time,
            "memory": req.memory,
        }
    ]
    await db.flush()

    # Recalculate exam_session total score
    session = await db.get(ExamSessionModel, answer.session_id)
    if session is not None:
        all_answers = await db.execute(
            select(ExamAnswerModel).where(ExamAnswerModel.session_id == session.id)
        )
        answers_list = all_answers.scalars().all()
        total = sum(
            float(a.points_earned) for a in answers_list if a.points_earned is not None
        )
        answers_map = session.answers or {}
        answers_map[str(answer.question_id)] = {
            "points_earned": points,
            "max_score": max_score_val,
            "is_correct": is_correct,
            "total_so_far": total,
        }
        session.answers = answers_map
        await db.flush()

    return {"status": "ok"}


# ── POST /exam/{session_id}/reflection ────────────────────────────────────────

@exam_router.post(
    "/exam/{session_id}/reflection",
    status_code=status.HTTP_201_CREATED,
    response_model=ReflectionResponse,
    summary="提交考后反思",
)
async def submit_reflection(
    session_id: str,
    req: ReflectionSubmitRequest,
    principal: CurrentPrincipal,
    db=Depends(get_db_session),
) -> ReflectionResponse:
    """Student submits post-exam structured reflection.

    Stores three open-ended answers and writes a notification_log entry.
    """
    from sqlalchemy import select

    s_uuid = uuid.UUID(session_id)
    session = await db.get(ExamSessionModel, s_uuid)
    if session is None:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, "exam_session 不存在")

    await _assert_session_belongs_to_student(session, principal)

    # Idempotency: only one reflection per session
    existing = await db.execute(
        select(ExamReflectionModel).where(ExamReflectionModel.session_id == s_uuid)
    )
    if existing.scalar_one_or_none() is not None:
        raise ContractHTTPError(ErrorCode.CONFLICT, "反思已提交，每次考试只能提交一次反思")

    now = datetime.now(timezone.utc)
    reflection = ExamReflectionModel(
        id=uuid.uuid4(),
        session_id=s_uuid,
        q1_hardest=req.q1_hardest,
        q2_strategy=req.q2_strategy,
        q3_resources_needed=req.q3_resources_needed,
        submitted_at=now,
    )
    db.add(reflection)

    # Write notification log entry
    notification = NotificationLogModel(
        id=uuid.uuid4(),
        student_id=session.student_id,
        channel="in_app",
        kind="exam_reflection_submitted",
        payload={"session_id": session_id, "submitted_at": now.isoformat()},
        status="queued",
    )
    db.add(notification)
    await db.flush()

    log.info("exam_reflection_submitted", session_id=session_id, reflection_id=str(reflection.id))
    return ReflectionResponse(
        reflection_id=str(reflection.id),
        session_id=session_id,
        submitted_at=now.isoformat(),
        q1_hardest=reflection.q1_hardest,
        q2_strategy=reflection.q2_strategy,
        q3_resources_needed=reflection.q3_resources_needed,
    )


# ── GET /exam/{session_id}/reflection ─────────────────────────────────────────

@exam_router.get(
    "/exam/{session_id}/reflection",
    response_model=ReflectionResponse,
    summary="获取已提交的考后反思",
)
async def get_reflection(
    session_id: str,
    principal: CurrentPrincipal,
    db=Depends(get_db_session),
) -> ReflectionResponse:
    """Fetch existing reflection for a session, or 404 if not yet submitted."""
    from sqlalchemy import select

    s_uuid = uuid.UUID(session_id)
    session = await db.get(ExamSessionModel, s_uuid)
    if session is None:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, "exam_session 不存在")

    await _assert_session_belongs_to_student(session, principal)

    result = await db.execute(
        select(ExamReflectionModel).where(ExamReflectionModel.session_id == s_uuid)
    )
    reflection = result.scalar_one_or_none()
    if reflection is None:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, "该考试尚未提交反思")

    return ReflectionResponse(
        reflection_id=str(reflection.id),
        session_id=session_id,
        submitted_at=reflection.submitted_at.isoformat(),
        q1_hardest=reflection.q1_hardest,
        q2_strategy=reflection.q2_strategy,
        q3_resources_needed=reflection.q3_resources_needed,
    )


@exam_router.get(
    "/exam/sessions/lookup",
    summary="按 task_id + student_id 查找 exam_session",
)
async def lookup_exam_session(
    task_id: str,
    student_id: str,
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    db=Depends(get_db_session),
) -> dict:
    """Teacher-only: look up the session_id for a given task + student pair.

    Used by the monitor page to resolve studentId → sessionId for action calls.
    """
    from sqlalchemy import select

    t_uuid = uuid.UUID(task_id)
    s_uuid = uuid.UUID(student_id)

    result = await db.execute(
        select(ExamSessionModel)
        .where(
            ExamSessionModel.task_id == t_uuid,
            ExamSessionModel.student_id == s_uuid,
        )
        .order_by(ExamSessionModel.created_at.desc())
        .limit(1)
    )
    session = result.scalar_one_or_none()
    if session is None:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, "未找到该学生在此考试的答题记录")

    return {
        "session_id": str(session.id),
        "status": session.status,
        "ends_at": session.ends_at.isoformat(),
        "student_id": student_id,
        "task_id": task_id,
    }


# ── POST /exam/{session_id}/monitor/extend ────────────────────────────────────

@exam_router.post(
    "/exam/{session_id}/monitor/extend",
    summary="监考：延长考试时间",
)
async def monitor_extend(
    session_id: str,
    req: ExtendTimeRequest,
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    db=Depends(get_db_session),
) -> dict:
    """Teacher extends a student session's end time by extra_minutes (1–30)."""
    s_uuid = uuid.UUID(session_id)
    session = await db.get(ExamSessionModel, s_uuid)
    if session is None:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, "exam_session 不存在")

    new_ends_at = session.ends_at + timedelta(minutes=req.extra_minutes)
    session.ends_at = new_ends_at
    await db.flush()

    log.info(
        "exam_time_extended",
        session_id=session_id,
        extra_minutes=req.extra_minutes,
        new_ends_at=new_ends_at.isoformat(),
    )
    return {"ends_at": new_ends_at.isoformat()}


# ── POST /exam/{session_id}/monitor/force-submit ──────────────────────────────

@exam_router.post(
    "/exam/{session_id}/monitor/force-submit",
    summary="监考：强制收卷",
)
async def monitor_force_submit(
    session_id: str,
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    db=Depends(get_db_session),
) -> dict:
    """Teacher force-submits a student's exam session."""
    s_uuid = uuid.UUID(session_id)
    session = await db.get(ExamSessionModel, s_uuid)
    if session is None:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, "exam_session 不存在")

    session.force_submitted = True
    session.status = "submitted"
    await db.flush()

    log.info("exam_force_submitted", session_id=session_id)
    return {"success": True, "session_id": session_id, "status": "submitted"}


# ── POST /exam/{session_id}/monitor/notify ────────────────────────────────────

@exam_router.post(
    "/exam/{session_id}/monitor/notify",
    status_code=status.HTTP_201_CREATED,
    summary="监考：发送提醒消息给学生",
)
async def monitor_notify(
    session_id: str,
    req: NotifyRequest,
    principal: Annotated[CurrentPrincipal, Depends(require_roles("teacher", "admin"))],
    db=Depends(get_db_session),
) -> dict:
    """Teacher sends an in-app notification to a student during the exam."""
    s_uuid = uuid.UUID(session_id)
    session = await db.get(ExamSessionModel, s_uuid)
    if session is None:
        raise ContractHTTPError(ErrorCode.NOT_FOUND, "exam_session 不存在")

    now = datetime.now(timezone.utc)
    notification = NotificationLogModel(
        id=uuid.uuid4(),
        student_id=session.student_id,
        channel="in_app",
        kind="exam_monitor_message",
        payload={
            "session_id": session_id,
            "message": req.message,
            "sent_by": principal.student_id,
            "sent_at": now.isoformat(),
        },
        status="queued",
    )
    db.add(notification)
    await db.flush()

    log.info(
        "exam_monitor_notify_sent",
        session_id=session_id,
        recipient=str(session.student_id),
    )
    return {"success": True, "notification_id": str(notification.id)}

"""KT (knowledge tracking) proxy endpoint.

Routes:
  POST /api/v1/kt/infer  — proxies to the pyKT service

The lightrag service acts as a gateway; the actual inference is done by the
pyKT service running at KT_SERVICE_URL (default: http://pykt:8000).
"""
from __future__ import annotations

import structlog
import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import JSONResponse

from ..config import get_settings
from ..security import CurrentPrincipal, Principal, require_jwt

log = structlog.get_logger(__name__)

router = APIRouter(prefix="/api/v1/kt", tags=["knowledge-tracking"])
learning_path_router = APIRouter(prefix="/api/v1", tags=["learning-path"])

_KT_TIMEOUT_SECONDS = 30.0


@router.post(
    "/infer",
    summary="Proxy pyKT knowledge-tracking inference request",
)
async def kt_infer(
    request: Request,
    principal: Principal = Depends(require_jwt),
):
    """
    Accepts the same JSON body as pyKT's POST /kt/infer and proxies it
    transparently, returning pyKT's response verbatim.

    Error mapping:
    - pyKT unreachable (ConnectError / TimeoutException) → 503
    - pyKT returns 4xx/5xx → forwarded as-is
    """
    settings = get_settings()
    kt_url = getattr(settings, "KT_SERVICE_URL", "http://pykt:8000")
    target = f"{kt_url.rstrip('/')}/api/v1/kt/infer"

    try:
        payload = await request.json()
        requested_student_id = payload.get("student_id")
        if (
            principal.role == "student"
            and requested_student_id is not None
            and str(requested_student_id) != principal.student_id
        ):
            raise HTTPException(status_code=403, detail="无权为其他学生执行知识追踪推理")
        body = await request.body()
        headers = {
            "Content-Type": "application/json",
        }
        # Forward internal service key if configured
        if settings.INTERNAL_API_KEY:
            headers["X-Internal-Key"] = settings.INTERNAL_API_KEY

        async with httpx.AsyncClient(timeout=_KT_TIMEOUT_SECONDS) as client:
            upstream = await client.post(target, content=body, headers=headers)

        log.info(
            "kt_infer.proxied",
            target=target,
            status_code=upstream.status_code,
        )
        return JSONResponse(
            content=upstream.json(),
            status_code=upstream.status_code,
        )

    except httpx.ConnectError as exc:
        log.error("kt_infer.connect_error", target=target, error=str(exc))
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"pyKT service unreachable at {target}: {exc}",
        )
    except httpx.TimeoutException as exc:
        log.error("kt_infer.timeout", target=target, error=str(exc))
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"pyKT service timed out after {_KT_TIMEOUT_SECONDS}s",
        )
    except HTTPException:
        raise
    except Exception as exc:
        log.error("kt_infer.error", target=target, error=str(exc))
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"kt/infer proxy failed: {exc}",
        )


# ---------------------------------------------------------------------------
# Learning path models
# ---------------------------------------------------------------------------

from pydantic import BaseModel, Field  # noqa: E402


class LearningStage(BaseModel):
    stage: str  # "foundation" | "core" | "advanced"
    kcs: list[str]
    reason: str


class LearningPathResponse(BaseModel):
    student_id: str
    course_id: str
    stages: list[LearningStage]
    recommended_next: list[str]  # top 3-5 KCs to study next
    total_kcs: int


# ---------------------------------------------------------------------------
# Learning path endpoint
# ---------------------------------------------------------------------------


@learning_path_router.get(
    "/learning-path/{student_id}",
    response_model=LearningPathResponse,
    summary="Get personalized 3-stage learning path for a student",
)
async def get_learning_path(
    student_id: str,
    request: Request,
    _principal: Principal = Depends(require_jwt),
    course_id: str = Query(...),
):
    """Three-stage learning path recommendation:
    - foundation: KCs with mastery < 0.4 that are prerequisites of others
    - core: KCs with 0.4 <= mastery < 0.7 currently being learned
    - advanced: KCs with mastery >= 0.7 ready for deeper exploration

    Proxies to pyKT service for mastery data.
    """
    # Ownership check: students may only view their own learning path
    if _principal.role == "student" and _principal.student_id != student_id:
        raise HTTPException(status_code=403, detail="无权访问其他学生的学习路径")

    settings = get_settings()
    kt_url = getattr(settings, "KT_SERVICE_URL", "http://pykt:8000")

    # Fetch mastery from pyKT — pass an empty interactions list so pyKT reads
    # from its own DB / uses its CLST model.
    mastery: dict[str, float] = {}
    try:
        async with httpx.AsyncClient(timeout=_KT_TIMEOUT_SECONDS) as client:
            upstream = await client.post(
                f"{kt_url.rstrip('/')}/api/v1/kt/infer",
                json={
                    "student_id": student_id,
                    "interactions": [],
                    "interaction_count": 0,
                },
                headers={"X-Internal-Key": settings.INTERNAL_API_KEY or ""},
            )
        if upstream.status_code == 200:
            mastery = upstream.json().get("kcMastery", {})
        else:
            log.warning(
                "learning_path.kt_upstream_error",
                student_id=student_id,
                status_code=upstream.status_code,
            )
    except (httpx.ConnectError, httpx.TimeoutException) as exc:
        # Degrade gracefully: return an empty path rather than a hard 503
        log.warning(
            "learning_path.kt_unavailable",
            student_id=student_id,
            error=str(exc),
        )
    except Exception as exc:
        log.error(
            "learning_path.kt_error",
            student_id=student_id,
            error=str(exc),
        )

    # Classify KCs into three stages by mastery probability
    foundation = [kc for kc, prob in mastery.items() if prob < 0.4]
    core = [kc for kc, prob in mastery.items() if 0.4 <= prob < 0.7]
    advanced = [kc for kc, prob in mastery.items() if prob >= 0.7]

    # Recommended next: foundation KCs closest to threshold first (highest
    # mastery within <0.4), then fall through to core KCs lowest mastery first.
    sorted_foundation = sorted(
        foundation, key=lambda kc: mastery.get(kc, 0.0), reverse=True
    )
    recommended_next: list[str] = sorted_foundation[:3]
    if len(recommended_next) < 3:
        core_sorted = sorted(core, key=lambda kc: mastery.get(kc, 0.5))
        recommended_next.extend(core_sorted[: 3 - len(recommended_next)])

    stages = [
        LearningStage(
            stage="foundation",
            kcs=foundation,
            reason="掌握度低于40%，需要优先学习的基础知识点",
        ),
        LearningStage(
            stage="core",
            kcs=core,
            reason="掌握度在40%-70%之间，正在巩固中的核心知识点",
        ),
        LearningStage(
            stage="advanced",
            kcs=advanced,
            reason="掌握度超过70%，可以进行更深入探索的知识点",
        ),
    ]

    return LearningPathResponse(
        student_id=student_id,
        course_id=course_id,
        stages=stages,
        recommended_next=recommended_next,
        total_kcs=len(mastery),
    )

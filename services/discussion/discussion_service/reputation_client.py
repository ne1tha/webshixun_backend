from __future__ import annotations

import httpx
import structlog

log = structlog.get_logger()


async def award_reputation(student_id: str, event_type: str, delta: float, settings) -> None:
    if not settings.INTERNAL_API_KEY:
        return
    try:
        async with httpx.AsyncClient(timeout=3.0) as c:
            await c.post(
                f"{settings.COMMUNITY_SERVICE_URL}/api/v1/internal/reputation/add",
                json={"student_id": student_id, "event_type": event_type, "delta": delta},
                headers={"X-Internal-Key": settings.INTERNAL_API_KEY},
            )
    except Exception:
        log.warning("reputation_call_failed", student_id=student_id)

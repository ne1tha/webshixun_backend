from __future__ import annotations
import httpx
from .celery_app import build_celery

celery = build_celery()

@celery.task(bind=True, max_retries=3, default_retry_delay=30)
def notify_reputation_awarded(self, community_endpoint: str, student_id: str, delta: float, event_type: str, internal_api_key: str):
    try:
        with httpx.Client(timeout=10.0) as client:
            resp = client.post(f"{community_endpoint}/api/v1/internal/reputation/add", json={"student_id": student_id, "delta": delta, "event_type": event_type}, headers={"X-Internal-Key": internal_api_key})
            resp.raise_for_status()
    except Exception as exc:
        raise self.retry(exc=exc)

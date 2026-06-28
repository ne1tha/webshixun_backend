from __future__ import annotations
import httpx
from celery.exceptions import MaxRetriesExceededError
from .celery_app import build_celery_from_env

celery = build_celery_from_env()


@celery.task(bind=True, max_retries=3, default_retry_delay=30)
def rag_cleanup(self, resource_id: str):
    import structlog
    structlog.get_logger().info("rag_cleanup_started", resource_id=resource_id)


@celery.task(bind=True, max_retries=3, default_retry_delay=30)
def ai_quality_check(self, resource_id: str):
    import structlog
    structlog.get_logger().info("ai_quality_check_started", resource_id=resource_id)


@celery.task(bind=True, max_retries=3, default_retry_delay=30)
def upload_to_lightrag(self, content_url: str, trust_level: int, related_kcs: list, resource_id: str, lightrag_endpoint: str, internal_api_key: str):
    try:
        with httpx.Client(timeout=15.0) as client:
            resp = client.post(
                f"{lightrag_endpoint}/api/v1/kg/upload-material",
                json={"content_url": content_url, "trust_level": trust_level, "related_kcs": related_kcs, "resource_id": resource_id},
                headers={"X-Internal-Key": internal_api_key},
            )
            resp.raise_for_status()
    except Exception as exc:
        try:
            raise self.retry(exc=exc)
        except MaxRetriesExceededError:
            import structlog
            structlog.get_logger().error("upload_to_lightrag_dlq", resource_id=resource_id, exc_info=True)
            raise

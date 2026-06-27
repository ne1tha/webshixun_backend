from __future__ import annotations

import uuid
from typing import Any, Protocol

import structlog

logger = structlog.get_logger()


class NotificationAdapter(Protocol):
    def send(self, notification_id: str, student_id: str, payload: dict[str, Any]) -> None: ...


class LocalNotificationAdapter:
    """Local-dev adapter: logs to structlog instead of calling a push API."""

    def __init__(self, channel: str) -> None:
        self.channel = channel

    def send(self, notification_id: str, student_id: str, payload: dict[str, Any]) -> None:
        logger.info(
            "local_notification_logged",
            channel=self.channel,
            notification_id=notification_id,
            student_id=student_id,
            payload=payload,
        )


class CeleryNotificationAdapter:
    """Production: dispatches through Celery to the real SDK."""

    def __init__(self, channel: str) -> None:
        self.channel = channel

    def send(self, notification_id: str, student_id: str, payload: dict[str, Any]) -> None:
        from . import celery_tasks

        task_map = {
            "apns": celery_tasks.send_apns_notification,
            "fcm": celery_tasks.send_fcm_notification,
            "pushkit": celery_tasks.send_pushkit_notification,
        }
        task = task_map[self.channel]
        try:
            task.apply_async(args=[student_id, payload, notification_id])
        except Exception as e:
            logger.error(
                "celery_dispatch_failed",
                error=str(e),
                notification_id=notification_id,
                channel=self.channel,
            )


def _build_adapter(channel: str, backend: str) -> NotificationAdapter:
    if backend == "local":
        return LocalNotificationAdapter(channel)
    return CeleryNotificationAdapter(channel)


class NotificationService:
    def __init__(self, backend: str = "local") -> None:
        self.backend = backend
        self.adapters = {
            ch: _build_adapter(ch, backend) for ch in ("apns", "fcm", "pushkit")
        }

    def queue_notification(
        self,
        *,
        student_id: str,
        kind: str,
        payload: dict[str, Any],
        channel: str = "fcm",
    ) -> str:
        notification_id = str(uuid.uuid4())
        self.adapters[channel].send(notification_id, student_id, {**payload, "kind": kind})
        return notification_id

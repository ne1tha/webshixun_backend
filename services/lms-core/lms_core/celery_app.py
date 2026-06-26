from __future__ import annotations

import os
import structlog

from celery import Celery

log = structlog.get_logger()

_MEMORY_BROKER = "memory://"
_MEMORY_BACKEND = "cache+memory://"


def build_celery_from_env() -> Celery:
    broker = os.environ.get("CELERY_BROKER_URL") or _MEMORY_BROKER
    backend = os.environ.get("CELERY_RESULT_BACKEND") or _MEMORY_BACKEND
    if broker == _MEMORY_BROKER:
        log.warning("celery_broker_memory_fallback", note="CELERY_BROKER_URL not set; tasks will not persist across restarts")
    return _make_celery(broker, backend)


def build_celery(settings) -> Celery:
    broker = settings.CELERY_BROKER_URL or _MEMORY_BROKER
    backend = settings.CELERY_RESULT_BACKEND or _MEMORY_BACKEND
    if broker == _MEMORY_BROKER:
        log.warning("celery_broker_memory_fallback", note="CELERY_BROKER_URL not set; tasks will not persist across restarts")
    return _make_celery(broker, backend)


def _make_celery(broker: str, backend: str) -> Celery:
    app = Celery(
        "lms-core",
        broker=broker,
        backend=backend,
        include=["lms_core.celery_tasks"],
    )
    app.conf.update(
        task_serializer="json",
        result_serializer="json",
        accept_content=["json"],
        task_track_started=True,
    )
    return app


# Module-level app for `celery -A lms_core.celery_app worker` — reads from env, no JWT needed
app = build_celery_from_env()

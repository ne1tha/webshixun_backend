from __future__ import annotations

from typing import Any

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class AppSettings(BaseSettings):
    JWT_PRIVATE_KEY: str = ""
    JWT_PUBLIC_KEY: str = ""

    @field_validator("JWT_PRIVATE_KEY", "JWT_PUBLIC_KEY", mode="before")
    @classmethod
    def _jwt_keys_not_empty_when_set(cls, v: str) -> str:
        return v or ""
    JWT_ISSUER: str = "edu-platform-local"
    JWT_AUDIENCE: str = "edu-platform-clients"
    JWT_ACCESS_TTL_SECONDS: int = 1800
    JWT_REFRESH_TTL_SECONDS: int = 604800
    DATABASE_URL: str | None = None
    RALPH_STATEMENTS_ENDPOINT: str = "http://ralph-lrs:8100/xAPI/statements"
    RALPH_TIMEOUT_SECONDS: float = 3.0
    CELERY_BROKER_URL: str = ""
    CELERY_RESULT_BACKEND: str = ""
    REDIS_URL: str = ""
    NOTIFICATION_BACKEND: str = "local"
    INTERNAL_API_KEY: str = ""
    ENABLE_DEBUG_ENDPOINTS: bool = False
    APNS_ENDPOINT: str = ""
    FCM_ENDPOINT: str = ""
    PUSHKIT_ENDPOINT: str = ""
    EXECUTION_RUNNER_ENDPOINT: str = ""
    EXECUTION_RUNNER_URL: str = "http://execution-runner:2358"
    LMS_INTERNAL_SELF_URL: str = "http://lms-core:8000"
    AI_SERVICE_ENDPOINT: str = ""
    LLM_GRADING_MODEL: str = "claude-sonnet-4-6"

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=True,
    )

    @classmethod
    def from_override(cls, values: dict[str, Any] | None = None) -> "AppSettings":
        return cls(**(values or {}))

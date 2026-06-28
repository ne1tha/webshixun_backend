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
    DATABASE_URL: str | None = None
    CELERY_BROKER_URL: str = ""
    CELERY_RESULT_BACKEND: str = ""
    REDIS_URL: str = ""
    INTERNAL_API_KEY: str = ""
    COMMUNITY_SERVICE_URL: str = "http://community-service:8000"
    COMMUNITY_SERVICE_ENDPOINT: str = "http://community-service:8000"
    LMS_CORE_ENDPOINT: str = "http://lms-core:8000"

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=True,
    )

    @classmethod
    def from_override(cls, values: dict[str, Any] | None = None) -> "AppSettings":
        return cls(**(values or {}))

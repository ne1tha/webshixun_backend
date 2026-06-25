from typing import ClassVar, Literal

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

ServiceName = Literal[
    "lms-core",
    "community",
    "discussion",
    "lightrag",
    "pykt",
    "ai-tutor",
    "ralph-lrs",
    "execution-runner",
]

SERVICE_NAMES: tuple[str, ...] = (
    "lms-core",
    "community",
    "discussion",
    "lightrag",
    "pykt",
    "ai-tutor",
    "ralph-lrs",
    "execution-runner",
)

SERVICE_PORTS: dict[str, int] = {
    "lms-core": 8000,
    "community": 8001,
    "discussion": 8002,
    "lightrag": 8020,
    "pykt": 8021,
    "ai-tutor": 8022,
    "ralph-lrs": 8100,
    "execution-runner": 8090,
}


class ObservabilityConfig(BaseSettings):
    SERVICE_NAME: ServiceName
    OTLP_ENDPOINT: str = "http://jaeger:4317"
    LOG_LEVEL: str = "INFO"
    ENVIRONMENT: str = "development"

    model_config: ClassVar[SettingsConfigDict] = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=True,
    )

    @field_validator("LOG_LEVEL")
    @classmethod
    def normalize_log_level(cls, value: str) -> str:
        level = value.upper()
        allowed = {"DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"}
        if level not in allowed:
            raise ValueError(f"LOG_LEVEL must be one of {sorted(allowed)}")
        return level

    @field_validator("OTLP_ENDPOINT")
    @classmethod
    def require_otlp_endpoint(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("OTLP_ENDPOINT cannot be empty")
        return value

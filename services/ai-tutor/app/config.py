"""Service-wide configuration loaded from environment variables."""
from __future__ import annotations

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    # ── Application ──────────────────────────────────────────────────────────
    service_name: str = "ai-tutor"
    port: int = 8022
    log_level: str = "INFO"
    environment: str = "development"

    # ── Database ─────────────────────────────────────────────────────────────
    database_url: str = Field(
        default="postgresql+asyncpg://edu_app:EduApp%232026@localhost:15432/edu_platform",
        alias="DATABASE_URL",
    )

    # ── Redis / Kvrocks ───────────────────────────────────────────────────────
    redis_url: str = Field(default="redis://localhost:16379/0", alias="REDIS_URL")

    # ── LLM ──────────────────────────────────────────────────────────────────
    aliyun_api_key: str = Field(default="", alias="ALIYUN_API_KEY")
    llm_api_base: str = Field(
        default="https://llm-lolit8p7r41mer7b.cn-beijing.maas.aliyuncs.com/compatible-mode/v1",
        alias="LLM_API_BASE",
    )
    llm_model: str = Field(default="qwen3.7-plus", alias="LLM_MODEL")
    llm_timeout: float = Field(default=30.0, alias="LLM_TIMEOUT")
    llm_max_retries: int = Field(default=3, alias="LLM_MAX_RETRIES")

    # Fallback Ollama
    ollama_url: str = Field(default="http://localhost:11434", alias="OLLAMA_URL")
    ollama_model: str = Field(default="qwen2.5:7b", alias="OLLAMA_MODEL")

    # Prometheus-7B fallback for grading
    prometheus_vllm_url: str = Field(default="", alias="PROMETHEUS_VLLM_URL")

    # ── Embedding ─────────────────────────────────────────────────────────────
    embedding_model: str = Field(default="text-embedding-v4", alias="EMBEDDING_MODEL")

    # ── Qdrant ───────────────────────────────────────────────────────────────
    qdrant_url: str = Field(default="http://localhost:16333", alias="QDRANT_URL")
    qdrant_collection: str = Field(default="edu_platform", alias="QDRANT_COLLECTION")

    # ── Celery ───────────────────────────────────────────────────────────────
    celery_broker_url: str = Field(default="redis://localhost:16379/0", alias="CELERY_BROKER_URL")
    celery_result_backend: str = Field(
        default="redis://localhost:16379/1", alias="CELERY_RESULT_BACKEND"
    )

    # ── JWT ──────────────────────────────────────────────────────────────────
    jwt_public_key: str = Field(default="", alias="JWT_PUBLIC_KEY")
    jwt_issuer: str = Field(default="edu-platform", alias="JWT_ISSUER")
    jwt_audience: str = Field(default="edu-platform", alias="JWT_AUDIENCE")

    # ── CORS ─────────────────────────────────────────────────────────────────
    cors_origins: list[str] = Field(
        default=["http://localhost:3000", "http://localhost:8080"],
        alias="CORS_ORIGINS",
    )

    # ── OTel ─────────────────────────────────────────────────────────────────
    otel_exporter_otlp_endpoint: str = Field(
        default="http://localhost:4317", alias="OTEL_EXPORTER_OTLP_ENDPOINT"
    )

    # ── Anti-copilot ─────────────────────────────────────────────────────────
    anti_copilot_independent_phase_minutes: int = Field(default=15)
    anti_copilot_gate_threshold: float = Field(default=0.40)
    anti_copilot_ema_alpha: float = Field(default=0.30)

    # ── Socratic ─────────────────────────────────────────────────────────────
    socratic_max_turns: int = Field(default=8)
    socratic_min_response_length: int = Field(default=10)
    socratic_daily_limit: int = Field(default=2)
    socratic_session_ttl: int = Field(default=86400)  # 24 h


def get_settings() -> Settings:
    """Return a cached Settings instance."""
    return _settings


_settings = Settings()

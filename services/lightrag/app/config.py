"""pydantic-settings configuration for the lightrag service."""
from __future__ import annotations

from typing import ClassVar

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    # ── Service identity ────────────────────────────────────────────────────
    SERVICE_NAME: str = "lightrag"
    ENVIRONMENT: str = "development"
    LOG_LEVEL: str = "INFO"
    PORT: int = 8020

    # ── Database (openGauss / PostgreSQL via asyncpg) ───────────────────────
    DATABASE_URL: str = (
        "postgresql+asyncpg://edu_app:EduApp%232026@localhost:15432/edu_platform"
    )

    # ── Redis-compatible broker (Kvrocks, NOT 6379) ─────────────────────────
    # In Docker network: kvrocks:6666
    # Local Kvrocks endpoint used by service and integration tests.
    # CLAUDE.md documents localhost:16379 as the target; set via env override.
    REDIS_URL: str = "redis://localhost:16379/0"
    CELERY_BROKER_URL: str = "redis://localhost:16379/0"
    CELERY_RESULT_BACKEND: str = "redis://localhost:16379/0"

    # ── Qdrant vector store ──────────────────────────────────────────────────
    QDRANT_HOST: str = "localhost"
    QDRANT_REST_PORT: int = 16333
    QDRANT_GRPC_PORT: int = 16334
    QDRANT_PREFER_GRPC: bool = False  # REST is safer for dev
    QDRANT_VECTOR_SIZE: int = 1024  # text-embedding-v4 default output dim

    # ── TuGraph (bolt protocol via neo4j driver) ─────────────────────────────
    TUGRAPH_BOLT_URI: str = "neo4j://localhost:17687"
    TUGRAPH_USER: str = "admin"
    TUGRAPH_PASSWORD: str = "73@TuGraph"
    TUGRAPH_DATABASE: str = "default"

    # ── LLM / Embedding (Aliyun MaaS, OpenAI-compatible) ────────────────────
    ALIYUN_API_KEY: str = ""
    LLM_BASE_URL: str = (
        "https://llm-lolit8p7r41mer7b.cn-beijing.maas.aliyuncs.com/compatible-mode/v1"
    )
    LLM_MODEL: str = "qwen3.7-plus"
    EMBEDDING_MODEL: str = "text-embedding-v4"
    LLM_TIMEOUT_SECONDS: float = 30.0
    LLM_MAX_RETRIES: int = 3

    # ── Ollama fallback ──────────────────────────────────────────────────────
    OLLAMA_BASE_URL: str = "http://localhost:11434/v1"
    OLLAMA_MODEL: str = "qwen2.5:7b"
    OLLAMA_ENABLED: bool = False  # only activated when primary LLM fails

    # ── OTel ─────────────────────────────────────────────────────────────────
    OTLP_ENDPOINT: str = "http://jaeger:4317"

    # ── Internal auth ────────────────────────────────────────────────────────
    INTERNAL_API_KEY: str = ""

    # ── JWT (RS256, shared public key with lms-core) ─────────────────────────
    # Set JWT_PUBLIC_KEY to the PEM-encoded RSA public key.
    # JWT_PRIVATE_KEY is only needed if this service issues tokens (it does not).
    JWT_PUBLIC_KEY: str = ""
    JWT_ISSUER: str = "python-data-nexus"
    JWT_AUDIENCE: str = "python-data-nexus"

    # ── CORS ─────────────────────────────────────────────────────────────────
    # Comma-separated list of allowed origins. Never use "*" with credentials.
    CORS_ORIGINS: str = "http://localhost:3000,http://localhost:8080"

    # ── Downstream service URLs ──────────────────────────────────────────────
    KT_SERVICE_URL: str = "http://pykt:8000"  # pyKT inference service

    # ── KG pipeline tunables ─────────────────────────────────────────────────
    CHUNK_MAX_TOKENS: int = 512
    CHUNK_OVERLAP_TOKENS: int = 64
    MAX_ENTITIES_PER_CHUNK: int = 20
    ENTITY_EXTRACT_TEMPERATURE: float = 0.0

    # ── RAG engine ───────────────────────────────────────────────────────────
    RAG_TOP_K: int = 10
    RAG_VECTOR_WEIGHT: float = 0.7
    RAG_TRUST_WEIGHT: float = 0.3

    @field_validator("LOG_LEVEL")
    @classmethod
    def _normalize_log_level(cls, v: str) -> str:
        level = v.upper()
        allowed = {"DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"}
        if level not in allowed:
            raise ValueError(f"LOG_LEVEL must be one of {sorted(allowed)}")
        return level

    @property
    def cors_origins_list(self) -> list[str]:
        """Return CORS_ORIGINS as a list (splits on comma)."""
        return [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]

    model_config: ClassVar[SettingsConfigDict] = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=True,
    )


_settings: Settings | None = None


def get_settings() -> Settings:
    global _settings
    if _settings is None:
        _settings = Settings()
    return _settings

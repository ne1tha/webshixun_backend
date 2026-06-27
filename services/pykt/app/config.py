from __future__ import annotations

import os
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # Service
    service_name: str = "pykt-service"
    service_port: int = 8021
    log_level: str = "INFO"

    # JWT (RS256) — public key for token verification only
    # Set JWT_PUBLIC_KEY to the PEM-encoded RSA public key.
    # jwt_issuer and jwt_audience must match the values used by lms-core when issuing tokens.
    jwt_public_key: str = ""
    jwt_issuer: str = "python-data-nexus"
    jwt_audience: str = "python-data-nexus"
    internal_api_key: str = ""

    # CORS — comma-separated list of allowed origins.
    # Never use "*" together with allow_credentials=True.
    cors_origins: list[str] = ["http://localhost:3000", "http://localhost:8080"]

    # Database
    database_url: str = (
        "postgresql+asyncpg://edu_app:EduApp%232026@localhost:15432/edu_platform"
    )

    # Celery / Kvrocks
    celery_broker_url: str = "redis://localhost:16379/0"

    # LLM (Aliyun MaaS)
    aliyun_api_key: str = ""
    llm_api_base: str = (
        "https://llm-lolit8p7r41mer7b.cn-beijing.maas.aliyuncs.com/compatible-mode/v1"
    )
    llm_model: str = "qwen3.7-plus"
    llm_timeout: float = 30.0
    llm_max_retries: int = 3

    # Ollama fallback (optional — disabled when empty)
    ollama_enabled: bool = False
    ollama_base_url: str = "http://localhost:11434"
    ollama_model: str = "qwen2.5:7b"

    # KT model
    model_checkpoint_path: str = ""  # empty → random-init model
    kt_n_question: int = 1024        # vocab size for concept embeddings
    kt_n_pid: int = 4096             # vocab size for question embeddings
    kt_d_model: int = 128
    kt_n_blocks: int = 2
    kt_n_heads: int = 8
    kt_dropout: float = 0.1
    kt_seq_len: int = 200
    kt_max_concurrent: int = 8       # GPU semaphore
    kt_batch_size: int = 32

    # OTel
    otlp_endpoint: str = ""          # empty → no-op exporter


def get_settings() -> Settings:
    return Settings()

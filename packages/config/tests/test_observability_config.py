import pytest
from pydantic import ValidationError

from packages.config.observability_config import (
    SERVICE_NAMES,
    SERVICE_PORTS,
    ObservabilityConfig,
)


def test_observability_config_uses_design_defaults(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("SERVICE_NAME", "lms-core")
    monkeypatch.delenv("OTLP_ENDPOINT", raising=False)
    monkeypatch.delenv("LOG_LEVEL", raising=False)
    monkeypatch.delenv("ENVIRONMENT", raising=False)

    config = ObservabilityConfig()

    assert config.SERVICE_NAME == "lms-core"
    assert config.OTLP_ENDPOINT == "http://jaeger:4317"
    assert config.LOG_LEVEL == "INFO"
    assert config.ENVIRONMENT == "development"


def test_observability_config_rejects_invented_service_names() -> None:
    with pytest.raises(ValidationError):
        ObservabilityConfig(SERVICE_NAME="invented-service")


def test_service_name_table_matches_observability_standard() -> None:
    assert SERVICE_NAMES == (
        "lms-core",
        "community",
        "discussion",
        "lightrag",
        "pykt",
        "ai-tutor",
        "ralph-lrs",
        "execution-runner",
    )
    assert SERVICE_PORTS["execution-runner"] == 8090

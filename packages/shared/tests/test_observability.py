import json

import structlog
from opentelemetry import trace

from packages.config.observability_config import ObservabilityConfig
from packages.shared.observability import get_tracer, setup_logging, setup_tracing


def test_setup_logging_outputs_required_structured_fields(capsys) -> None:
    config = ObservabilityConfig(SERVICE_NAME="lms-core")

    setup_logging(config)
    structlog.get_logger().info("submission graded", submission_id="sub-1")

    captured = capsys.readouterr().out.strip()
    payload = json.loads(captured)

    assert payload["event"] == "submission graded"
    assert payload["service"] == "lms-core"
    assert payload["level"] == "info"
    assert payload["timestamp"]
    assert "trace_id" in payload
    assert "span_id" in payload
    assert payload["submission_id"] == "sub-1"


def test_setup_tracing_registers_provider_with_service_resource() -> None:
    config = ObservabilityConfig(
        SERVICE_NAME="community",
        OTLP_ENDPOINT="http://localhost:4317",
        ENVIRONMENT="test",
    )

    setup_tracing(config)
    provider = trace.get_tracer_provider()

    assert provider.resource.attributes["service.name"] == "community"
    assert provider.resource.attributes["deployment.environment"] == "test"
    assert get_tracer("grade_submission") is not None

from __future__ import annotations

import logging
from typing import Any

import structlog
from opentelemetry import trace
from opentelemetry.exporter.otlp.proto.grpc.trace_exporter import OTLPSpanExporter
from opentelemetry.instrumentation.httpx import HTTPXClientInstrumentor
from opentelemetry.instrumentation.redis import RedisInstrumentor
from opentelemetry.instrumentation.sqlalchemy import SQLAlchemyInstrumentor
from opentelemetry.sdk.resources import Resource
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor

from packages.config.observability_config import ObservabilityConfig

_tracing_configured = False
_sqlalchemy_instrumented = False
_redis_instrumented = False
_httpx_instrumented = False


def setup_tracing(config: ObservabilityConfig) -> None:
    global _tracing_configured
    global _sqlalchemy_instrumented, _redis_instrumented, _httpx_instrumented

    if not _tracing_configured:
        resource = Resource.create(
            {
                "service.name": config.SERVICE_NAME,
                "deployment.environment": config.ENVIRONMENT,
            }
        )
        provider = TracerProvider(resource=resource)
        provider.add_span_processor(
            BatchSpanProcessor(OTLPSpanExporter(endpoint=config.OTLP_ENDPOINT))
        )
        trace.set_tracer_provider(provider)
        _tracing_configured = True

    if not _sqlalchemy_instrumented:
        SQLAlchemyInstrumentor().instrument()
        _sqlalchemy_instrumented = True
    if not _redis_instrumented:
        RedisInstrumentor().instrument()
        _redis_instrumented = True
    if not _httpx_instrumented:
        HTTPXClientInstrumentor().instrument()
        _httpx_instrumented = True


def setup_logging(config: ObservabilityConfig) -> None:
    logging.getLogger().handlers.clear()
    logging.getLogger().setLevel(config.LOG_LEVEL)

    structlog.configure(
        processors=[
            structlog.contextvars.merge_contextvars,
            _add_service(config.SERVICE_NAME),
            _add_trace_context,
            structlog.stdlib.add_log_level,
            structlog.processors.TimeStamper(fmt="iso", utc=True, key="timestamp"),
            structlog.processors.StackInfoRenderer(),
            structlog.processors.format_exc_info,
            structlog.processors.UnicodeDecoder(),
            structlog.processors.JSONRenderer(),
        ],
        wrapper_class=structlog.make_filtering_bound_logger(
            getattr(logging, config.LOG_LEVEL)
        ),
        logger_factory=structlog.PrintLoggerFactory(),
        cache_logger_on_first_use=True,
    )


def get_tracer(name: str) -> trace.Tracer:
    return trace.get_tracer(name)


def _add_service(service_name: str):
    def processor(
        logger: Any,
        method_name: str,
        event_dict: dict[str, Any],
    ) -> dict[str, Any]:
        event_dict["service"] = service_name
        return event_dict

    return processor


def _add_trace_context(
    logger: Any,
    method_name: str,
    event_dict: dict[str, Any],
) -> dict[str, Any]:
    span_context = trace.get_current_span().get_span_context()
    if span_context.is_valid:
        event_dict["trace_id"] = format(span_context.trace_id, "032x")
        event_dict["span_id"] = format(span_context.span_id, "016x")
    else:
        event_dict["trace_id"] = None
        event_dict["span_id"] = None
    return event_dict

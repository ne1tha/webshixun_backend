"""OpenTelemetry setup, Prometheus histograms, and counters for lightrag service."""
from __future__ import annotations

import logging
from typing import Any

import structlog
from opentelemetry import metrics, trace
from opentelemetry.exporter.otlp.proto.grpc.trace_exporter import OTLPSpanExporter
from opentelemetry.instrumentation.fastapi import FastAPIInstrumentor
from opentelemetry.instrumentation.httpx import HTTPXClientInstrumentor
from opentelemetry.sdk.metrics import MeterProvider
from opentelemetry.sdk.metrics.export import PeriodicExportingMetricReader
from opentelemetry.sdk.resources import Resource
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor
from opentelemetry.exporter.otlp.proto.grpc.metric_exporter import OTLPMetricExporter

from .config import Settings


# ── Module-level instrument handles ──────────────────────────────────────────
# Populated once by setup_observability(); accessed everywhere via get_*()
_tracer: trace.Tracer | None = None
_meter: metrics.Meter | None = None
_otel_configured = False
_httpx_instrumented = False

# Histograms (latency)
_llm_call_latency: metrics.Histogram | None = None
_rag_retrieval_latency: metrics.Histogram | None = None
_kg_pipeline_latency: metrics.Histogram | None = None
_embedding_latency: metrics.Histogram | None = None

# Counters
_llm_retry_counter: metrics.Counter | None = None
_llm_fallback_counter: metrics.Counter | None = None
_kg_nodes_extracted: metrics.Counter | None = None
_kg_chunks_processed: metrics.Counter | None = None
_rag_queries: metrics.Counter | None = None


def setup_observability(settings: Settings) -> None:
    """Initialise OTel tracing + metrics and structlog. Idempotent."""
    global _tracer, _meter
    global _otel_configured, _httpx_instrumented
    global _llm_call_latency, _rag_retrieval_latency, _kg_pipeline_latency
    global _embedding_latency, _llm_retry_counter, _llm_fallback_counter
    global _kg_nodes_extracted, _kg_chunks_processed, _rag_queries

    if not _otel_configured:
        resource = Resource.create(
            {
                "service.name": settings.SERVICE_NAME,
                "deployment.environment": settings.ENVIRONMENT,
            }
        )

        # Tracing
        trace_provider = TracerProvider(resource=resource)
        trace_provider.add_span_processor(
            BatchSpanProcessor(OTLPSpanExporter(endpoint=settings.OTLP_ENDPOINT))
        )
        trace.set_tracer_provider(trace_provider)

        # Metrics
        metric_exporter = OTLPMetricExporter(endpoint=settings.OTLP_ENDPOINT)
        reader = PeriodicExportingMetricReader(metric_exporter, export_interval_millis=15_000)
        meter_provider = MeterProvider(resource=resource, metric_readers=[reader])
        metrics.set_meter_provider(meter_provider)
        _otel_configured = True

    _tracer = trace.get_tracer(settings.SERVICE_NAME)
    _meter = metrics.get_meter(settings.SERVICE_NAME)

    # Latency histograms
    _llm_call_latency = _meter.create_histogram(
        name="llm_call_latency_ms",
        description="Time spent waiting for LLM response in milliseconds",
        unit="ms",
    )
    _rag_retrieval_latency = _meter.create_histogram(
        name="rag_retrieval_latency_ms",
        description="Time spent in RAG retrieval (Qdrant + rerank) in milliseconds",
        unit="ms",
    )
    _kg_pipeline_latency = _meter.create_histogram(
        name="kg_pipeline_latency_ms",
        description="End-to-end KG pipeline latency in milliseconds",
        unit="ms",
    )
    _embedding_latency = _meter.create_histogram(
        name="embedding_latency_ms",
        description="Time to generate embeddings in milliseconds",
        unit="ms",
    )

    # Counters
    _llm_retry_counter = _meter.create_counter(
        name="llm_retry_total",
        description="Number of LLM call retries (exponential backoff)",
    )
    _llm_fallback_counter = _meter.create_counter(
        name="llm_fallback_total",
        description="Number of times Ollama fallback was used",
    )
    _kg_nodes_extracted = _meter.create_counter(
        name="kg_nodes_extracted_total",
        description="Total knowledge graph nodes extracted",
    )
    _kg_chunks_processed = _meter.create_counter(
        name="kg_chunks_processed_total",
        description="Total document chunks processed by KG pipeline",
    )
    _rag_queries = _meter.create_counter(
        name="rag_queries_total",
        description="Total RAG queries handled",
    )

    # Instrumentation
    if not _httpx_instrumented:
        HTTPXClientInstrumentor().instrument()
        _httpx_instrumented = True

    # Structlog
    logging.getLogger().handlers.clear()
    logging.getLogger().setLevel(settings.LOG_LEVEL)
    structlog.configure(
        processors=[
            structlog.contextvars.merge_contextvars,
            _add_service_field(settings.SERVICE_NAME),
            _add_trace_context,
            structlog.stdlib.add_log_level,
            structlog.processors.TimeStamper(fmt="iso", utc=True, key="timestamp"),
            structlog.processors.StackInfoRenderer(),
            structlog.processors.format_exc_info,
            structlog.processors.UnicodeDecoder(),
            structlog.processors.JSONRenderer(),
        ],
        wrapper_class=structlog.make_filtering_bound_logger(
            getattr(logging, settings.LOG_LEVEL)
        ),
        logger_factory=structlog.PrintLoggerFactory(),
        cache_logger_on_first_use=True,
    )


def instrument_fastapi(app: Any) -> None:
    FastAPIInstrumentor.instrument_app(app)


# ── Accessor helpers ──────────────────────────────────────────────────────────

def get_tracer() -> trace.Tracer:
    return _tracer or trace.get_tracer("lightrag")


def get_llm_call_latency() -> metrics.Histogram | None:
    return _llm_call_latency


def get_rag_retrieval_latency() -> metrics.Histogram | None:
    return _rag_retrieval_latency


def get_kg_pipeline_latency() -> metrics.Histogram | None:
    return _kg_pipeline_latency


def get_embedding_latency() -> metrics.Histogram | None:
    return _embedding_latency


def get_llm_retry_counter() -> metrics.Counter | None:
    return _llm_retry_counter


def get_llm_fallback_counter() -> metrics.Counter | None:
    return _llm_fallback_counter


def get_kg_nodes_extracted() -> metrics.Counter | None:
    return _kg_nodes_extracted


def get_kg_chunks_processed() -> metrics.Counter | None:
    return _kg_chunks_processed


def get_rag_queries() -> metrics.Counter | None:
    return _rag_queries


# ── Structlog processors ──────────────────────────────────────────────────────

def _add_service_field(service_name: str):
    def processor(
        logger: Any, method_name: str, event_dict: dict[str, Any]
    ) -> dict[str, Any]:
        event_dict["service"] = service_name
        return event_dict

    return processor


def _add_trace_context(
    logger: Any, method_name: str, event_dict: dict[str, Any]
) -> dict[str, Any]:
    span_context = trace.get_current_span().get_span_context()
    if span_context.is_valid:
        event_dict["trace_id"] = format(span_context.trace_id, "032x")
        event_dict["span_id"] = format(span_context.span_id, "016x")
    else:
        event_dict["trace_id"] = None
        event_dict["span_id"] = None
    return event_dict

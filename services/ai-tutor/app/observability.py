"""OpenTelemetry setup + Prometheus histograms for the AI-Tutor service."""
from __future__ import annotations

from opentelemetry import metrics, trace
from opentelemetry.exporter.otlp.proto.grpc.metric_exporter import OTLPMetricExporter
from opentelemetry.exporter.otlp.proto.grpc.trace_exporter import OTLPSpanExporter
from opentelemetry.sdk.metrics import MeterProvider
from opentelemetry.sdk.metrics.export import PeriodicExportingMetricReader
from opentelemetry.sdk.resources import Resource
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor

_initialized = False


def setup_observability(service_name: str, otlp_endpoint: str) -> None:
    """Initialise OTel tracing + metrics once at startup."""
    global _initialized
    if _initialized:
        return
    _initialized = True

    resource = Resource.create({"service.name": service_name})

    # Tracing
    tracer_provider = TracerProvider(resource=resource)
    tracer_provider.add_span_processor(
        BatchSpanProcessor(OTLPSpanExporter(endpoint=otlp_endpoint, insecure=True))
    )
    trace.set_tracer_provider(tracer_provider)

    # Metrics
    reader = PeriodicExportingMetricReader(
        OTLPMetricExporter(endpoint=otlp_endpoint, insecure=True),
        export_interval_millis=30_000,
    )
    meter_provider = MeterProvider(resource=resource, metric_readers=[reader])
    metrics.set_meter_provider(meter_provider)


def get_meter() -> metrics.Meter:
    return metrics.get_meter("ai_tutor")


def get_tracer() -> trace.Tracer:
    return trace.get_tracer("ai_tutor")


# ── Instruments (created lazily so import order does not matter) ─────────────

_meter: metrics.Meter | None = None


def _m() -> metrics.Meter:
    global _meter
    if _meter is None:
        _meter = get_meter()
    return _meter


def llm_call_latency_histogram() -> metrics.Histogram:
    return _m().create_histogram(
        name="llm_call_latency_ms",
        description="Latency of LLM API calls in milliseconds",
        unit="ms",
    )


def rag_retrieval_latency_histogram() -> metrics.Histogram:
    return _m().create_histogram(
        name="rag_retrieval_latency_ms",
        description="Latency of RAG vector retrieval in milliseconds",
        unit="ms",
    )


def grading_confidence_gauge() -> metrics.ObservableGauge:
    """Returns an observable gauge for grading confidence scores."""
    # Stored value updated by the grading engine
    return _m().create_observable_gauge(
        name="grading_confidence",
        description="Most recent AI grading confidence score [0,1]",
    )

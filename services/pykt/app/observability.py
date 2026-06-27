"""OpenTelemetry setup and Prometheus metrics for the pykt service."""
from __future__ import annotations

import logging
from typing import Optional

from opentelemetry import metrics, trace
from opentelemetry.sdk.metrics import MeterProvider
from opentelemetry.sdk.metrics.export import (
    ConsoleMetricExporter,
    PeriodicExportingMetricReader,
)
from opentelemetry.sdk.resources import Resource
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor, ConsoleSpanExporter

logger = logging.getLogger(__name__)

# Module-level singletons initialised by setup_telemetry()
_meter_provider: Optional[MeterProvider] = None
_tracer_provider: Optional[TracerProvider] = None

# Histogram for KT inference latency
kt_infer_latency_ms: Optional[metrics.Histogram] = None


def setup_telemetry(service_name: str, otlp_endpoint: str = "") -> None:
    """Initialise OTel SDK.  Falls back to Console exporters when no endpoint."""
    global _meter_provider, _tracer_provider, kt_infer_latency_ms

    resource = Resource.create({"service.name": service_name})

    # ── Tracing ──────────────────────────────────────────────────────────────
    tracer_provider = TracerProvider(resource=resource)

    if otlp_endpoint:
        try:
            from opentelemetry.exporter.otlp.proto.grpc.trace_exporter import (
                OTLPSpanExporter,
            )
            tracer_provider.add_span_processor(
                BatchSpanProcessor(OTLPSpanExporter(endpoint=otlp_endpoint))
            )
            logger.info("OTel traces → %s", otlp_endpoint)
        except Exception as exc:
            logger.warning("OTLP trace exporter failed (%s); using console", exc)
            tracer_provider.add_span_processor(
                BatchSpanProcessor(ConsoleSpanExporter())
            )
    else:
        tracer_provider.add_span_processor(BatchSpanProcessor(ConsoleSpanExporter()))

    trace.set_tracer_provider(tracer_provider)
    _tracer_provider = tracer_provider

    # ── Metrics ──────────────────────────────────────────────────────────────
    if otlp_endpoint:
        try:
            from opentelemetry.exporter.otlp.proto.grpc.metric_exporter import (
                OTLPMetricExporter,
            )
            reader = PeriodicExportingMetricReader(
                OTLPMetricExporter(endpoint=otlp_endpoint), export_interval_millis=15_000
            )
            logger.info("OTel metrics → %s", otlp_endpoint)
        except Exception as exc:
            logger.warning("OTLP metric exporter failed (%s); using console", exc)
            reader = PeriodicExportingMetricReader(
                ConsoleMetricExporter(), export_interval_millis=60_000
            )
    else:
        reader = PeriodicExportingMetricReader(
            ConsoleMetricExporter(), export_interval_millis=60_000
        )

    meter_provider = MeterProvider(resource=resource, metric_readers=[reader])
    metrics.set_meter_provider(meter_provider)
    _meter_provider = meter_provider

    # ── Instrument: kt_infer_latency_ms ──────────────────────────────────────
    meter = meter_provider.get_meter(service_name)
    kt_infer_latency_ms = meter.create_histogram(
        name="kt_infer_latency_ms",
        description="End-to-end latency of /kt/infer in milliseconds",
        unit="ms",
    )
    logger.info("OTel setup complete for service '%s'", service_name)


def get_tracer(name: str = "pykt") -> trace.Tracer:
    return trace.get_tracer(name)


def record_infer_latency(latency_ms: float, route: str) -> None:
    """Record one KT inference latency sample."""
    if kt_infer_latency_ms is not None:
        kt_infer_latency_ms.record(latency_ms, {"cold_start_route": route})

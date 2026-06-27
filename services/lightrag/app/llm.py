"""LLM abstraction layer.

Provides an OpenAI-compatible async client with:
- 30-second call timeout
- 3× exponential-backoff retries via tenacity
- Automatic fallback to Ollama when the primary endpoint fails
- OTel span + latency histogram instrumentation on every call
"""
from __future__ import annotations

import time
from typing import Any, AsyncIterator

import structlog
from openai import AsyncOpenAI, APIError, APITimeoutError, RateLimitError
from tenacity import (
    AsyncRetrying,
    retry_if_exception_type,
    stop_after_attempt,
    wait_exponential,
    before_sleep_log,
)
import logging

from .config import Settings
from .observability import (
    get_tracer,
    get_llm_call_latency,
    get_embedding_latency,
    get_llm_retry_counter,
    get_llm_fallback_counter,
)

log = structlog.get_logger(__name__)

# Exceptions eligible for retry
_RETRYABLE = (APITimeoutError, RateLimitError, APIError)


class LLMClient:
    """Thin wrapper over AsyncOpenAI with retries, timeout, and Ollama fallback."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._primary = AsyncOpenAI(
            api_key=settings.ALIYUN_API_KEY or "placeholder",
            base_url=settings.LLM_BASE_URL,
            timeout=settings.LLM_TIMEOUT_SECONDS,
            max_retries=0,  # we handle retries ourselves
        )
        self._ollama: AsyncOpenAI | None = None
        if settings.OLLAMA_ENABLED:
            self._ollama = AsyncOpenAI(
                api_key="ollama",
                base_url=settings.OLLAMA_BASE_URL,
                timeout=settings.LLM_TIMEOUT_SECONDS,
                max_retries=0,
            )

    # ── Public API ────────────────────────────────────────────────────────────

    async def complete(
        self,
        messages: list[dict[str, str]],
        *,
        model: str | None = None,
        temperature: float = 0.0,
        max_tokens: int = 2048,
        extra_kwargs: dict[str, Any] | None = None,
    ) -> str:
        """Return the assistant message text from a chat completion."""
        effective_model = model or self._settings.LLM_MODEL
        tracer = get_tracer()
        with tracer.start_as_current_span("llm.complete") as span:
            span.set_attribute("llm.model", effective_model)
            span.set_attribute("llm.messages_count", len(messages))

            t0 = time.monotonic()
            try:
                content = await self._complete_with_retry(
                    client=self._primary,
                    model=effective_model,
                    messages=messages,
                    temperature=temperature,
                    max_tokens=max_tokens,
                    extra_kwargs=extra_kwargs or {},
                )
                span.set_attribute("llm.fallback_used", False)
                return content
            except Exception as primary_exc:
                log.warning(
                    "llm_primary_failed",
                    error=str(primary_exc),
                    model=effective_model,
                )
                if self._ollama is not None:
                    counter = get_llm_fallback_counter()
                    if counter:
                        counter.add(1, {"model": effective_model})
                    span.set_attribute("llm.fallback_used", True)
                    return await self._complete_with_retry(
                        client=self._ollama,
                        model=self._settings.OLLAMA_MODEL,
                        messages=messages,
                        temperature=temperature,
                        max_tokens=max_tokens,
                        extra_kwargs=extra_kwargs or {},
                    )
                raise
            finally:
                elapsed_ms = (time.monotonic() - t0) * 1000
                hist = get_llm_call_latency()
                if hist:
                    hist.record(elapsed_ms, {"model": effective_model})

    async def stream(
        self,
        messages: list[dict[str, str]],
        *,
        model: str | None = None,
        temperature: float = 0.0,
        max_tokens: int = 2048,
    ) -> AsyncIterator[str]:
        """Yield text deltas from a streaming chat completion."""
        effective_model = model or self._settings.LLM_MODEL
        tracer = get_tracer()
        with tracer.start_as_current_span("llm.stream") as span:
            span.set_attribute("llm.model", effective_model)
            t0 = time.monotonic()
            try:
                async with self._primary.chat.completions.stream(
                    model=effective_model,
                    messages=messages,
                    temperature=temperature,
                    max_tokens=max_tokens,
                ) as response:
                    async for chunk in response:
                        delta = chunk.choices[0].delta.content or ""
                        if delta:
                            yield delta
            finally:
                elapsed_ms = (time.monotonic() - t0) * 1000
                hist = get_llm_call_latency()
                if hist:
                    hist.record(elapsed_ms, {"model": effective_model, "stream": "true"})

    async def embed(self, texts: list[str]) -> list[list[float]]:
        """Return embedding vectors for a batch of texts.

        Uses the primary client with tenacity retry (same policy as complete()).
        Embedding has no Ollama fallback — if the primary embedding endpoint is
        down we propagate the error so the caller can decide how to handle it.
        """
        model = self._settings.EMBEDDING_MODEL
        tracer = get_tracer()
        with tracer.start_as_current_span("llm.embed") as span:
            span.set_attribute("embedding.model", model)
            span.set_attribute("embedding.batch_size", len(texts))
            t0 = time.monotonic()
            try:
                attempt_number = 0
                async for attempt in AsyncRetrying(
                    retry=retry_if_exception_type(_RETRYABLE),
                    stop=stop_after_attempt(self._settings.LLM_MAX_RETRIES),
                    wait=wait_exponential(multiplier=1, min=1, max=10),
                    before_sleep=before_sleep_log(
                        logging.getLogger(__name__), logging.WARNING
                    ),
                    reraise=True,
                ):
                    with attempt:
                        if attempt_number > 0:
                            counter = get_llm_retry_counter()
                            if counter:
                                counter.add(1, {"model": model})
                        attempt_number += 1
                        response = await self._primary.embeddings.create(
                            model=model,
                            input=texts,
                        )
                        return [item.embedding for item in response.data]
                # unreachable — tenacity reraises on exhaustion
                raise RuntimeError("embed retry loop exited unexpectedly")
            finally:
                elapsed_ms = (time.monotonic() - t0) * 1000
                hist = get_embedding_latency()
                if hist:
                    hist.record(elapsed_ms, {"model": model})

    # ── Internal ──────────────────────────────────────────────────────────────

    async def _complete_with_retry(
        self,
        *,
        client: AsyncOpenAI,
        model: str,
        messages: list[dict[str, str]],
        temperature: float,
        max_tokens: int,
        extra_kwargs: dict[str, Any],
    ) -> str:
        attempt_number = 0
        async for attempt in AsyncRetrying(
            retry=retry_if_exception_type(_RETRYABLE),
            stop=stop_after_attempt(self._settings.LLM_MAX_RETRIES),
            wait=wait_exponential(multiplier=1, min=1, max=10),
            before_sleep=before_sleep_log(
                logging.getLogger(__name__), logging.WARNING
            ),
            reraise=True,
        ):
            with attempt:
                if attempt_number > 0:
                    counter = get_llm_retry_counter()
                    if counter:
                        counter.add(1, {"model": model})
                attempt_number += 1
                resp = await client.chat.completions.create(
                    model=model,
                    messages=messages,
                    temperature=temperature,
                    max_tokens=max_tokens,
                    **extra_kwargs,
                )
                return resp.choices[0].message.content or ""
        # unreachable, tenacity reraises
        raise RuntimeError("LLM retry loop exited unexpectedly")


# ── Module-level singleton ────────────────────────────────────────────────────
_client: LLMClient | None = None


def init_llm_client(settings: Settings) -> LLMClient:
    global _client
    _client = LLMClient(settings)
    return _client


def get_llm_client() -> LLMClient:
    if _client is None:
        raise RuntimeError("LLM client not initialised — call init_llm_client() first")
    return _client

"""LLM client with 30 s timeout, 3× exponential-backoff retry, and Ollama fallback."""
from __future__ import annotations

import time
import logging
from typing import Any

import httpx
from openai import AsyncOpenAI, APITimeoutError, APIConnectionError, RateLimitError
from tenacity import (
    retry,
    retry_if_exception_type,
    stop_after_attempt,
    wait_exponential,
    before_sleep_log,
)

from app.config import get_settings
from app.observability import llm_call_latency_histogram

logger = logging.getLogger(__name__)

settings = get_settings()

# ── Clients ──────────────────────────────────────────────────────────────────

_primary_client: AsyncOpenAI | None = None
_fallback_client: AsyncOpenAI | None = None


def _get_primary() -> AsyncOpenAI:
    global _primary_client
    if _primary_client is None:
        _primary_client = AsyncOpenAI(
            api_key=settings.aliyun_api_key,
            base_url=settings.llm_api_base,
            timeout=httpx.Timeout(settings.llm_timeout),
        )
    return _primary_client


def _get_fallback() -> AsyncOpenAI:
    global _fallback_client
    if _fallback_client is None:
        _fallback_client = AsyncOpenAI(
            api_key="ollama",  # Ollama does not require a real key
            base_url=f"{settings.ollama_url}/v1",
            timeout=httpx.Timeout(settings.llm_timeout * 2),
        )
    return _fallback_client


# ── Retry decorator ──────────────────────────────────────────────────────────

_RETRYABLE = (APITimeoutError, APIConnectionError, RateLimitError)


def _make_retry():
    return retry(
        retry=retry_if_exception_type(_RETRYABLE),
        stop=stop_after_attempt(settings.llm_max_retries),
        wait=wait_exponential(multiplier=1, min=1, max=10),
        before_sleep=before_sleep_log(logger, logging.WARNING),
        reraise=True,
    )


# ── Public API ───────────────────────────────────────────────────────────────

async def chat_complete(
    messages: list[dict[str, str]],
    model: str | None = None,
    temperature: float = 0.7,
    max_tokens: int = 1024,
    **kwargs: Any,
) -> str:
    """Send a chat completion request. Falls back to Ollama on repeated failure."""
    model = model or settings.llm_model
    hist = llm_call_latency_histogram()
    t0 = time.monotonic()

    try:
        response = await _chat_with_retry(
            _get_primary(), model, messages, temperature, max_tokens, **kwargs
        )
        hist.record(
            (time.monotonic() - t0) * 1000,
            {"provider": "aliyun", "model": model},
        )
        return response
    except Exception as primary_err:
        logger.warning("Primary LLM failed (%s), trying Ollama fallback", primary_err)
        try:
            response = await _chat_with_retry(
                _get_fallback(),
                settings.ollama_model,
                messages,
                temperature,
                max_tokens,
                **kwargs,
            )
            hist.record(
                (time.monotonic() - t0) * 1000,
                {"provider": "ollama", "model": settings.ollama_model},
            )
            return response
        except Exception as fallback_err:
            logger.error("Fallback LLM also failed: %s", fallback_err)
            raise


async def _chat_with_retry(
    client: AsyncOpenAI,
    model: str,
    messages: list[dict[str, str]],
    temperature: float,
    max_tokens: int,
    **kwargs: Any,
) -> str:
    """Inner retry-wrapped call."""

    @_make_retry()
    async def _call() -> str:
        resp = await client.chat.completions.create(
            model=model,
            messages=messages,  # type: ignore[arg-type]
            temperature=temperature,
            max_tokens=max_tokens,
            **kwargs,
        )
        return resp.choices[0].message.content or ""

    return await _call()


async def embed_text(text: str, input_type: str = "query") -> list[float]:
    """Generate a text embedding via the primary LLM provider."""
    hist = llm_call_latency_histogram()
    t0 = time.monotonic()
    client = _get_primary()

    @_make_retry()
    async def _call() -> list[float]:
        resp = await client.embeddings.create(
            model=settings.embedding_model,
            input=text,
            extra_body={"input_type": input_type} if input_type else {},
        )
        return resp.data[0].embedding

    result = await _call()
    hist.record(
        (time.monotonic() - t0) * 1000,
        {"provider": "aliyun", "model": settings.embedding_model},
    )
    return result

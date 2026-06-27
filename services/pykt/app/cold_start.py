"""Cold start routing layer for KT inference.

Three tiers based on interaction_count:
  0      → CLST  (zero-shot LLM via qwen3.7-plus)
  1–9    → MAML  (Bayesian estimate; stand-in for actual MAML model)
  ≥ 10   → main KT engine (SimpleKT)  — called externally; this module only
            handles the < 10 cases.

Public API:
  clst_infer_mastery(interactions, concept_names, llm_client) → dict[str, float]
  maml_infer_mastery(interactions, concept_names) → dict[str, float]
  route(interactions, concept_names, llm_client, settings) → (dict[str, float], str)
    Returns (mastery_dict, route_label) where route_label ∈ {"clst","maml","kt"}
"""
from __future__ import annotations

import json
import logging
import re
from typing import Any

from openai import AsyncOpenAI
from tenacity import (
    retry,
    retry_if_exception_type,
    stop_after_attempt,
    wait_exponential,
)

logger = logging.getLogger(__name__)

# ─────────────────────────────────────────────────────────────────────────────
# CLST: zero-shot LLM-based knowledge tracing
# ─────────────────────────────────────────────────────────────────────────────

_CLST_SYSTEM_PROMPT = """\
你是一位专注于知识追踪的教育数据科学专家，服务于Python编程与数据分析基础课程。
给定一组知识点名称（中文），根据学生的练习历史估计其当前对每个知识点的掌握概率（[0.0, 1.0]的浮点数）。
掌握度1.0代表完全掌握，0.0代表完全未掌握。

仅返回一个JSON对象，键为知识点名称（使用提供的原始中文名称），值为概率。
不要包含任何说明或Markdown格式。
示例：{"循环语句": 0.85, "递归": 0.40}
"""


def format_interactions_for_clst(interactions: list[dict[str, Any]]) -> str:
    """Format interaction dicts into a Chinese-readable exercise history string for CLST prompts."""
    if not interactions:
        return "该学生尚未完成任何练习。"
    lines = []
    for i, item in enumerate(interactions[-20:], 1):
        cid = item.get("concept_id", "未知")
        correct = item.get("correct", 0)
        result = "正确" if int(correct) else "错误"
        lines.append(f"  {i}. 知识点='{cid}'，作答={result}")
    return "近期练习记录：\n" + "\n".join(lines)


def _build_clst_user_prompt(
    interactions: list[dict[str, Any]],
    concept_names: list[str],
    prior_knowledge_level: str | None = None,
) -> str:
    """Build the user-facing prompt for CLST."""
    concepts_str = "、".join(f'"{c}"' for c in concept_names)
    history_str = format_interactions_for_clst(interactions)
    prior_str = f"\n学生先验知识水平：{prior_knowledge_level}" if prior_knowledge_level else ""

    return (
        f"待评估知识点：[{concepts_str}]{prior_str}\n\n"
        f"{history_str}\n\n"
        "请估计该学生对每个知识点的掌握概率，以JSON对象返回，键为知识点名称，值为概率。"
    )


def _extract_json_from_response(text: str) -> dict[str, float]:
    """Extract a JSON dict from an LLM response, tolerating prose wrappers."""
    # Try direct parse first
    text = text.strip()
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        pass

    # Look for first {...} block
    match = re.search(r"\{[^{}]+\}", text, re.DOTALL)
    if match:
        try:
            return json.loads(match.group())
        except json.JSONDecodeError:
            pass

    raise ValueError(f"Cannot extract JSON dict from LLM response: {text!r}")


@retry(
    retry=retry_if_exception_type(Exception),
    stop=stop_after_attempt(3),
    wait=wait_exponential(multiplier=1, min=1, max=8),
    reraise=True,
)
async def _call_llm_with_retry(
    llm_client: AsyncOpenAI,
    model: str,
    user_prompt: str,
) -> str:
    """Single LLM call with tenacity retry (3×, exponential backoff)."""
    response = await llm_client.chat.completions.create(
        model=model,
        messages=[
            {"role": "system", "content": _CLST_SYSTEM_PROMPT},
            {"role": "user", "content": user_prompt},
        ],
        temperature=0.1,
        max_tokens=512,
        timeout=30,
        response_format={"type": "json_object"},
    )
    return response.choices[0].message.content or ""


async def _call_llm(
    llm_client: AsyncOpenAI,
    model: str,
    user_prompt: str,
    ollama_client: AsyncOpenAI | None = None,
    ollama_model: str = "qwen2.5:7b",
) -> str:
    """Call the LLM with 3× retry + Ollama fallback on persistent failure."""
    try:
        return await _call_llm_with_retry(llm_client, model, user_prompt)
    except Exception as primary_exc:
        if ollama_client is not None:
            logger.warning(
                "CLST primary LLM failed (%s); trying Ollama fallback model=%s",
                primary_exc,
                ollama_model,
            )
            try:
                return await _call_llm_with_retry(ollama_client, ollama_model, user_prompt)
            except Exception as fallback_exc:
                logger.error("CLST Ollama fallback also failed: %s", fallback_exc)
                raise fallback_exc
        raise


async def clst_infer_mastery(
    interactions: list[dict[str, Any]],
    concept_names: list[str],
    llm_client: AsyncOpenAI,
    llm_model: str = "qwen3.7-plus",
    ollama_client: AsyncOpenAI | None = None,
    ollama_model: str = "qwen2.5:7b",
    kc_names: list[str] | None = None,
    prior_knowledge_level: str | None = None,
) -> dict[str, float]:
    """Zero-shot LLM-based mastery estimation (CLST tier).

    Returns dict[concept_name → float in [0,1]].
    Falls back to Ollama on primary failure; falls back to 0.5 per concept
    when both LLMs fail.
    """
    effective_names = kc_names if kc_names else concept_names
    if not effective_names:
        return {}

    user_prompt = _build_clst_user_prompt(interactions, effective_names, prior_knowledge_level)

    try:
        raw_text = await _call_llm(
            llm_client, llm_model, user_prompt,
            ollama_client=ollama_client, ollama_model=ollama_model,
        )
        parsed = _extract_json_from_response(raw_text)
    except Exception as exc:
        logger.warning("CLST LLM call failed (%s); falling back to 0.5 for all concepts", exc)
        return {c: 0.5 for c in effective_names}

    # Normalise: clamp to [0,1], default missing concepts to 0.5
    result: dict[str, float] = {}
    for concept in effective_names:
        raw_val = parsed.get(concept)
        if raw_val is None:
            # Try case-insensitive lookup
            lower_map = {k.lower(): v for k, v in parsed.items()}
            raw_val = lower_map.get(concept.lower(), 0.5)
        try:
            result[concept] = float(min(max(float(raw_val), 0.0), 1.0))
        except (TypeError, ValueError):
            result[concept] = 0.5

    return result


# ─────────────────────────────────────────────────────────────────────────────
# MAML: Bayesian few-shot stand-in (1–9 interactions)
# ─────────────────────────────────────────────────────────────────────────────

def maml_infer_mastery(
    interactions: list[dict[str, Any]],
    concept_names: list[str],
) -> dict[str, float]:
    """Bayesian-update mastery estimate for few-shot tier (1–9 interactions).

    For each concept c:
        n_correct = correct answers on c
        n_total   = total answers on c
        P(mastery) = (n_correct + 0.5) / (n_total + 1)   [Laplace smoothing]

    Concepts with no observed interactions default to the prior 0.5.
    """
    # Accumulate per-concept statistics
    counts: dict[str, list[int]] = {c: [0, 0] for c in concept_names}  # [correct, total]

    for item in interactions:
        cid = str(item.get("concept_id", ""))
        if cid in counts:
            counts[cid][1] += 1
            if item.get("correct", False):
                counts[cid][0] += 1

    result: dict[str, float] = {}
    for concept in concept_names:
        n_correct, n_total = counts[concept]
        result[concept] = (n_correct + 0.5) / (n_total + 1)

    return result


# ─────────────────────────────────────────────────────────────────────────────
# Router
# ─────────────────────────────────────────────────────────────────────────────

CLST_THRESHOLD = 1    # exclusive: 0 interactions → CLST
MAML_THRESHOLD = 10   # exclusive: 1–9 interactions → MAML; ≥10 → main KT


async def route(
    interactions: list[dict[str, Any]],
    concept_names: list[str],
    llm_client: AsyncOpenAI,
    llm_model: str = "qwen3.7-plus",
    ollama_client: AsyncOpenAI | None = None,
    ollama_model: str = "qwen2.5:7b",
    interaction_count: int | None = None,
    kc_names: list[str] | None = None,
) -> tuple[dict[str, float], str]:
    """Route to the appropriate cold-start tier.

    Returns (mastery_dict, route_label).
    route_label ∈ {"clst", "maml", "kt"}.  "kt" signals the caller to use the
    main KT engine instead (this function does NOT call kt_engine.infer).

    interaction_count: caller-verified interaction count from lms-core or the
    learner_state table. When provided, it drives routing instead of
    len(interactions). This lets the caller pass the DB-verified count even
    when the request payload only contains a subset of interactions.
    """
    n = interaction_count if interaction_count is not None else len(interactions)

    if n < CLST_THRESHOLD:
        logger.debug("Cold start route=clst (n=%d)", n)
        mastery = await clst_infer_mastery(
            interactions, concept_names, llm_client, llm_model,
            ollama_client=ollama_client, ollama_model=ollama_model,
            kc_names=kc_names,
        )
        return mastery, "clst"

    if n < MAML_THRESHOLD:
        logger.debug("Cold start route=maml (n=%d)", n)
        mastery = maml_infer_mastery(interactions, concept_names)
        return mastery, "maml"

    # Delegate to main KT engine
    logger.debug("Cold start route=kt (n=%d)", n)
    return {}, "kt"

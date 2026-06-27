"""Misconception Module — 12-label enum + 3-phase pipeline (Generate→Retrieve→Rerank).

Labels from design/novel-modules/socratic-debug-flow.md §7.2 taxonomy.
"""
from __future__ import annotations

import json
import logging
import math
from enum import Enum
from typing import Any

import redis.asyncio as aioredis

from app.config import get_settings
from app.llm import chat_complete, embed_text

logger = logging.getLogger(__name__)
settings = get_settings()
_redis_pool: aioredis.Redis | None = None

# ── 12-label enum ─────────────────────────────────────────────────────────────


class MisconceptionLabel(str, Enum):
    # Domain A: Selection (conditionals) — 6 labels
    COND_BOOL_EXPR_CONFUSION = "COND_BOOL_EXPR_CONFUSION"
    COND_BRANCH_EXCLUSIVITY = "COND_BRANCH_EXCLUSIVITY"
    COND_NEGATION_SCOPE = "COND_NEGATION_SCOPE"
    COND_NESTED_FLOW = "COND_NESTED_FLOW"
    COND_COMPARISON_CHAIN = "COND_COMPARISON_CHAIN"
    COND_TRUTHINESS = "COND_TRUTHINESS"

    # Domain B: Iteration (loops) — 6 labels
    LOOP_RANGE_BOUNDARY = "LOOP_RANGE_BOUNDARY"
    LOOP_VARIABLE_SCOPE = "LOOP_VARIABLE_SCOPE"
    LOOP_TERMINATION_CONDITION = "LOOP_TERMINATION_CONDITION"
    LOOP_BREAK_CONTINUE_FLOW = "LOOP_BREAK_CONTINUE_FLOW"
    LOOP_ACCUMULATOR_PATTERN = "LOOP_ACCUMULATOR_PATTERN"
    LOOP_ITERATION_COUNT = "LOOP_ITERATION_COUNT"


# ── Label metadata (used for embedding + display) ────────────────────────────

LABEL_META: dict[str, dict[str, str]] = {
    "COND_BOOL_EXPR_CONFUSION": {
        "chinese_name": "布尔表达式混淆",
        "domain": "selection",
        "description": "混淆 == 与 =，或误将赋值表达式当条件判断；不理解 and/or 的短路求值顺序",
    },
    "COND_BRANCH_EXCLUSIVITY": {
        "chinese_name": "分支互斥性误解",
        "domain": "selection",
        "description": "认为 if/elif/else 各分支可能同时执行，或不理解 elif 与多个 if 的本质差异（逐一判断 vs 互斥链）",
    },
    "COND_NEGATION_SCOPE": {
        "chinese_name": "否定条件作用域错误",
        "domain": "selection",
        "description": "误解 not 的绑定优先级，如将 not a and b 读作 not (a and b)；或对 != 和 not == 的等价关系存在疑问",
    },
    "COND_NESTED_FLOW": {
        "chinese_name": "嵌套条件控制流混乱",
        "domain": "selection",
        "description": "无法正确追踪多层嵌套 if 中的执行路径；混淆内层 else 归属于哪个 if",
    },
    "COND_COMPARISON_CHAIN": {
        "chinese_name": "链式比较误解",
        "domain": "selection",
        "description": "将 1 < x < 10 误解为两次独立比较的逻辑与，或不理解 Python 链式比较的语义",
    },
    "COND_TRUTHINESS": {
        "chinese_name": "真值性（Truthiness）误解",
        "domain": "selection",
        "description": "不理解 Python 中空列表 []、0、None、\"\" 在布尔上下文中均为 False；将非零整数误判为 False",
    },
    "LOOP_RANGE_BOUNDARY": {
        "chinese_name": "range 边界误解",
        "domain": "iteration",
        "description": "误解 range(start, stop) 的半开区间语义，认为 stop 值包含在内；或 range(n) 从 1 开始而非 0",
    },
    "LOOP_VARIABLE_SCOPE": {
        "chinese_name": "循环变量作用域混淆",
        "domain": "iteration",
        "description": "认为循环变量在循环结束后不可访问，或误以为每次迭代的循环变量互相独立（对嵌套循环外层变量的影响存在误解）",
    },
    "LOOP_TERMINATION_CONDITION": {
        "chinese_name": "循环终止条件理解错误",
        "domain": "iteration",
        "description": "while 循环的布尔条件何时停止评估存在误解；混淆执行到 False 时停止与执行到 True 时停止",
    },
    "LOOP_BREAK_CONTINUE_FLOW": {
        "chinese_name": "break/continue 控制流误解",
        "domain": "iteration",
        "description": "误解 break 只退出最内层循环（非所有循环）；将 continue 误解为重新从循环头执行而非跳到下次迭代",
    },
    "LOOP_ACCUMULATOR_PATTERN": {
        "chinese_name": "累加器模式理解缺失",
        "domain": "iteration",
        "description": "不理解循环体内变量的状态在迭代间持续累积；每次迭代后认为变量被重置",
    },
    "LOOP_ITERATION_COUNT": {
        "chinese_name": "循环执行次数误算",
        "domain": "iteration",
        "description": "无法正确预测循环的实际执行次数；对 off-by-one 错误缺乏直觉，常见于 range/while 边界",
    },
}

# ── Embedding cache helpers ───────────────────────────────────────────────────

EMBEDDINGS_REDIS_KEY = "socratic:misconception:embeddings"


async def _get_redis() -> aioredis.Redis:
    global _redis_pool
    if _redis_pool is None:
        _redis_pool = aioredis.from_url(settings.redis_url, decode_responses=True)
    return _redis_pool


async def _load_label_embeddings() -> dict[str, list[float]]:
    """Load pre-computed label embeddings from Redis cache."""
    r = await _get_redis()
    raw = await r.get(EMBEDDINGS_REDIS_KEY)
    if raw:
        return json.loads(raw)
    return {}


async def _save_label_embeddings(embeddings: dict[str, list[float]]) -> None:
    r = await _get_redis()
    await r.set(EMBEDDINGS_REDIS_KEY, json.dumps(embeddings))  # TTL永久


async def get_or_build_label_embeddings() -> dict[str, list[float]]:
    """Return label embeddings, building them on first call."""
    cached = await _load_label_embeddings()
    if cached and len(cached) == len(LABEL_META):
        return cached

    logger.info("Building misconception label embeddings (first run)…")
    embeddings: dict[str, list[float]] = {}
    for label, meta in LABEL_META.items():
        text = f"{meta['chinese_name']}: {meta['description']}"
        emb = await embed_text(text, input_type="document")
        embeddings[label] = emb

    await _save_label_embeddings(embeddings)
    logger.info("Misconception label embeddings cached (%d labels)", len(embeddings))
    return embeddings


# ── Cosine similarity ─────────────────────────────────────────────────────────


def _cosine_sim(a: list[float], b: list[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b))
    mag_a = math.sqrt(sum(x * x for x in a))
    mag_b = math.sqrt(sum(x * x for x in b))
    if mag_a == 0 or mag_b == 0:
        return 0.0
    return dot / (mag_a * mag_b)


# ── Phase 1: Generate ─────────────────────────────────────────────────────────

GENERATE_SYSTEM = """\
You are an expert Python programming tutor. Given a student-tutor dialogue and a code \
snippet with an error, generate a concise natural language description of the most likely \
misconception the student holds.

Focus only on Python control flow constructs (conditionals: if/elif/else; \
loops: for/while, break/continue, range).
Output a single sentence describing the misconception. Do not name it from a list; \
describe it in your own words.
Example output: "The student believes that range(1, 10) includes the number 10." """


async def _phase_generate(
    turns: list[dict[str, str]],
    code_snippet: str,
    error_message: str,
) -> str:
    """Generate a natural-language misconception hypothesis."""
    dialogue = "\n".join(
        f"Tutor: {t.get('question', '')} / Student: {t.get('response', '')}"
        for t in turns
    )
    user = (
        f"Code: {code_snippet}\n"
        f"Error: {error_message}\n"
        f"Dialogue:\n{dialogue}\n\n"
        "What misconception does the student likely hold?"
    )
    return await chat_complete(
        messages=[
            {"role": "system", "content": GENERATE_SYSTEM},
            {"role": "user", "content": user},
        ],
        temperature=0.3,
        max_tokens=128,
    )


# ── Phase 2: Retrieve ─────────────────────────────────────────────────────────


async def _phase_retrieve(hypothesis: str, k: int = 3) -> list[tuple[str, float]]:
    """Retrieve top-k misconception labels by cosine similarity."""
    q_emb = await embed_text(hypothesis, input_type="query")
    label_embs = await get_or_build_label_embeddings()
    sims = [
        (label, _cosine_sim(q_emb, emb))
        for label, emb in label_embs.items()
    ]
    sims.sort(key=lambda x: -x[1])
    return sims[:k]


# ── Phase 3: Rerank ───────────────────────────────────────────────────────────

RERANK_SYSTEM = """\
You are an expert Python programming education researcher. Given a student-tutor dialogue \
and three candidate misconception labels, rank them by likelihood and assign a confidence \
score (0.0-1.0) to each.

Output ONLY a JSON array sorted by confidence descending:
[{"label": "<enum_value>", "confidence": <float>, "evidence": "<one sentence from dialogue>"}, ...]"""


async def _phase_rerank(
    dialogue_summary: str,
    code_snippet: str,
    candidates: list[tuple[str, float]],
) -> list[dict[str, Any]]:
    """Rerank candidates via LLM. Falls back to retrieval scores on parse failure."""
    candidate_text = "\n".join(
        f"{i+1}. {label}: {LABEL_META[label]['chinese_name']} — {LABEL_META[label]['description']}"
        for i, (label, _) in enumerate(candidates)
    )
    user = (
        f"Dialogue: {dialogue_summary}\n"
        f"Code: {code_snippet}\n\n"
        f"Candidate misconceptions:\n{candidate_text}\n\n"
        "Rank these by how well they explain the student's errors in the dialogue."
    )
    try:
        raw = await chat_complete(
            messages=[
                {"role": "system", "content": RERANK_SYSTEM},
                {"role": "user", "content": user},
            ],
            temperature=0.0,
            max_tokens=256,
        )
        ranked: list[dict[str, Any]] = json.loads(raw)
        # Validate and enrich
        result = []
        for item in ranked:
            label = item.get("label", "")
            if label not in LABEL_META:
                continue
            meta = LABEL_META[label]
            result.append(
                {
                    "label": label,
                    "chinese_name": meta["chinese_name"],
                    "domain": meta["domain"],
                    "confidence": float(item.get("confidence", 0.5)),
                    "evidence": item.get("evidence", ""),
                }
            )
        return sorted(result, key=lambda x: -x["confidence"])
    except Exception as exc:
        logger.warning("Rerank LLM failed (%s), using retrieval scores as fallback", exc)
        # Per-KC 0.5 fallback
        return [
            {
                "label": label,
                "chinese_name": LABEL_META[label]["chinese_name"],
                "domain": LABEL_META[label]["domain"],
                "confidence": 0.5,
                "evidence": "",
            }
            for label, _ in candidates
        ]


# ── Full pipeline ─────────────────────────────────────────────────────────────


async def diagnose_misconceptions(
    turns: list[dict[str, str]],
    code_snippet: str,
    error_message: str,
    kc_id: str,
    session_id: str,
    submission_id: str,
) -> list[dict[str, Any]]:
    """Run the full 3-phase misconception detection pipeline.

    Returns ranked list of misconception dicts (max 3, confidence-sorted).
    """
    try:
        # Phase 1: Generate
        hypothesis = await _phase_generate(turns, code_snippet, error_message)

        # Phase 2: Retrieve
        candidates = await _phase_retrieve(hypothesis, k=3)

        # Phase 3: Rerank
        dialogue_summary = " / ".join(
            f"T:{t.get('question', '')} S:{t.get('response', '')}"
            for t in turns[-3:]
        )
        ranked = await _phase_rerank(dialogue_summary, code_snippet, candidates)

        # Enrich with session/submission metadata
        now = __import__("datetime").datetime.now(
            __import__("datetime").timezone.utc
        ).isoformat()
        for item in ranked:
            item["session_id"] = session_id
            item["submission_id"] = submission_id
            item["kc_id"] = kc_id
            item["detected_at"] = now
            item["resolved"] = False
            item["resolved_at"] = None

        # Max 3 results, confidence-sorted
        return ranked[:3]

    except Exception as exc:
        logger.error("Misconception pipeline failed: %s", exc)
        return []


def merge_misconceptions_jsonb(
    existing: list[dict[str, Any]],
    new_items: list[dict[str, Any]],
    max_items: int = 20,
) -> list[dict[str, Any]]:
    """Merge new misconceptions into the JSONB list (UPSERT + FIFO 20 limit).

    Rules:
    - Same label: overwrite if new confidence > old confidence
    - Same label: keep old if new confidence <= old and old is unresolved
    - New labels: append
    - FIFO trim to max_items (remove oldest by detected_at)
    """
    merged = {item["label"]: item for item in existing}

    for new in new_items:
        label = new["label"]
        if label in merged:
            old = merged[label]
            if new.get("confidence", 0.0) > old.get("confidence", 0.0):
                merged[label] = new
            # else keep old
        else:
            merged[label] = new

    # Sort by detected_at and trim
    sorted_items = sorted(merged.values(), key=lambda x: x.get("detected_at", ""))
    return sorted_items[-max_items:]

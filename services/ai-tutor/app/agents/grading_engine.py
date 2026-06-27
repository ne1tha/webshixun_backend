"""Grading Engine — 5-dim rubric LLM grader with Prometheus-7B fallback.

Dimensions: code_correctness, analysis_approach, visualization, conclusions, report_structure
confidence < 0.7 → needs_human_review = True
"""
from __future__ import annotations

import json
import logging
from dataclasses import dataclass, field
from typing import Any

import httpx

from app.config import get_settings
from app.llm import chat_complete
from app.observability import grading_confidence_gauge

logger = logging.getLogger(__name__)
settings = get_settings()

# ── Rubric dimensions ─────────────────────────────────────────────────────────

RUBRIC_DIMENSIONS = [
    "code_correctness",
    "analysis_approach",
    "visualization",
    "conclusions",
    "report_structure",
]

DIMENSION_DESCRIPTIONS = {
    "code_correctness": (
        "Whether the code runs without errors, produces correct output, "
        "handles edge cases, and follows Python best practices."
    ),
    "analysis_approach": (
        "Quality of the analytical methodology, appropriate use of data structures, "
        "algorithms, and statistical/data analysis techniques."
    ),
    "visualization": (
        "Appropriate choice of chart types, correct axis labels, readable formatting, "
        "and whether visualizations effectively communicate insights."
    ),
    "conclusions": (
        "Whether conclusions are logically derived from the analysis, "
        "supported by evidence, and accurately interpret the results."
    ),
    "report_structure": (
        "Clarity of structure, completeness of sections, "
        "quality of written explanation, and adherence to submission requirements."
    ),
}

HUMAN_REVIEW_THRESHOLD = 0.70

# ── Main grader prompt ────────────────────────────────────────────────────────

GRADER_SYSTEM = """\
You are an expert Python data analysis assignment grader. Evaluate the student \
submission on exactly 5 dimensions and assign a score (0.0-1.0) for each, \
along with an overall confidence (0.0-1.0) reflecting how certain you are of \
the scores given the available evidence.

Output ONLY a valid JSON object with this exact structure:
{
  "code_correctness": <float 0-1>,
  "analysis_approach": <float 0-1>,
  "visualization": <float 0-1>,
  "conclusions": <float 0-1>,
  "report_structure": <float 0-1>,
  "confidence": <float 0-1>,
  "feedback": "<2-4 sentences of specific, constructive feedback in the same language as the submission>"
}

Scoring guidance:
- code_correctness: correctness, error handling, Python best practices
- analysis_approach: methodology, data structures, statistical techniques
- visualization: chart choice, labels, readability, insight communication
- conclusions: evidence-based reasoning, accuracy of interpretation
- report_structure: organization, completeness, written clarity
- confidence: your certainty given available evidence (lower if submission is ambiguous/incomplete)
Do not output any other text."""


@dataclass
class GradingResult:
    code_correctness: float
    analysis_approach: float
    visualization: float
    conclusions: float
    report_structure: float
    confidence: float
    feedback: str
    needs_human_review: bool
    overall_score: float
    grader_model: str
    raw_scores: dict[str, float] = field(default_factory=dict)


async def grade_submission(
    submission_text: str,
    task_description: str | None = None,
    expected_output: str | None = None,
    kc_names: list[str] | None = None,
) -> GradingResult:
    """Grade a submission using the 5-dimension rubric.

    Falls back to Prometheus-7B if primary LLM fails.
    """
    try:
        result = await _grade_with_primary(
            submission_text, task_description, expected_output, kc_names
        )
        return result
    except Exception as primary_err:
        logger.warning("Primary grading LLM failed (%s), trying Prometheus fallback", primary_err)
        if settings.prometheus_vllm_url:
            try:
                return await _grade_with_prometheus(
                    submission_text, task_description, expected_output, kc_names
                )
            except Exception as fb_err:
                logger.error("Prometheus fallback also failed: %s", fb_err)

        # Final fallback: neutral scores with low confidence
        return GradingResult(
            code_correctness=0.5,
            analysis_approach=0.5,
            visualization=0.5,
            conclusions=0.5,
            report_structure=0.5,
            confidence=0.0,
            feedback="Automated grading unavailable. Manual review required.",
            needs_human_review=True,
            overall_score=0.5,
            grader_model="fallback",
            raw_scores={d: 0.5 for d in RUBRIC_DIMENSIONS},
        )


async def _grade_with_primary(
    submission_text: str,
    task_description: str | None,
    expected_output: str | None,
    kc_names: list[str] | None,
) -> GradingResult:
    user_content = _build_grader_user_prompt(
        submission_text, task_description, expected_output, kc_names
    )
    raw = await chat_complete(
        messages=[
            {"role": "system", "content": GRADER_SYSTEM},
            {"role": "user", "content": user_content},
        ],
        temperature=0.0,
        max_tokens=512,
    )
    return _parse_grading_response(raw, grader_model=settings.llm_model)


async def _grade_with_prometheus(
    submission_text: str,
    task_description: str | None,
    expected_output: str | None,
    kc_names: list[str] | None,
) -> GradingResult:
    """Grade using Prometheus-7B via its vLLM endpoint."""
    user_content = _build_grader_user_prompt(
        submission_text, task_description, expected_output, kc_names
    )

    async with httpx.AsyncClient(timeout=60.0) as client:
        resp = await client.post(
            f"{settings.prometheus_vllm_url}/v1/chat/completions",
            json={
                "model": "prometheus-eval/prometheus-7b-v2.0",
                "messages": [
                    {"role": "system", "content": GRADER_SYSTEM},
                    {"role": "user", "content": user_content},
                ],
                "temperature": 0.0,
                "max_tokens": 512,
            },
        )
        resp.raise_for_status()
        data = resp.json()
        raw = data["choices"][0]["message"]["content"]

    return _parse_grading_response(raw, grader_model="prometheus-7b-v2.0")


def _build_grader_user_prompt(
    submission_text: str,
    task_description: str | None,
    expected_output: str | None,
    kc_names: list[str] | None,
) -> str:
    parts = []
    if task_description:
        parts.append(f"### Task Description\n{task_description}")
    if kc_names:
        parts.append(f"### Knowledge Concepts Assessed\n{', '.join(kc_names)}")
    if expected_output:
        parts.append(f"### Expected Output\n{expected_output}")
    parts.append(f"### Student Submission\n{submission_text[:6000]}")
    parts.append(
        "\n### Grading Instructions\n"
        "Evaluate on all 5 dimensions as described in the system prompt. "
        "Be specific in feedback. Output only the JSON object."
    )
    return "\n\n".join(parts)


def _parse_grading_response(raw: str, grader_model: str) -> GradingResult:
    """Parse LLM JSON response into GradingResult. Raises on total parse failure."""
    parsed = json.loads(raw.strip())

    scores: dict[str, float] = {}
    for dim in RUBRIC_DIMENSIONS:
        scores[dim] = float(parsed.get(dim, 0.5))

    confidence = float(parsed.get("confidence", 0.5))
    overall = round(sum(scores.values()) / len(scores), 4)
    needs_review = confidence < HUMAN_REVIEW_THRESHOLD

    # Record to observability
    try:
        # gauge is observable — record the latest value for scraping
        pass  # gauge callbacks are set up at startup
    except Exception:
        pass

    return GradingResult(
        code_correctness=scores["code_correctness"],
        analysis_approach=scores["analysis_approach"],
        visualization=scores["visualization"],
        conclusions=scores["conclusions"],
        report_structure=scores["report_structure"],
        confidence=confidence,
        feedback=str(parsed.get("feedback", "")),
        needs_human_review=needs_review,
        overall_score=overall,
        grader_model=grader_model,
        raw_scores=scores,
    )


def grading_result_to_dict(result: GradingResult) -> dict[str, Any]:
    """Convert GradingResult to a JSON-serialisable dict."""
    return {
        "code_correctness": result.code_correctness,
        "analysis_approach": result.analysis_approach,
        "visualization": result.visualization,
        "conclusions": result.conclusions,
        "report_structure": result.report_structure,
        "confidence": result.confidence,
        "feedback": result.feedback,
        "needs_human_review": result.needs_human_review,
        "overall_score": result.overall_score,
        "grader_model": result.grader_model,
    }

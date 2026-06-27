"""XAI (Explainable AI) recommendation routes."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.llm import chat_complete
from app.security import CurrentPrincipal, require_jwt

router = APIRouter(prefix="/api/v1/xai", tags=["xai"])

_STUDENT_EXPLAIN_PROMPT = """\
You are a friendly learning advisor. Explain WHY this knowledge concept is recommended to a student.
Keep it encouraging, concrete, and under 100 words. Focus on: what they're struggling with, why this helps.
Concept: {concept}
Context: {context}
"""

_TEACHER_EXPLAIN_PROMPT = """\
You are an educational data analyst. Provide an analytical explanation of why a concept is recommended.
Include: pattern observed, statistical basis if available, pedagogical rationale. Under 150 words.
Concept: {concept}
Student context: {context}
"""


class ExplainRecommendationResponse(BaseModel):
    explanation: str
    causal_chain: list[dict]
    counterfactual: str | None = None


class ExplainRecommendationRequest(BaseModel):
    student_id: str
    recommendation_type: str = Field(..., pattern="^(next_kc|resource|difficulty_adjustment)$")
    recommendation_id: str
    context_kcMastery: dict[str, float] = Field(default_factory=dict)


@router.post("/explain-recommendation", response_model=ExplainRecommendationResponse, dependencies=[Depends(require_jwt)])
async def explain_recommendation(
    req: ExplainRecommendationRequest,
) -> ExplainRecommendationResponse:
    """Explain why a concept was recommended — two audience prompts."""
    concept = req.recommendation_id
    context = f"type={req.recommendation_type}; mastery={req.context_kcMastery}"
    user_msg = _STUDENT_EXPLAIN_PROMPT.format(concept=concept, context=context)

    try:
        explanation = await chat_complete(
            messages=[{"role": "user", "content": user_msg}],
            temperature=0.4,
            max_tokens=200,
        )
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"LLM unavailable: {exc}") from exc

    return ExplainRecommendationResponse(
        explanation=explanation,
        causal_chain=[
            {
                "step": 1,
                "factor": "mastery_below_threshold",
                "value": str(req.context_kcMastery),
            }
        ],
        counterfactual=None,
    )

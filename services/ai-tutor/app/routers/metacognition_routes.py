"""Metacognition scaffolding routes."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from typing import Literal

from pydantic import BaseModel, Field

from app.llm import chat_complete
from app.security import CurrentPrincipal, check_student_ownership, require_jwt

router = APIRouter(prefix="/api/v1/metacognition", tags=["metacognition"])

_SCAFFOLD_SYSTEM = """\
你是一位专注于元认知培养的教育导师。根据学生的知识点掌握情况，生成3-5个引导学生反思自己学习过程的问题。
这些问题应该帮助学生：
1. 识别自己的知识盲点
2. 理解"我知道什么"和"我不知道什么"
3. 制定改进学习策略的计划
返回JSON格式: {"questions": ["问题1", "问题2", ...], "focus_area": "主要关注领域"}"""


class ScaffoldRequest(BaseModel):
    student_id: str
    trigger: Literal["before_task", "stuck", "after_failure", "after_success"]
    task_id: str


class ScaffoldResponse(BaseModel):
    scaffold_type: Literal["recall_insight", "self_check", "goal_setting"]
    scaffold_content: str
    past_insight: str | None = None


@router.post("/scaffold", response_model=ScaffoldResponse, dependencies=[Depends(require_jwt)])
async def scaffold_metacognition(
    req: ScaffoldRequest,
    principal: CurrentPrincipal,
) -> ScaffoldResponse:
    """Generate metacognitive scaffolding questions for a student."""
    check_student_ownership(principal, req.student_id)

    user_msg = (
        f"触发场景：{req.trigger}\n"
        f"任务：{req.task_id}\n"
        "请生成元认知反思问题。"
    )

    try:
        import json as _json
        raw = await chat_complete(
            messages=[
                {"role": "system", "content": _SCAFFOLD_SYSTEM},
                {"role": "user", "content": user_msg},
            ],
            temperature=0.5,
            max_tokens=300,
        )
        data = _json.loads(raw)
        questions = data.get("questions", [])
        scaffold_content = "\n".join(str(q) for q in questions[:5])
    except Exception:
        questions = [
            "你认为自己目前理解了哪些部分？",
            "在学习这个知识点时，你遇到了什么困难？",
            "你会用什么方法来改进下一次尝试？",
        ]
        scaffold_content = "\n".join(questions)

    scaffold_type = {
        "before_task": "goal_setting",
        "stuck": "self_check",
        "after_failure": "recall_insight",
        "after_success": "recall_insight",
    }[req.trigger]

    return ScaffoldResponse(
        scaffold_type=scaffold_type,
        scaffold_content=scaffold_content,
        past_insight=None,
    )

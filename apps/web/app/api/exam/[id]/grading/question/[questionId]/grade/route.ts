import { NextRequest, NextResponse } from 'next/server'

const LMS_BASE = process.env.LMS_CORE_URL || 'http://localhost:8000/api/v1'

/**
 * POST /api/exam/:id/grading/question/:questionId/grade
 * Submit grade for a single question answer (TA or teacher).
 * Body: { submission_id: string, score: number, feedback_md: string }
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; questionId: string }> }
) {
  const { id, questionId } = await params
  const body = await req.json() as {
    submission_id: string
    score: number
    feedback_md: string
  }

  try {
    const res = await fetch(
      `${LMS_BASE}/exam/${id}/grading/question/${questionId}/grade`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: req.headers.get('cookie') ?? '',
        },
        body: JSON.stringify(body),
      }
    )

    if (!res.ok) {
      const status = res.status;
      await res.text().catch(() => {});
      let detail = '操作失败，请稍后重试';
      if (status === 401 || status === 403) detail = '无权限执行此操作';
      else if (status === 404) detail = '请求的内容不存在';
      else if (status === 422) detail = '请求数据有误，请检查后重试';
      else if (status >= 500) detail = '服务暂时不可用，请稍后重试';
      return NextResponse.json({ detail }, { status })
    }

    const data = await res.json()
    return NextResponse.json(data)
  } catch (error) {
    return NextResponse.json(
      { detail: '服务暂时不可用，请稍后重试' },
      { status: 500 }
    )
  }
}

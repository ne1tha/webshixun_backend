import { NextRequest, NextResponse } from 'next/server'

const LMS_BASE = process.env.LMS_CORE_URL || 'http://localhost:8000/api/v1'

/**
 * POST /api/exam/:id/delegate
 * Assign a question to a grader (teacher or TA).
 * Body: { question_id: string, grader_id: string }
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const body = await req.json() as { question_id: string; grader_id: string }

  try {
    const res = await fetch(`${LMS_BASE}/exam/${id}/grading/delegate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: req.headers.get('cookie') ?? '',
      },
      body: JSON.stringify(body),
    })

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

/**
 * DELETE /api/exam/:id/delegate/:questionId
 * Revoke delegation and return question to teacher.
 */
export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const url = new URL(req.url)
  const questionId = url.searchParams.get('question_id')

  if (!questionId) {
    return NextResponse.json({ detail: 'Missing question_id' }, { status: 400 })
  }

  try {
    const res = await fetch(`${LMS_BASE}/exam/${id}/grading/delegate/${questionId}`, {
      method: 'DELETE',
      headers: {
        Cookie: req.headers.get('cookie') ?? '',
      },
    })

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

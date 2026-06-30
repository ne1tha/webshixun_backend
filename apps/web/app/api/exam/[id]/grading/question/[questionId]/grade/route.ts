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
      const error = await res.text()
      return NextResponse.json(
        { detail: error || 'Grading failed' },
        { status: res.status }
      )
    }

    const data = await res.json()
    return NextResponse.json(data)
  } catch (error) {
    return NextResponse.json(
      { detail: error instanceof Error ? error.message : 'Internal error' },
      { status: 500 }
    )
  }
}

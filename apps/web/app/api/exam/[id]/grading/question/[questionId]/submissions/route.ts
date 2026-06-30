import { NextRequest, NextResponse } from 'next/server'

const LMS_BASE = process.env.LMS_CORE_URL || 'http://localhost:8000/api/v1'

/**
 * GET /api/exam/:id/grading/question/:questionId/submissions
 * Get anonymized submissions for a specific question (TA view).
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; questionId: string }> }
) {
  const { id, questionId } = await params

  try {
    const res = await fetch(
      `${LMS_BASE}/exam/${id}/grading/question/${questionId}/submissions`,
      {
        headers: {
          Cookie: req.headers.get('cookie') ?? '',
        },
      }
    )

    if (!res.ok) {
      const error = await res.text()
      return NextResponse.json(
        { detail: error || 'Failed to fetch submissions' },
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

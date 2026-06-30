import { NextRequest, NextResponse } from 'next/server'

const LMS_INTERNAL = process.env['LMS_INTERNAL_URL'] ?? 'http://localhost:8000'

/**
 * POST /api/lms/exam/[sessionId]/monitor/extend
 *
 * Teacher action: extend exam session time by extra_minutes.
 * Forwards to: POST /api/v1/exam/{session_id}/monitor/extend
 * Body: { extra_minutes: number }
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> }
) {
  const { sessionId } = await params

  try {
    const body = await request.json()
    const upstream = await fetch(
      `${LMS_INTERNAL}/api/v1/exam/${sessionId}/monitor/extend`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(request.headers.get('authorization')
            ? { Authorization: request.headers.get('authorization')! }
            : {}),
          ...(request.headers.get('cookie')
            ? { Cookie: request.headers.get('cookie')! }
            : {}),
        },
        body: JSON.stringify(body),
      }
    )

    const data = await upstream.json()
    return NextResponse.json(data, { status: upstream.status })
  } catch (error) {
    console.error('[lms/exam/monitor/extend] error:', error)
    return NextResponse.json({ error: 'Extend failed' }, { status: 500 })
  }
}

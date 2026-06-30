import { NextRequest, NextResponse } from 'next/server'

const LMS_INTERNAL = process.env['LMS_INTERNAL_URL'] ?? 'http://localhost:8000'

/**
 * POST /api/lms/exam/[sessionId]/monitor/force-submit
 *
 * Teacher action: force-submit a student's exam session.
 * Forwards to: POST /api/v1/exam/{session_id}/monitor/force-submit
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> }
) {
  const { sessionId } = await params

  try {
    const upstream = await fetch(
      `${LMS_INTERNAL}/api/v1/exam/${sessionId}/monitor/force-submit`,
      {
        method: 'POST',
        headers: {
          ...(request.headers.get('authorization')
            ? { Authorization: request.headers.get('authorization')! }
            : {}),
          ...(request.headers.get('cookie')
            ? { Cookie: request.headers.get('cookie')! }
            : {}),
        },
      }
    )

    const data = await upstream.json()
    return NextResponse.json(data, { status: upstream.status })
  } catch (error) {
    console.error('[lms/exam/monitor/force-submit] error:', error)
    return NextResponse.json({ error: 'Force submit failed' }, { status: 500 })
  }
}

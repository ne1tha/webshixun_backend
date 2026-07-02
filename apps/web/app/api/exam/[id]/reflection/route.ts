import { NextRequest, NextResponse } from 'next/server'

const LMS_INTERNAL = process.env['LMS_INTERNAL_URL'] ?? 'http://localhost:8000'

/**
 * POST /api/exam/[id]/reflection
 *
 * Student submits structured post-exam reflection.
 * Forwards to: POST /api/v1/exam/{session_id}/reflection
 * Request:  { q1_hardest, q2_strategy, q3_resources_needed }
 * Response: { reflection_id, session_id, submitted_at, q1_hardest, q2_strategy, q3_resources_needed }
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: examSessionId } = await params

  try {
    const body = await request.json()
    const { q1_hardest, q2_strategy, q3_resources_needed } = body

    if (!q1_hardest || !q2_strategy || !q3_resources_needed) {
      return NextResponse.json(
        { error: '请求数据有误，请检查后重试' },
        { status: 400 }
      )
    }

    const upstream = await fetch(
      `${LMS_INTERNAL}/api/v1/exam/${examSessionId}/reflection`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          // Forward session cookie as Authorization if present
          ...(request.headers.get('authorization')
            ? { Authorization: request.headers.get('authorization')! }
            : {}),
          // Forward cookie header for server-side cookie-based auth
          ...(request.headers.get('cookie')
            ? { Cookie: request.headers.get('cookie')! }
            : {}),
        },
        body: JSON.stringify({ q1_hardest, q2_strategy, q3_resources_needed }),
      }
    )

    if (!upstream.ok) {
      const errBody = await upstream.json().catch(() => ({}))
      return NextResponse.json(errBody, { status: upstream.status })
    }

    const data = await upstream.json()
    return NextResponse.json(data, { status: 201 })
  } catch (error) {
    console.error('[exam/reflection] POST error:', error)
    return NextResponse.json(
      { error: '服务暂时不可用，请稍后重试' },
      { status: 500 }
    )
  }
}

/**
 * GET /api/exam/[id]/reflection
 *
 * Check if reflection exists or return its content.
 * Forwards to: GET /api/v1/exam/{session_id}/reflection
 * 404 from backend means reflection not yet submitted — return can_access_reflection: false.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: examSessionId } = await params

  try {
    const upstream = await fetch(
      `${LMS_INTERNAL}/api/v1/exam/${examSessionId}/reflection`,
      {
        method: 'GET',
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

    if (upstream.status === 404) {
      // Reflection not yet submitted — this is a valid "not ready" state
      return NextResponse.json({
        exam_session_id: examSessionId,
        can_access_reflection: false,
        hours_until_unlock: 0,
      })
    }

    if (!upstream.ok) {
      const errBody = await upstream.json().catch(() => ({}))
      return NextResponse.json(errBody, { status: upstream.status })
    }

    const data = await upstream.json()
    return NextResponse.json({
      exam_session_id: examSessionId,
      submitted_at: data.submitted_at,
      can_access_reflection: true,
      hours_until_unlock: 0,
      reflection: data,
    })
  } catch (error) {
    console.error('[exam/reflection] GET error:', error)
    return NextResponse.json(
      { error: '服务暂时不可用，请稍后重试' },
      { status: 500 }
    )
  }
}

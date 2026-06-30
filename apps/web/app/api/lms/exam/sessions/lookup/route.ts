import { NextRequest, NextResponse } from 'next/server'

const LMS_INTERNAL = process.env['LMS_INTERNAL_URL'] ?? 'http://localhost:8000'

/**
 * GET /api/lms/exam/sessions/lookup?task_id=&student_id=
 *
 * Teacher proxy: look up the exam session_id for a given task + student pair.
 * Forwards to: GET /api/v1/exam/sessions/lookup
 */
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url)
  const taskId = searchParams.get('task_id')
  const studentId = searchParams.get('student_id')

  if (!taskId || !studentId) {
    return NextResponse.json(
      { error: 'task_id and student_id are required' },
      { status: 400 }
    )
  }

  try {
    const upstream = await fetch(
      `${LMS_INTERNAL}/api/v1/exam/sessions/lookup?task_id=${taskId}&student_id=${studentId}`,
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

    const data = await upstream.json()
    return NextResponse.json(data, { status: upstream.status })
  } catch (error) {
    console.error('[lms/exam/sessions/lookup] error:', error)
    return NextResponse.json({ error: 'Lookup failed' }, { status: 500 })
  }
}

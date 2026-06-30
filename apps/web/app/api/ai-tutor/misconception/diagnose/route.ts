import { NextRequest, NextResponse } from 'next/server'

/**
 * BFF proxy: POST /api/ai-tutor/misconception/diagnose
 *
 * Forwards to the upstream AI Tutor service at
 * POST /api/v1/misconception/diagnose (ai-tutor-api.yaml §/misconception/diagnose).
 *
 * Called by VideoTaskPanel.tsx when a forward seek > 30s is detected, to obtain
 * an AI hint about the skipped content. The body is forwarded verbatim; the client
 * is responsible for constructing a valid payload per the YAML schema:
 *   { student_id, code, error_output, question_id, prior_misconceptions? }
 *
 * For video-skip context the caller passes:
 *   code: ''
 *   error_output: '[VIDEO_SKIP] fromTime=…s toTime=…s skipped=…s'
 *
 * This is a valid use of the endpoint — the AI interprets the synthetic
 * error_output to surface a relevant remediation hint.
 *
 * Kong rate-limit: 10 req/min (x-rate-group: ai) — enforced upstream.
 */

const AI_TUTOR_BASE =
  process.env['AI_TUTOR_SERVICE_URL'] ?? 'http://localhost:8022'

export async function POST(req: NextRequest) {
  const body = await req.text()
  const authHeader = req.headers.get('authorization') ?? ''
  const cookieHeader = req.headers.get('cookie') ?? ''

  let upstream: Response
  try {
    upstream = await fetch(`${AI_TUTOR_BASE}/api/v1/misconception/diagnose`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(authHeader ? { Authorization: authHeader } : {}),
        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      },
      body,
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'AI Tutor service unavailable'
    return NextResponse.json({ error_code: 'SERVICE_UNAVAILABLE', message }, { status: 503 })
  }

  const responseBody = await upstream.text()

  return new Response(responseBody, {
    status: upstream.status,
    headers: {
      'Content-Type': upstream.headers.get('Content-Type') ?? 'application/json',
    },
  })
}

/**
 * BFF proxy: POST /api/kg/upload-material → LightRAG service POST /kg/upload-material
 *
 * Design source: lightrag-kg-api.yaml §/kg/upload-material (POST)
 *
 * Accepts multipart/form-data:
 *   - file:       Blob  (PDF / DOCX / .ipynb / .py / .md)
 *   - course_id:  string (UUID)
 *   - trust_level: 3  (teacher upload always trust_level=3)
 *   - source_type: "teacher"
 *
 * Returns: { track_id, status, estimated_nodes }
 *
 * Auth: forwards the httpOnly access_token cookie as a Bearer token.
 * Rate limit: the upstream enforces 5 uploads/min per teacher (returns 429).
 */

import { NextRequest, NextResponse } from 'next/server'

const LIGHTRAG_API = process.env.LIGHTRAG_API_URL ?? 'http://localhost:8020'

export async function POST(request: NextRequest): Promise<NextResponse> {
  const token = request.cookies.get('access_token')?.value

  let body: FormData
  try {
    body = await request.formData()
  } catch {
    return NextResponse.json({ error: 'invalid multipart body' }, { status: 400 })
  }

  const courseId = body.get('course_id')
  const file = body.get('file')

  if (typeof courseId !== 'string' || !courseId) {
    return NextResponse.json({ error: 'course_id is required' }, { status: 400 })
  }
  if (!(file instanceof Blob)) {
    return NextResponse.json({ error: 'file is required' }, { status: 400 })
  }

  // Always teacher trust level for this BFF route
  body.set('trust_level', '3')
  body.set('source_type', 'teacher')

  let upstream: Response
  try {
    upstream = await fetch(`${LIGHTRAG_API}/api/v1/kg/upload-material`, {
      method: 'POST',
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        // Do NOT set Content-Type — let fetch set it with boundary for multipart
      },
      body,
    })
  } catch {
    return NextResponse.json(
      { error: 'LightRAG service unreachable' },
      { status: 503 }
    )
  }

  const data = await upstream.json().catch(() => null)
  return NextResponse.json(data ?? { error: 'invalid upstream response' }, {
    status: upstream.status,
  })
}

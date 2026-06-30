/**
 * BFF proxy: GET /api/kg/status/[trackId] → LightRAG service GET /kg/status/{track_id}
 *
 * Design source: lightrag-kg-api.yaml §/kg/status/{track_id} (GET)
 *
 * Returns: { track_id, doc_status, chunks_count, nodes_extracted, error_msg }
 * doc_status enum: pending | preprocessing | processed | failed
 *
 * Auth: forwards the httpOnly access_token cookie as a Bearer token.
 */

import { NextRequest, NextResponse } from 'next/server'

const LIGHTRAG_API = process.env.LIGHTRAG_API_URL ?? 'http://localhost:8020'

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ trackId: string }> }
): Promise<NextResponse> {
  const { trackId } = await params
  const token = request.cookies.get('access_token')?.value

  if (!trackId) {
    return NextResponse.json({ error: 'trackId is required' }, { status: 400 })
  }

  let upstream: Response
  try {
    upstream = await fetch(
      `${LIGHTRAG_API}/api/v1/kg/status/${encodeURIComponent(trackId)}`,
      {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        cache: 'no-store',
      }
    )
  } catch {
    return NextResponse.json({ error: 'LightRAG service unreachable' }, { status: 503 })
  }

  const data = await upstream.json().catch(() => null)
  return NextResponse.json(data ?? { error: 'invalid upstream response' }, {
    status: upstream.status,
  })
}

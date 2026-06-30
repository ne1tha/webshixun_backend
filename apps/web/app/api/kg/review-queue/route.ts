import { NextRequest, NextResponse } from 'next/server'

// BFF proxy: GET /api/kg/review-queue → LightRAG service GET /kg/review-queue
//
// Design source: lightrag-kg-api.yaml §/kg/review-queue (GET)
// The dashboard's fetchKgReviewBacklog() calls this route to obtain pending
// KG node proposals submitted by students via POST /kg/contribute-node.
//
// Response normalisation:
//   { pending_count: number } — preferred form (new backend)
//   { items: [...] }         — fallback: count inferred from array length
//   any 5xx                  — returns { pending_count: 0 } so dashboard degrades gracefully
//
// Auth: forwards the httpOnly access_token cookie as a Bearer token.

const LIGHTRAG_API =
  process.env.LIGHTRAG_API_URL ?? 'http://localhost:8020'

export async function GET(request: NextRequest) {
  const token = request.cookies.get('access_token')?.value
  const { searchParams } = new URL(request.url)

  // Forward course_id and any additional query params to upstream.
  const upstreamUrl = `${LIGHTRAG_API}/api/v1/kg/review-queue?${searchParams.toString()}`

  let upstream: Response
  try {
    upstream = await fetch(upstreamUrl, {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      // No caching — review queue count must be fresh for the badge to be accurate.
      cache: 'no-store',
    })
  } catch {
    // Network error — LightRAG service unreachable. Return 0 count so the
    // dashboard badge degrades gracefully rather than erroring.
    return NextResponse.json({ pending_count: 0 }, { status: 200 })
  }

  if (!upstream.ok) {
    // Service returned an error (e.g. 404 if the endpoint is not yet deployed).
    // Return 0 so the dashboard degrades gracefully.
    return NextResponse.json({ pending_count: 0 }, { status: 200 })
  }

  const data = await upstream.json().catch(() => null) as Record<string, unknown> | null
  if (!data) {
    return NextResponse.json({ pending_count: 0 }, { status: 200 })
  }

  // Normalise to { pending_count } so the dashboard component only needs one path.
  if (typeof data.pending_count === 'number') {
    return NextResponse.json({ pending_count: data.pending_count }, { status: 200 })
  }
  if (Array.isArray(data.items)) {
    return NextResponse.json({ pending_count: data.items.length, items: data.items }, { status: 200 })
  }

  // Unknown shape — pass through as-is so the dashboard's own null-safe logic handles it.
  return NextResponse.json(data, { status: 200 })
}

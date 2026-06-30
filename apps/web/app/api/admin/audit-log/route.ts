/**
 * GET /api/admin/audit-log  — get audit log entries for a user
 *
 * Query params: user_id (required), limit (optional, default 20)
 * Forwards to GET /api/v1/admin/audit-log with Bearer token.
 */
import { NextRequest, NextResponse } from 'next/server'
import { getAccessToken } from '@/lib/auth/cookies'

const LMS_BASE = process.env.API_BASE_URL || 'http://localhost:18000'

export async function GET(req: NextRequest): Promise<NextResponse> {
  const token = await getAccessToken()
  if (!token) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }

  const { searchParams } = req.nextUrl
  const qs = searchParams.toString()
  const upstream = `${LMS_BASE}/api/v1/admin/audit-log${qs ? `?${qs}` : ''}`

  try {
    const res = await fetch(upstream, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    })
    const body = await res.text()
    return new NextResponse(body, {
      status: res.status,
      headers: { 'Content-Type': res.headers.get('Content-Type') ?? 'application/json' },
    })
  } catch {
    return NextResponse.json({ error: 'upstream_error' }, { status: 502 })
  }
}

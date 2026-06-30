/**
 * POST /api/admin/users/[id]/reset-password  — generate a temporary password
 *
 * Returns { temp_password: string }
 * Forwards to POST /api/v1/admin/users/{id}/reset-password with Bearer token.
 */
import { NextRequest, NextResponse } from 'next/server'
import { getAccessToken } from '@/lib/auth/cookies'

const LMS_BASE = process.env.API_BASE_URL || 'http://localhost:18000'

export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const token = await getAccessToken()
  if (!token) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }

  const { id } = await params

  try {
    const res = await fetch(
      `${LMS_BASE}/api/v1/admin/users/${encodeURIComponent(id)}/reset-password`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }
    )
    const resBody = await res.text()
    return new NextResponse(resBody, {
      status: res.status,
      headers: { 'Content-Type': res.headers.get('Content-Type') ?? 'application/json' },
    })
  } catch {
    return NextResponse.json({ error: 'upstream_error' }, { status: 502 })
  }
}

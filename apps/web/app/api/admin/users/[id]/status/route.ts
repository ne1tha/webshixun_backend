/**
 * PATCH /api/admin/users/[id]/status  — lock or unlock a user account
 *
 * Body: { action: 'lock' | 'unlock', reason?: string }
 * Forwards to PATCH /api/v1/admin/users/{id}/status with Bearer token.
 */
import { NextRequest, NextResponse } from 'next/server'
import { getAccessToken } from '@/lib/auth/cookies'

const LMS_BASE = process.env.API_BASE_URL || 'http://localhost:18000'

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const token = await getAccessToken()
  if (!token) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }

  const { id } = await params

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 })
  }

  try {
    const res = await fetch(
      `${LMS_BASE}/api/v1/admin/users/${encodeURIComponent(id)}/status`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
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

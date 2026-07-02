/**
 * GET  /api/admin/users  — list users (paginated, filtered)
 * POST /api/admin/users  — create a new user
 *
 * Both forward to the lms-core backend at /api/v1/admin/users
 * with the access_token cookie as a Bearer token.
 */
import { NextRequest, NextResponse } from 'next/server'
import { getAccessToken } from '@/lib/auth/cookies'

const LMS_BASE = process.env.API_BASE_URL || 'http://localhost:18000'

export async function GET(req: NextRequest): Promise<NextResponse> {
  const token = await getAccessToken()
  if (!token) {
    return NextResponse.json({ error: '无权限执行此操作' }, { status: 401 })
  }

  const { searchParams } = req.nextUrl
  const qs = searchParams.toString()
  const upstream = `${LMS_BASE}/api/v1/admin/users${qs ? `?${qs}` : ''}`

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
    return NextResponse.json({ error: '服务暂时不可用，请稍后重试' }, { status: 502 })
  }
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const token = await getAccessToken()
  if (!token) {
    return NextResponse.json({ error: '无权限执行此操作' }, { status: 401 })
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: '请求数据有误，请检查后重试' }, { status: 400 })
  }

  try {
    const res = await fetch(`${LMS_BASE}/api/v1/admin/users`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    })
    const resBody = await res.text()
    return new NextResponse(resBody, {
      status: res.status,
      headers: { 'Content-Type': res.headers.get('Content-Type') ?? 'application/json' },
    })
  } catch {
    return NextResponse.json({ error: '服务暂时不可用，请稍后重试' }, { status: 502 })
  }
}

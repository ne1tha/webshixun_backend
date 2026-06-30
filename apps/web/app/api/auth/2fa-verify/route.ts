import { NextRequest, NextResponse } from 'next/server'

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:8000'
const COOKIE_OPTS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'strict' as const,
  path: '/',
}

export async function POST(request: NextRequest) {
  const body = await request.json()
  const upstream = await fetch(`${API_BASE}/api/v1/auth/2fa/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!upstream.ok) {
    const err = await upstream.json().catch(() => ({ detail: '验证失败' }))
    return NextResponse.json(err, { status: upstream.status })
  }
  const data = await upstream.json() as {
    access_token: string
    refresh_token: string
    role: string
    student_id: string
  }
  const res = NextResponse.json({ role: data.role, student_id: data.student_id })
  res.cookies.set('access_token', data.access_token, { ...COOKIE_OPTS, maxAge: 1800 })
  res.cookies.set('refresh_token', data.refresh_token, { ...COOKIE_OPTS, maxAge: 60 * 60 * 24 * 7 })
  res.cookies.set('user_role', data.role ?? 'student', {
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/',
    maxAge: 1800,
  })
  res.cookies.set('user_id', data.student_id ?? '', {
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/',
    maxAge: 1800,
  })
  return res
}

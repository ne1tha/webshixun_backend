import { NextResponse } from 'next/server'

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:8000'

export async function POST() {
  // Login-options is unauthenticated — the browser will use discoverable credentials
  const upstream = await fetch(`${API_BASE}/api/v1/auth/passkey/login-options`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  }).catch(() => null)

  if (!upstream) {
    return NextResponse.json({ detail: '服务暂时不可用' }, { status: 503 })
  }

  const data: unknown = await upstream.json().catch(() => ({}))
  return NextResponse.json(data, { status: upstream.status })
}

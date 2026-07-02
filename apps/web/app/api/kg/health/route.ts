import { NextResponse } from 'next/server'

const BASE = process.env.KG_API_URL || 'http://localhost:18020'

export async function GET(): Promise<NextResponse> {
  try {
    const res = await fetch(`${BASE}/health`, { cache: 'no-store' })
    const body = await res.text()
    return new NextResponse(body, {
      status: res.status,
      headers: { 'Content-Type': res.headers.get('Content-Type') ?? 'application/json' },
    })
  } catch {
    return NextResponse.json({ status: 'down', service: 'kg-service' }, { status: 503 })
  }
}

import { NextRequest, NextResponse } from 'next/server'

const LMS_INTERNAL = process.env['LMS_INTERNAL_URL'] ?? 'http://localhost:8000'

export async function POST(req: NextRequest): Promise<NextResponse> {
  const body: unknown = await req.json()

  const token = req.headers.get('authorization')

  const upstream = await fetch(`${LMS_INTERNAL}/api/v1/video/event`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: token } : {}),
    },
    body: JSON.stringify(body),
  })

  if (!upstream.ok) {
    return NextResponse.json({ error: 'upstream error' }, { status: upstream.status })
  }

  return new NextResponse(null, { status: 201 })
}

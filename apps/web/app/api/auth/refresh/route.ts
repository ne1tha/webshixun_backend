import { NextRequest, NextResponse } from "next/server"

export async function POST(request: NextRequest) {
  const body = await request.json()
  const response = await fetch(
    (process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000") + "/api/v1/auth/refresh",
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
  )
  if (!response.ok) return NextResponse.json({ error: "Refresh failed" }, { status: response.status })
  const data = await response.json()
  const res = NextResponse.json({ ok: true })
  res.cookies.set("access_token", data.access_token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 1800,
  })
  return res
}

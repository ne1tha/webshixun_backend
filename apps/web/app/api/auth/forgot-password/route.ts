import { NextRequest, NextResponse } from "next/server";

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";

export async function POST(request: NextRequest) {
  const body = await request.json() as { email?: string };

  // Proxy to upstream. Per OWASP Forgot Password Cheat Sheet, always return 200
  // regardless of whether the email exists — prevents account enumeration.
  try {
    await fetch(`${API_BASE}/api/v1/auth/forgot-password`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: body.email }),
    });
  } catch {
    // Intentionally swallow upstream errors. The client always sees 200.
  }

  return NextResponse.json({ ok: true }, { status: 200 });
}

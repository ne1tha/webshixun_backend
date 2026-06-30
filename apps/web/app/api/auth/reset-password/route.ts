import { NextRequest, NextResponse } from "next/server";

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";

export async function POST(request: NextRequest) {
  const body = await request.json() as {
    email?: string;
    token?: string;
    new_password?: string;
  };

  let upstream: Response;
  try {
    upstream = await fetch(`${API_BASE}/api/v1/auth/reset-password`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: body.email,
        token: body.token,
        new_password: body.new_password,
      }),
    });
  } catch {
    return NextResponse.json({ detail: "网络错误，请稍后重试" }, { status: 503 });
  }

  if (!upstream.ok) {
    const err = await upstream.json().catch(() => ({ detail: "重置密码失败" }));
    return NextResponse.json(err, { status: upstream.status });
  }

  return NextResponse.json({ ok: true }, { status: 200 });
}

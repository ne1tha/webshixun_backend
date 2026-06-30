import { NextRequest, NextResponse } from "next/server";

const BACKEND_URL = process.env.BACKEND_URL ?? process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({})) as { token?: string };

  if (!body.token) {
    return NextResponse.json({ detail: "缺少验证码" }, { status: 400 });
  }

  const upstream = await fetch(
    `${BACKEND_URL}/api/v1/auth/verify-email`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: body.token }),
    }
  ).catch(() => null);

  if (!upstream) {
    return NextResponse.json({ detail: "服务暂不可用" }, { status: 503 });
  }

  const data = await upstream.json().catch(() => ({}));
  return NextResponse.json(data, { status: upstream.status });
}

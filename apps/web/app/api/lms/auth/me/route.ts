import { NextRequest, NextResponse } from "next/server";

const API_BASE = process.env.API_BASE_URL ?? "http://localhost:18000";

export async function GET(request: NextRequest) {
  const accessToken = request.cookies.get("access_token")?.value;

  if (!accessToken) {
    return NextResponse.json(
      { error_code: "AUTH_REQUIRED", message: "未登录" },
      { status: 401 }
    );
  }

  const upstream = await fetch(`${API_BASE}/api/v1/auth/me`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (!upstream.ok) {
    return NextResponse.json(
      await upstream.json().catch(() => ({ error_code: "AUTH_FAILED", message: "认证失败" })),
      { status: upstream.status }
    );
  }

  const userData = await upstream.json();
  return NextResponse.json(userData);
}

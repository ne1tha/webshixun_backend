import { NextRequest, NextResponse } from "next/server";

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";
const COOKIE_OPTS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "strict" as const,
  path: "/",
};

export async function POST(request: NextRequest) {
  const body = await request.json();
  const upstream = await fetch(`${API_BASE}/api/v1/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!upstream.ok) {
    const err = await upstream.json().catch(() => ({ detail: "Incorrect email or password" }));
    if (upstream.status === 423) {
      // Flatten account-lockout details to the top level for the client
      const details = (err as { details?: { locked_until?: string; reason?: string; failed_attempts?: number } }).details ?? {};
      return NextResponse.json(
        {
          locked_until: details.locked_until ?? null,
          reason: details.reason ?? "多次登录失败",
          failed_attempts: details.failed_attempts ?? 5,
        },
        { status: 423 }
      );
    }
    return NextResponse.json(err, { status: upstream.status });
  }
  const data = await upstream.json() as {
    access_token?: string;
    refresh_token?: string;
    user?: { id: string; role: string; [key: string]: unknown };
    // 2FA challenge fields
    requires_2fa?: boolean;
    temp_session_id?: string;
    role?: string;
    student_id?: string;
  };

  // 2FA challenge — tell the client to redirect to /auth/2fa-verify
  if (data.requires_2fa) {
    return NextResponse.json(
      { requires_2fa: true, temp_session_id: data.temp_session_id },
      { status: 200 }
    );
  }

  const res = NextResponse.json({ user: data.user });
  res.cookies.set("access_token", data.access_token!, { ...COOKIE_OPTS, maxAge: 1800 });
  res.cookies.set("refresh_token", data.refresh_token!, { ...COOKIE_OPTS, maxAge: 60 * 60 * 24 * 7 });
  // Non-httpOnly cookie so client JS (SideNav) can read the role without an extra API call.
  res.cookies.set("user_role", String(data.user?.role ?? "student"), {
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: 1800,
  });
  res.cookies.set("user_id", String(data.user?.id ?? ""), {
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: 1800,
  });
  return res;
}

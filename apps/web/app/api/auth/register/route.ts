import { NextRequest, NextResponse } from "next/server";

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";
const COOKIE_OPTS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "strict" as const,
  path: "/",
};

export async function POST(request: NextRequest) {
  const body = await request.json() as {
    email?: string;
    password?: string;
    role?: string;
    full_name?: string;
    onboarding?: unknown;
    [key: string]: unknown;
  };

  // Strip client-only fields that the backend schema (extra="forbid") rejects.
  // The backend RegisterRequest only accepts: email, password, role.
  // full_name and onboarding are handled separately by the frontend.
  const { email, password, role } = body;
  const backendPayload = { email, password, role: role ?? "student" };

  const upstream = await fetch(`${API_BASE}/api/v1/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(backendPayload),
  });
  if (!upstream.ok) {
    const err = await upstream.json().catch(() => ({ detail: "注册失败，请稍后重试" }));
    return NextResponse.json(err, { status: upstream.status });
  }
  const data = await upstream.json() as {
    access_token: string;
    refresh_token: string;
    user: { id: string; role: string; [key: string]: unknown };
  };
  const res = NextResponse.json({ user: data.user });
  res.cookies.set("access_token", data.access_token, { ...COOKIE_OPTS, maxAge: 1800 });
  res.cookies.set("refresh_token", data.refresh_token, { ...COOKIE_OPTS, maxAge: 60 * 60 * 24 * 7 });
  res.cookies.set("user_role", String(data.user.role ?? "student"), {
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: 1800,
  });
  res.cookies.set("user_id", String(data.user.id ?? ""), {
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: 1800,
  });
  // For student role: mark onboarding as incomplete so middleware can redirect
  // to /onboarding before any protected page is accessed.
  // Teacher/admin accounts skip onboarding entirely.
  const needsOnboarding = (data.user.role ?? "student") === "student";
  if (needsOnboarding) {
    res.cookies.set("onboarding_done", "0", {
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/",
      // Same lifetime as access_token so it auto-expires with the session
      maxAge: 1800,
    });
  }
  return res;
}

import { NextResponse } from "next/server";

export async function POST() {
  const res = NextResponse.redirect(new URL("/auth/login", process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"));
  res.cookies.set("access_token", "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/", maxAge: 0 });
  res.cookies.set("refresh_token", "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/", maxAge: 0 });
  // Clear navigation-gate cookies so they don't persist across sessions.
  res.cookies.set("user_role", "", { secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/", maxAge: 0 });
  res.cookies.set("user_id", "", { secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/", maxAge: 0 });
  // Do NOT clear onboarding_done on logout — it has a 30-day TTL and survives
  // re-login so returning students skip onboarding on subsequent sessions.
  return res;
}

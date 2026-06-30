import { NextResponse } from "next/server";

/**
 * POST /api/auth/onboarding-complete
 *
 * Called by the onboarding page (StepReady → handleFinish) after the student
 * has finished all onboarding steps.  Sets the `onboarding_done=1` cookie so
 * the middleware stops redirecting them back to /onboarding.
 *
 * This is a BFF-only route — no upstream call is needed because the actual
 * profile data was already POSTed to /api/auth/onboarding during StepQuestionnaire.
 * This route's sole purpose is to flip the gate cookie.
 *
 * Security note: the cookie is non-sensitive (it only controls client-side
 * navigation, not access to protected data — the JWT in the httpOnly cookie
 * is what grants API access).  Making it non-httpOnly lets the middleware
 * edge runtime read it without overhead.
 */
export async function POST() {
  const res = NextResponse.json({ ok: true });
  res.cookies.set("onboarding_done", "1", {
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    // 30 days — once onboarding is done for this account it should stay done.
    // The backend profile_json is the authoritative record; this cookie is a
    // navigation hint only.
    maxAge: 60 * 60 * 24 * 30,
  });
  return res;
}

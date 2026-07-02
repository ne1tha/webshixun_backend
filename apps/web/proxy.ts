import { NextResponse } from "next/server"
import type { NextRequest } from "next/server"

const PUBLIC_PREFIXES = ["/auth/", "/api/", "/_next/", "/favicon.ico", "/courses/"]
const PUBLIC_EXACT = ["/", "/courses", "/resources"]
const ONBOARDING_PATH = "/onboarding"
const ADMIN_ROUTES = /^\/admin(\/|$)/
const TEACHER_ROUTES = /^\/teacher(\/|$)/

function isPublic(pathname: string): boolean {
  if (PUBLIC_EXACT.includes(pathname)) return true
  return PUBLIC_PREFIXES.some((p) => pathname.startsWith(p))
}

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl

  if (isPublic(pathname)) return NextResponse.next()
  if (pathname === ONBOARDING_PATH || pathname.startsWith(ONBOARDING_PATH + "/")) {
    return NextResponse.next()
  }

  const accessToken = request.cookies.get("access_token")?.value

  if (!accessToken) {
    const loginUrl = new URL("/auth/login", request.url)
    loginUrl.searchParams.set("next", pathname)
    return NextResponse.redirect(loginUrl)
  }

  const role = request.cookies.get("user_role")?.value ?? "student"
  const onboardingDone = request.cookies.get("onboarding_done")?.value

  if (role === "student" && onboardingDone !== "1") {
    if (pathname === ONBOARDING_PATH) return NextResponse.next()
    return NextResponse.redirect(new URL(ONBOARDING_PATH, request.url))
  }

  if (ADMIN_ROUTES.test(pathname) && role !== "admin") {
    return NextResponse.redirect(new URL("/dashboard", request.url))
  }

  if (TEACHER_ROUTES.test(pathname) && role !== "teacher" && role !== "admin") {
    return NextResponse.redirect(new URL("/dashboard", request.url))
  }

  return NextResponse.next()
}

// Note: 423 Account Locked responses are handled at the API route level (apps/web/app/api/auth/login/route.ts)
// and surfaced to the user via LoginForm.tsx's lockout card. The proxy only intercepts page navigation,
// not fetch responses, so no redirect logic is needed here for 423.

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|woff|woff2|ttf|eot)).*)",
  ],
}

import { NextResponse } from "next/server";

/**
 * GET /api/auth/courses
 * Public endpoint — returns published courses for display in the registration form.
 * No auth required (user doesn't have a token yet when registering).
 */
const API_BASE = process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";

export async function GET() {
  try {
    const res = await fetch(`${API_BASE}/api/v1/courses?status=published`, {
      headers: {
        // Service-to-service call with internal token for unauthenticated registration context
        ...(process.env.INTERNAL_SERVICE_TOKEN
          ? { Authorization: `Bearer ${process.env.INTERNAL_SERVICE_TOKEN}` }
          : {}),
      },
      next: { revalidate: 3600 },
    });
    if (!res.ok) {
      return NextResponse.json([], { status: 200 });
    }
    const courses = await res.json() as Array<{ id: string; name: string; status?: string }>;
    // Return minimal shape: id + name only
    return NextResponse.json(
      courses
        .filter((c) => c.status !== 'draft')
        .map((c) => ({ id: c.id, name: c.name }))
    );
  } catch {
    // Non-fatal: registration can still proceed without course pre-selection
    return NextResponse.json([]);
  }
}

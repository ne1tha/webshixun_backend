/**
 * On-demand ISR revalidation endpoint for course pages.
 *
 * Called by the backend (lms-core, community service) after a course is
 * published or a resource review is approved, so the Next.js cache is purged
 * immediately instead of waiting for the 3600-second background revalidation
 * window to expire.
 *
 * Usage:
 *   POST /api/revalidate/courses
 *   Content-Type: application/json
 *   { "secret": "<REVALIDATE_SECRET>", "course_id": "<optional uuid>" }
 *
 * Source: https://nextjs.org/docs/app/api-reference/functions/revalidatePath
 */

import { revalidatePath } from "next/cache"
import { NextRequest } from "next/server"

interface RevalidateBody {
  secret: string
  course_id?: string
  /** Deprecated alias kept for callers that send paths[] directly */
  paths?: string[]
}

export async function POST(req: NextRequest) {
  // --- Secret validation ---
  const secret = process.env.REVALIDATE_SECRET
  if (!secret) {
    return Response.json(
      { error: "REVALIDATE_SECRET is not configured on this server" },
      { status: 500 }
    )
  }

  let body: RevalidateBody
  try {
    body = (await req.json()) as RevalidateBody
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 })
  }

  if (body.secret !== secret) {
    return Response.json({ error: "Invalid revalidation secret" }, { status: 401 })
  }

  // --- Determine which paths to revalidate ---
  // revalidatePath('/courses') purges the course-list page.
  // revalidatePath('/courses/[id]', 'page') purges *all* pre-rendered course
  // detail pages (uses the dynamic segment wildcard behaviour documented at
  // https://nextjs.org/docs/app/api-reference/functions/revalidatePath#revalidating-a-dynamic-route-segment)
  const revalidated: string[] = []

  try {
    revalidatePath("/courses")
    revalidated.push("/courses")

    if (body.course_id) {
      // Purge the specific course detail page when a course_id is provided.
      // Source: https://nextjs.org/docs/app/api-reference/functions/revalidatePath#parameters
      //   revalidatePath(path, type) — type 'page' targets the page file only.
      revalidatePath(`/courses/${body.course_id}`, "page")
      revalidated.push(`/courses/${body.course_id}`)
    } else {
      // No specific course: purge the dynamic segment broadly.
      revalidatePath("/courses/[id]", "page")
      revalidated.push("/courses/[id]")
    }

    return Response.json({
      revalidated: true,
      paths: revalidated,
      at: new Date().toISOString(),
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return Response.json(
      { error: "Revalidation failed", detail: message },
      { status: 500 }
    )
  }
}

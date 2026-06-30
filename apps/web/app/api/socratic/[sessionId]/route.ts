import { NextRequest } from "next/server";

const AI_TUTOR_BASE =
  process.env["AI_TUTOR_SERVICE_URL"] ?? "http://localhost:8022";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> }
) {
  const { sessionId } = await params;
  const body = await req.text();

  // Forward auth cookie as Bearer if present
  const authHeader = req.headers.get("authorization") ?? "";
  const cookieHeader = req.headers.get("cookie") ?? "";

  const upstream = await fetch(
    `${AI_TUTOR_BASE}/api/v1/socratic/${encodeURIComponent(sessionId)}/respond`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(authHeader ? { Authorization: authHeader } : {}),
        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      },
      body,
    }
  );

  if (!upstream.ok || !upstream.body) {
    const errText = await upstream.text().catch(() => upstream.statusText);
    return new Response(errText, { status: upstream.status });
  }

  // Forward the upstream Content-Type verbatim.
  // The AI Tutor service streams /respond as text/event-stream (SSE) per
  // design/platforms/web.md §8.3. Hardcoding application/json would break
  // the ReadableStream SSE consumer in SocraticChat.
  const contentType =
    upstream.headers.get("Content-Type") ?? "text/event-stream";

  return new Response(upstream.body, {
    status: 200,
    headers: {
      "Content-Type": contentType,
      // Prevent Kong/Nginx from buffering the SSE stream
      "Cache-Control": "no-cache",
      "X-Accel-Buffering": "no",
    },
  });
}

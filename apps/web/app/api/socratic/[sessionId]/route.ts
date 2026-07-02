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
    const status = upstream.status;
    let message = '操作失败，请稍后重试';
    if (status === 401 || status === 403) message = '无权限执行此操作';
    else if (status === 404) message = '请求的内容不存在';
    else if (status === 422) message = '请求数据有误，请检查后重试';
    else if (status >= 500 && status < 600) message = '服务暂时不可用，请稍后重试';
    // Log technical detail server-side only
    await upstream.text().catch(() => {});
    return new Response(JSON.stringify({ detail: message }), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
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

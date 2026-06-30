/**
 * SSE fallback endpoint for poll broadcast events.
 * GET /api/lms/poll-events?course_id={courseId}
 *
 * Design
 * ──────
 * The primary channel is /api/ws/poll (WebSocket, handled by lms-core backend).
 * This endpoint is the degraded fallback: when the WebSocket upgrade fails or
 * the backend WS endpoint is not yet deployed, PollWebSocket falls back here via
 * EventSource (SSE), which works over plain HTTP/1.1 and through most proxies.
 *
 * How it works
 * ─────────────
 * 1. Teacher calls POST /api/lms/classroom/polls/{id}/broadcast (proxied to backend).
 *    If the backend endpoint is unavailable, the teacher page swallows the 404.
 * 2. As a parallel in-process mechanism, broadcast POSTs can also hit
 *    POST /api/lms/poll-events (same module) which writes to the in-process
 *    broadcast channel. SSE subscribers on GET receive the event.
 *
 * In-process channel
 * ──────────────────
 * Because Next.js edge / serverless has no shared memory between requests, this
 * uses a module-level Set of WritableStreamDefaultWriter objects. This works for
 * single-process local dev. In production, use Redis pub/sub or the backend WS.
 *
 * Auth
 * ────
 * The route reads the session cookie forwarded by the browser. It does NOT
 * validate the JWT here — it trusts the browser session (same-origin). The
 * backend broadcast POST endpoint enforces teacher role.
 */

import { NextRequest, NextResponse } from 'next/server'

// ── In-process subscriber registry ───────────────────────────────────────────

interface BroadcastSubscriber {
  writer: WritableStreamDefaultWriter<Uint8Array>
  courseId: string
}

// Module-level registry — lives for the lifetime of the Next.js server process.
// In dev (single process) this is the shared channel across requests.
const subscribers = new Set<BroadcastSubscriber>()

function removeSubscriber(sub: BroadcastSubscriber) {
  subscribers.delete(sub)
  try { sub.writer.close() } catch { /* already closed */ }
}

// ── GET — subscribe to SSE stream ─────────────────────────────────────────────

export async function GET(req: NextRequest): Promise<Response> {
  const courseId = req.nextUrl.searchParams.get('course_id') ?? ''

  const encoder = new TextEncoder()

  // Create a TransformStream so we can hold the response open
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>()
  const writer = writable.getWriter()

  const sub: BroadcastSubscriber = { writer, courseId }
  subscribers.add(sub)

  // Send an initial heartbeat so the browser knows the connection is established
  void writer.write(encoder.encode(': connected\n\n'))

  // Heartbeat every 25s to keep the connection alive through proxies
  const heartbeat = setInterval(() => {
    writer.write(encoder.encode(': heartbeat\n\n')).catch(() => {
      clearInterval(heartbeat)
      removeSubscriber(sub)
    })
  }, 25_000)

  // Clean up when the client disconnects
  req.signal.addEventListener('abort', () => {
    clearInterval(heartbeat)
    removeSubscriber(sub)
  })

  return new Response(readable, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no', // disable nginx buffering
    },
  })
}

// ── POST — publish a poll event (called by teacher page via broadcastPoll) ────

export interface PollBroadcastPayload {
  poll_id: string
  title: string
  course_id: string
  ends_at: string | null
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  let body: PollBroadcastPayload
  try {
    body = (await req.json()) as PollBroadcastPayload
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 })
  }

  if (!body.poll_id || !body.course_id) {
    return NextResponse.json({ error: 'missing_fields' }, { status: 422 })
  }

  const encoder = new TextEncoder()
  const eventData = JSON.stringify({
    poll_id: body.poll_id,
    title: body.title,
    course_id: body.course_id,
    ends_at: body.ends_at ?? null,
  })
  const sseFrame = encoder.encode(`event: new_poll\ndata: ${eventData}\n\n`)

  // Broadcast to all subscribers matching the course_id (or all if course_id=*)
  const dead: BroadcastSubscriber[] = []
  for (const sub of subscribers) {
    if (sub.courseId && sub.courseId !== body.course_id) continue
    try {
      await sub.writer.write(sseFrame)
    } catch {
      dead.push(sub)
    }
  }
  dead.forEach(removeSubscriber)

  return NextResponse.json({ broadcast: true, recipients: subscribers.size - dead.length })
}

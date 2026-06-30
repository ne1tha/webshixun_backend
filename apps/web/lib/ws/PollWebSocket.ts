/**
 * PollWebSocket — singleton push client for classroom poll notifications.
 *
 * Primary channel: WebSocket at /api/ws/poll (handled by lms-core backend).
 *   Message shape: { poll_id, title, course_id, ends_at }
 *
 * Fallback (SSE): /api/lms/poll-events?course_id= (Next.js in-process channel).
 *   Activated when the WebSocket handshake fails (e.g. backend WS not deployed).
 *   SSE event name: "new_poll", data is the same JSON shape.
 *
 * Reconnect: exponential backoff, 1s→2s→4s…→30s cap.
 * Singleton: one instance per browser session (created once, reused).
 */

export interface PollEvent {
  poll_id: string
  title: string
  course_id: string
  ends_at: string | null
}

type PollEventListener = (event: PollEvent) => void
type StatusListener = (status: 'connecting' | 'open' | 'closed') => void

class PollWebSocketSingleton {
  private ws: WebSocket | null = null
  private es: EventSource | null = null
  private attempts = 0
  private destroyed = false
  private url = ''
  private courseId = ''
  private pollListeners: Set<PollEventListener> = new Set()
  private statusListeners: Set<StatusListener> = new Set()
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  /** true after the first WS attempt fails → stay on SSE fallback */
  private usingSseFallback = false

  // Max backoff cap: 30s
  private readonly MAX_BACKOFF_MS = 30_000
  private readonly MAX_ATTEMPTS = 10

  connect(baseUrl?: string, courseId?: string) {
    const origin = typeof window !== 'undefined' ? window.location.origin : ''
    const wsOrigin = origin.replace(/^https/, 'wss').replace(/^http/, 'ws')
    this.url = baseUrl ?? `${wsOrigin}/api/ws/poll`
    this.courseId = courseId ?? ''
    this.destroyed = false
    this.attempts = 0
    this.usingSseFallback = false
    this._open()
  }

  private _open() {
    if (this.destroyed || typeof window === 'undefined') return

    if (this.usingSseFallback) {
      this._openSse()
      return
    }

    this._emitStatus('connecting')

    try {
      const ws = new WebSocket(this.url)
      this.ws = ws

      // If the WebSocket cannot upgrade within 5s, fall back to SSE
      const wsTimeout = setTimeout(() => {
        if (ws.readyState !== WebSocket.OPEN) {
          ws.close()
          this._activateSseFallback()
        }
      }, 5_000)

      ws.onopen = () => {
        clearTimeout(wsTimeout)
        this.attempts = 0
        this._emitStatus('open')
      }

      ws.onmessage = (e) => {
        try {
          const raw: unknown = JSON.parse(typeof e.data === 'string' ? e.data : String(e.data))
          if (!isPollEvent(raw)) return
          this.pollListeners.forEach((fn) => fn(raw))
        } catch {
          // malformed message — ignore
        }
      }

      ws.onclose = (e) => {
        clearTimeout(wsTimeout)
        this.ws = null
        if (this.destroyed) return
        this._emitStatus('closed')
        // If never opened successfully (connection refused, 4xx, etc.) → SSE
        if (this.attempts === 0 && e.code !== 1000) {
          this._activateSseFallback()
          return
        }
        if (e.code === 1000 || this.attempts >= this.MAX_ATTEMPTS) return
        const delay = Math.min(1_000 * 2 ** this.attempts, this.MAX_BACKOFF_MS)
        this.attempts++
        this.reconnectTimer = setTimeout(() => this._open(), delay)
      }

      ws.onerror = () => {
        // onclose fires immediately after; no extra action needed
      }
    } catch {
      // WebSocket constructor can throw if the URL is invalid
      this._activateSseFallback()
    }
  }

  private _activateSseFallback() {
    if (this.destroyed) return
    this.usingSseFallback = true
    this._openSse()
  }

  private _openSse() {
    if (this.destroyed || typeof window === 'undefined') return
    this._emitStatus('connecting')

    try {
      const params = this.courseId
        ? `?course_id=${encodeURIComponent(this.courseId)}`
        : ''
      const es = new EventSource(`/api/lms/poll-events${params}`)
      this.es = es

      es.addEventListener('open', () => {
        this.attempts = 0
        this._emitStatus('open')
      })

      es.addEventListener('new_poll', (e: MessageEvent) => {
        try {
          const raw: unknown = JSON.parse(e.data as string)
          if (!isPollEvent(raw)) return
          this.pollListeners.forEach((fn) => fn(raw))
        } catch {
          // malformed — ignore
        }
      })

      es.onerror = () => {
        es.close()
        this.es = null
        if (this.destroyed) return
        this._emitStatus('closed')
        if (this.attempts >= this.MAX_ATTEMPTS) return
        const delay = Math.min(1_000 * 2 ** this.attempts, this.MAX_BACKOFF_MS)
        this.attempts++
        this.reconnectTimer = setTimeout(() => this._openSse(), delay)
      }
    } catch {
      // EventSource constructor failed (non-browser env) — ignore
    }
  }

  onPollEvent(fn: PollEventListener): () => void {
    this.pollListeners.add(fn)
    return () => this.pollListeners.delete(fn)
  }

  onStatusChange(fn: StatusListener): () => void {
    this.statusListeners.add(fn)
    return () => this.statusListeners.delete(fn)
  }

  destroy() {
    this.destroyed = true
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
    this.ws?.close(1000)
    this.ws = null
    this.es?.close()
    this.es = null
    this.pollListeners.clear()
    this.statusListeners.clear()
  }

  private _emitStatus(status: 'connecting' | 'open' | 'closed') {
    this.statusListeners.forEach((fn) => fn(status))
  }
}

function isPollEvent(raw: unknown): raw is PollEvent {
  if (!raw || typeof raw !== 'object') return false
  const obj = raw as Record<string, unknown>
  return (
    typeof obj.poll_id === 'string' &&
    typeof obj.title === 'string' &&
    typeof obj.course_id === 'string'
  )
}

// Singleton instance — one per browser session
export const pollWebSocket = new PollWebSocketSingleton()

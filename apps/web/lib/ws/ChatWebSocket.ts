export type WsStatus = 'connecting' | 'open' | 'closed' | 'max_retries'

export interface WsCallbacks {
  onMessage: (data: string) => void
  onStatusChange: (status: WsStatus) => void
  onMaxRetries: () => void
}

export class ChatWebSocket {
  private ws: WebSocket | null = null
  private attempts = 0
  private queue: string[] = []
  private callbacks: WsCallbacks
  private url: string = ''
  private token: string = ''
  private destroyed = false

  constructor(callbacks: WsCallbacks) {
    this.callbacks = callbacks
  }

  connect(url: string, token: string) {
    this.url = url
    this.token = token
    this.destroyed = false
    this._open()
  }

  private _open() {
    if (this.destroyed) return
    this.callbacks.onStatusChange('connecting')
    const ws = new WebSocket(`${this.url}?stream=true&token=${encodeURIComponent(this.token)}`)
    this.ws = ws

    ws.onopen = () => {
      this.attempts = 0
      this.callbacks.onStatusChange('open')
      this.queue.forEach((m) => ws.send(m))
      this.queue = []
    }

    ws.onmessage = (e) => {
      this.callbacks.onMessage(typeof e.data === 'string' ? e.data : String(e.data))
    }

    ws.onclose = (e) => {
      if (this.destroyed) return
      this.callbacks.onStatusChange('closed')
      if (e.code === 1000 || this.attempts >= 5) {
        this.callbacks.onStatusChange('max_retries')
        this.callbacks.onMaxRetries()
        return
      }
      const delay = Math.min(1000 * 2 ** this.attempts, 30000)
      this.attempts++
      setTimeout(() => this._open(), delay)
    }

    ws.onerror = () => {
      // onclose fires after onerror; no extra action needed
    }
  }

  send(msg: string) {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(msg)
    } else {
      this.queue.push(msg)
    }
  }

  destroy() {
    this.destroyed = true
    this.ws?.close(1000)
    this.ws = null
    this.queue = []
  }
}

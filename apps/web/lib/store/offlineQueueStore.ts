import { create } from 'zustand'
import { persist } from 'zustand/middleware'

interface QueueItem {
  id: string
  url: string
  method: string
  body: string
  retries: number
}

interface OfflineQueueState {
  queue: QueueItem[]
  isSyncing: boolean
  enqueue: (item: Omit<QueueItem, 'id' | 'retries'>) => void
  dequeue: (id: string) => void
  sync: () => Promise<void>
}

export const useOfflineQueueStore = create<OfflineQueueState>()(
  persist(
    (set, get) => ({
      queue: [],
      isSyncing: false,

      enqueue: (item) =>
        set((s) => ({
          queue: [...s.queue, { ...item, id: crypto.randomUUID(), retries: 0 }],
        })),

      dequeue: (id) =>
        set((s) => ({ queue: s.queue.filter((i) => i.id !== id) })),

      sync: async () => {
        const { queue, isSyncing } = get()
        if (isSyncing || queue.length === 0) return
        set({ isSyncing: true })
        try {
          for (const item of queue) {
            try {
              const fetchInit: RequestInit = {
                method: item.method,
                headers: { 'Content-Type': 'application/json' },
              }
              if (item.body) fetchInit.body = item.body
              const res = await fetch(item.url, fetchInit)
              if (res.ok) {
                get().dequeue(item.id)
              } else {
                set((s) => ({
                  queue: s.queue.map((i) =>
                    i.id === item.id ? { ...i, retries: i.retries + 1 } : i,
                  ),
                }))
              }
            } catch {
              set((s) => ({
                queue: s.queue.map((i) =>
                  i.id === item.id ? { ...i, retries: i.retries + 1 } : i,
                ),
              }))
            }
          }
        } finally {
          set({ isSyncing: false })
        }
      },
    }),
    { name: 'offline-queue' },
  ),
)

import { create } from 'zustand'

interface SyncState {
  isOnline: boolean
  lastSynced: number | null
  syncStatus: 'idle' | 'syncing' | 'error'
  lastError: string | null
  setOnline: (isOnline: boolean) => void
  setSyncStatus: (syncStatus: 'idle' | 'syncing' | 'error', error?: string) => void
}

export const useSyncStore = create<SyncState>((set) => ({
  isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
  lastSynced: null,
  syncStatus: 'idle',
  lastError: null,

  setOnline: (isOnline) =>
    set((s) => ({
      isOnline,
      lastSynced: isOnline ? Date.now() : s.lastSynced,
    })),

  setSyncStatus: (syncStatus, error) =>
    set({ syncStatus, lastError: error ?? null }),
}))

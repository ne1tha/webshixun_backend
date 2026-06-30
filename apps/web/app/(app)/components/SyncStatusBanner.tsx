'use client'

import { useSyncStore } from '@/lib/store'
import { useOnline } from '@/hooks/useOnline'

export default function SyncStatusBanner() {
  const isOnline = useOnline()
  const { syncStatus, lastError } = useSyncStore()

  if (!isOnline) {
    return (
      <div role="status" className="w-full bg-amber-50 border-b border-amber-200 px-4 py-2 text-sm text-amber-800">
        当前离线，变更将在连网后同步
      </div>
    )
  }

  if (syncStatus === 'error') {
    return (
      <div role="alert" className="w-full bg-red-50 border-b border-red-200 px-4 py-2 text-sm text-red-800">
        同步出错：{lastError ?? '未知错误'}
      </div>
    )
  }

  if (syncStatus === 'syncing') {
    return (
      <div role="status" aria-label="同步中" className="w-full h-0.5 bg-gray-100 overflow-hidden">
        <div className="h-full bg-orange-500 animate-[progress_1.5s_ease-in-out_infinite]" style={{ width: '60%' }} />
      </div>
    )
  }

  return null
}

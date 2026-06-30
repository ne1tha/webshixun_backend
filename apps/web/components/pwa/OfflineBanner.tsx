'use client'

import { useEffect, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'

export default function OfflineBanner() {
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  )
  const shouldReduceMotion = useReducedMotion()

  useEffect(() => {
    const handleOnline = () => setIsOnline(true)
    const handleOffline = () => setIsOnline(false)
    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [])

  // System-event transition: use tween (ease-decelerate), not spring.
  const transition = shouldReduceMotion
    ? { duration: 0 as const }
    : { duration: 0.2, ease: 'easeOut' as const }

  return (
    <AnimatePresence>
      {!isOnline && (
        <motion.div
          role="status"
          aria-live="polite"
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={transition}
          className="overflow-hidden w-full bg-amber-50 border-b border-amber-200"
        >
          <p className="px-4 py-1.5 text-xs text-amber-800 text-center">
            当前离线，已缓存内容仍可访问
          </p>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

/**
 * Hook to check online status — used by feature components to disable
 * SSE/WS-dependent entries (e.g. socratic chat, live QA) when offline.
 *
 * Usage:
 *   const online = useOnlineStatus()
 *   <button disabled={!online} title={!online ? '需要网络连接' : undefined}>
 */
export function useOnlineStatus(): boolean {
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  )
  useEffect(() => {
    const on = () => setIsOnline(true)
    const off = () => setIsOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [])
  return isOnline
}

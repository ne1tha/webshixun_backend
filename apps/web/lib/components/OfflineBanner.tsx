'use client'

import { useEffect, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'

/**
 * OfflineBanner (lib/components)
 *
 * Slide-down tween banner that appears when navigator.onLine is false.
 * Message: "当前处于离线模式，数据可能不是最新的"
 * Auto-disappears when connectivity is restored.
 *
 * Animation: system-initiated state change → tween (not spring), matching the
 * ease-decelerate pattern used elsewhere in the app (EmailVerificationBanner,
 * PollNotificationBanner).
 *
 * Note: the PWA OfflineBanner at components/pwa/OfflineBanner.tsx remains the
 * canonical banner in (app)/layout.tsx. This lib/ version is available for
 * feature areas that need an inline offline indicator without re-importing
 * from the components tree.
 */
export default function OfflineBanner() {
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  )
  const prefersReduced = useReducedMotion()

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

  // System-event → tween (ease-decelerate), not spring
  const transition = prefersReduced
    ? { duration: 0 as const }
    : { type: 'tween' as const, ease: 'easeOut' as const, duration: 0.2 }

  return (
    <AnimatePresence>
      {!isOnline && (
        <motion.div
          key="offline-banner"
          role="status"
          aria-live="polite"
          aria-label="当前处于离线模式"
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={transition}
          className="overflow-hidden w-full"
        >
          <div className="flex items-center justify-center gap-2 bg-amber-50 border-b border-amber-200 px-4 py-1.5">
            {/* Wifi-off icon */}
            <svg
              aria-hidden="true"
              className="h-3.5 w-3.5 shrink-0 text-amber-600"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <line x1="1" y1="1" x2="23" y2="23" />
              <path strokeLinecap="round" strokeLinejoin="round" d="M16.72 11.06A10.94 10.94 0 0119 12.55M5 12.55a10.94 10.94 0 015.17-2.39M10.71 5.05A16 16 0 0122.56 9M1.42 9a15.91 15.91 0 014.7-2.88M8.53 16.11a6 6 0 016.95 0M12 20h.01" />
            </svg>
            <p className="text-xs text-amber-800">
              当前处于离线模式，数据可能不是最新的
            </p>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

'use client'

import { useState, useEffect } from 'react'
import { motion, AnimatePresence } from 'framer-motion'

interface ErrorRetryProps {
  errorMessage: string
  onRetry: () => Promise<void>
  maxRetries?: number
  className?: string
}

/**
 * Error state component with exponential backoff retry.
 *
 * Retry logic:
 * - 1st retry: immediate
 * - 2nd retry: 2s delay
 * - 3rd retry: 4s delay
 * - After 3 attempts: show contact support message
 *
 * Design spec: error-handling-ux + educational-ux
 */
export function ErrorRetry({
  errorMessage,
  onRetry,
  maxRetries = 3,
  className = '',
}: ErrorRetryProps) {
  const [retrying, setRetrying] = useState(false)
  const [retryCount, setRetryCount] = useState(0)
  const [countdown, setCountdown] = useState(0)

  // Countdown timer for delayed retries
  useEffect(() => {
    if (countdown <= 0) return
    const timer = setInterval(() => {
      setCountdown((prev) => Math.max(0, prev - 1))
    }, 1000)
    return () => clearInterval(timer)
  }, [countdown])

  async function handleRetry() {
    if (retrying || retryCount >= maxRetries) return

    const newCount = retryCount + 1
    setRetryCount(newCount)

    // Exponential backoff: 0s, 2s, 4s
    const delay = newCount === 1 ? 0 : Math.pow(2, newCount - 1) * 1000

    if (delay > 0) {
      setCountdown(delay / 1000)
      await new Promise((resolve) => setTimeout(resolve, delay))
    }

    setRetrying(true)
    try {
      await onRetry()
      // Reset on success
      setRetryCount(0)
      setCountdown(0)
    } catch {
      // Keep retry count for next attempt
    } finally {
      setRetrying(false)
      setCountdown(0)
    }
  }

  const canRetry = retryCount < maxRetries && !retrying && countdown === 0

  return (
    <div className={`flex flex-col items-center gap-4 ${className}`}>
      {/* Error icon */}
      <motion.div
        initial={{ scale: 0.8, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: 'spring', stiffness: 400, damping: 25 }}
        className="flex h-12 w-12 items-center justify-center rounded-full bg-red-100"
        aria-hidden="true"
      >
        <svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke="currentColor" className="text-red-600">
          <circle cx="12" cy="12" r="10" strokeWidth={2} />
          <path d="M12 8v4M12 16h.01" strokeWidth={2} strokeLinecap="round" />
        </svg>
      </motion.div>

      {/* Error message */}
      <div className="text-center max-w-sm">
        <h3 className="text-base font-semibold text-gray-900 mb-1">
          {retryCount >= maxRetries ? '持续无法加载' : '加载失败'}
        </h3>
        <p className="text-sm text-gray-600 mb-1">
          {errorMessage}
        </p>
        {retryCount > 0 && retryCount < maxRetries && (
          <p className="text-xs text-gray-400">
            已重试 {retryCount} 次
          </p>
        )}
      </div>

      {/* Action buttons */}
      <div className="flex flex-col items-center gap-2">
        {canRetry ? (
          <motion.button
            type="button"
            onClick={handleRetry}
            whileTap={{ scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 500, damping: 30 }}
            className="flex items-center gap-2 rounded-md bg-orange-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-orange-700 transition-colors focus:outline-none focus:ring-2 focus:ring-orange-500 focus:ring-offset-2 min-w-[120px] justify-center"
          >
            重试
          </motion.button>
        ) : retrying ? (
          <button
            type="button"
            disabled
            className="flex items-center gap-2 rounded-md bg-orange-600 px-5 py-2.5 text-sm font-medium text-white opacity-70 cursor-not-allowed min-w-[120px] justify-center"
          >
            <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth={3} strokeOpacity={0.25} />
              <path d="M12 2a10 10 0 0110 10" stroke="currentColor" strokeWidth={3} strokeLinecap="round" />
            </svg>
            重试中…
          </button>
        ) : countdown > 0 ? (
          <button
            type="button"
            disabled
            className="flex items-center gap-2 rounded-md bg-gray-300 px-5 py-2.5 text-sm font-medium text-gray-600 cursor-not-allowed min-w-[120px] justify-center"
          >
            {countdown} 秒后重试
          </button>
        ) : (
          // Max retries reached
          <p className="text-sm text-gray-500">
            已达到最大重试次数
          </p>
        )}

        {/* Secondary action: contact support or go home */}
        <AnimatePresence>
          {retryCount >= maxRetries && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
              className="flex flex-col items-center gap-2"
            >
              <a
                href="/"
                className="text-sm text-gray-600 hover:text-gray-900 underline"
              >
                返回首页
              </a>
              <p className="text-xs text-gray-400">
                如持续出现此问题，请联系技术支持
              </p>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  )
}

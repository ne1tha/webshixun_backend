'use client'

/**
 * CopyButton — Universal copy-to-clipboard component with feedback animation
 *
 * Design constraints (from web research + educational-ux):
 * - Uses navigator.clipboard.writeText() (supported in all modern browsers)
 * - Checkmark feedback for 1.5s (green ✓), then restores to copy icon
 * - Accessible: aria-label + aria-live announcement for screen readers
 * - Tween motion (system-initiated state change after user click)
 * - Mobile-friendly: no hover dependency
 */

import { useState, useCallback } from 'react'
import { motion, useReducedMotion } from 'framer-motion'

interface CopyButtonProps {
  /** Text content to copy */
  text: string
  /** Optional aria-label (defaults to "复制") */
  label?: string
  /** Optional className for positioning/styling */
  className?: string
  /** Icon size in pixels (default: 16) */
  iconSize?: number
  /** Success message duration in ms (default: 1500) */
  successDuration?: number
}

export function CopyButton({
  text,
  label = '复制',
  className = '',
  iconSize = 16,
  successDuration = 1500,
}: CopyButtonProps) {
  const [copied, setCopied] = useState(false)
  const prefersReduced = useReducedMotion()

  const handleCopy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), successDuration)
    } catch {
      // Clipboard write failed (permissions or unsupported) — fail silently
      // Production apps may show a fallback UI (e.g., select-all prompt)
    }
  }, [text, successDuration])

  const tweenTransition = prefersReduced
    ? { duration: 0 }
    : { type: 'tween' as const, ease: 'easeOut' as const, duration: 0.2 }

  return (
    <>
      {/* Screen-reader announcement region */}
      {copied && (
        <span role="status" aria-live="polite" className="sr-only">
          已复制
        </span>
      )}

      <motion.button
        type="button"
        onClick={handleCopy}
        aria-label={copied ? '已复制' : label}
        whileTap={prefersReduced ? {} : { scale: 0.95 }}
        transition={{ type: 'spring', stiffness: 400, damping: 30 }}
        className={`inline-flex items-center justify-center rounded p-1.5 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 transition-colors ${className}`}
      >
        <motion.div
          initial={false}
          animate={{ scale: copied ? 1.15 : 1 }}
          transition={tweenTransition}
        >
          {copied ? (
            <svg
              width={iconSize}
              height={iconSize}
              viewBox="0 0 16 16"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              className="text-green-600"
              aria-hidden="true"
            >
              <path
                d="M13.5 4.5L6 12L2.5 8.5"
                stroke="currentColor"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          ) : (
            <svg
              width={iconSize}
              height={iconSize}
              viewBox="0 0 16 16"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
            >
              <rect
                x="5.5"
                y="5.5"
                width="8"
                height="9"
                rx="1"
                stroke="currentColor"
                strokeWidth={1.5}
              />
              <path
                d="M3.5 10.5V3a1 1 0 0 1 1-1h6"
                stroke="currentColor"
                strokeWidth={1.5}
                strokeLinecap="round"
              />
            </svg>
          )}
        </motion.div>
      </motion.button>
    </>
  )
}

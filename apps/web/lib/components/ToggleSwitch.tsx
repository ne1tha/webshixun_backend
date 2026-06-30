'use client'

import { useReducedMotion } from 'framer-motion'
import { motion } from 'framer-motion'

// ─── Types ───────────────────────────────────────────────────────────────────
interface ToggleSwitchProps {
  /** Controlled checked state */
  checked: boolean
  /** Change handler — receives next value */
  onChange: (next: boolean) => void
  /** aria-label for the switch (required) */
  label: string
  /** Whether the switch is disabled */
  disabled?: boolean
  /** Optional additional class on the track */
  className?: string
  /** Rendered label text — if omitted the aria-label is used visually */
  children?: React.ReactNode
}

// ─── Constants ───────────────────────────────────────────────────────────────
// Spring on user gesture (per project motion-system rule: spring = hand-driven)
const THUMB_SPRING = { type: 'spring', stiffness: 500, damping: 36, mass: 0.8 } as const
// Tween for background color (system-initiated color change)
const TRACK_TWEEN = { type: 'tween', duration: 0.15, ease: 'easeOut' } as const

// ─── Component ────────────────────────────────────────────────────────────────
export function ToggleSwitch({
  checked,
  onChange,
  label,
  disabled = false,
  className = '',
  children,
}: ToggleSwitchProps) {
  const reduceMotion = useReducedMotion()

  const handleClick = () => {
    if (!disabled) onChange(!checked)
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault()
      if (!disabled) onChange(!checked)
    }
  }

  // Thumb translation: track is 44px wide, thumb 20px, 2px padding each side → travel = 44-20-4 = 20px
  const thumbX = reduceMotion ? (checked ? 20 : 0) : checked ? 20 : 0

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
      className={[
        'relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full',
        'transition-opacity focus-visible:outline-none focus-visible:ring-2',
        'focus-visible:ring-[#D97000] focus-visible:ring-offset-2',
        disabled ? 'opacity-40 cursor-not-allowed' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {/* Track */}
      <motion.span
        aria-hidden="true"
        className="absolute inset-0 rounded-full"
        animate={{ backgroundColor: checked ? '#D97000' : '#D1D5DB' }}
        transition={TRACK_TWEEN}
      />

      {/* Thumb */}
      <motion.span
        aria-hidden="true"
        className="relative h-5 w-5 rounded-full bg-white shadow-sm"
        style={{ marginLeft: 2 }}
        animate={{ x: thumbX }}
        transition={reduceMotion ? { duration: 0 } : THUMB_SPRING}
      />

      {/* Visually hidden label fallback if no children */}
      {children && (
        <span className="ml-3 text-sm text-gray-700 select-none">{children}</span>
      )}
    </button>
  )
}

'use client'

import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import { useThemeStore, type Theme } from '@/lib/store'

// ── Cycle order: auto → light → dark → auto ───────────────────────────────────

const CYCLE: readonly Theme[] = ['auto', 'light', 'dark'] as const

function nextTheme(current: Theme): Theme {
  const idx = CYCLE.indexOf(current)
  // CYCLE always has 3 elements and indexOf will always find a valid Theme,
  // so the result is never undefined. The cast is safe.
  return CYCLE[(idx + 1) % CYCLE.length] as Theme
}

// ── Icon components ───────────────────────────────────────────────────────────

function AutoIcon() {
  return (
    <svg
      aria-hidden="true"
      xmlns="http://www.w3.org/2000/svg"
      width="16"
      height="16"
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={2}
    >
      {/* Monitor / computer icon */}
      <rect x="2" y="3" width="20" height="14" rx="2" ry="2" />
      <line x1="8" y1="21" x2="16" y2="21" />
      <line x1="12" y1="17" x2="12" y2="21" />
    </svg>
  )
}

function SunIcon() {
  return (
    <svg
      aria-hidden="true"
      xmlns="http://www.w3.org/2000/svg"
      width="16"
      height="16"
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={2}
    >
      <circle cx="12" cy="12" r="5" />
      <line x1="12" y1="1" x2="12" y2="3" />
      <line x1="12" y1="21" x2="12" y2="23" />
      <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
      <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
      <line x1="1" y1="12" x2="3" y2="12" />
      <line x1="21" y1="12" x2="23" y2="12" />
      <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
      <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
    </svg>
  )
}

function MoonIcon() {
  return (
    <svg
      aria-hidden="true"
      xmlns="http://www.w3.org/2000/svg"
      width="16"
      height="16"
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={2}
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="M21 12.79A9 9 0 1111.21 3a7 7 0 109.79 9.79z" />
    </svg>
  )
}

const ICON_MAP: Record<Theme, ReactNode> = {
  auto: <AutoIcon />,
  light: <SunIcon />,
  dark: <MoonIcon />,
}

const LABEL_MAP: Record<Theme, string> = {
  auto: '跟随系统',
  light: '浅色模式',
  dark: '深色模式',
}

// ── ThemeToggle ───────────────────────────────────────────────────────────────

/**
 * Icon button that cycles through auto → light → dark → auto.
 * - Icon swap uses Framer Motion spring rotation (gesture-initiated convention)
 * - respects prefers-reduced-motion
 * - Shows tooltip on hover/focus with current mode label
 */
export default function ThemeToggle() {
  const { theme, setTheme, applyTheme } = useThemeStore()
  const prefersReduced = useReducedMotion()
  const prevThemeRef = useRef<Theme>(theme)

  // Apply on mount in case localStorage was already populated before hydration
  useEffect(() => {
    applyTheme()

    // Also re-apply when OS preference changes while 'auto' is active
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const handleChange = () => {
      if (useThemeStore.getState().theme === 'auto') {
        useThemeStore.getState().applyTheme()
      }
    }
    mq.addEventListener('change', handleChange)
    return () => mq.removeEventListener('change', handleChange)
  }, [applyTheme])

  function handleClick() {
    prevThemeRef.current = theme
    setTheme(nextTheme(theme))
  }

  // Gesture-initiated → spring (per CLAUDE.md motion-system rule)
  const springTransition = prefersReduced
    ? { duration: 0 }
    : { type: 'spring' as const, stiffness: 300, damping: 20 }

  const label = LABEL_MAP[theme]

  return (
    <div className="relative group">
      <button
        type="button"
        onClick={handleClick}
        aria-label={`切换主题，当前：${label}`}
        title={label}
        className="flex h-8 w-8 items-center justify-center rounded-full text-gray-500 hover:bg-gray-100 hover:text-gray-700 dark:text-gray-400 dark:hover:bg-gray-700 dark:hover:text-gray-200 transition-colors"
      >
        <AnimatePresence mode="wait" initial={false}>
          <motion.span
            key={theme}
            initial={prefersReduced ? {} : { rotate: -30, opacity: 0, scale: 0.8 }}
            animate={{ rotate: 0, opacity: 1, scale: 1 }}
            exit={prefersReduced ? {} : { rotate: 30, opacity: 0, scale: 0.8 }}
            transition={springTransition}
            className="flex items-center justify-center"
          >
            {ICON_MAP[theme]}
          </motion.span>
        </AnimatePresence>
      </button>

      {/* Tooltip — visible on hover/focus, hidden from screen readers (aria-label covers it) */}
      <div
        role="tooltip"
        aria-hidden="true"
        className="pointer-events-none absolute right-0 top-9 z-50 whitespace-nowrap rounded bg-gray-800 px-2 py-1 text-xs text-white opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity duration-150 dark:bg-gray-600"
      >
        {label}
      </div>
    </div>
  )
}

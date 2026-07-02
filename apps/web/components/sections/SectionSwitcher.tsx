'use client'

/**
 * SectionSwitcher — G package universal section filter component
 *
 * Design rules (G-web-ux.md §2.6):
 *  - 2 sections  → segmented control (LayoutGroup layoutId pill animation)
 *  - 3–5 sections → dropdown 200px, always includes "全部班级" as first item
 *  - URL param: ?class={sectionId}  (not ?section= per design doc §2.6)
 *  - localStorage key: `section_switcher_${courseId}` for cross-page persistence
 *  - The switcher itself never enters loading state; content area skeletons instead
 *  - Loading indicator: 8px blue pulse dot to the right of the label
 *
 * Motion:
 *  - Segment pill: system-initiated tween via layoutId (not spring)
 *    { type:'tween', duration:0.12, ease:'easeInOut' }
 *  - Dropdown panel: tween opacity + translateY
 *    { type:'tween', duration:0.10, ease:'easeOut' }
 */

import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { ChevronDown, Check } from 'lucide-react'
import type { Section } from '@/lib/types/lms'

// ── Types ──────────────────────────────────────────────────────────────────

export interface SectionOption {
  /** Sentinel value meaning "all sections" */
  section_id: string | null
  section_code: string
  current_enrollment: number
}

export interface SectionSwitcherProps {
  /** Full section list for the current course */
  sections: Section[]
  /** Currently selected section_id, or null for "全部班级" */
  value: string | null
  /** Called when user picks a different section */
  onChange: (sectionId: string | null) => void
  /** Whether downstream data is still loading (shows pulse dot) */
  loading?: boolean
  /** Optional course id for localStorage persistence key */
  courseId?: string
}

// ── Helpers ────────────────────────────────────────────────────────────────

const ALL_LABEL = '全部班级'
const LS_KEY = (courseId: string) => `last_section_${courseId}`

// ── Segmented control (2 sections) ────────────────────────────────────────

interface SegmentedControlProps {
  options: SectionOption[]
  value: string | null
  onChange: (id: string | null) => void
  loading?: boolean | undefined
}

function SegmentedControl({ options, value, onChange, loading = false }: SegmentedControlProps) {
  const reduced = useReducedMotion()
  const groupId = useId()

  return (
    <div
      role="radiogroup"
      aria-label="班级切换"
      className="relative flex items-center rounded-lg bg-gray-100 p-0.5 gap-0.5"
      style={{ maxWidth: 320 }}
    >
      {options.map((opt) => {
        const selected = value === opt.section_id
        const label = opt.section_id === null
          ? ALL_LABEL
          : `${opt.section_code} (${opt.current_enrollment})`

        return (
          <button
            key={opt.section_id ?? '__all'}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(opt.section_id)}
            className={`
              relative z-10 h-8 min-w-0 max-w-[140px] truncate rounded-md px-3 text-sm transition-colors
              ${selected ? 'text-gray-900 font-medium' : 'text-gray-500 hover:text-gray-700'}
            `}
          >
            {!reduced && selected && (
              <motion.span
                layoutId={`${groupId}-pill`}
                className="absolute inset-0 rounded-md bg-white shadow-[0_1px_2px_rgba(0,0,0,0.10)]"
                transition={{ type: 'tween', duration: 0.12, ease: 'easeInOut' }}
              />
            )}
            {reduced && selected && (
              <span className="absolute inset-0 rounded-md bg-white shadow-[0_1px_2px_rgba(0,0,0,0.10)]" />
            )}
            <span className="relative z-10">{label}</span>
          </button>
        )
      })}
      {loading && (
        <span
          className="ml-1.5 h-2 w-2 shrink-0 animate-pulse rounded-full bg-blue-500"
          aria-hidden="true"
        />
      )}
    </div>
  )
}

// ── Dropdown (3+ sections) ─────────────────────────────────────────────────

interface DropdownProps {
  options: SectionOption[]
  value: string | null
  onChange: (id: string | null) => void
  loading?: boolean | undefined
}

function Dropdown({ options, value, onChange, loading = false }: DropdownProps) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const reduced = useReducedMotion()

  const selectedOption = options.find((o) => o.section_id === value)
  const selectedLabel = selectedOption
    ? selectedOption.section_id === null
      ? ALL_LABEL
      : `${selectedOption.section_code} (${selectedOption.current_enrollment})`
    : ALL_LABEL

  // Close on outside click
  useEffect(() => {
    if (!open) return
    function handler(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open])

  // Close on Esc
  useEffect(() => {
    if (!open) return
    function handler(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('keydown', handler)
    return () => document.removeEventListener('keydown', handler)
  }, [open])

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`
          flex h-9 w-[200px] items-center justify-between gap-2 rounded-md border bg-white px-3 text-sm
          ${open ? 'border-blue-500' : 'border-gray-300 hover:border-gray-400'}
          transition-colors
        `}
      >
        <span className="truncate text-gray-900">{selectedLabel}</span>
        <div className="flex shrink-0 items-center gap-1.5">
          {loading && (
            <span
              className="h-2 w-2 animate-pulse rounded-full bg-blue-500"
              aria-hidden="true"
            />
          )}
          <ChevronDown
            size={16}
            className={`text-gray-400 transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </div>
      </button>

      <AnimatePresence>
        {open && (
          <motion.ul
            role="listbox"
            aria-label="班级列表"
            initial={reduced ? { opacity: 1 } : { opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduced ? { opacity: 1 } : { opacity: 0, y: -4 }}
            transition={{ type: 'tween', duration: 0.10, ease: 'easeOut' }}
            className="absolute left-0 top-full z-50 mt-1 w-[200px] overflow-hidden rounded-lg bg-white py-1 shadow-[0_4px_12px_rgba(0,0,0,0.12)]"
          >
            {options.map((opt, idx) => {
              const selected = value === opt.section_id
              const label = opt.section_id === null
                ? ALL_LABEL
                : `${opt.section_code}（${opt.current_enrollment}人）`

              return (
                <li key={opt.section_id ?? '__all'}>
                  {idx === 1 && (
                    <div className="mx-3 my-1 border-t border-gray-100" />
                  )}
                  <button
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onClick={() => { onChange(opt.section_id); setOpen(false) }}
                    className={`
                      flex h-10 w-full items-center justify-between px-3 text-sm
                      ${selected
                        ? 'bg-blue-50 text-blue-700 font-medium'
                        : 'text-gray-700 hover:bg-gray-50'}
                    `}
                  >
                    <span className="truncate">{label}</span>
                    {selected && <Check size={14} className="shrink-0 text-blue-600" aria-hidden="true" />}
                  </button>
                </li>
              )
            })}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  )
}

// ── Main export ────────────────────────────────────────────────────────────

/**
 * SectionSwitcher
 *
 * Usage (controlled):
 * ```tsx
 * const [sectionId, setSectionId] = useState<string | null>(null)
 * <SectionSwitcher
 *   sections={sections}
 *   value={sectionId}
 *   onChange={setSectionId}
 *   loading={isLoading}
 *   courseId={courseId}
 * />
 * ```
 *
 * With URL sync, wrap in a parent that reads `useSearchParams().get('class')`.
 */
export default function SectionSwitcher({
  sections,
  value,
  onChange,
  loading,
  courseId,
}: SectionSwitcherProps) {
  const router = useRouter()
  const searchParams = useSearchParams()

  const options: SectionOption[] = [
    { section_id: null, section_code: '', current_enrollment: 0 },
    ...sections.map((s) => ({
      section_id: s.section_id ?? (s as unknown as { id?: string }).id ?? null,
      section_code: s.section_code,
      current_enrollment: s.current_enrollment,
    })),
  ]

  const handleChange = useCallback(
    (id: string | null) => {
      onChange(id)

      // Persist to localStorage
      if (courseId) {
        try {
          if (id) {
            localStorage.setItem(LS_KEY(courseId), id)
          } else {
            localStorage.removeItem(LS_KEY(courseId))
          }
        } catch {
          // ignore storage errors
        }
      }

      // Sync to URL ?class=
      const next = new URLSearchParams(searchParams.toString())
      if (id) {
        next.set('class', id)
      } else {
        next.delete('class')
      }
      router.replace(`?${next.toString()}`, { scroll: false })
    },
    [onChange, courseId, router, searchParams]
  )

  // On mount: restore from URL → localStorage → default (null)
  useEffect(() => {
    const fromUrl = searchParams.get('class')
    if (fromUrl) {
      onChange(fromUrl)
      return
    }
    if (courseId) {
      try {
        const stored = localStorage.getItem(LS_KEY(courseId))
        if (stored && sections.some((s) => (s.section_id ?? (s as unknown as {id?: string}).id) === stored)) {
          onChange(stored)
          return
        }
      } catch {
        // ignore
      }
    }
    onChange(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [courseId])

  if (sections.length === 0) return null

  if (sections.length === 1) {
    const sec = sections[0]
    if (!sec) return null
    // Single section: no switcher needed, show subtitle only
    return (
      <p className="text-sm text-gray-500" aria-label="当前班级">
        {sec.section_code} · {sec.current_enrollment} 名学生
      </p>
    )
  }

  if (sections.length === 2) {
    return (
      <SegmentedControl
        options={options}
        value={value}
        onChange={handleChange}
        loading={loading ?? false}
      />
    )
  }

  return (
    <Dropdown
      options={options}
      value={value}
      onChange={handleChange}
      loading={loading ?? false}
    />
  )
}

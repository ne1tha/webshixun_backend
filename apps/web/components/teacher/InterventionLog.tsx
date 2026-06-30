'use client'

import { useState, useEffect } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { formatDateShort } from '@/lib/utils/date'

/** Matches the shape stored by AtRiskStudentList + dashboard notify operations */
const NOTIFIED_AT_KEY = 'edu_platform:teacher:notified_at'

interface LogEntry {
  studentId: string
  notifiedAt: number
  /** Server-side intervention ID, stored for audit trail. Present when the
   *  backend response was captured (post-API call); absent for legacy entries. */
  interventionId?: string
}

function loadLog(): LogEntry[] {
  try {
    const raw = localStorage.getItem(NOTIFIED_AT_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as Record<string, number | { notifiedAt: number; interventionId?: string }>
    return Object.entries(parsed)
      .map(([studentId, val]): LogEntry => {
        if (typeof val === 'number') {
          return { studentId, notifiedAt: val }
        }
        const entry: LogEntry = { studentId, notifiedAt: val.notifiedAt }
        if (val.interventionId !== undefined) entry.interventionId = val.interventionId
        return entry
      })
      .sort((a, b) => b.notifiedAt - a.notifiedAt)
  } catch {
    return []
  }
}

function formatStudentShort(studentId: string): string {
  const clean = studentId.replace(/-/g, '')
  return `学生 ${clean.slice(0, 4).toUpperCase()}`
}

/** Returns only entries within the past 7 days */
function thisWeekOnly(entries: LogEntry[]): LogEntry[] {
  const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000
  return entries.filter((e) => e.notifiedAt >= cutoff)
}

interface Props {
  /** Trigger re-read when a new notification is sent externally */
  refreshKey?: number
}

export default function InterventionLog({ refreshKey }: Props) {
  const [open, setOpen] = useState(false)
  const [entries, setEntries] = useState<LogEntry[]>([])

  useEffect(() => {
    setEntries(thisWeekOnly(loadLog()))
  }, [refreshKey])

  return (
    <div className="rounded-lg border bg-white shadow-sm">
      {/* Header / toggle */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full flex items-center justify-between px-4 py-3 text-left"
      >
        <span className="text-sm font-semibold text-gray-700">
          本周介入记录
          {entries.length > 0 && (
            <span className="ml-2 inline-flex items-center justify-center rounded-full bg-orange-100 text-orange-700 text-xs font-medium px-2 py-0.5">
              {entries.length}
            </span>
          )}
        </span>
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className={`h-4 w-4 text-gray-400 transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            key="log-body"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ type: 'tween', ease: 'easeInOut', duration: 0.2 }}
            className="overflow-hidden"
          >
            <div className="px-4 pb-4">
              {/* Persistence notice */}
              <p className="text-xs text-gray-400 mb-2 pb-2 border-b">
                记录存储于本设备，换设备或清除浏览器数据后将重置。后端跨设备持久化待{' '}
                <code className="font-mono">/early-warning/interventions</code>{' '}
                端点上线后开放。
              </p>
              {entries.length === 0 ? (
                <p className="text-xs text-gray-400 py-2">本周尚无介入记录。发送通知后将在此显示。</p>
              ) : (
                <ul className="flex flex-col gap-1.5 max-h-64 overflow-y-auto pr-1">
                  {entries.map((e) => (
                    <li key={`${e.studentId}-${e.notifiedAt}`} className="flex items-center justify-between text-xs py-1.5 border-b last:border-0">
                      <div className="flex items-center gap-2 min-w-0">
                        <div
                          aria-hidden="true"
                          className="h-6 w-6 rounded bg-orange-100 text-orange-700 font-semibold flex items-center justify-center text-xs shrink-0"
                        >
                          {e.studentId.replace(/-/g, '').slice(0, 2).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <span className="text-gray-700 truncate block">{formatStudentShort(e.studentId)}</span>
                          {e.interventionId && (
                            <span className="text-gray-400 text-xs font-mono">#{e.interventionId.slice(0, 8)}</span>
                          )}
                        </div>
                      </div>
                      <span className="text-gray-400 shrink-0 ml-2">{formatDateShort(e.notifiedAt, true)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

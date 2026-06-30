'use client'

/**
 * AnnouncementsPanel — student-facing announcement feed for the dashboard
 *
 * Fetches unread announcements for the primary course.
 * Marks items as read on expand via POST /api/lms/classroom/announcements/{id}/read
 * Shows pinned announcements at top.
 * Uses optimistic UI for read state (no full re-fetch needed).
 *
 * API contracts (lms-api.yaml):
 *   GET  /classroom/announcements?course_id={id}  → AnnouncementListResponse
 *   POST /classroom/announcements/{id}/read       → { marked: boolean }
 *
 * Motion: tween (system data load), spring (user-gesture expand/collapse)
 * WCAG: aria-live for unread badge; aria-expanded on toggle buttons
 */

import { useEffect, useState, useCallback } from 'react'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import { lmsApi } from '@/lib/api/lms'
import type { Announcement } from '@/lib/types/lms'
import { formatDateShort } from '@/lib/utils/date'

const TWEEN = { type: 'tween', ease: [0, 0, 0.2, 1], duration: 0.2 } as const
const SPRING = { type: 'spring', stiffness: 400, damping: 30 } as const

interface AnnouncementsPanelProps {
  courseId: string
}

export function AnnouncementsPanel({ courseId }: AnnouncementsPanelProps) {
  const prefersReduced = useReducedMotion()
  const [announcements, setAnnouncements] = useState<Announcement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  // Local read state (optimistic): set of announcement_ids marked read this session
  const [localRead, setLocalRead] = useState<Set<string>>(new Set())
  // Expanded announcement body
  const [expanded, setExpanded] = useState<string | null>(null)

  useEffect(() => {
    if (!courseId) return
    setLoading(true)
    lmsApi.listAnnouncements(courseId, { limit: 10 })
      .then((res) => {
        // Pinned first, then newest-first
        const sorted = [...res.announcements].sort((a, b) => {
          if (a.pinned && !b.pinned) return -1
          if (!a.pinned && b.pinned) return 1
          return b.created_at.localeCompare(a.created_at)
        })
        setAnnouncements(sorted)
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : '加载失败'))
      .finally(() => setLoading(false))
  }, [courseId])

  const isRead = useCallback(
    (ann: Announcement) => ann.read_at !== null || localRead.has(ann.announcement_id),
    [localRead]
  )

  const unreadCount = announcements.filter((a) => !isRead(a)).length

  function handleToggle(announcementId: string, alreadyRead: boolean) {
    setExpanded((prev) => (prev === announcementId ? null : announcementId))
    // Mark as read when opening — optimistic + fire-and-forget
    if (!alreadyRead) {
      setLocalRead((prev) => new Set([...prev, announcementId]))
      lmsApi.markAnnouncementRead(announcementId).catch(() => {
        // Non-fatal: if it fails we don't revert (optimistic is fine here)
      })
    }
  }

  if (loading) {
    return (
      <div className="rounded-lg border bg-white p-4 shadow-sm animate-pulse">
        <div className="h-4 w-1/4 rounded bg-gray-200 mb-3" />
        <div className="space-y-2">
          <div className="h-3 w-full rounded bg-gray-100" />
          <div className="h-3 w-3/4 rounded bg-gray-100" />
        </div>
      </div>
    )
  }

  if (error) {
    return null // Non-critical — don't show broken widget
  }

  if (announcements.length === 0) {
    return (
      <section
        className="rounded-lg border bg-white p-4 shadow-sm"
        aria-label="课程公告"
      >
        <h2 className="text-sm font-semibold text-gray-800 mb-3">课程公告</h2>
        <div className="flex items-center gap-2 rounded border border-dashed border-gray-200 bg-gray-50 px-3 py-3 text-xs text-gray-400">
          <svg className="h-4 w-4 shrink-0 text-gray-300" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M8 2L10 6H14L11 9L12 13L8 11L4 13L5 9L2 6H6L8 2Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
          </svg>
          <span>教师尚未发布公告，有新消息时会自动显示在这里。</span>
        </div>
      </section>
    )
  }

  return (
    <section
      className="rounded-lg border bg-white p-4 shadow-sm"
      aria-label="课程公告"
    >
      <div className="mb-3 flex items-center gap-2">
        <h2 className="text-sm font-semibold text-gray-800">课程公告</h2>
        {unreadCount > 0 && (
          <span
            className="inline-flex items-center justify-center rounded-full bg-orange-500 px-1.5 py-0.5 text-[11px] font-bold text-white min-w-[20px]"
            aria-live="polite"
            aria-label={`${unreadCount} 条未读`}
          >
            {unreadCount}
          </span>
        )}
      </div>

      <ul className="space-y-2" role="list">
        {announcements.map((ann) => {
          const read = isRead(ann)
          const isOpen = expanded === ann.announcement_id

          return (
            <li key={ann.announcement_id} className="border-b last:border-b-0 pb-2 last:pb-0">
              <button
                type="button"
                onClick={() => handleToggle(ann.announcement_id, read)}
                aria-expanded={isOpen}
                aria-controls={`ann-body-${ann.announcement_id}`}
                className="w-full text-left flex items-start gap-2 group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded"
              >
                {/* Unread dot */}
                <span
                  className={[
                    'mt-1.5 h-2 w-2 shrink-0 rounded-full transition-colors',
                    read ? 'bg-gray-200' : 'bg-orange-500',
                  ].join(' ')}
                  aria-hidden="true"
                />

                <div className="flex-1 min-w-0">
                  <div className="flex items-baseline gap-1.5 flex-wrap">
                    {ann.pinned && (
                      <span className="text-[10px] font-medium text-amber-600 bg-amber-50 px-1 rounded">
                        置顶
                      </span>
                    )}
                    <span
                      className={[
                        'text-sm leading-snug',
                        read ? 'text-gray-600' : 'font-medium text-gray-900',
                      ].join(' ')}
                    >
                      {ann.title}
                    </span>
                  </div>
                  <p className="text-[11px] text-gray-400 mt-0.5">{formatDateShort(ann.created_at, true)}</p>
                </div>

                {/* Chevron */}
                <motion.span
                  animate={{ rotate: isOpen ? 90 : 0 }}
                  transition={prefersReduced ? { duration: 0 } : SPRING}
                  className="shrink-0 text-gray-400 text-xs mt-1"
                  aria-hidden="true"
                >
                  ›
                </motion.span>
              </button>

              <AnimatePresence initial={false}>
                {isOpen && (
                  <motion.div
                    id={`ann-body-${ann.announcement_id}`}
                    key="body"
                    initial={prefersReduced ? false : { height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={TWEEN}
                    className="overflow-hidden"
                  >
                    <p className="mt-2 pl-4 text-sm text-gray-700 whitespace-pre-wrap leading-relaxed">
                      {ann.body_md}
                    </p>
                  </motion.div>
                )}
              </AnimatePresence>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

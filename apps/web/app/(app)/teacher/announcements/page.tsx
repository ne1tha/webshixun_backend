'use client'

/**
 * Teacher Announcement Center  /teacher/announcements
 *
 * Features:
 *   - Select course (teacher's courses)
 *   - Compose announcement: title + Markdown body + optional pin
 *   - Publish (POST /api/lms/classroom/announcements)
 *   - List all announcements for selected course
 *   - Per-announcement unread count is not shown here (teacher sees all)
 *
 * API contracts (lms-api.yaml):
 *   POST /classroom/announcements  → { announcement_id, created_at }
 *   GET  /classroom/announcements?course_id=…  → AnnouncementListResponse
 *
 * Motion: system-initiated = tween; user-gesture = spring
 * WCAG: aria-live on publish result, aria-busy on loading state
 */

import { useEffect, useReducer, useCallback } from 'react'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import { useUserStore } from '@/lib/store'
import { lmsApi } from '@/lib/api/lms'
import type { Course, Announcement } from '@/lib/types/lms'
import { formatDateShort } from '@/lib/utils/date'

const TWEEN = { type: 'tween', ease: [0, 0, 0.2, 1], duration: 0.2 } as const
const SPRING = { type: 'spring', stiffness: 380, damping: 28 } as const

const MAX_TITLE = 200
const MAX_BODY = 10000

// ── State ──────────────────────────────────────────────────────────────────
interface PageState {
  phase: 'loading' | 'ready' | 'error'
  courses: Course[]
  selectedCourseId: string | null
  announcements: Announcement[]
  listLoading: boolean
  // form
  title: string
  bodyMd: string
  pinned: boolean
  publishing: boolean
  publishResult: null | { ok: true; announcement_id: string } | { ok: false; msg: string }
  error: string | null
}

type Action =
  | { type: 'LOADED'; courses: Course[] }
  | { type: 'ERROR'; msg: string }
  | { type: 'SELECT_COURSE'; courseId: string }
  | { type: 'ANNOUNCEMENTS_LOADED'; announcements: Announcement[] }
  | { type: 'LIST_LOADING'; value: boolean }
  | { type: 'SET_TITLE'; value: string }
  | { type: 'SET_BODY'; value: string }
  | { type: 'SET_PINNED'; value: boolean }
  | { type: 'PUBLISHING' }
  | { type: 'PUBLISHED'; announcement_id: string; announcement: Announcement }
  | { type: 'PUBLISH_ERROR'; msg: string }
  | { type: 'CLEAR_RESULT' }

function init(): PageState {
  return {
    phase: 'loading',
    courses: [],
    selectedCourseId: null,
    announcements: [],
    listLoading: false,
    title: '',
    bodyMd: '',
    pinned: false,
    publishing: false,
    publishResult: null,
    error: null,
  }
}

function reducer(s: PageState, a: Action): PageState {
  switch (a.type) {
    case 'LOADED':
      return { ...s, phase: 'ready', courses: a.courses }
    case 'ERROR':
      return { ...s, phase: 'error', error: a.msg }
    case 'SELECT_COURSE':
      return { ...s, selectedCourseId: a.courseId, announcements: [], publishResult: null }
    case 'ANNOUNCEMENTS_LOADED':
      return { ...s, announcements: a.announcements, listLoading: false }
    case 'LIST_LOADING':
      return { ...s, listLoading: a.value }
    case 'SET_TITLE':
      return { ...s, title: a.value.slice(0, MAX_TITLE) }
    case 'SET_BODY':
      return { ...s, bodyMd: a.value.slice(0, MAX_BODY) }
    case 'SET_PINNED':
      return { ...s, pinned: a.value }
    case 'PUBLISHING':
      return { ...s, publishing: true, publishResult: null }
    case 'PUBLISHED':
      return {
        ...s,
        publishing: false,
        title: '',
        bodyMd: '',
        pinned: false,
        publishResult: { ok: true, announcement_id: a.announcement_id },
        // Prepend to list
        announcements: [a.announcement, ...s.announcements],
      }
    case 'PUBLISH_ERROR':
      return { ...s, publishing: false, publishResult: { ok: false, msg: a.msg } }
    case 'CLEAR_RESULT':
      return { ...s, publishResult: null }
    default:
      return s
  }
}

export default function TeacherAnnouncementsPage() {
  const user = useUserStore((s) => s.user)
  const prefersReduced = useReducedMotion()
  const [s, dispatch] = useReducer(reducer, undefined, init)

  // Load teacher's courses
  useEffect(() => {
    if (!user) return
    lmsApi.getCourses()
      .then((cs) => dispatch({ type: 'LOADED', courses: cs }))
      .catch((e: unknown) => dispatch({ type: 'ERROR', msg: e instanceof Error ? e.message : '加载失败' }))
  }, [user])

  // Load announcements when course changes
  const loadAnnouncements = useCallback((courseId: string) => {
    dispatch({ type: 'LIST_LOADING', value: true })
    lmsApi.listAnnouncements(courseId)
      .then((res) => dispatch({ type: 'ANNOUNCEMENTS_LOADED', announcements: res.announcements }))
      .catch(() => dispatch({ type: 'LIST_LOADING', value: false }))
  }, [])

  useEffect(() => {
    if (s.selectedCourseId) loadAnnouncements(s.selectedCourseId)
  }, [s.selectedCourseId, loadAnnouncements])

  async function handlePublish() {
    if (!s.selectedCourseId || !s.title.trim() || !s.bodyMd.trim() || s.publishing) return
    dispatch({ type: 'PUBLISHING' })
    try {
      const res = await lmsApi.createAnnouncement({
        course_id: s.selectedCourseId,
        title: s.title.trim(),
        body_md: s.bodyMd.trim(),
        pinned: s.pinned,
      })
      const announcement: Announcement = {
        announcement_id: res.announcement_id,
        course_id: s.selectedCourseId,
        title: s.title.trim(),
        body_md: s.bodyMd.trim(),
        pinned: s.pinned,
        created_at: res.created_at,
        read_at: res.created_at, // teacher = always "read"
      }
      dispatch({ type: 'PUBLISHED', announcement_id: res.announcement_id, announcement })
      // Auto-clear success toast after 4s
      setTimeout(() => dispatch({ type: 'CLEAR_RESULT' }), 4000)
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : '发布失败，请重试'
      dispatch({ type: 'PUBLISH_ERROR', msg })
    }
  }

  const canPublish = Boolean(
    s.selectedCourseId &&
    s.title.trim() &&
    s.bodyMd.trim() &&
    !s.publishing
  )

  if (s.phase === 'loading') {
    return (
      <div className="flex items-center justify-center min-h-[200px]">
        <span className="text-sm text-gray-400">加载中…</span>
      </div>
    )
  }

  if (s.phase === 'error') {
    return (
      <div className="p-6 text-sm text-red-600" role="alert">
        {s.error ?? '加载失败'}
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-8 space-y-8">
      <h1 className="text-xl font-bold text-gray-900">课程公告</h1>

      {/* Course selector */}
      <section aria-label="选择课程">
        <label htmlFor="course-select" className="block text-sm font-medium text-gray-700 mb-1">
          课程
        </label>
        <select
          id="course-select"
          value={s.selectedCourseId ?? ''}
          onChange={(e) => dispatch({ type: 'SELECT_COURSE', courseId: e.target.value })}
          className="w-full rounded border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-orange-500"
        >
          <option value="">— 选择课程 —</option>
          {s.courses.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
      </section>

      {/* Compose form */}
      <AnimatePresence>
        {s.selectedCourseId && (
          <motion.section
            key="compose"
            initial={prefersReduced ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={TWEEN}
            aria-label="发布新公告"
            className="space-y-4 rounded-xl border bg-white p-5 shadow-sm"
          >
            <h2 className="text-sm font-semibold text-gray-800">发布新公告</h2>

            {/* Title */}
            <div>
              <label htmlFor="ann-title" className="block text-xs font-medium text-gray-600 mb-1">
                标题
                <span className="ml-0.5 text-red-500" aria-hidden="true">*</span>
                <span className="ml-1 text-gray-400">({s.title.length}/{MAX_TITLE})</span>
              </label>
              <input
                id="ann-title"
                type="text"
                value={s.title}
                onChange={(e) => dispatch({ type: 'SET_TITLE', value: e.target.value })}
                placeholder="公告标题"
                maxLength={MAX_TITLE}
                className="w-full rounded border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
              />
            </div>

            {/* Body */}
            <div>
              <label htmlFor="ann-body" className="block text-xs font-medium text-gray-600 mb-1">
                内容（Markdown）
                <span className="ml-0.5 text-red-500" aria-hidden="true">*</span>
                <span className="ml-1 text-gray-400">({s.bodyMd.length}/{MAX_BODY})</span>
              </label>
              <textarea
                id="ann-body"
                value={s.bodyMd}
                onChange={(e) => dispatch({ type: 'SET_BODY', value: e.target.value })}
                placeholder="支持 Markdown 格式…"
                rows={6}
                maxLength={MAX_BODY}
                className="w-full rounded border border-gray-300 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-orange-500 resize-y"
              />
            </div>

            {/* Pinned toggle */}
            <label className="flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={s.pinned}
                onChange={(e) => dispatch({ type: 'SET_PINNED', value: e.target.checked })}
                className="rounded border-gray-300 text-orange-600 focus:ring-orange-500"
              />
              <span className="text-sm text-gray-700">置顶（固定在公告列表顶部）</span>
            </label>

            {/* Submit */}
            <div className="flex items-center gap-3">
              <motion.button
                type="button"
                onClick={() => void handlePublish()}
                disabled={!canPublish}
                aria-busy={s.publishing}
                aria-disabled={!canPublish}
                {...(canPublish && !prefersReduced ? { whileTap: { scale: 0.97 } } : {})}
                transition={SPRING}
                className={[
                  'rounded px-4 py-2 text-sm font-medium transition-colors',
                  canPublish
                    ? 'bg-[#D97000] text-white hover:bg-[#b85f00]'
                    : 'bg-gray-100 text-gray-400 cursor-not-allowed',
                ].join(' ')}
              >
                {s.publishing ? '发布中…' : '发布公告'}
              </motion.button>

              {/* Toast result */}
              <AnimatePresence>
                {s.publishResult && (
                  <motion.span
                    key="toast"
                    initial={prefersReduced ? false : { opacity: 0, x: 8 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -8 }}
                    transition={TWEEN}
                    role="status"
                    aria-live="polite"
                    className={[
                      'text-sm font-medium',
                      s.publishResult.ok ? 'text-green-700' : 'text-red-600',
                    ].join(' ')}
                  >
                    {s.publishResult.ok ? '公告已发布' : s.publishResult.msg}
                  </motion.span>
                )}
              </AnimatePresence>
            </div>
          </motion.section>
        )}
      </AnimatePresence>

      {/* Announcements list */}
      <AnimatePresence>
        {s.selectedCourseId && (
          <motion.section
            key="list"
            initial={prefersReduced ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={TWEEN}
            aria-label="已发布公告"
          >
            <h2 className="text-sm font-semibold text-gray-800 mb-3">
              已发布公告
              {s.listLoading && (
                <span className="ml-2 text-xs text-gray-400">加载中…</span>
              )}
            </h2>

            {!s.listLoading && s.announcements.length === 0 && (
              <div className="rounded-lg border-2 border-dashed border-gray-200 p-8 text-center">
                <p className="text-sm text-gray-500">该课程还没有公告</p>
                <p className="mt-1 text-xs text-gray-400">发布第一条公告后，学生在课程仪表盘可看到</p>
              </div>
            )}

            <ul className="space-y-3">
              {s.announcements.map((ann) => (
                <AnnouncementRow key={ann.announcement_id} announcement={ann} prefersReduced={!!prefersReduced} />
              ))}
            </ul>
          </motion.section>
        )}
      </AnimatePresence>
    </div>
  )
}

function AnnouncementRow({
  announcement: ann,
  prefersReduced,
}: {
  announcement: Announcement
  prefersReduced: boolean
}) {
  return (
    <motion.li
      initial={prefersReduced ? false : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: 'tween', ease: [0, 0, 0.2, 1], duration: 0.18 }}
      className="flex items-start gap-3 rounded-lg border bg-white p-4 shadow-sm"
    >
      {ann.pinned && (
        <span
          className="mt-0.5 shrink-0 rounded bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-700"
          aria-label="置顶公告"
        >
          置顶
        </span>
      )}
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-gray-900 truncate" title={ann.title}>{ann.title}</p>
        <p className="mt-0.5 text-xs text-gray-400">{formatDateShort(ann.created_at, true)}</p>
        <p className="mt-1.5 text-xs text-gray-600 line-clamp-2 whitespace-pre-wrap">{ann.body_md}</p>
      </div>
    </motion.li>
  )
}

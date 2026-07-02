'use client'

import { useEffect, useState, useRef, useCallback } from 'react'
import Link from 'next/link'
import { motion, AnimatePresence } from 'framer-motion'
import { AlertTriangle, Ban, X } from 'lucide-react'
import { useUserStore, useDashboardStore } from '@/lib/store'
import { platformApi } from '@/lib/api/platform'
import { lmsApi } from '@/lib/api/lms'
import { communityApi } from '@/lib/api/community'
import { aiTutorApi } from '@/lib/api/ai-tutor'
import { KcMasterySection } from '@/components/dashboard/KcMasterySection'
import { CourseProgressList, type CourseProgressItem } from '@/components/dashboard/CourseProgressList'
import { AnnouncementsPanel } from '@/components/dashboard/AnnouncementsPanel'
import { DashboardWeaknessRow, type WeakKcEntry } from '@/components/ai/KcWeaknessIndicators'
import type { LearnerState } from '@/lib/types/platform'
import type { Course, Task, Submission } from '@/lib/types/lms'
import type { Resource, TrustBadgeType } from '@/lib/types/community'

// ─── tween easing (system-initiated) ───────────────────────────────────────
const TWEEN_DECELERATE = { type: 'tween', ease: [0, 0, 0.2, 1], duration: 0.25 } as const
// ─── spring easing (user-gesture) ──────────────────────────────────────────
const SPRING_GESTURE = { type: 'spring', stiffness: 360, damping: 30 } as const

const FALLBACK_COURSE_ID = ''
const READ_NOTIFS_KEY = 'read_notifications'

// ─── Attendance banner helpers ──────────────────────────────────────────────

function bannerDismissKey(): string {
  const d = new Date()
  return `att_dash_banner_dismissed_${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function isBannerDismissedToday(): boolean {
  try { return localStorage.getItem(bannerDismissKey()) === '1' } catch { return false }
}
function markBannerDismissedToday(): void {
  try { localStorage.setItem(bannerDismissKey(), '1') } catch { /* ignore */ }
}

// ── Schedule formatter — G-web-ux.md §2.1 "周一/周三 08:00" ─────────────────
const DAY_LABEL: Record<number, string> = { 1: '周一', 2: '周二', 3: '周三', 4: '周四', 5: '周五', 6: '周六', 7: '周日', 0: '周日' }

function formatScheduleLabel(slots: Array<{ day_of_week: number; start_time: string }> | undefined): string | undefined {
  if (!slots || slots.length === 0) return undefined
  const days = slots.map((s) => DAY_LABEL[s.day_of_week] ?? '').filter(Boolean)
  const time = slots[0]!.start_time.slice(0, 5) // "HH:MM"
  return `${days.join('/')} ${time}`
}

/**
 * AttendanceBannerSection
 *
 * G-web-ux.md §2.1 + Phase3§3.1
 *
 * Loads the student's enrollments and checks attendance rates.
 * Shows:
 *   - Orange pre-warning banner (attendance 75%–80%) with AlertTriangle, closeable (daily)
 *   - Red banned banner (is_exam_banned) with Ban icon, not closeable
 *
 * Positioned at the very top of the dashboard, above all other cards.
 * Uses StudentCourseEnrollment.attendance_rate + is_exam_banned — no extra API call needed.
 */
function AttendanceBannerSection() {
  const user = useUserStore((s) => s.user)
  const [bannedEntry, setBannedEntry] = useState<{
    course_id: string; course_name: string; section_code: string
    attendance_rate: number
  } | null>(null)
  const [warningEntry, setWarningEntry] = useState<{
    course_id: string; course_name: string; section_code: string
    attendance_rate: number; sessions_until_ban: number; threshold: number
  } | null>(null)
  const [dismissed, setDismissed] = useState(false)

  useEffect(() => {
    setDismissed(isBannerDismissedToday())
  }, [])

  useEffect(() => {
    if (!user) return
    let cancelled = false

    void (async () => {
      try {
        const enrollRes = await lmsApi.getStudentEnrollments()
        if (cancelled) return
        const active = enrollRes.data.filter((e) => e.status === 'enrolled')

        // Check for banned state first
        const banned = active.find((e) => e.is_exam_banned) ?? null
        if (banned) {
          setBannedEntry({
            course_id: banned.course_id,
            course_name: banned.section_name ?? banned.section_code ?? '课程',
            section_code: banned.section_code,
            attendance_rate: banned.attendance_rate,
          })
          return
        }

        // Check for warning zone (≤ 80% attendance)
        const THRESHOLD = 0.75
        const WARNING_THRESHOLD = THRESHOLD + 0.05  // 80%
        const warn = active.find((e) => e.attendance_rate <= WARNING_THRESHOLD) ?? null
        if (warn) {
          // Calculate sessions until ban: present / (total+x) = threshold => x = present/threshold - total
          // We don't have total_sessions directly in enrollment; use attendance_rate to estimate
          // attendance_rate = present/total, assume total = min 16 sessions if unknown
          // Use a simplified calc: show "再缺 N 次" based on rate gap
          const ASSUMED_TOTAL = 20 // conservative assumption
          const present = Math.round(warn.attendance_rate * ASSUMED_TOTAL)
          const allowedMore = Math.max(0, Math.floor(present / THRESHOLD) - ASSUMED_TOTAL)
          setWarningEntry({
            course_id: warn.course_id,
            course_name: warn.section_name ?? warn.section_code ?? '课程',
            section_code: warn.section_code,
            attendance_rate: warn.attendance_rate,
            sessions_until_ban: allowedMore,
            threshold: THRESHOLD,
          })
        }
      } catch {
        // Non-fatal: dashboard degrades gracefully if attendance API is unavailable
      }
    })()

    return () => { cancelled = true }
  }, [user])

  if (!bannedEntry && (!warningEntry || dismissed)) return null

  return (
    <AnimatePresence>
      <motion.div
        key={bannedEntry ? 'banned' : 'warning'}
        initial={{ opacity: 0, height: 0 }}
        animate={{ opacity: 1, height: 'auto' }}
        exit={{ opacity: 0, height: 0 }}
        transition={{ type: 'tween', ease: [0, 0, 0.2, 1], duration: 0.15 }}
        className="overflow-hidden mb-4"
      >
        {bannedEntry ? (
          // ── Red banned banner — no close button ──────────────────────────
          // G-web-ux.md Phase3§3.1: bg #FFF1F2 border #F87171 h 56px, Ban icon #DC2626, no close
          <div
            role="alert"
            aria-live="assertive"
            className="flex items-center gap-3 rounded"
            style={{ backgroundColor: '#FFF1F2', border: '1px solid #F87171', minHeight: 56, padding: '18px 16px' }}
          >
            <Ban className="h-4 w-4 shrink-0 text-[#DC2626]" aria-hidden="true" />
            <span className="flex-1 text-[14px] text-[#431407] leading-relaxed">
              你已被标记为不得参加本学期{' '}
              <strong>{bannedEntry.course_name}</strong>{' '}
              考试，当前出勤率{' '}
              {Math.round(bannedEntry.attendance_rate * 100)}%。如有疑问，请联系任课教师。
              {' '}
              <Link
                href={`/courses/${bannedEntry.course_id}/attendance`}
                className="text-[#2563EB] underline font-medium"
              >
                查看出勤记录
              </Link>
            </span>
          </div>
        ) : warningEntry ? (
          // ── Orange warning banner — closeable (daily) ────────────────────
          // G-web-ux.md Phase3§3.1: bg #FFF7ED border #FDBA74 h 48px, AlertTriangle #F97316, X closeable
          <div
            role="status"
            aria-live="polite"
            className="flex items-center gap-3 rounded"
            style={{ backgroundColor: '#FFF7ED', border: '1px solid #FDBA74', minHeight: 48, padding: '14px 16px' }}
          >
            <AlertTriangle className="h-4 w-4 shrink-0 text-[#F97316]" aria-hidden="true" />
            <span className="flex-1 text-[14px] text-[#431407]">
              <strong>{warningEntry.course_name}</strong>{' '}
              出勤率 {Math.round(warningEntry.attendance_rate * 100)}%，再缺{' '}
              {warningEntry.sessions_until_ban} 次将低于禁考线（{Math.round(warningEntry.threshold * 100)}%）。
              {' '}
              <Link
                href={`/courses/${warningEntry.course_id}/attendance`}
                className="text-[#2563EB] underline font-medium"
              >
                查看出勤记录
              </Link>
            </span>
            <button
              type="button"
              aria-label="今天不再提示"
              onClick={() => {
                markBannerDismissedToday()
                setDismissed(true)
              }}
              className="shrink-0 h-8 w-8 flex items-center justify-center rounded text-[#78350F] hover:bg-[#FED7AA] transition-colors"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        ) : null}
      </motion.div>
    </AnimatePresence>
  )
}

// ─── Skeleton ──────────────────────────────────────────────────────────────
function DashboardSkeleton() {
  return (
    <div className="grid gap-4 lg:grid-cols-2" aria-busy="true" aria-label="加载中">
      {[0, 1, 2].map((i) => (
        <div key={i} className="rounded-lg border bg-white p-4 shadow-sm animate-pulse">
          <div className="h-4 w-1/3 rounded bg-gray-200 mb-3" />
          <div className="h-3 w-full rounded bg-gray-100 mb-2" />
          <div className="h-3 w-2/3 rounded bg-gray-100" />
        </div>
      ))}
    </div>
  )
}

// ─── Types ─────────────────────────────────────────────────────────────────
interface DueReview {
  kc_id: string
  kc_name: string
  due_at: string
  stability: number
  retrievability: number
  review_question: string
}

interface CourseTaskData {
  course: Course
  tasks: Task[]
  /** Per-task submissions, built once — no second fetch */
  submissionsByTask: Map<string, Submission[]>
}

interface DashboardData {
  learnerState: LearnerState | null
  courses: Course[]
  /** All submissions flat (single source derived from submissionsByTask) */
  submissions: Submission[]
  /** Per-task submissions — single source of truth, no duplicate fetches */
  submissionsByTask: Map<string, Submission[]>
  tasksById: Map<string, Task>
  courseById: Map<string, Course>
  /** Ordered task list across courses — used by ContinueLastCTA to find next task
   *  in defined course/task order rather than Map iteration order. */
  orderedCourseTaskData: CourseTaskData[]
  courseProgressItems: CourseProgressItem[]
  dueReviews: DueReview[]
  recentResources: Resource[]
  /** Student's own resources awaiting teacher review */
  pendingContributions: Resource[]
  platformHasCourses: boolean
  /** Recent unread announcements for the primary course — used in notifications panel */
  recentAnnouncements: Array<{ announcement_id: string; title: string; course_id: string; created_at: string }>
  /** Recently approved community resources (last 48h) — surfaced as notifications */
  recentApprovedResources: Array<{ resource_id: string; title: string; created_at: string }>
  /** Courses where student is enrolled but has not selected a section (section_id is null/empty) */
  coursesWithoutSection: Array<{ course_id: string; course_name: string }>
}

// ─── Streak calculation ─────────────────────────────────────────────────────
function calcStreak(submissions: Submission[]): number {
  if (submissions.length === 0) return 0
  const days = new Set(submissions.map((s) => s.submitted_at.slice(0, 10)))
  const today = new Date()
  let streak = 0
  for (let i = 0; i < 365; i++) {
    const d = new Date(today)
    d.setDate(d.getDate() - i)
    if (days.has(d.toISOString().slice(0, 10))) {
      streak++
    } else {
      break
    }
  }
  return streak
}

// ─── Deadline helpers ───────────────────────────────────────────────────────
function formatCountdown(ms: number): string {
  if (ms <= 0) return '00:00:00'
  const totalSec = Math.floor(ms / 1000)
  const h = Math.floor(totalSec / 3600)
  const m = Math.floor((totalSec % 3600) / 60)
  const s = totalSec % 60
  return [h, m, s].map((v) => String(v).padStart(2, '0')).join(':')
}

interface DeadlineTask {
  task: Task
  course: Course | undefined
  tier: 'A' | 'B' | 'overdue'
  deadlineMs: number
}

function buildDeadlineTasks(
  courseTaskData: CourseTaskData[],
  submissionsByTask: Map<string, Submission[]>
): DeadlineTask[] {
  const now = Date.now()
  const result: DeadlineTask[] = []
  for (const { course, tasks } of courseTaskData) {
    for (const task of tasks) {
      if (!task.deadline) continue
      const taskSubs = submissionsByTask.get(task.id) ?? []
      if (taskSubs.some((s) => s.status === 'graded' || s.status === 'returned')) continue
      const dlMs = new Date(task.deadline).getTime()
      const diff = dlMs - now
      let tier: 'A' | 'B' | 'overdue'
      if (diff < 0) {
        tier = 'overdue'
      } else if (diff <= 24 * 3600 * 1000) {
        tier = 'A'
      } else if (diff <= 7 * 24 * 3600 * 1000) {
        tier = 'B'
      } else {
        continue
      }
      result.push({ task, course, tier, deadlineMs: dlMs })
    }
  }
  const TIER_ORDER: Record<'overdue' | 'A' | 'B', number> = { overdue: 0, A: 1, B: 2 }
  result.sort((a, b) => {
    const td = TIER_ORDER[a.tier] - TIER_ORDER[b.tier]
    return td !== 0 ? td : a.deadlineMs - b.deadlineMs
  })
  return result
}

// ─── Continue CTA — Bug fix ②: points to first task with no graded/returned submission
function formatRelativeHours(isoDate: string): string {
  const diffMs = Date.now() - new Date(isoDate).getTime()
  const hours = Math.floor(diffMs / 3600_000)
  if (hours < 1) return '刚刚'
  if (hours < 24) return `${hours} 小时前`
  return `${Math.floor(hours / 24)} 天前`
}

interface ContinueLastCTAProps {
  /** Ordered course+task data — preserves API response order (course enrollment order,
   *  tasks in server-defined index order). Fixes Fix ④: replaced Map iteration which
   *  does not guarantee order, with explicit iteration over rawCourseTaskData arrays. */
  orderedCourseTaskData: CourseTaskData[]
  submissionsByTask: Map<string, Submission[]>
  learnerState: LearnerState | null
  /** When true, show pulsing opacity ring while data is loading */
  loading?: boolean
}

// S14: Read saved learning position from localStorage
function getSavedPosition(): { task_id: string; code: string; video_sec: number; timestamp: number } | null {
  try {
    const raw = localStorage.getItem('learning_position')
    if (!raw) return null
    const pos = JSON.parse(raw) as { task_id: string; code: string; video_sec: number; timestamp: number }
    // Validate position has required fields
    if (!pos.task_id || typeof pos.timestamp !== 'number') return null
    // Expire positions older than 7 days
    if (Date.now() - pos.timestamp > 7 * 24 * 3600 * 1000) {
      localStorage.removeItem('learning_position')
      return null
    }
    return pos
  } catch {
    return null
  }
}

function ContinueLastCTA({ orderedCourseTaskData, submissionsByTask, learnerState, loading }: ContinueLastCTAProps) {
  // S14: Read saved position on mount
  const [savedPosition, setSavedPosition] = useState<{ task_id: string; code: string; video_sec: number; timestamp: number } | null>(null)
  useEffect(() => {
    setSavedPosition(getSavedPosition())
  }, [])

  // Loading state: pulsing opacity ring (CSS animation, not 3-dot bounce)
  // Design: CLAUDE.md E包前端 — "pulse透明度替代loading"
  if (loading) {
    return (
      <div className="rounded-lg border bg-white p-4 shadow-sm">
        <h2 className="text-base font-semibold text-gray-800 mb-3">继续学习</h2>
        <div className="flex items-center gap-3">
          {/* Pulsing opacity ring — tween (system-initiated) */}
          <div
            className="h-10 w-10 shrink-0 rounded-full border-2 border-orange-400"
            style={{ animation: 'pulse-opacity 1.4s ease-in-out infinite' }}
            aria-hidden="true"
          />
          <div className="flex flex-col gap-1.5 flex-1">
            <div className="h-3 w-3/4 rounded bg-gray-100 animate-pulse" />
            <div className="h-3 w-1/2 rounded bg-gray-100 animate-pulse" />
          </div>
        </div>
        <style>{`
          @keyframes pulse-opacity {
            0%, 100% { opacity: 1; }
            50% { opacity: 0.3; }
          }
        `}</style>
      </div>
    )
  }

  // S14: Check if saved position points to a valid task in orderedCourseTaskData
  let savedTask: Task | undefined
  let savedTaskCourse: Course | undefined
  if (savedPosition) {
    outer: for (const { course, tasks } of orderedCourseTaskData) {
      for (const task of tasks) {
        if (task.id === savedPosition.task_id) {
          savedTask = task
          savedTaskCourse = course
          break outer
        }
      }
    }
  }

  // Fix ④: iterate courses in API order, then tasks in their index order within each course.
  // This replaces the previous Map iteration: [...tasksById.values()].find() — Maps do preserve
  // insertion order in modern JS, but insertion order == per-course fetch order which is
  // arbitrary across concurrent fetches. Using rawCourseTaskData preserves the course order
  // from lmsApi.getCourses() and task order from lmsApi.getTasks() within each course.
  let nextTask: Task | undefined
  let nextTaskCourse: Course | undefined
  outer2: for (const { course, tasks } of orderedCourseTaskData) {
    for (const task of tasks) {
      const subs = submissionsByTask.get(task.id) ?? []
      if (!subs.some((s) => s.status === 'graded' || s.status === 'returned')) {
        nextTask = task
        nextTaskCourse = course
        break outer2
      }
    }
  }

  const allSubs = [...submissionsByTask.values()].flat()

  if (!nextTask) {
    if (allSubs.length === 0) {
      // Cold-start sub-branch A: enrolled in course(s) but ALL courses have zero published tasks.
      // Design source: E1-student-flow.md §场景1 冷启动 — "已加入课程但教师尚未发布任务".
      // Link to the first enrolled course page (not the course list) so the student can see
      // course details and check back when tasks are released.
      const enrolledWithNoTasks =
        orderedCourseTaskData.length > 0 &&
        orderedCourseTaskData.every((d) => d.tasks.length === 0)
      if (enrolledWithNoTasks) {
        const firstCourseId = orderedCourseTaskData[0]!.course.id
        const firstCourseName = orderedCourseTaskData[0]!.course.name
        return (
          <div className="rounded-lg border bg-white p-4 shadow-sm">
            <h2 className="text-base font-semibold text-gray-800 mb-3">继续学习</h2>
            <p className="text-sm text-gray-500 mb-1">
              你已加入课程「{firstCourseName}」。
            </p>
            <p className="text-sm text-gray-500 mb-3">
              课程暂无任务，等待教师发布。
            </p>
            <motion.div whileHover={{ scale: 1.03 }} transition={SPRING_GESTURE} className="inline-block">
              <Link
                href={`/courses/${firstCourseId}`}
                className="rounded-md bg-orange-600 px-5 py-2 text-sm font-medium text-white hover:bg-orange-700 inline-block"
              >
                查看课程详情
              </Link>
            </motion.div>
          </div>
        )
      }

      // Cold-start sub-branch B: no submissions and no enrolled courses — direct student to
      // course list. Per audit fix ②: "开始第一个任务" was a dead-end CTA because students
      // with no courses had nowhere to land. Link to /courses with actionable copy so students
      // know exactly what to do next.
      return (
        <div className="rounded-lg border bg-white p-4 shadow-sm">
          <h2 className="text-base font-semibold text-gray-800 mb-3">继续学习</h2>
          <p className="text-sm text-gray-500 mb-1">你还没有完成任何任务。</p>
          <p className="text-sm text-gray-500 mb-3">
            从课程列表中选一门课，进入第一个任务开始学习。
          </p>
          <motion.div whileHover={{ scale: 1.03 }} transition={SPRING_GESTURE} className="inline-block">
            <Link
              href="/courses"
              className="rounded-md bg-orange-600 px-5 py-2 text-sm font-medium text-white hover:bg-orange-700 inline-block"
            >
              选一门课开始
            </Link>
          </motion.div>
        </div>
      )
    }
    return (
      <div className="rounded-lg border bg-white p-4 shadow-sm">
        <h2 className="text-base font-semibold text-gray-800 mb-1">继续学习</h2>
        <p className="text-sm text-gray-500 mb-3">所有任务均已完成。</p>
        <motion.div whileHover={{ scale: 1.03 }} transition={SPRING_GESTURE} className="inline-block">
          <Link href="/courses" className="rounded-md bg-orange-600 px-5 py-2 text-sm font-medium text-white hover:bg-orange-700 inline-block">
            浏览更多课程
          </Link>
        </motion.div>
      </div>
    )
  }

  const latest = allSubs.length > 0
    ? allSubs.reduce((a, b) => new Date(a.submitted_at) > new Date(b.submitted_at) ? a : b)
    : null

  // Extract device type from learnerState.updated_at cross-device context
  // Design: E1-student-flow.md §7.3 "在 iPhone 上，1小时前"
  // Since LearnerState doesn't carry device_type explicitly, we infer from
  // updated_at recency as a proxy for "last active device" (the backend would
  // need to track this via video-events or xAPI actor metadata in production).
  // For now, we show generic "上次活跃" text as fallback.
  const lastActiveTime = learnerState?.updated_at ?? latest?.submitted_at
  const deviceHint = lastActiveTime ? formatRelativeHours(lastActiveTime) : null

  // S14: Prefer saved position if it exists and points to an incomplete task
  const taskToShow = savedTask ?? nextTask
  const courseToShow = savedTaskCourse ?? nextTaskCourse

  return (
    <div className="rounded-lg border bg-white p-4 shadow-sm">
      <h2 className="text-base font-semibold text-gray-800 mb-1">继续学习</h2>
      {savedTask && (
        <p className="text-xs text-orange-600 font-medium mb-1">
          上次未完成的任务
        </p>
      )}
      <p className="text-xs text-gray-500 mb-3">
        {savedTask ? '继续编写：' : '下一个任务：'}{taskToShow.title}
        {courseToShow && (
          <span className="ml-1 text-gray-400">·{courseToShow.name}</span>
        )}
        {deviceHint && (
          <span className="ml-2 text-gray-400">· 上次活跃 {deviceHint}</span>
        )}
      </p>
      <motion.div whileHover={{ scale: 1.03 }} transition={SPRING_GESTURE} className="inline-block">
        <Link
          href={savedTask ? `/tasks/${savedTask.id}?restore=1` : `/tasks/${taskToShow.id}`}
          className="rounded-md bg-orange-600 px-5 py-2 text-sm font-medium text-white hover:bg-orange-700 inline-block"
        >
          {savedTask ? '恢复进度' : `开始：${taskToShow.title}`}
        </Link>
      </motion.div>
    </div>
  )
}

// ─── Knowledge graph entry card ─────────────────────────────────────────────
function KnowledgeGraphEntryCard({ courseId }: { courseId: string }) {
  return (
    <div className="rounded-lg border bg-white p-4 shadow-sm">
      <div className="flex items-center gap-2 mb-2">
        <svg
          className="w-5 h-5 text-orange-600 shrink-0"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={1.5}
          aria-hidden="true"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M12 3c0 0-4 3-4 7 0 2.5 1.5 4.5 4 5.5 2.5-1 4-3 4-5.5 0-4-4-7-4-7z"
          />
          <path strokeLinecap="round" strokeLinejoin="round" d="M8.5 15.5C6 17 4 19 4 21h16c0-2-2-4-4.5-5.5" />
        </svg>
        <h2 className="text-base font-semibold text-gray-800">知识图谱</h2>
      </div>
      <p className="text-sm text-gray-500 mb-3">
        查看本课程的知识点关系网络，了解学习路径与掌握程度。
      </p>
      <motion.div whileHover={{ scale: 1.03 }} transition={SPRING_GESTURE} className="inline-block">
        <Link
          href={`/knowledge-graph/${courseId}`}
          className="rounded-md bg-orange-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-orange-700 inline-block"
        >
          打开知识图谱
        </Link>
      </motion.div>
    </div>
  )
}

// ─── FSRS due reviews — Bug fix ①: single block, replaces legacy FsrsReviewCard
function retrievabilityColor(r: number): string {
  if (r < 0.5) return 'bg-red-500'
  if (r < 0.7) return 'bg-amber-500'
  return 'bg-green-500'
}

function FsrsDueReviewSection({ dueReviews, weakKcItems }: {
  dueReviews: DueReview[]
  /** §4.3 本周建议加强 — max 2, qualitative only */
  weakKcItems?: WeakKcEntry[]
}) {
  return (
    <div className="rounded-lg border bg-white p-4 shadow-sm">
      <div className="flex items-center gap-2 mb-3">
        <h2 className="text-base font-semibold text-gray-800">每日复习</h2>
        {dueReviews.length > 0 && (
          <span className="inline-flex items-center justify-center rounded-full bg-orange-600 px-2 py-0.5 text-xs font-medium text-white min-w-[1.25rem]">
            {dueReviews.length}
          </span>
        )}
      </div>
      {dueReviews.length === 0 ? (
        <div>
          <p className="text-sm text-gray-500 mb-1">没有待复习的知识点。</p>
          <p className="text-sm text-gray-500 mb-3">完成任务后，系统会根据记忆曲线安排间隔复习。</p>
          <Link href="/courses" className="text-sm text-orange-600 hover:underline">浏览课程</Link>
        </div>
      ) : (
        <>
          <ul className="flex flex-col gap-2 mb-4">
            {dueReviews.map((item) => (
              <li key={item.kc_id} className="flex items-center gap-3">
                <span className="flex-1 text-sm text-gray-800 truncate" title={item.kc_name}>{item.kc_name}</span>
                <div
                  className="h-2 w-20 rounded-full bg-gray-100 overflow-hidden shrink-0"
                  role="progressbar"
                  aria-valuenow={Math.round(item.retrievability * 100)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={`${item.kc_name} 记忆保留率 ${Math.round(item.retrievability * 100)}%`}
                >
                  <div
                    className={`h-full ${retrievabilityColor(item.retrievability)} transition-[width]`}
                    style={{ width: `${item.retrievability * 100}%` }}
                  />
                </div>
                <span className="text-xs text-gray-400 w-8 text-right shrink-0">
                  {Math.round(item.retrievability * 100)}%
                </span>
              </li>
            ))}
          </ul>
          <div className="flex items-center justify-between">
            <Link href="/review" className="inline-block rounded-md bg-orange-600 px-4 py-1.5 text-sm text-white hover:bg-orange-700">
              开始复习
            </Link>
            {dueReviews.length >= 5 && (
              <Link
                href="/review"
                className="text-xs text-gray-500 hover:text-gray-700 underline"
              >
                全屏复习模式
              </Link>
            )}
          </div>
        </>
      )}
      {/* §4.3 本周建议加强 */}
      {weakKcItems && weakKcItems.length > 0 && (
        <DashboardWeaknessRow items={weakKcItems} />
      )}
    </div>
  )
}

// ─── Re-engagement: Daily goal progress bar ─────────────────────────────────
function DailyGoalCard({ submissions, weeklyGoal, noRealTasks }: { submissions: Submission[]; weeklyGoal: number; noRealTasks?: boolean }) {
  const today = new Date().toISOString().slice(0, 10)
  const todayCount = submissions.filter((s) => s.submitted_at.slice(0, 10) === today).length
  const pct = Math.min(100, Math.round((todayCount / weeklyGoal) * 100))
  const done = todayCount >= weeklyGoal

  return (
    <div className="rounded-lg border bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between mb-2">
        <h2 className="text-base font-semibold text-gray-800">今日目标</h2>
        {done && !noRealTasks && (
          <motion.span
            initial={{ scale: 0.8, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={TWEEN_DECELERATE}
            className="flex items-center gap-1 text-sm font-medium text-green-700"
            aria-label="今日目标已完成"
          >
            <svg className="w-4 h-4" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
              <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
            </svg>
            完成
          </motion.span>
        )}
      </div>
      <p className="text-xs text-gray-500 mb-2">今日提交 {todayCount} 个任务</p>
      <div
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={`今日目标完成进度 ${pct}%`}
        className="h-2 w-full rounded-full bg-gray-100"
      >
        <div
          className={`h-full rounded-full transition-[width] ${done ? 'bg-green-500' : 'bg-orange-500'}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      {noRealTasks && (
        <p className="mt-2 text-xs text-gray-400">暂无本周任务，有新任务时将在这里显示</p>
      )}
    </div>
  )
}

// ─── Re-engagement: Weekly completed stats card ──────────────────────────────
function WeeklyStatsCard({ submissions }: { submissions: Submission[] }) {
  const weekStart = Date.now() - 7 * 24 * 3600 * 1000
  const weeklyGraded = submissions.filter((s) => {
    const ts = new Date(s.submitted_at).getTime()
    return ts >= weekStart && (s.status === 'graded' || s.status === 'returned')
  }).length

  return (
    <div className="rounded-lg border bg-white p-4 shadow-sm flex items-center gap-4">
      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-orange-50" aria-hidden="true">
        <svg className="w-6 h-6 text-orange-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4M7.835 4.697a3.42 3.42 0 001.946-.806 3.42 3.42 0 014.438 0 3.42 3.42 0 001.946.806 3.42 3.42 0 013.138 3.138 3.42 3.42 0 00.806 1.946 3.42 3.42 0 010 4.438 3.42 3.42 0 00-.806 1.946 3.42 3.42 0 01-3.138 3.138 3.42 3.42 0 00-1.946.806 3.42 3.42 0 01-4.438 0 3.42 3.42 0 00-1.946-.806 3.42 3.42 0 01-3.138-3.138 3.42 3.42 0 00-.806-1.946 3.42 3.42 0 010-4.438 3.42 3.42 0 00.806-1.946 3.42 3.42 0 013.138-3.138z" />
        </svg>
      </div>
      <div>
        <p className="text-2xl font-bold text-gray-900 tabular-nums">{weeklyGraded}</p>
        <p className="text-sm text-gray-500">本周完成任务</p>
      </div>
    </div>
  )
}

// ─── Streak badge (inline, header area) ─────────────────────────────────────
function StreakBadge({ streak }: { streak: number }) {
  if (streak === 0) return null
  if (streak === 1) {
    // Design: educational-ux §empty-states — no励志文案; show factual status only.
    // "坚持就是胜利" is a Rule-of-Three motivational phrase; replaced with neutral copy.
    return (
      <span className="text-sm text-gray-500" aria-label="今日已学习">
        今日已学习
      </span>
    )
  }
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={TWEEN_DECELERATE}
      className="flex items-center gap-1.5 rounded-full border border-orange-200 bg-orange-50 px-3 py-1"
      aria-label={`连续学习 ${streak} 天`}
    >
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor"
        className="w-5 h-5 text-orange-500" aria-hidden="true">
        <path d="M12 2c0 6-6 8-6 13a6 6 0 0 0 12 0c0-5-6-7-6-13z" />
      </svg>
      <span className="text-sm font-semibold text-orange-700">{streak}</span>
      <span className="text-xs text-orange-600">天连续学习</span>
    </motion.div>
  )
}

// ─── Streak card (dashboard body, Duolingo-inspired) ────────────────────────
function StreakCard({ streak }: { streak: number }) {
  return (
    <div className="rounded-lg border bg-white p-4 shadow-sm flex items-center gap-4">
      <div
        className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-orange-50"
        aria-hidden="true"
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 24 24"
          fill="currentColor"
          className="w-6 h-6 text-orange-500"
        >
          <path d="M12 2c0 6-6 8-6 13a6 6 0 0 0 12 0c0-5-6-7-6-13z" />
        </svg>
      </div>
      <div>
        {streak === 0 ? (
          <>
            <p className="text-2xl font-bold text-gray-900 tabular-nums">0</p>
            <p className="text-sm text-gray-500">连续学习天数</p>
            <p className="text-xs text-gray-400 mt-0.5">完成今日任务即开始记录</p>
          </>
        ) : (
          <>
            <p
              className="text-2xl font-bold text-orange-600 tabular-nums"
              aria-label={`连续学习 ${streak} 天`}
            >
              {streak}
            </p>
            <p className="text-sm text-gray-500">
              {streak === 1 ? '今日已学习' : `连续学习 ${streak} 天`}
            </p>
          </>
        )}
      </div>
    </div>
  )
}

// ─── FSRS review compact banner ──────────────────────────────────────────────
// Inline card banner — not a modal. Shows when dueReviews > 0.
// Design: educational-ux §FSRS — "有 N 个知识点待复习" with direct CTA.
function FsrsReviewBanner({ count }: { count: number }) {
  if (count === 0) return null
  return (
    <motion.div
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={TWEEN_DECELERATE}
      className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 flex items-center justify-between gap-3"
      role="status"
    >
      <div className="flex items-center gap-2 min-w-0">
        {/* Clock icon — system-initiated, not user gesture */}
        <svg
          className="h-5 w-5 shrink-0 text-amber-600"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="10" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6l4 2" />
        </svg>
        <span className="text-sm font-medium text-amber-800">
          有 {count} 个知识点待复习
        </span>
      </div>
      <motion.div whileHover={{ scale: 1.03 }} transition={SPRING_GESTURE} className="shrink-0">
        <Link
          href="/review"
          className="rounded-md bg-amber-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-700 whitespace-nowrap"
        >
          立即复习 →
        </Link>
      </motion.div>
    </motion.div>
  )
}

// ─── Notifications ─────────────────────────────────────────────────────────
interface GradeNotificationItem {
  kind: 'grade'
  id: string
  submission: Submission
  taskId: string
  task: Task | undefined
}

interface AnnouncementNotificationItem {
  kind: 'announcement'
  id: string
  title: string
  courseId: string
  createdAt: string
}

interface ResourceNotificationItem {
  kind: 'resource_approved'
  id: string
  title: string
  resourceId: string
  createdAt: string
}

type DashboardNotifItem =
  | GradeNotificationItem
  | AnnouncementNotificationItem
  | ResourceNotificationItem

function getReadIds(): Set<string> {
  try {
    const raw = localStorage.getItem(READ_NOTIFS_KEY)
    if (!raw) return new Set()
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return new Set()
    return new Set(parsed as string[])
  } catch {
    return new Set()
  }
}

function addReadId(id: string): void {
  try {
    const ids = getReadIds()
    ids.add(id)
    localStorage.setItem(READ_NOTIFS_KEY, JSON.stringify([...ids]))
  } catch {
    // localStorage unavailable
  }
}

interface NotificationsPanelProps {
  gradeNotifs: Array<{ submission: Submission; taskId: string; task: Task | undefined }>
  announcements: Array<{ announcement_id: string; title: string; course_id: string; created_at: string }>
  approvedResources: Array<{ resource_id: string; title: string; created_at: string }>
}

function NotificationsSection({ gradeNotifs, announcements, approvedResources }: NotificationsPanelProps) {
  const [readIds, setReadIds] = useState<Set<string>>(() => new Set())
  useEffect(() => { setReadIds(getReadIds()) }, [])

  // Build unified notification list sorted by date, newest first
  const allNotifs: DashboardNotifItem[] = [
    ...gradeNotifs.map(({ submission, taskId, task }): GradeNotificationItem => ({
      kind: 'grade',
      id: `grade_${submission.submission_id}`,
      submission,
      taskId,
      task,
    })),
    ...announcements.map((ann): AnnouncementNotificationItem => ({
      kind: 'announcement',
      id: `ann_${ann.announcement_id}`,
      title: ann.title,
      courseId: ann.course_id,
      createdAt: ann.created_at,
    })),
    ...approvedResources.map((r): ResourceNotificationItem => ({
      kind: 'resource_approved',
      id: `res_${r.resource_id}`,
      title: r.title,
      resourceId: r.resource_id,
      createdAt: r.created_at,
    })),
  ].sort((a, b) => {
    const tsA = a.kind === 'grade' ? a.submission.submitted_at : a.createdAt
    const tsB = b.kind === 'grade' ? b.submission.submitted_at : b.createdAt
    return new Date(tsB).getTime() - new Date(tsA).getTime()
  })

  const unreadCount = allNotifs.filter((n) => !readIds.has(n.id)).length

  const handleClick = useCallback((id: string) => {
    addReadId(id)
    setReadIds((prev) => new Set([...prev, id]))
  }, [])

  if (allNotifs.length === 0) return null

  const displayed = allNotifs.slice(0, 5)

  return (
    <div className="rounded-lg border bg-white p-4 shadow-sm">
      <div className="flex items-center gap-2 mb-3">
        {/* Bell icon */}
        <svg
          className="w-4 h-4 text-gray-500 shrink-0"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
          aria-hidden="true"
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6 6 0 10-12 0v3.159c0 .538-.214 1.055-.595 1.437L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
        </svg>
        <h2 className="text-base font-semibold text-gray-800">最新通知</h2>
        {unreadCount > 0 && (
          <span
            className="inline-flex items-center justify-center rounded-full bg-orange-500 px-2 py-0.5 text-xs font-medium text-white min-w-[1.25rem]"
            aria-live="polite"
            aria-label={`${unreadCount} 条未读`}
          >
            {unreadCount}
          </span>
        )}
      </div>
      <ul className="flex flex-col gap-1.5 mb-3">
        {displayed.map((notif) => {
          const isRead = readIds.has(notif.id)

          if (notif.kind === 'grade') {
            const { submission, taskId, task } = notif
            return (
              <motion.li
                key={notif.id}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={TWEEN_DECELERATE}
              >
                <Link
                  href={`/tasks/${taskId}`}
                  onClick={() => handleClick(notif.id)}
                  className={`flex items-center justify-between rounded px-3 py-2 transition-colors ${
                    isRead ? 'bg-gray-50 hover:bg-gray-100' : 'bg-orange-50 hover:bg-orange-100'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {!isRead && (
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-orange-500" aria-hidden="true" />
                    )}
                    <div className="flex flex-col min-w-0">
                      <span className="text-sm font-medium text-gray-800 truncate" title={`${task?.title ?? taskId} 已批改`}>
                        {task?.title ?? taskId} 已批改
                      </span>
                      {submission.ai_score !== null && (
                        <span className="text-xs text-gray-500">得分 {submission.ai_score}</span>
                      )}
                    </div>
                  </div>
                  <span className="text-xs text-gray-400 ml-2 shrink-0">
                    {formatRelativeHours(submission.submitted_at)}
                  </span>
                </Link>
              </motion.li>
            )
          }

          if (notif.kind === 'announcement') {
            return (
              <motion.li
                key={notif.id}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={TWEEN_DECELERATE}
              >
                <Link
                  href={`/courses/${notif.courseId}`}
                  onClick={() => handleClick(notif.id)}
                  className={`flex items-center justify-between rounded px-3 py-2 transition-colors ${
                    isRead ? 'bg-gray-50 hover:bg-gray-100' : 'bg-blue-50 hover:bg-blue-100'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {!isRead && (
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-blue-500" aria-hidden="true" />
                    )}
                    <div className="flex flex-col min-w-0">
                      <span className="text-sm font-medium text-gray-800 truncate">
                        公告：{notif.title}
                      </span>
                    </div>
                  </div>
                  <span className="text-xs text-gray-400 ml-2 shrink-0">
                    {formatRelativeHours(notif.createdAt)}
                  </span>
                </Link>
              </motion.li>
            )
          }

          // resource_approved
          return (
            <motion.li
              key={notif.id}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={TWEEN_DECELERATE}
            >
              <Link
                href={`/resources/${notif.resourceId}`}
                onClick={() => handleClick(notif.id)}
                className={`flex items-center justify-between rounded px-3 py-2 transition-colors ${
                  isRead ? 'bg-gray-50 hover:bg-gray-100' : 'bg-green-50 hover:bg-green-100'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  {!isRead && (
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-green-500" aria-hidden="true" />
                  )}
                  <div className="flex flex-col min-w-0">
                    <span className="text-sm font-medium text-gray-800 truncate">
                      资源已审核：{notif.title}
                    </span>
                  </div>
                </div>
                <span className="text-xs text-gray-400 ml-2 shrink-0">
                  {formatRelativeHours(notif.createdAt)}
                </span>
              </Link>
            </motion.li>
          )
        })}
      </ul>
      <div className="flex items-center justify-between">
        {allNotifs.length > 5 && (
          <span className="text-xs text-gray-400">另有 {allNotifs.length - 5} 条通知</span>
        )}
        <Link
          href="/notifications"
          className="ml-auto text-xs text-orange-600 hover:underline font-medium"
        >
          所有通知 →
        </Link>
      </div>
    </div>
  )
}

// ─── Personalized recommendation card ──────────────────────────────────────
// Shows resources linked to weak KCs using related_kcs UUID matching.
// Design source: platform-api.yaml §LearnerState (kcMastery + fsrs_cards) +
// community-api.yaml §Resource.related_kcs (uuid array, B3 resource.related_kcs JSONB).
//
// Matching strategy (two-phase, no extra API calls):
//   Phase 1 (precise): collect weak KC uuids from learnerState.fsrs_cards
//   (retrievability < 0.6), intersect with resource.related_kcs (uuid array).
//   Phase 2 (fallback): if no uuid-matched resources, fall back to approved
//   resources sorted by trust_level desc (teacher content first).
//   Video resources for weak KCs get a distinct "观看 →" CTA per audit requirement.
interface RecommendationCardProps {
  learnerState: LearnerState | null
  recentResources: Resource[]
  primaryCourseId: string
}

function RecommendationCard({ learnerState, recentResources, primaryCourseId }: RecommendationCardProps) {
  const kcMastery = learnerState?.kcMastery ?? {}
  const fsrsCards = learnerState?.fsrs_cards ?? {}
  const user = useUserStore((s) => s.user)

  // XAI explain-recommendation: keyed by resource_id → { loading, text, masteryDelta }
  const [xaiState, setXaiState] = useState<Record<string, { loading: boolean; text: string | null; masteryDelta: number | null }>>({})

  // Adaptive recommendation from /adaptive/next-difficulty API.
  // Called once per mount for the weakest KC; result displayed as a banner
  // above the resource list. Error → silently stay null (non-blocking).
  const [adaptiveRec, setAdaptiveRec] = useState<{
    recommendation: 'continue' | 'skip' | 'reinforce' | 'revisit' | 'challenge'
    flow_status: 'in_zone' | 'too_easy' | 'too_hard'
    success_rate_recent: number
    kc_id: string
  } | null>(null)

  useEffect(() => {
    if (!user) return
    // Pick the weakest KC UUID from fsrsCards as the target KC
    const weakEntries = Object.entries(fsrsCards)
      .filter(([, card]) => card.retrievability < 0.6)
      .sort(([, a], [, b]) => a.retrievability - b.retrievability)
    const firstEntry = weakEntries[0]
    if (!firstEntry) return
    const topKcId = firstEntry[0]
    let cancelled = false
    lmsApi.getAdaptiveRecommendation(user.id, topKcId)
      .then((rec) => {
        if (!cancelled) {
          setAdaptiveRec({ ...rec, kc_id: topKcId })
        }
      })
      .catch(() => { /* silent — non-blocking */ })
    return () => { cancelled = true }
  }, [user, learnerState])

  function handleExplain(resourceId: string) {
    if (!user) return
    setXaiState((prev) => ({ ...prev, [resourceId]: { loading: true, text: null, masteryDelta: null } }))
    aiTutorApi.explainRecommendation({
      student_id: user.id,
      recommendation_type: 'resource',
      recommendation_id: resourceId,
      context_kcMastery: kcMastery,
    })
      .then((res) => {
        // Derive mastery_prob_delta from causal_chain:
        // Look for an entry whose factor name contains "mastery" and try to
        // extract a numeric percentage increase from its contribution string.
        let masteryDelta: number | null = null
        const masteryEntry = res.causal_chain.find(
          (c) => typeof c.factor === 'string' && c.factor.toLowerCase().includes('mastery')
        )
        if (masteryEntry !== undefined) {
          if (typeof masteryEntry.value === 'number') {
            masteryDelta = Math.round(masteryEntry.value * 100)
          } else {
            // Try parsing "+0.08" / "0.08" / "8%" from contribution string
            const raw = String(masteryEntry.contribution ?? masteryEntry.value ?? '')
            const match = /[+]?(\d+(?:\.\d+)?)\s*%?/.exec(raw)
            if (match?.[1] !== undefined) {
              const parsed = parseFloat(match[1])
              if (!isNaN(parsed)) {
                masteryDelta = parsed < 1.5 ? Math.round(parsed * 100) : Math.round(parsed)
              }
            }
          }
        }
        setXaiState((prev) => ({ ...prev, [resourceId]: { loading: false, text: res.explanation, masteryDelta } }))
      })
      .catch(() => {
        setXaiState((prev) => ({ ...prev, [resourceId]: { loading: false, text: null, masteryDelta: null } }))
      })
  }

  // Weak KC names from kcMastery (mastery_prob < 0.6) — for display only
  const weakKcNames = Object.entries(kcMastery)
    .filter(([, v]) => v < 0.6)
    .sort(([, a], [, b]) => a - b)
    .slice(0, 3)

  // Weak KC uuids from fsrs_cards (retrievability < 0.6) — for precise resource matching.
  // fsrs_cards keys ARE the kc_id UUIDs from B3 learner_state table.
  const weakKcIds = new Set(
    Object.entries(fsrsCards)
      .filter(([, card]) => card.retrievability < 0.6)
      .map(([kcId]) => kcId)
  )

  if (weakKcNames.length === 0 && weakKcIds.size === 0) {
    return (
      <div className="rounded-lg border bg-white p-4 shadow-sm">
        <h2 className="text-base font-semibold text-gray-800 mb-1">个性化推荐</h2>
        <p className="text-sm text-gray-500 mb-3">
          当前各知识点掌握情况良好，暂无重点推荐内容。
        </p>
        <Link href="/resources" className="text-sm text-orange-600 hover:underline">
          浏览全部资源
        </Link>
      </div>
    )
  }

  const approvedResources = recentResources.filter((r) => r.status === 'approved')

  // Phase 1: precise UUID match — resource.related_kcs ∩ weakKcIds
  const kcMatched = weakKcIds.size > 0
    ? approvedResources.filter((r) => r.related_kcs.some((kcId) => weakKcIds.has(kcId)))
    : []

  // Separate video resources — they get a dedicated jump-entry CTA
  const videoMatched = kcMatched.filter((r) => r.type === 'video').slice(0, 2)
  const otherMatched = kcMatched.filter((r) => r.type !== 'video').slice(0, 2)
  const allKcMatched = [...videoMatched, ...otherMatched].slice(0, 3)

  // Phase 2 fallback: no KC-uuid match → sort by trust_level desc
  const fallbackItems = allKcMatched.length === 0
    ? [...approvedResources].sort((a, b) => b.trust_level - a.trust_level).slice(0, 2)
    : []

  const displayItems = allKcMatched.length > 0 ? allKcMatched : fallbackItems
  const showingFallback = allKcMatched.length === 0

  return (
    <div className="rounded-lg border bg-white p-4 shadow-sm">
      <h2 className="text-base font-semibold text-gray-800 mb-1">个性化推荐</h2>

      {/* Adaptive difficulty action banner — shown when API returns non-continue status */}
      {adaptiveRec && adaptiveRec.recommendation !== 'continue' && (
        <div className={`mb-3 rounded-md px-3 py-2 text-xs flex items-center gap-2 ${
          adaptiveRec.flow_status === 'too_easy'
            ? 'bg-sky-50 text-sky-700 border border-sky-200'
            : 'bg-amber-50 text-amber-700 border border-amber-200'
        }`}>
          <span className="font-medium">
            {adaptiveRec.recommendation === 'challenge' && '建议：尝试更难的题目'}
            {adaptiveRec.recommendation === 'skip' && '建议：跳至下一知识点'}
            {adaptiveRec.recommendation === 'reinforce' && '建议：多做巩固练习'}
            {adaptiveRec.recommendation === 'revisit' && '建议：先复习前置知识'}
          </span>
          <span className="text-current opacity-70">
            最近成功率 {Math.round(adaptiveRec.success_rate_recent * 100)}%
          </span>
        </div>
      )}

      {/* Weak KC chips — display names from kcMastery */}
      {weakKcNames.length > 0 && (
        <div className="flex flex-wrap gap-x-3 gap-y-1 mb-3">
          {weakKcNames.map(([name, prob]) => (
            <span key={name} className="inline-flex items-center gap-1 text-xs">
              <span
                className={`inline-block h-2 w-2 rounded-sm shrink-0 ${
                  prob < 0.3 ? 'bg-red-400' : prob < 0.5 ? 'bg-yellow-400' : 'bg-blue-300'
                }`}
                aria-hidden="true"
              />
              <span className="font-medium text-gray-700">{name}</span>
            </span>
          ))}
        </div>
      )}

      {displayItems.length > 0 ? (
        <>
          {showingFallback && (
            <p className="text-xs text-gray-400 mb-2">暂无与弱知识点直接关联的资源，以下为高质量推荐：</p>
          )}
          <ul className="flex flex-col gap-2 mb-3">
            {displayItems.map((r) => {
              const isVideo = r.type === 'video'
              const xai = xaiState[r.resource_id]
              return (
                <li key={r.resource_id} className="flex flex-col gap-0.5">
                  <div className="flex items-start gap-2">
                    <span className={`shrink-0 mt-0.5 rounded px-1.5 py-0.5 text-xs font-medium ${
                      r.source_type === 'teacher'
                        ? 'bg-blue-100 text-blue-700'
                        : 'bg-gray-100 text-gray-600'
                    }`}>
                      {r.source_type === 'teacher' ? '教师' : '学生'}
                    </span>
                    {isVideo && (
                      <span className="shrink-0 mt-0.5 rounded px-1.5 py-0.5 text-xs font-medium bg-rose-100 text-rose-700">
                        视频
                      </span>
                    )}
                    <Link
                      href={`/resources/${r.resource_id}`}
                      className="flex-1 min-w-0 text-sm text-gray-800 hover:text-orange-600 hover:underline truncate"
                    >
                      {r.title}
                    </Link>
                    {/* Explicit "观看 →" CTA for video resources per audit requirement */}
                    {isVideo && (
                      <Link
                        href={`/resources/${r.resource_id}`}
                        className="shrink-0 text-xs font-medium text-orange-600 hover:underline"
                        aria-label={`观看视频资源：${r.title}`}
                      >
                        观看 →
                      </Link>
                    )}
                    {/* XAI: "为什么推荐？" button — inline explanation, no modal */}
                    {!xai && (
                      <button
                        type="button"
                        onClick={() => handleExplain(r.resource_id)}
                        className="shrink-0 text-xs text-neutral-400 underline hover:text-neutral-600 transition-colors"
                        aria-label={`查看推荐理由：${r.title}`}
                      >
                        为什么推荐？
                      </button>
                    )}
                  </div>
                  {/* XAI explanation inline row */}
                  {xai && (
                    <div className="pl-2 flex flex-col gap-0.5">
                      {xai.loading ? (
                        <p className="text-xs text-neutral-400 leading-snug">…</p>
                      ) : (
                        <>
                          {xai.text && (
                            <p className="text-xs text-neutral-500 leading-snug">{xai.text}</p>
                          )}
                          {xai.masteryDelta !== null && xai.masteryDelta > 0 && (
                            <span className="inline-flex items-center gap-0.5 text-xs text-emerald-600">
                              {/* up-arrow icon */}
                              <svg
                                className="h-3 w-3 shrink-0"
                                viewBox="0 0 12 12"
                                fill="currentColor"
                                aria-hidden="true"
                              >
                                <path d="M6 2l4 6H2z" />
                              </svg>
                              预计掌握度提升 +{xai.masteryDelta}%
                            </span>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        </>
      ) : (
        <p className="text-sm text-gray-500 mb-3">暂无匹配的社区资源，你可以上传学习资料帮助同学。</p>
      )}

      <motion.div whileHover={{ scale: 1.03 }} transition={SPRING_GESTURE} className="inline-block">
        <Link
          href={primaryCourseId ? `/knowledge-graph/${primaryCourseId}` : '/knowledge-graph'}
          className="rounded-md bg-orange-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-orange-700 inline-block"
        >
          查看知识图谱
        </Link>
      </motion.div>
    </div>
  )
}

// ─── Pending contributions status card ─────────────────────────────────────
// Shows the student's own resources awaiting teacher review.
// Design source: community-api.yaml §/resources GET — community service enforces
// contributor_id == JWT.sub, so status=pending returns only the logged-in student's
// pending uploads. E3-community-flow.md §贡献流 — "学生可在主页看到资源审核进度".
//
// Empty state: factual 3-part message (what/next-step/example per educational-ux).
// Tween transition — system-initiated display. No励志文案.
function PendingContributionsCard({ resources }: { resources: Resource[] }) {
  if (resources.length === 0) {
    return (
      <div className="rounded-lg border bg-white p-4 shadow-sm">
        <h2 className="text-base font-semibold text-gray-800 mb-1">我的待审核贡献</h2>
        <p className="text-sm text-gray-500 mb-1">你目前没有等待审核的资源。</p>
        <p className="text-sm text-gray-500 mb-3">
          上传学习资料后，等待教师审核通过即可供同学使用。
        </p>
        <Link href="/resources" className="text-sm text-orange-600 hover:underline">
          上传资源
        </Link>
      </div>
    )
  }

  return (
    <div className="rounded-lg border bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-base font-semibold text-gray-800">我的待审核贡献</h2>
        <span className="inline-flex items-center justify-center rounded-full bg-amber-500 px-2 py-0.5 text-xs font-medium text-white min-w-[1.25rem]">
          {resources.length}
        </span>
      </div>
      <p className="text-xs text-gray-400 mb-3">
        以下资源已提交，等待教师审核后将对全班可见。
      </p>
      <ul className="flex flex-col gap-2 mb-3">
        {resources.slice(0, 5).map((r) => (
          <motion.li
            key={r.resource_id}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={TWEEN_DECELERATE}
          >
            <div className="flex items-center gap-2 rounded px-2 py-1.5 bg-amber-50">
              <span className="shrink-0 rounded px-1.5 py-0.5 text-xs font-medium bg-amber-100 text-amber-700">
                待审核
              </span>
              <span className="flex-1 text-sm text-gray-800 truncate" title={r.title}>{r.title}</span>
              <span className="shrink-0 text-xs text-gray-400">{formatRelativeHours(r.created_at)}</span>
            </div>
          </motion.li>
        ))}
      </ul>
      {resources.length > 5 && (
        <p className="text-xs text-gray-400 mb-2">另有 {resources.length - 5} 个资源待审核</p>
      )}
      <Link href="/resources" className="text-sm text-orange-600 hover:underline">
        查看全部贡献
      </Link>
    </div>
  )
}

// ─── Discuss entry card ────────────────────────────────────────────────────
// Surfaces the /discuss route (社区讨论) as a dashboard entry point.
// The route is already in the SideNav but is not visible when collapsed and
// has no contextual CTA in the dashboard body — per the audit fix requirement.
// Design source: E1-student-flow.md §场景2 "社区动态" in 学习主页信息架构.
function DiscussEntryCard() {
  return (
    <div className="rounded-lg border bg-white p-4 shadow-sm">
      <div className="flex items-center gap-2 mb-2">
        <svg
          className="w-5 h-5 text-orange-600 shrink-0"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={1.5}
          aria-hidden="true"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M17 8h2a2 2 0 012 2v6a2 2 0 01-2 2h-2v4l-4-4H9a1.994 1.994 0 01-1.414-.586m0 0L11 14h4a2 2 0 002-2V6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2v4l.586-.586z"
          />
        </svg>
        <h2 className="text-base font-semibold text-gray-800">社区讨论</h2>
      </div>
      <p className="text-sm text-gray-500 mb-3">
        向同学提问、分享你的发现，或参与课程论坛讨论。
      </p>
      <motion.div whileHover={{ scale: 1.03 }} transition={SPRING_GESTURE} className="inline-block">
        <Link
          href="/discuss"
          className="rounded-md bg-orange-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-orange-700 inline-block"
        >
          进入社区
        </Link>
      </motion.div>
    </div>
  )
}

// ─── Exam entry card ─────────────────────────────────────────────────────────
// Surfaces exam discovery on the dashboard.
// Route: /tasks lists all task types including exams (task.type can be 'quiz'
// or 'exam'). No dedicated /exams index page exists; per design the exam list
// lives inside the task list. The card title differentiates this from the
// generic "任务" entry by naming exams explicitly.
// Design source: E4-exam-assessment-flow.md §考试与测评; student-flow.md §场景3.
function ExamEntryCard() {
  return (
    <div className="rounded-lg border bg-white p-4 shadow-sm">
      <div className="flex items-center gap-2 mb-2">
        <svg
          className="w-5 h-5 text-orange-600 shrink-0"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={1.5}
          aria-hidden="true"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
          />
        </svg>
        <h2 className="text-base font-semibold text-gray-800">考试与测验</h2>
      </div>
      <p className="text-sm text-gray-500 mb-3">
        查看待完成的测验和考试安排，了解各知识点的测评状态。
      </p>
      <motion.div whileHover={{ scale: 1.03 }} transition={SPRING_GESTURE} className="inline-block">
        <Link
          href="/tasks"
          className="rounded-md bg-orange-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-orange-700 inline-block"
        >
          查看考试任务
        </Link>
      </motion.div>
    </div>
  )
}

// ─── Community feed card ────────────────────────────────────────────────────
// Shows the 3 most recently approved community resources.
// Design source: E1-student-flow.md §场景2 "社区动态" in 学习主页信息架构;
//   web.md §12 API矩阵 /resources → GET /api/v1/resources?status=approved
//
// Badge labels map source_type → Chinese, per community-api.yaml §TrustBadgeType:
//   teacher          → 教师  (blue)
//   student_approved → 学生  (green)
// Timestamp: relative time from created_at. Empty state: factual + CTA to /resources.
function sourceBadge(source_type: TrustBadgeType) {
  if (source_type === 'teacher') return { label: '教师', cls: 'bg-blue-100 text-blue-700' }
  if (source_type === 'student_approved') return { label: '学生', cls: 'bg-green-100 text-green-700' }
  return { label: '待审', cls: 'bg-amber-100 text-amber-700' }
}

function CommunityFeedCard({ resources }: { resources: Resource[] }) {
  const items = resources.filter((r) => r.status === 'approved').slice(0, 3)

  return (
    <div className="rounded-lg border bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-base font-semibold text-gray-800">社区动态</h2>
        <Link href="/resources" className="text-xs text-orange-600 hover:underline shrink-0">
          查看全部
        </Link>
      </div>
      {items.length === 0 ? (
        <div>
          <p className="text-sm text-gray-500 mb-3">
            暂无社区资源，成为第一个贡献者 →
          </p>
          <motion.div whileHover={{ scale: 1.03 }} transition={SPRING_GESTURE} className="inline-block">
            <Link
              href="/resources"
              className="rounded-md bg-orange-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-orange-700 inline-block"
            >
              上传资源
            </Link>
          </motion.div>
        </div>
      ) : (
        <ul className="flex flex-col gap-2">
          {items.map((r) => {
            const badge = sourceBadge(r.source_type)
            return (
              <motion.li
                key={r.resource_id}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={TWEEN_DECELERATE}
              >
                <Link
                  href={`/resources/${r.resource_id}`}
                  className="flex items-center gap-2 rounded px-2 py-1.5 hover:bg-orange-50 transition-colors"
                >
                  <span className={`shrink-0 rounded px-1.5 py-0.5 text-xs font-medium ${badge.cls}`}>
                    {badge.label}
                  </span>
                  <span className="flex-1 text-sm text-gray-800 truncate" title={r.title}>{r.title}</span>
                  <span className="shrink-0 text-xs text-gray-400">{formatRelativeHours(r.created_at)}</span>
                </Link>
              </motion.li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

// ─── Time-of-day greeting ───────────────────────────────────────────────────
function timeGreeting(): string {
  const h = new Date().getHours()
  if (h < 12) return '上午好'
  if (h < 18) return '下午好'
  return '晚上好'
}

// ─── Main page ──────────────────────────────────────────────────────────────
export default function DashboardPage() {
  const user = useUserStore((s) => s.user)
  // B1: subscribe to refresh signal from task page (bumped on GRADED)
  const refreshTrigger = useDashboardStore((s) => s.refreshTrigger)
  // Write courses[0].id into the global store so SideNav can build the direct
  // /knowledge-graph/:courseId link as soon as the dashboard data loads — whichever
  // of (StoreMounter in layout, dashboard load) resolves first wins the race.
  const setPrimaryCourseId = useUserStore((s) => s.setPrimaryCourseId)
  const [data, setData] = useState<DashboardData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [showSkeleton, setShowSkeleton] = useState(false)
  // Zone-collapse state — AUXILIARY visible by default, DISCOVERY collapsed
  const [showAuxiliary, setShowAuxiliary] = useState(true)
  const [showDiscovery, setShowDiscovery] = useState(false)
  const skeletonTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (!user) return
    skeletonTimer.current = setTimeout(() => setShowSkeleton(true), 200)

    async function load() {
      try {
        const courses = await lmsApi.getCourses()
        const primaryCourseId = courses[0]?.id ?? FALLBACK_COURSE_ID
        // Eagerly populate store so SideNav KG link resolves without waiting
        // for StoreMounter's independent fetch to complete.
        setPrimaryCourseId(courses[0]?.id ?? null)

        // Fix ③ + ④: single fetch pass — each task's submissions are fetched once.
        // Fix ③: allPublishedCourses via lmsApi.getAllPublishedCourses() replaces raw fetch('/api/auth/courses').
        // Fix ②: pendingContributions fetches student's own pending resources for the contributions card.
        // Fix ④: rawCourseTaskData preserves API response order (courses in enrollment order, tasks in server order).
        const [learnerState, rawCourseTaskData, dueReviewsResult, communityResources, allPublishedCourses, pendingContributionsResult, announcementsResult, enrollmentsResult] = await Promise.all([
          primaryCourseId
            ? platformApi.getLearnerState(user!.id, primaryCourseId).catch(() => null)
            : Promise.resolve(null),
          Promise.all(
            courses.map(async (c): Promise<CourseTaskData> => {
              const tasks = await lmsApi.getTasks(c.id).catch((): Task[] => [])
              const perTaskSubs = await Promise.all(
                tasks.map((t) =>
                  lmsApi.getSubmissions(t.id)
                    .then((r) => [t.id, r.submissions] as [string, Submission[]])
                    .catch((): [string, Submission[]] => [t.id, []])
                )
              )
              return {
                course: c,
                // Fix ④: tasks arrive in server-defined order (API response order preserved).
                // Do NOT sort here — ContinueLastCTA iterates rawCourseTaskData in this order.
                tasks,
                submissionsByTask: new Map<string, Submission[]>(perTaskSubs),
              }
            })
          ),
          primaryCourseId
            ? lmsApi.getDueReviews(user!.id, primaryCourseId, 20).catch(() => ({ due_reviews: [] }))
            : Promise.resolve({ due_reviews: [] }),
          communityApi.listResources({ status: 'approved', sort_by: 'created_at', page_size: 6 }).catch(() => ({ items: [], total: 0 })),
          // Fix ③: replaced raw fetch('/api/auth/courses') with lmsApi.getAllPublishedCourses().
          // This correctly determines if the platform has any published courses distinct from
          // the student's enrolled courses — enabling the two empty-state branches:
          //   platformHasCourses=true  → "you're not enrolled in any course yet"
          //   platformHasCourses=false → "platform has no published courses yet"
          lmsApi.getAllPublishedCourses(),
          // Fix ②: fetch student's own pending resources.
          // The community service filters by contributor_id == JWT.sub automatically,
          // so status=pending returns only this student's pending uploads.
          communityApi.listResources({ status: 'pending', page_size: 10 }).catch(() => ({ items: [], total: 0 })),
          // Announcements for notifications panel: fetch unread announcements for primary course
          primaryCourseId
            ? lmsApi.listAnnouncements(primaryCourseId, { unread_only: true, limit: 5 }).catch(() => ({ announcements: [], total_unread: 0 }))
            : Promise.resolve({ announcements: [], total_unread: 0 }),
          // Fetch enrollments to detect courses where student hasn't selected a section yet
          lmsApi.getStudentEnrollments().catch(() => ({ data: [] })),
        ])

        // Merge per-course maps into global lookup
        const submissionsByTask = new Map<string, Submission[]>()
        const tasksById = new Map<string, Task>()
        const courseById = new Map<string, Course>(courses.map((c) => [c.id, c]))

        for (const { tasks, submissionsByTask: courseMap } of rawCourseTaskData) {
          for (const task of tasks) tasksById.set(task.id, task)
          for (const [tid, subs] of courseMap) submissionsByTask.set(tid, subs)
        }

        const submissions = [...submissionsByTask.values()].flat()

        // Earliest FSRS due_at for the primary course (shown on course progress card)
        const reviews = dueReviewsResult.due_reviews
        const earliestDueAt = reviews.length > 0
          ? reviews.reduce(
              (min, r) => (r.due_at < min ? r.due_at : min),
              reviews[0]!.due_at
            )
          : undefined

        const courseProgressItems: CourseProgressItem[] = rawCourseTaskData.map(
          ({ course, tasks, submissionsByTask: courseMap }) => {
            const allCourseSubs = tasks.flatMap((t) => courseMap.get(t.id) ?? [])
            // Count unique task_ids that have a graded/returned sub
            const completedTaskIds = new Set<string>()
            for (const [tid, subs] of courseMap) {
              if (subs.some((s) => s.status === 'graded' || s.status === 'returned')) {
                completedTaskIds.add(tid)
              }
            }
            const latestSub = allCourseSubs.at(-1)
            // G-web-ux.md §2.1: section annotation from enrollment
            const enr = enrollmentsResult.data.find((e) => e.course_id === course.id && e.status === 'enrolled')
            return {
              courseId: course.id,
              name: course.name,
              completedTasks: completedTaskIds.size,
              totalTasks: tasks.length,
              ...(latestSub !== undefined ? { latestSubmissionStatus: latestSub.status } : {}),
              ...(course.id === primaryCourseId && earliestDueAt !== undefined
                ? { nextReviewAt: earliestDueAt }
                : {}),
              ...(enr ? {
                sectionCode: enr.section_code,
                scheduleLabel: formatScheduleLabel(enr.schedule),
                attendanceRate: enr.attendance_rate,
                isExamBanned: enr.is_exam_banned,
              } : {}),
            }
          }
        )

        setData({
          learnerState,
          courses,
          submissions,
          submissionsByTask,
          tasksById,
          courseById,
          // Fix ④: rawCourseTaskData preserves course + task order for ContinueLastCTA.
          orderedCourseTaskData: rawCourseTaskData,
          courseProgressItems,
          dueReviews: dueReviewsResult.due_reviews,
          recentResources: communityResources.items,
          // Fix ②: student's own pending contributions for the contributions card.
          pendingContributions: pendingContributionsResult.items,
          // Fix ③: use allPublishedCourses from lmsApi.getAllPublishedCourses() — not the
          // raw fetch('/api/auth/courses') that bypassed the API wrapper.
          // Logic: student has courses (enrolled) → platformHasCourses must be true.
          // Student has no enrolled courses → check platform-level published courses.
          platformHasCourses: courses.length > 0 || (Array.isArray(allPublishedCourses) && allPublishedCourses.length > 0),
          // Unread announcements for the notifications panel
          recentAnnouncements: announcementsResult.announcements.map((a) => ({
            announcement_id: a.announcement_id,
            title: a.title,
            course_id: a.course_id,
            created_at: a.created_at,
          })),
          // Recently approved community resources as lightweight notifications
          // Only surface resources approved in the last 48h to avoid stale noise
          recentApprovedResources: communityResources.items
            .filter((r) => Date.now() - new Date(r.created_at).getTime() < 48 * 3600 * 1000)
            .slice(0, 3)
            .map((r) => ({ resource_id: r.resource_id, title: r.title, created_at: r.created_at })),
          // Detect courses where student is enrolled but hasn't selected a section.
          // section_id being null/empty on an active enrollment means the student needs to choose a section.
          coursesWithoutSection: enrollmentsResult.data
            .filter((e) => e.status === 'enrolled' && !e.section_id)
            .map((e) => ({
              course_id: e.course_id,
              course_name: e.section_name ?? e.section_code ?? e.course_id,
            })),
        })
      } catch (e) {
        setError(e instanceof Error ? e.message : '加载失败')
      } finally {
        if (skeletonTimer.current) clearTimeout(skeletonTimer.current)
        setShowSkeleton(false)
      }
    }

    void load()
    return () => {
      if (skeletonTimer.current) clearTimeout(skeletonTimer.current)
    }
  }, [user, refreshTrigger, setPrimaryCourseId])

  if (error) {
    return (
      <section>
        <h1 className="mb-6 text-2xl font-bold text-gray-900">学习首页</h1>
        <p role="alert" className="text-sm text-red-600">{error}</p>
      </section>
    )
  }

  if (!data) {
    return (
      <section>
        <h1 className="mb-6 text-2xl font-bold text-gray-900">学习首页</h1>
        {showSkeleton && <DashboardSkeleton />}
      </section>
    )
  }

  const {
    learnerState,
    courses,
    submissions,
    submissionsByTask,
    tasksById,
    courseById,
    orderedCourseTaskData,
    courseProgressItems,
    dueReviews,
    recentResources,
    pendingContributions,
    platformHasCourses,
    recentAnnouncements,
    recentApprovedResources,
    coursesWithoutSection,
  } = data

  const primaryCourseId = courses[0]?.id ?? ''

  // Fix ③: empty courses — distinguish "not enrolled" (courses exist on platform)
  // from "platform has no courses yet" (platformHasCourses = false)
  if (courses.length === 0) {
    if (platformHasCourses) {
      // Courses exist but student is not enrolled in any
      return (
        <section>
          <h1 className="mb-6 text-2xl font-bold text-gray-900">学习首页</h1>
          <div className="rounded-lg border bg-white p-6 shadow-sm max-w-md">
            <h2 className="text-base font-semibold text-gray-800 mb-2">尚未加入课程</h2>
            <p className="text-sm text-gray-500 mb-1">
              你目前没有注册任何课程，但平台已有可选课程。
            </p>
            <p className="text-sm text-gray-500 mb-4">
              前往课程列表，选择一门课程开始学习。
            </p>
            <motion.div whileHover={{ scale: 1.03 }} transition={SPRING_GESTURE} className="inline-block">
              <Link
                href="/courses"
                className="rounded-md bg-orange-600 px-5 py-2 text-sm font-medium text-white hover:bg-orange-700 inline-block"
              >
                浏览并加入课程
              </Link>
            </motion.div>
          </div>
        </section>
      )
    }
    // Platform has no published courses yet
    return (
      <section>
        <h1 className="mb-6 text-2xl font-bold text-gray-900">学习首页</h1>
        <div className="rounded-lg border bg-white p-6 shadow-sm max-w-md">
          <h2 className="text-base font-semibold text-gray-800 mb-2">平台暂无课程</h2>
          <p className="text-sm text-gray-500 mb-1">
            平台目前尚未发布任何课程。
          </p>
          <p className="text-sm text-gray-500 mb-4">
            请联系教师，待课程发布后你将可以在课程列表中报名。
          </p>
          <Link
            href="/courses"
            className="text-sm text-orange-600 hover:underline"
          >
            查看课程列表
          </Link>
        </div>
      </section>
    )
  }

  const courseTaskDataForDeadlines: CourseTaskData[] = courses.map((c) => {
    const tasks = [...tasksById.values()].filter((t) => t.course_id === c.id)
    const cMap = new Map<string, Submission[]>()
    for (const t of tasks) cMap.set(t.id, submissionsByTask.get(t.id) ?? [])
    return { course: c, tasks, submissionsByTask: cMap }
  })
  const deadlineTasks = buildDeadlineTasks(courseTaskDataForDeadlines, submissionsByTask)

  // Compute weekly goal: tasks due this week (tier A + B), clamped to [1, 5]
  const weeklyDeadlineCount = deadlineTasks.filter((d) => d.tier === 'A' || d.tier === 'B').length
  const weeklyGoal = Math.min(5, Math.max(1, weeklyDeadlineCount))
  const noRealTasks = weeklyDeadlineCount === 0

  const gradedNotifSubmissions: Array<{ submission: Submission; taskId: string; task: Task | undefined }> = []
  for (const [taskId, subs] of submissionsByTask.entries()) {
    for (const sub of subs) {
      if (sub.status === 'graded' || sub.status === 'returned') {
        gradedNotifSubmissions.push({ submission: sub, taskId, task: tasksById.get(taskId) })
      }
    }
  }
  gradedNotifSubmissions.sort(
    (a, b) => new Date(b.submission.submitted_at).getTime() - new Date(a.submission.submitted_at).getTime()
  )

  const streak = calcStreak(submissions)

  // Count of tasks due today (tier A) + overdue — shown in greeting line
  const urgentCount = deadlineTasks.filter((d) => d.tier === 'A' || d.tier === 'overdue').length

  // Derived weak KC items (reused in FsrsDueReviewSection + RecommendationCard)
  const weakKcItems: WeakKcEntry[] = learnerState
    ? Object.entries(learnerState.kcMastery ?? {})
        .filter(([, prob]) => typeof prob === 'number' && (prob as number) < 0.6)
        .sort(([, a], [, b]) => (a as number) - (b as number))
        .slice(0, 2)
        .map(([kcId, prob]) => ({
          kcName: kcId,
          kcId,
          status: ((prob as number) < 0.4 ? 'weak' : 'practicing') as WeakKcEntry['status'],
        }))
    : []

  return (
    <section>
      {/* ── Page header: greeting + streak badge ─────────────────────── */}
      <div className="mb-1 flex items-center gap-3 flex-wrap">
        <h1 className="text-2xl font-bold text-gray-900">
          {timeGreeting()}{user?.name ? `，${user.name}` : ''}
        </h1>
        <StreakBadge streak={streak} />
      </div>
      {/* Subtitle: today's urgency count — factual, no励志文案 */}
      {urgentCount > 0 ? (
        <p className="mb-5 text-sm text-red-600">
          今日有 {urgentCount} 个任务截止或已逾期
        </p>
      ) : (
        <p className="mb-5 text-sm text-gray-400">暂无今日截止任务</p>
      )}

      {/* ── System banners (attendance + no-section) — always on top ─── */}
      <AttendanceBannerSection />

      {coursesWithoutSection.length > 0 && (
        <AnimatePresence>
          <motion.div
            key="no-section-banner"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ type: 'tween', ease: [0, 0, 0.2, 1], duration: 0.15 }}
            className="overflow-hidden mb-4"
          >
            <div
              role="status"
              aria-live="polite"
              className="flex items-center gap-3 rounded"
              style={{ backgroundColor: '#EFF6FF', border: '1px solid #BFDBFE', minHeight: 48, padding: '12px 16px' }}
            >
              <svg className="h-4 w-4 shrink-0 text-blue-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
              <span className="flex-1 text-[14px] text-[#1e3a5f]">
                你已加入{' '}
                <strong>{coursesWithoutSection[0]!.course_name}</strong>，
                但还未选择上课班级。选班后才能收到班级任务和出勤记录。
                {' '}
                <Link
                  href={`/courses/${coursesWithoutSection[0]!.course_id}/sections`}
                  className="text-blue-600 underline font-medium"
                >
                  选择班级
                </Link>
              </span>
            </div>
          </motion.div>
        </AnimatePresence>
      )}

      {/* ════════════════════════════════════════════════════════════════
          ZONE 1 — PRIMARY: "我现在该做什么？"
          Full-width stack: continue CTA → deadline urgency
          ════════════════════════════════════════════════════════════════ */}
      <div className="flex flex-col gap-4 mb-6">
        {/* Continue / start CTA — first interactive element on page */}
        <ContinueLastCTA
          orderedCourseTaskData={orderedCourseTaskData}
          submissionsByTask={submissionsByTask}
          learnerState={learnerState}
        />

        {/* Deadline urgency directly below — reinforces "what to do now" */}
        {deadlineTasks.length > 0 && (
          <DeadlineUrgencySection items={deadlineTasks} />
        )}

        {/* FSRS compact review banner — appears here only when due items exist */}
        {dueReviews.length > 0 && (
          <FsrsReviewBanner count={dueReviews.length} />
        )}
      </div>

      {/* ════════════════════════════════════════════════════════════════
          ZONE 2 — PROGRESS: "我做得怎么样？"
          2-col grid: mastery + reviews + course progress
          ════════════════════════════════════════════════════════════════ */}
      <div className="grid gap-4 lg:grid-cols-2 mb-6">
        {/* KC mastery grid — 4-color, no raw percentages as primary */}
        <KcMasterySection
          kcMastery={learnerState?.kcMastery ?? {}}
          courseId={primaryCourseId}
        />

        {/* FSRS review section — richer UI, weak-KC suggestions inline */}
        <FsrsDueReviewSection dueReviews={dueReviews} weakKcItems={weakKcItems} />

        {/* Today's goal progress + weekly stats side-by-side */}
        <DailyGoalCard submissions={submissions} weeklyGoal={weeklyGoal} noRealTasks={noRealTasks} />
        <WeeklyStatsCard submissions={submissions} />

        {/* Course progress list — spans full width */}
        <div className="lg:col-span-2">
          <CourseProgressList courses={courseProgressItems} />
        </div>
      </div>

      {/* ════════════════════════════════════════════════════════════════
          ZONE 3 — AUXILIARY: "还有什么值得关注？"
          Collapsible (open by default) — notifications, announcements,
          streak, personalized recommendations
          ════════════════════════════════════════════════════════════════ */}
      <div className="mb-4">
        <button
          type="button"
          onClick={() => setShowAuxiliary((v) => !v)}
          className="flex w-full items-center justify-between rounded-md border border-gray-200 bg-gray-50 px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-100 transition-colors"
          aria-expanded={showAuxiliary}
          aria-controls="zone-auxiliary"
        >
          <span>通知与推荐</span>
          <motion.svg
            animate={{ rotate: showAuxiliary ? 180 : 0 }}
            transition={TWEEN_DECELERATE}
            className="h-4 w-4 text-gray-500"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
            aria-hidden="true"
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
          </motion.svg>
        </button>

        <AnimatePresence initial={false}>
          {showAuxiliary && (
            <motion.div
              id="zone-auxiliary"
              key="auxiliary"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ type: 'tween', ease: [0, 0, 0.2, 1], duration: 0.2 }}
              className="overflow-hidden"
            >
              <div className="grid gap-4 lg:grid-cols-2 mt-4">
                {/* Notifications — grade + announcements + resource approvals */}
                <NotificationsSection
                  gradeNotifs={gradedNotifSubmissions}
                  announcements={recentAnnouncements}
                  approvedResources={recentApprovedResources}
                />

                {/* Announcements panel for primary course */}
                {primaryCourseId && (
                  <AnnouncementsPanel courseId={primaryCourseId} />
                )}

                {/* Streak card */}
                <StreakCard streak={streak} />

                {/* Personalized resource recommendations */}
                <RecommendationCard
                  learnerState={learnerState}
                  recentResources={recentResources}
                  primaryCourseId={primaryCourseId}
                />
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* ════════════════════════════════════════════════════════════════
          ZONE 4 — DISCOVERY: "还有什么值得看？"
          Collapsed by default — community, exams, knowledge graph,
          pending contributions
          ════════════════════════════════════════════════════════════════ */}
      <div className="mb-4">
        <button
          type="button"
          onClick={() => setShowDiscovery((v) => !v)}
          className="flex w-full items-center justify-between rounded-md border border-gray-200 bg-gray-50 px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-100 transition-colors"
          aria-expanded={showDiscovery}
          aria-controls="zone-discovery"
        >
          <span>社区与探索</span>
          <motion.svg
            animate={{ rotate: showDiscovery ? 180 : 0 }}
            transition={TWEEN_DECELERATE}
            className="h-4 w-4 text-gray-500"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
            aria-hidden="true"
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
          </motion.svg>
        </button>

        <AnimatePresence initial={false}>
          {showDiscovery && (
            <motion.div
              id="zone-discovery"
              key="discovery"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ type: 'tween', ease: [0, 0, 0.2, 1], duration: 0.2 }}
              className="overflow-hidden"
            >
              <div className="grid gap-4 lg:grid-cols-2 mt-4">
                {/* Community feed */}
                <CommunityFeedCard resources={recentResources} />

                {/* Discuss entry */}
                <DiscussEntryCard />

                {/* Exam entry */}
                <ExamEntryCard />

                {/* Knowledge graph entry */}
                {primaryCourseId && (
                  <KnowledgeGraphEntryCard courseId={primaryCourseId} />
                )}

                {/* Student's own pending contributions */}
                <PendingContributionsCard resources={pendingContributions} />
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </section>
  )
}

// ─── Deadline urgency section ───────────────────────────────────────────────
function CountdownTimer({ deadlineMs }: { deadlineMs: number }) {
  const [remaining, setRemaining] = useState(() => deadlineMs - Date.now())
  useEffect(() => {
    const id = setInterval(() => setRemaining(deadlineMs - Date.now()), 1000)
    return () => clearInterval(id)
  }, [deadlineMs])
  return (
    <span
      aria-live="polite"
      aria-label={`剩余时间 ${formatCountdown(remaining)}`}
      className="font-mono text-sm text-red-600 tabular-nums"
    >
      {formatCountdown(remaining)}
    </span>
  )
}

// Renders a labelled bucket heading when the first item of that tier appears
function TierHeading({ tier }: { tier: 'A' | 'B' | 'overdue' }) {
  if (tier === 'overdue') {
    return (
      <li className="pt-1 first:pt-0" aria-hidden="true">
        <span className="text-xs font-semibold uppercase tracking-wide text-red-600">已逾期</span>
      </li>
    )
  }
  if (tier === 'A') {
    return (
      <li className="pt-2 first:pt-0" aria-hidden="true">
        <span className="text-xs font-semibold uppercase tracking-wide text-red-500">今日截止</span>
      </li>
    )
  }
  return (
    <li className="pt-2 first:pt-0" aria-hidden="true">
      <span className="text-xs font-semibold uppercase tracking-wide text-amber-600">本周截止</span>
    </li>
  )
}

function DeadlineUrgencySection({ items }: { items: DeadlineTask[] }) {
  if (items.length === 0) return null
  const now = Date.now()
  // Max 5 items shown, "查看全部" if more
  const visible = items.slice(0, 5)
  const hiddenCount = Math.max(0, items.length - 5)

  // Track which tier headings have been rendered to avoid duplicates
  const renderedTiers = new Set<string>()

  return (
    <div className="rounded-lg border bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-base font-semibold text-gray-800">今日待办</h2>
        <Link
          href="/tasks"
          className="text-xs text-orange-600 hover:underline shrink-0"
        >
          查看全部
        </Link>
      </div>
      <AnimatePresence initial={false}>
        <ul className="flex flex-col gap-1.5">
          {visible.map(({ task, course, tier, deadlineMs }) => {
            const diff = deadlineMs - now
            const showHeading = !renderedTiers.has(tier)
            if (showHeading) renderedTiers.add(tier)
            if (tier === 'overdue') {
              return (
                <AnimatePresence key={`group_${tier}`} initial={false}>
                  {showHeading && <TierHeading key={`hd_${tier}`} tier={tier} />}
                  <motion.li key={task.id} initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={TWEEN_DECELERATE}
                    className="flex items-center justify-between rounded border border-red-500 bg-red-600 px-3 py-1.5">
                    <span className="text-sm text-white truncate" title={task.title}>{task.title}</span>
                    <Link href={`/tasks/${task.id}`} className="ml-2 shrink-0 text-xs text-red-100 underline">查看</Link>
                  </motion.li>
                </AnimatePresence>
              )
            }
            if (tier === 'A') {
              return (
                <AnimatePresence key={`group_A_${task.id}`} initial={false}>
                  {showHeading && <TierHeading key={`hd_A`} tier={tier} />}
                  <motion.li key={task.id} initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={TWEEN_DECELERATE}
                    className="flex items-center justify-between rounded border border-red-400 bg-red-50 px-3 py-2">
                    <div className="flex flex-col min-w-0">
                      <span className="text-sm font-medium text-red-800 truncate" title={task.title}>{task.title}</span>
                      {course && <span className="text-xs text-red-500">{course.name}</span>}
                    </div>
                    <div className="flex items-center gap-3 shrink-0 ml-2">
                      <CountdownTimer deadlineMs={deadlineMs} />
                      <Link href={`/tasks/${task.id}`} className="text-xs text-red-700 underline">提交</Link>
                    </div>
                  </motion.li>
                </AnimatePresence>
              )
            }
            return (
              <AnimatePresence key={`group_B_${task.id}`} initial={false}>
                {showHeading && <TierHeading key={`hd_B`} tier={tier} />}
                <motion.li key={task.id} initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={TWEEN_DECELERATE}
                  className="flex items-center justify-between rounded border border-amber-400 bg-amber-50 px-3 py-2">
                  <div className="flex flex-col min-w-0">
                    <span className="text-sm font-medium text-amber-900 truncate" title={task.title}>{task.title}</span>
                    {course && <span className="text-xs text-amber-600">{course.name}</span>}
                  </div>
                  <div className="flex items-center gap-3 shrink-0 ml-2">
                    <span className="text-sm text-amber-700">{Math.ceil(diff / (24 * 3600 * 1000))} 天后截止</span>
                    <Link href={`/tasks/${task.id}`} className="text-xs text-amber-800 underline">提交</Link>
                  </div>
                </motion.li>
              </AnimatePresence>
            )
          })}
        </ul>
      </AnimatePresence>
      {hiddenCount > 0 && (
        <p className="mt-2 text-xs text-gray-400">
          另有 {hiddenCount} 个任务待完成 ·{' '}
          <Link href="/tasks" className="text-orange-600 hover:underline">查看全部</Link>
        </p>
      )}
    </div>
  )
}

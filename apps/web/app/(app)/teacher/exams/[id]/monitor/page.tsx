'use client'

/**
 * /teacher/exams/[id]/monitor — 实时监考 dashboard with SSE live updates
 *
 * Streams live student progress during an exam via EventSource (SSE).
 * Displays:
 * - Per-student status cards (grid layout)
 * - Full-class progress bar (completed/in-progress/not-started segments)
 * - Anomaly highlighting: tab_switch_count > 3 = yellow, > 5 = red
 * - Actions: +10min延时, 强制收卷, 个别提醒
 * - Exponential backoff reconnection on SSE disconnect
 * - On exam completion → redirect to /teacher/exams/[id]/grade
 *
 * Design constraints (design/goals/E2-teacher-flow.md §实时监考):
 *  - Framer Motion: tween for system updates, spring for user interactions
 *  - No励志 empty states; zero padding with specific next action
 *  - Educational-ux: specific actions, not励志 language
 *
 * API: GET /api/exam/monitor/:taskId/live (SSE stream)
 */

import { useEffect, useState, useCallback, useRef, use } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { motion, useReducedMotion } from 'framer-motion'
import { useUserStore } from '@/lib/store'
import type { StudentExamStatus } from '@/lib/types/lms'

// ── Helpers ────────────────────────────────────────────────────────────────────

function formatTime(ms: number): string {
  if (ms <= 0) return '00:00'
  const totalSec = Math.floor(ms / 1000)
  const m = Math.floor(totalSec / 60)
  const s = totalSec % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

// ── Student status card ────────────────────────────────────────────────────────

interface StudentCardProps {
  student: StudentExamStatus
  onExtendTime: (studentId: string) => void
  onForceSubmit: (studentId: string) => void
  onNotify: (studentId: string) => void
}

function StudentCard({ student, onExtendTime, onForceSubmit, onNotify }: StudentCardProps) {
  const prefersReduced = useReducedMotion()
  const progress = student.total_questions > 0 ? (student.answered_count / student.total_questions) * 100 : 0
  const isActive = student.status === 'active'
  const isSubmitted = student.status === 'submitted'
  const isExpired = student.status === 'expired'
  const tabWarning = student.tab_switch_count > 5 ? 'high' : student.tab_switch_count > 3 ? 'medium' : 'none'

  return (
    <motion.div
      layout
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.95 }}
      transition={prefersReduced ? { duration: 0 } : { type: 'tween', duration: 0.2, ease: 'easeOut' }}
      className={`rounded-lg border p-4 space-y-3 ${
        isSubmitted
          ? 'bg-green-50 border-green-200'
          : isExpired
            ? 'bg-neutral-50 border-neutral-200'
            : tabWarning === 'high'
              ? 'bg-red-50 border-red-300'
              : tabWarning === 'medium'
                ? 'bg-amber-50 border-amber-300'
                : 'bg-white border-neutral-200'
      }`}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex-1 min-w-0">
          <h3 className="text-sm font-semibold text-neutral-800 truncate">{student.student_name}</h3>
          <p className="text-xs text-neutral-500 truncate">{student.student_id}</p>
        </div>
        {isSubmitted && (
          <span className="inline-flex items-center gap-1 rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-700">
            <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
            </svg>
            已交卷
          </span>
        )}
        {isExpired && (
          <span className="rounded-full bg-neutral-200 px-2 py-0.5 text-xs font-medium text-neutral-600">超时</span>
        )}
      </div>

      {/* Progress bar */}
      <div className="space-y-1">
        <div className="flex items-center justify-between text-xs">
          <span className="text-neutral-600">答题进度</span>
          <span className="font-medium text-neutral-800">
            {student.answered_count} / {student.total_questions}
          </span>
        </div>
        <div className="h-1.5 rounded-full bg-neutral-100 overflow-hidden">
          <motion.div
            initial={{ width: 0 }}
            animate={{ width: `${progress}%` }}
            transition={{ type: 'tween', duration: 0.3, ease: 'easeOut' }}
            className={`h-full ${
              isSubmitted ? 'bg-green-500' : isExpired ? 'bg-neutral-300' : 'bg-orange-500'
            }`}
          />
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 gap-2 text-xs">
        <div>
          <p className="text-neutral-500">剩余时间</p>
          <p className={`font-mono font-medium ${
            student.remaining_time_ms < 5 * 60 * 1000 ? 'text-red-600' : 'text-neutral-800'
          }`}>
            {formatTime(student.remaining_time_ms)}
          </p>
        </div>
        <div>
          <p className="text-neutral-500">当前题号</p>
          <p className="font-medium text-neutral-800">{student.current_question_idx + 1}</p>
        </div>
      </div>

      {/* Tab switch warning */}
      {student.tab_switch_count > 0 && (
        <div className={`flex items-center gap-1.5 rounded px-2 py-1.5 text-xs ${
          tabWarning === 'high'
            ? 'bg-red-100 text-red-700'
            : tabWarning === 'medium'
              ? 'bg-amber-100 text-amber-700'
              : 'bg-neutral-100 text-neutral-600'
        }`}>
          <svg className="w-3.5 h-3.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
          </svg>
          <span>切屏 {student.tab_switch_count} 次</span>
        </div>
      )}

      {/* Actions — only show for active students */}
      {isActive && (
        <div className="flex flex-wrap gap-1.5 pt-1 border-t border-neutral-200">
          <motion.button
            type="button"
            onClick={() => onExtendTime(student.student_id)}
            whileTap={prefersReduced ? {} : { scale: 0.95 }}
            transition={{ type: 'spring', stiffness: 420, damping: 20 }}
            className="rounded border border-neutral-300 px-2 py-1 text-xs text-neutral-600 hover:bg-neutral-50"
          >
            +10分钟
          </motion.button>
          <motion.button
            type="button"
            onClick={() => onNotify(student.student_id)}
            whileTap={prefersReduced ? {} : { scale: 0.95 }}
            transition={{ type: 'spring', stiffness: 420, damping: 20 }}
            className="rounded border border-neutral-300 px-2 py-1 text-xs text-neutral-600 hover:bg-neutral-50"
          >
            提醒
          </motion.button>
          <motion.button
            type="button"
            onClick={() => onForceSubmit(student.student_id)}
            whileTap={prefersReduced ? {} : { scale: 0.95 }}
            transition={{ type: 'spring', stiffness: 420, damping: 20 }}
            className="rounded border border-red-300 px-2 py-1 text-xs text-red-600 hover:bg-red-50"
          >
            强制收卷
          </motion.button>
        </div>
      )}
    </motion.div>
  )
}

// ── Main page ──────────────────────────────────────────────────────────────────

export default function ExamMonitorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: examId } = use(params)
  const router = useRouter()
  const user = useUserStore((s) => s.user)

  const [students, setStudents] = useState<Map<string, StudentExamStatus>>(new Map())
  const [connectionState, setConnectionState] = useState<'connecting' | 'connected' | 'disconnected'>('connecting')
  const [error, setError] = useState<string | null>(null)
  const eventSourceRef = useRef<EventSource | null>(null)
  const reconnectTimeoutRef = useRef<NodeJS.Timeout | null>(null)
  const reconnectAttemptsRef = useRef(0)
  // Cache studentId → sessionId for monitor action calls
  const sessionIdCacheRef = useRef<Map<string, string>>(new Map())

  // Guard: teacher/admin only
  useEffect(() => {
    if (!user) return
    if (user.role !== 'teacher' && user.role !== 'admin') {
      router.replace('/dashboard')
    }
  }, [user, router])

  // SSE connection with exponential backoff
  useEffect(() => {
    function connectSSE() {
      if (eventSourceRef.current) {
        eventSourceRef.current.close()
      }

      const es = new EventSource(`/api/exam/monitor/${examId}/live`)
      eventSourceRef.current = es

      es.onopen = () => {
        setConnectionState('connected')
        setError(null)
        reconnectAttemptsRef.current = 0
      }

      es.onmessage = (e) => {
        try {
          const data = JSON.parse(e.data) as StudentExamStatus & { student_id: string }
          // Cache session ID if present in payload
          if (data.exam_session_id) {
            sessionIdCacheRef.current.set(data.student_id, data.exam_session_id)
          }
          setStudents((prev) => {
            const next = new Map(prev)
            next.set(data.student_id, { ...data, last_update: Date.now() })
            return next
          })
        } catch {
          // Ignore malformed messages
        }
      }

      es.onerror = () => {
        setConnectionState('disconnected')
        es.close()

        // Exponential backoff: 2^attempts * 1000ms, max 30s
        const delay = Math.min(30000, Math.pow(2, reconnectAttemptsRef.current) * 1000)
        reconnectAttemptsRef.current += 1

        setError(`连接断开，${Math.floor(delay / 1000)}秒后重连…`)

        reconnectTimeoutRef.current = setTimeout(() => {
          connectSSE()
        }, delay)
      }
    }

    connectSSE()

    return () => {
      if (eventSourceRef.current) {
        eventSourceRef.current.close()
      }
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current)
      }
    }
  }, [examId])

  // Actions

  /** Resolve studentId → sessionId, using cache or backend lookup. */
  const resolveSessionId = useCallback(async (studentId: string): Promise<string | null> => {
    const cached = sessionIdCacheRef.current.get(studentId)
    if (cached) return cached
    try {
      const res = await fetch(
        `/api/lms/exam/sessions/lookup?task_id=${examId}&student_id=${studentId}`,
        { credentials: 'include' }
      )
      if (!res.ok) return null
      const data = (await res.json()) as { session_id: string }
      sessionIdCacheRef.current.set(studentId, data.session_id)
      return data.session_id
    } catch {
      return null
    }
  }, [examId])

  const handleExtendTime = useCallback(async (studentId: string) => {
    const sessionId = await resolveSessionId(studentId)
    if (!sessionId) return
    await fetch(`/api/lms/exam/${sessionId}/monitor/extend`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ extra_minutes: 10 }),
    })
  }, [resolveSessionId])

  const handleForceSubmit = useCallback(async (studentId: string) => {
    const sessionId = await resolveSessionId(studentId)
    if (!sessionId) return
    await fetch(`/api/lms/exam/${sessionId}/monitor/force-submit`, {
      method: 'POST',
      credentials: 'include',
    })
  }, [resolveSessionId])

  const handleNotify = useCallback(async (studentId: string) => {
    const sessionId = await resolveSessionId(studentId)
    if (!sessionId) return
    await fetch(`/api/lms/exam/${sessionId}/monitor/notify`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: '监考员提醒：请专注完成考试。' }),
    })
  }, [resolveSessionId])

  // Derive class-wide stats
  const studentList = Array.from(students.values())
  const totalStudents = studentList.length
  const completedCount = studentList.filter((s) => s.status === 'submitted').length
  const inProgressCount = studentList.filter((s) => s.status === 'active').length
  const notStartedCount = totalStudents - completedCount - inProgressCount

  // Check if all students submitted → redirect to grading
  useEffect(() => {
    if (totalStudents > 0 && completedCount === totalStudents) {
      // All students finished — redirect after 3s
      const timeout = setTimeout(() => {
        router.push(`/teacher/exams/${examId}/grade`)
      }, 3000)
      return () => clearTimeout(timeout)
    }
  }, [totalStudents, completedCount, examId, router])

  return (
    <section className="mx-auto max-w-7xl px-4 py-8">
      {/* Breadcrumb */}
      <nav aria-label="面包屑" className="mb-4 flex items-center gap-1.5 text-sm text-neutral-400">
        <Link href="/teacher/dashboard" className="hover:text-neutral-700">教师首页</Link>
        <span aria-hidden="true">/</span>
        <Link href="/teacher/exams/generate" className="hover:text-neutral-700">智能组卷</Link>
        <span aria-hidden="true">/</span>
        <span className="text-neutral-700">实时监考</span>
      </nav>

      {/* Header */}
      <div className="mb-6 flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-neutral-900">实时监考</h1>
          <p className="text-sm text-neutral-500 mt-1">
            考试 ID: <code className="font-mono text-neutral-700">{examId.slice(0, 8)}…</code>
          </p>
        </div>
        <div className="flex items-center gap-2">
          {connectionState === 'connected' && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-green-100 px-3 py-1 text-xs font-medium text-green-700">
              <span className="h-1.5 w-1.5 rounded-full bg-green-500 animate-pulse" aria-hidden />
              实时连接
            </span>
          )}
          {connectionState === 'disconnected' && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-red-100 px-3 py-1 text-xs font-medium text-red-700">
              <span className="h-1.5 w-1.5 rounded-full bg-red-500" aria-hidden />
              连接断开
            </span>
          )}
          {connectionState === 'connecting' && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-neutral-100 px-3 py-1 text-xs font-medium text-neutral-600">
              <span className="h-1.5 w-1.5 rounded-full bg-neutral-400 animate-pulse" aria-hidden />
              连接中…
            </span>
          )}
        </div>
      </div>

      {/* Error banner */}
      {error && (
        <motion.div
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ type: 'tween', duration: 0.2, ease: 'easeOut' }}
          className="mb-6 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800"
          role="alert"
        >
          {error}
        </motion.div>
      )}

      {/* Class-wide progress bar */}
      <div className="mb-6 rounded-lg border bg-white p-5 shadow-sm">
        <h2 className="text-sm font-semibold text-neutral-700 mb-3">全班进度</h2>
        <div className="flex items-center gap-2 text-xs text-neutral-600 mb-2">
          <span>已交卷 {completedCount}</span>
          <span aria-hidden>·</span>
          <span>进行中 {inProgressCount}</span>
          <span aria-hidden>·</span>
          <span>未开始 {notStartedCount}</span>
          <span aria-hidden>·</span>
          <span>共 {totalStudents} 人</span>
        </div>
        <div className="h-3 rounded-full bg-neutral-100 overflow-hidden flex">
          {totalStudents > 0 && (
            <>
              <motion.div
                initial={{ width: 0 }}
                animate={{ width: `${(completedCount / totalStudents) * 100}%` }}
                transition={{ type: 'tween', duration: 0.4, ease: 'easeOut' }}
                className="bg-green-500"
                aria-label={`已交卷 ${completedCount} 人`}
              />
              <motion.div
                initial={{ width: 0 }}
                animate={{ width: `${(inProgressCount / totalStudents) * 100}%` }}
                transition={{ type: 'tween', duration: 0.4, ease: 'easeOut' }}
                className="bg-orange-500"
                aria-label={`进行中 ${inProgressCount} 人`}
              />
              <motion.div
                initial={{ width: 0 }}
                animate={{ width: `${(notStartedCount / totalStudents) * 100}%` }}
                transition={{ type: 'tween', duration: 0.4, ease: 'easeOut' }}
                className="bg-neutral-300"
                aria-label={`未开始 ${notStartedCount} 人`}
              />
            </>
          )}
        </div>
      </div>

      {/* Student cards grid */}
      {studentList.length === 0 && connectionState === 'connected' && (
        <div className="rounded-lg border border-dashed border-neutral-200 bg-neutral-50 px-6 py-12 text-center">
          <svg className="w-12 h-12 mx-auto text-neutral-300 mb-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z" />
          </svg>
          <p className="text-sm text-neutral-600 font-medium mb-1">暂无学生参加考试</p>
          <p className="text-xs text-neutral-500">学生开始答题后，此处将显示实时进度</p>
        </div>
      )}

      {studentList.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {studentList.map((s) => (
            <StudentCard
              key={s.student_id}
              student={s}
              onExtendTime={handleExtendTime}
              onForceSubmit={handleForceSubmit}
              onNotify={handleNotify}
            />
          ))}
        </div>
      )}

      {/* All submitted — redirect message */}
      {totalStudents > 0 && completedCount === totalStudents && (
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ type: 'tween', duration: 0.3, ease: 'easeOut' }}
          className="mt-6 rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800"
          role="status"
        >
          全部学生已交卷，3秒后跳转至批改页面…
        </motion.div>
      )}
    </section>
  )
}

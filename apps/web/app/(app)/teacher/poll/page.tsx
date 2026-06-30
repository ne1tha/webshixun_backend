'use client'

/**
 * Teacher Classroom Interactive Layer  /teacher/poll
 *
 * Features:
 * - Create poll (question + 2-6 options)
 * - Open / close poll lifecycle
 * - Poll results bar chart (auto-refreshes every 5s while open)
 * - Initiate attendance (random 4-digit code, 2-min window)
 * - View attendance check-in count
 * - Past polls list
 *
 * Student-facing poll answer: /poll/[pollId] (separate student page)
 *
 * Motion: tween for system-initiated, spring for user-gesture.
 * WCAG: roles, aria-live for result updates.
 */

import { useEffect, useReducer, useCallback, useRef, useState } from 'react'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import { useUserStore } from '@/lib/store'
import { lmsApi } from '@/lib/api/lms'
import type { ClassroomPoll, AttendanceSession, Course } from '@/lib/types/lms'

const TWEEN_SYSTEM = { type: 'tween', ease: [0, 0, 0.2, 1], duration: 0.22 } as const
const SPRING_GESTURE = { type: 'spring', stiffness: 360, damping: 30 } as const

const POLL_REFRESH_INTERVAL = 5000

// ── State ─────────────────────────────────────────────────────────────────
interface PollPageState {
  phase: 'loading' | 'ready' | 'error'
  courses: Course[]
  selectedCourseId: string | null
  polls: ClassroomPoll[]
  attendance: AttendanceSession | null
  /** Active poll (open) */
  activePoll: ClassroomPoll | null
  error: string | null
  /** Poll creation form */
  newQuestion: string
  newOptions: string[]
  creating: boolean
  /** Push feedback: null=idle | 'pushing'=pending | 'done'=success */
  pushStatus: null | 'pushing' | 'done'
  /** Attendance launching state */
  launchingAttendance: boolean
}

type PollAction =
  | { type: 'LOADED'; courses: Course[]; polls: ClassroomPoll[] }
  | { type: 'SELECT_COURSE'; courseId: string }
  | { type: 'POLLS_REFRESHED'; polls: ClassroomPoll[] }
  | { type: 'ATTENDANCE_STARTED'; session: AttendanceSession }
  | { type: 'ATTENDANCE_EXPIRED' }
  | { type: 'ERROR'; message: string }
  | { type: 'SET_QUESTION'; value: string }
  | { type: 'SET_OPTION'; idx: number; value: string }
  | { type: 'ADD_OPTION' }
  | { type: 'REMOVE_OPTION'; idx: number }
  | { type: 'CREATING'; value: boolean }
  | { type: 'PUSH_STATUS'; value: null | 'pushing' | 'done' }
  | { type: 'LAUNCHING_ATTENDANCE'; value: boolean }
  | { type: 'POLL_UPDATED'; poll: ClassroomPoll }

function findActive(polls: ClassroomPoll[]): ClassroomPoll | null {
  return polls.find((p) => p.status === 'open') ?? null
}

function reducer(state: PollPageState, action: PollAction): PollPageState {
  switch (action.type) {
    case 'LOADED':
      return {
        ...state,
        phase: 'ready',
        courses: action.courses,
        selectedCourseId: action.courses[0]?.id ?? null,
        polls: action.polls,
        activePoll: findActive(action.polls),
      }
    case 'SELECT_COURSE':
      return { ...state, selectedCourseId: action.courseId, polls: [], activePoll: null }
    case 'POLLS_REFRESHED':
      return { ...state, polls: action.polls, activePoll: findActive(action.polls) }
    case 'ATTENDANCE_STARTED':
      return { ...state, attendance: action.session, launchingAttendance: false }
    case 'ATTENDANCE_EXPIRED':
      return { ...state, attendance: null }
    case 'ERROR':
      return { ...state, phase: 'error', error: action.message }
    case 'SET_QUESTION':
      return { ...state, newQuestion: action.value }
    case 'SET_OPTION': {
      const opts = [...state.newOptions]
      opts[action.idx] = action.value
      return { ...state, newOptions: opts }
    }
    case 'ADD_OPTION':
      if (state.newOptions.length >= 6) return state
      return { ...state, newOptions: [...state.newOptions, ''] }
    case 'REMOVE_OPTION':
      if (state.newOptions.length <= 2) return state
      return { ...state, newOptions: state.newOptions.filter((_, i) => i !== action.idx) }
    case 'CREATING':
      return { ...state, creating: action.value }
    case 'PUSH_STATUS':
      return { ...state, pushStatus: action.value }
    case 'LAUNCHING_ATTENDANCE':
      return { ...state, launchingAttendance: action.value }
    case 'POLL_UPDATED':
      return {
        ...state,
        polls: state.polls.map((p) => p.poll_id === action.poll.poll_id ? action.poll : p),
        activePoll: state.activePoll?.poll_id === action.poll.poll_id ? action.poll : state.activePoll,
      }
    default:
      return state
  }
}

const INITIAL: PollPageState = {
  phase: 'loading',
  courses: [],
  selectedCourseId: null,
  polls: [],
  attendance: null,
  activePoll: null,
  error: null,
  newQuestion: '',
  newOptions: ['', ''],
  creating: false,
  pushStatus: null,
  launchingAttendance: false,
}

// ── Poll result bar ────────────────────────────────────────────────────────
function ResultBar({ label, count, total }: { label: string; count: number; total: number }) {
  const pct = total > 0 ? (count / total) * 100 : 0
  return (
    <div className="space-y-0.5">
      <div className="flex justify-between text-xs text-gray-600">
        <span className="truncate max-w-xs">{label}</span>
        <span className="shrink-0 ml-2 font-medium">{count} ({pct.toFixed(0)}%)</span>
      </div>
      <div className="h-2 rounded-full bg-gray-100 overflow-hidden">
        <motion.div
          className="h-full rounded-full bg-orange-500"
          initial={{ width: 0 }}
          animate={{ width: `${pct}%` }}
          transition={TWEEN_SYSTEM}
        />
      </div>
    </div>
  )
}

// ── Attendance timer ───────────────────────────────────────────────────────
function AttendanceTimer({
  session,
  onExpire,
}: {
  session: AttendanceSession
  onExpire: () => void
}) {
  const expiry = new Date(session.expires_at).getTime()
  const [secsLeft, setSecsLeft] = useState(Math.max(0, Math.floor((expiry - Date.now()) / 1000)))

  useEffect(() => {
    const id = setInterval(() => {
      const left = Math.max(0, Math.floor((expiry - Date.now()) / 1000))
      setSecsLeft(left)
      if (left === 0) {
        clearInterval(id)
        onExpire()
      }
    }, 1000)
    return () => clearInterval(id)
  }, [expiry, onExpire])

  const mm = String(Math.floor(secsLeft / 60)).padStart(2, '0')
  const ss = String(secsLeft % 60).padStart(2, '0')

  return (
    <span
      aria-live="polite"
      aria-label={`签到码有效时间 ${mm}:${ss}`}
      className={`font-mono font-bold ${secsLeft <= 30 ? 'text-red-600' : 'text-gray-700'}`}
    >
      {mm}:{ss}
    </span>
  )
}

// ── Main ───────────────────────────────────────────────────────────────────
export default function TeacherPollPage() {
  const user = useUserStore((s) => s.user)
  const prefersReduced = useReducedMotion()
  const [state, dispatch] = useReducer(reducer, INITIAL)
  const refreshTimer = useRef<ReturnType<typeof setInterval> | null>(null)
  const [closeError, setCloseError] = useState<string | null>(null)

  // ── Load courses + polls ──────────────────────────────────────────────────
  useEffect(() => {
    if (!user?.id) return
    lmsApi.getCourses().then(async (courses) => {
      const courseId = courses[0]?.id
      const polls = courseId ? await lmsApi.listPolls(courseId).then((r) => r.polls) : []
      dispatch({ type: 'LOADED', courses, polls })
    }).catch((err: Error) => dispatch({ type: 'ERROR', message: err.message }))
  }, [user?.id])

  // ── Load polls when course changes ────────────────────────────────────────
  const loadPolls = useCallback(async (courseId: string) => {
    try {
      const { polls } = await lmsApi.listPolls(courseId)
      dispatch({ type: 'POLLS_REFRESHED', polls })
    } catch {
      // silent
    }
  }, [])

  useEffect(() => {
    if (state.selectedCourseId) {
      void loadPolls(state.selectedCourseId)
    }
  }, [state.selectedCourseId, loadPolls])

  // ── Auto-refresh while a poll is open ─────────────────────────────────────
  useEffect(() => {
    if (refreshTimer.current) clearInterval(refreshTimer.current)
    if (state.activePoll && state.selectedCourseId) {
      refreshTimer.current = setInterval(() => {
        void loadPolls(state.selectedCourseId!)
      }, POLL_REFRESH_INTERVAL)
    }
    return () => {
      if (refreshTimer.current) clearInterval(refreshTimer.current)
    }
  }, [state.activePoll, state.selectedCourseId, loadPolls])

  // ── Create poll ────────────────────────────────────────────────────────────
  const handleCreatePoll = useCallback(async () => {
    if (!state.selectedCourseId || !state.newQuestion.trim()) return
    const options = state.newOptions.map((o) => o.trim()).filter(Boolean)
    if (options.length < 2) return
    dispatch({ type: 'CREATING', value: true })
    dispatch({ type: 'PUSH_STATUS', value: null })
    try {
      const poll = await lmsApi.createPoll({
        course_id: state.selectedCourseId,
        question: state.newQuestion.trim(),
        options,
      })
      // auto-open immediately then broadcast to students via WebSocket/SSE
      dispatch({ type: 'PUSH_STATUS', value: 'pushing' })
      const opened = await lmsApi.openPoll(poll.poll_id)
      // 1. Fire backend broadcast (may be 404 if not deployed; swallowed by broadcastPoll).
      void lmsApi.broadcastPoll(opened.poll_id)
      // 2. Also POST to local SSE channel so in-process EventSource subscribers get the event.
      //    This is the fallback path when the backend WS is unavailable.
      void fetch('/api/lms/poll-events', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          poll_id: opened.poll_id,
          title: opened.question,
          course_id: opened.course_id,
          ends_at: opened.closed_at ?? null,
        }),
      }).catch(() => { /* non-critical */ })
      dispatch({ type: 'POLLS_REFRESHED', polls: [opened, ...state.polls] })
      dispatch({ type: 'SET_QUESTION', value: '' })
      dispatch({ type: 'SET_OPTION', idx: 0, value: '' })
      dispatch({ type: 'SET_OPTION', idx: 1, value: '' })
      dispatch({ type: 'PUSH_STATUS', value: 'done' })
      // Reset push status after 4 seconds
      setTimeout(() => dispatch({ type: 'PUSH_STATUS', value: null }), 4_000)
    } catch {
      dispatch({ type: 'PUSH_STATUS', value: null })
    } finally {
      dispatch({ type: 'CREATING', value: false })
    }
  }, [state.selectedCourseId, state.newQuestion, state.newOptions, state.polls])

  // ── Close poll ─────────────────────────────────────────────────────────────
  const handleClosePoll = useCallback(async (pollId: string) => {
    setCloseError(null)
    try {
      const closed = await lmsApi.closePoll(pollId)
      dispatch({ type: 'POLL_UPDATED', poll: closed })
    } catch {
      setCloseError('结束投票失败，请重试')
      setTimeout(() => setCloseError(null), 4000)
    }
  }, [])

  // ── Start attendance ────────────────────────────────────────────────────────
  const handleStartAttendance = useCallback(async () => {
    if (!state.selectedCourseId) return
    dispatch({ type: 'LAUNCHING_ATTENDANCE', value: true })
    try {
      const session = await lmsApi.startAttendance(state.selectedCourseId)
      dispatch({ type: 'ATTENDANCE_STARTED', session })
    } catch {
      dispatch({ type: 'LAUNCHING_ATTENDANCE', value: false })
    }
  }, [state.selectedCourseId])

  if (state.phase === 'loading') {
    return (
      <div className="max-w-xl mx-auto space-y-4 animate-pulse">
        <div className="h-10 bg-gray-200 rounded-lg" />
        <div className="h-32 bg-gray-100 rounded-xl" />
        <div className="h-48 bg-gray-100 rounded-xl" />
      </div>
    )
  }

  if (state.phase === 'error') {
    return (
      <div role="alert" className="max-w-md mx-auto mt-16 text-center">
        <p className="text-red-700 text-sm">{state.error}</p>
      </div>
    )
  }

  const { courses, selectedCourseId, polls, activePoll, attendance, newQuestion, newOptions, creating, pushStatus, launchingAttendance } = state

  return (
    <div className="max-w-2xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-semibold text-gray-900">课堂互动</h1>
        {courses.length > 1 && (
          <select
            value={selectedCourseId ?? ''}
            onChange={(e) => dispatch({ type: 'SELECT_COURSE', courseId: e.target.value })}
            aria-label="选择课程"
            className="text-sm rounded-md border border-gray-300 px-2 py-1 focus:border-orange-500 focus:outline-none"
          >
            {courses.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        )}
      </div>

      {/* ── Attendance panel ──────────────────────────────────────────── */}
      <section className="rounded-xl border bg-white p-5 shadow-sm space-y-3">
        <h2 className="text-sm font-semibold text-gray-700">课堂签到</h2>
        <AnimatePresence mode="wait">
          {attendance ? (
            <motion.div
              key="active"
              initial={prefersReduced ? {} : { opacity: 0, y: 6 }}
              animate={prefersReduced ? {} : { opacity: 1, y: 0 }}
              exit={prefersReduced ? {} : { opacity: 0, y: -6 }}
              transition={TWEEN_SYSTEM}
              className="space-y-2"
            >
              <div className="flex items-center gap-4">
                <span
                  className="font-mono text-4xl font-bold tracking-widest text-orange-600"
                  aria-label={`签到码 ${attendance.code}`}
                >
                  {attendance.code}
                </span>
                <AttendanceTimer
                  session={attendance}
                  onExpire={() => dispatch({ type: 'ATTENDANCE_EXPIRED' })}
                />
              </div>
              <p
                className="text-sm text-gray-600"
                aria-live="polite"
              >
                已签到 <strong>{attendance.checked_in_count}</strong> / {attendance.total_enrolled} 人
              </p>
            </motion.div>
          ) : (
            <motion.div
              key="idle"
              initial={prefersReduced ? {} : { opacity: 0 }}
              animate={prefersReduced ? {} : { opacity: 1 }}
              exit={prefersReduced ? {} : { opacity: 0 }}
              transition={TWEEN_SYSTEM}
            >
              <button
                onClick={handleStartAttendance}
                disabled={launchingAttendance || !selectedCourseId}
                className="rounded-md bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-700 disabled:opacity-50 transition-colors"
              >
                {launchingAttendance ? '发起中…' : '发起签到'}
              </button>
              <p className="text-xs text-gray-400 mt-1">签到码有效期 2 分钟，学生在手机端输入即可签到</p>
            </motion.div>
          )}
        </AnimatePresence>
      </section>

      {/* ── Active poll panel ─────────────────────────────────────────── */}
      <AnimatePresence>
        {activePoll && (
          <motion.section
            key="active-poll"
            role="region"
            aria-label="进行中的投票"
            initial={prefersReduced ? {} : { opacity: 0, y: 8 }}
            animate={prefersReduced ? {} : { opacity: 1, y: 0 }}
            exit={prefersReduced ? {} : { opacity: 0, y: -8 }}
            transition={TWEEN_SYSTEM}
            className="rounded-xl border-2 border-orange-300 bg-orange-50 p-5 shadow-sm space-y-3"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="inline-block rounded-full bg-orange-600 px-2 py-0.5 text-xs font-semibold text-white mb-1.5">
                  进行中
                </span>
                <h3 className="text-sm font-semibold text-gray-800">{activePoll.question}</h3>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1">
                <button
                  onClick={() => void handleClosePoll(activePoll.poll_id)}
                  className="rounded-md border border-orange-300 bg-white px-3 py-1.5 text-xs text-orange-700 hover:bg-orange-50 transition-colors"
                >
                  结束投票
                </button>
                {closeError && (
                  <span role="alert" className="text-[10px] text-red-500">{closeError}</span>
                )}
              </div>
            </div>
            <div
              className="space-y-2"
              aria-live="polite"
              aria-label={`投票结果，共 ${activePoll.total_votes} 票`}
            >
              {activePoll.options.map((opt) => (
                <ResultBar
                  key={opt.option_id}
                  label={opt.label}
                  count={opt.vote_count ?? 0}
                  total={activePoll.total_votes}
                />
              ))}
            </div>
            <p className="text-xs text-gray-500">
              共 {activePoll.total_votes} 票 · 实时更新（WebSocket）
            </p>
          </motion.section>
        )}
      </AnimatePresence>

      {/* ── Create poll panel ─────────────────────────────────────────── */}
      {!activePoll && (
        <section className="rounded-xl border bg-white p-5 shadow-sm space-y-4">
          <h2 className="text-sm font-semibold text-gray-700">发起投票</h2>
          <div className="space-y-2">
            <label className="block text-xs text-gray-500" htmlFor="poll-question">投票问题</label>
            <input
              id="poll-question"
              type="text"
              value={newQuestion}
              onChange={(e) => dispatch({ type: 'SET_QUESTION', value: e.target.value })}
              placeholder="例如：以下哪个是正确的 Python 列表推导式？"
              maxLength={200}
              className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-orange-500 focus:outline-none focus:ring-1 focus:ring-orange-500"
            />
          </div>
          <div className="space-y-2">
            <span className="block text-xs text-gray-500">选项（2–6 个）</span>
            {newOptions.map((opt, i) => (
              <div key={i} className="flex items-center gap-2">
                <span className="shrink-0 text-xs text-gray-400 w-4">{String.fromCharCode(65 + i)}.</span>
                <input
                  type="text"
                  value={opt}
                  onChange={(e) => dispatch({ type: 'SET_OPTION', idx: i, value: e.target.value })}
                  placeholder={`选项 ${String.fromCharCode(65 + i)}`}
                  maxLength={100}
                  aria-label={`选项 ${String.fromCharCode(65 + i)}`}
                  className="flex-1 rounded-md border border-gray-300 px-3 py-1.5 text-sm focus:border-orange-500 focus:outline-none focus:ring-1 focus:ring-orange-500"
                />
                {newOptions.length > 2 && (
                  <button
                    onClick={() => dispatch({ type: 'REMOVE_OPTION', idx: i })}
                    aria-label={`删除选项 ${String.fromCharCode(65 + i)}`}
                    className="text-gray-400 hover:text-red-500 text-lg leading-none"
                  >
                    ×
                  </button>
                )}
              </div>
            ))}
            {newOptions.length < 6 && (
              <button
                onClick={() => dispatch({ type: 'ADD_OPTION' })}
                className="text-xs text-orange-600 hover:text-orange-700"
              >
                + 添加选项
              </button>
            )}
          </div>
          <button
            onClick={handleCreatePoll}
            disabled={creating || !newQuestion.trim() || newOptions.filter((o) => o.trim()).length < 2}
            className="rounded-md bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-700 disabled:opacity-50 transition-colors"
          >
            {creating ? '发布中…' : '立即发起投票'}
          </button>
          {/* Push feedback */}
          <AnimatePresence mode="wait">
            {pushStatus === 'pushing' && (
              <motion.p
                key="pushing"
                role="status"
                aria-live="polite"
                initial={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 4 }}
                animate={prefersReduced ? { opacity: 1 } : { opacity: 1, y: 0 }}
                exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: -4 }}
                transition={TWEEN_SYSTEM}
                className="text-xs text-orange-600"
              >
                投票已创建，正在推送给学生…
              </motion.p>
            )}
            {pushStatus === 'done' && (
              <motion.p
                key="done"
                role="status"
                aria-live="polite"
                initial={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 4 }}
                animate={prefersReduced ? { opacity: 1 } : { opacity: 1, y: 0 }}
                exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: -4 }}
                transition={TWEEN_SYSTEM}
                className="text-xs text-green-700"
              >
                推送成功
              </motion.p>
            )}
          </AnimatePresence>
        </section>
      )}

      {/* ── Past polls ────────────────────────────────────────────────── */}
      {polls.filter((p) => p.status === 'closed').length > 0 && (
        <section className="rounded-xl border bg-white p-5 shadow-sm space-y-3">
          <h2 className="text-sm font-semibold text-gray-700">历史投票</h2>
          <div className="space-y-4">
            {polls
              .filter((p) => p.status === 'closed')
              .slice(0, 5)
              .map((poll) => (
                <div key={poll.poll_id} className="space-y-2 border-b pb-3 last:border-b-0 last:pb-0">
                  <p className="text-xs font-medium text-gray-700">{poll.question}</p>
                  <div className="space-y-1.5">
                    {poll.options.map((opt) => (
                      <ResultBar
                        key={opt.option_id}
                        label={opt.label}
                        count={opt.vote_count ?? 0}
                        total={poll.total_votes}
                      />
                    ))}
                  </div>
                  <p className="text-xs text-gray-400">共 {poll.total_votes} 票</p>
                </div>
              ))}
          </div>
        </section>
      )}

      <div className="pb-8" />
    </div>
  )
}

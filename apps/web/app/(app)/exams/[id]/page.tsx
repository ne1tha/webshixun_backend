'use client'

import { useEffect, useReducer, useCallback, useState, use, useRef } from 'react'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import { useRouter } from 'next/navigation'
import dynamic from 'next/dynamic'
import { useUserStore } from '@/lib/store'
import { lmsApi } from '@/lib/api/lms'
import type { ExamSession, ExamQuestion, JudgeRunResult, ExamResult } from '@/lib/types/lms'

// Monaco loaded lazily — never in the main bundle
const MonacoEditorWrapper = dynamic(
  () => import('@/components/tasks/MonacoEditorWrapper'),
  { ssr: false, loading: () => <div className="animate-pulse bg-neutral-100 h-48 rounded" /> }
)

// Tween for system-initiated transitions; spring declared below for gesture-triggered elements
const TWEEN = { type: 'tween', duration: 0.2, ease: 'easeOut' } as const

// ─── Timer ────────────────────────────────────────────────────────────────────
function formatTime(ms: number): string {
  if (ms <= 0) return '00:00'
  const totalSec = Math.floor(ms / 1000)
  const m = Math.floor(totalSec / 60)
  const s = totalSec % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

function CountdownTimer({ endsAt, onExpire }: { endsAt: string; onExpire: () => void }) {
  const prefersReduced = useReducedMotion()
  const [remaining, setRemaining] = useState(() => new Date(endsAt).getTime() - Date.now())
  const expiredRef = useRef(false)

  useEffect(() => {
    const id = setInterval(() => {
      const rem = new Date(endsAt).getTime() - Date.now()
      setRemaining(rem)
      if (rem <= 0 && !expiredRef.current) {
        expiredRef.current = true
        clearInterval(id)
        onExpire()
      }
    }, 1000)
    return () => clearInterval(id)
  }, [endsAt, onExpire])

  const urgent = remaining < 5 * 60 * 1000 && remaining > 0
  const label = formatTime(remaining)

  return (
    <motion.div
      animate={urgent && !prefersReduced ? { scale: [1, 1.04, 1] } : {}}
      transition={{ repeat: Infinity, duration: 1.2 }}
      className={`flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-mono font-semibold ${
        remaining <= 0 ? 'bg-neutral-100 text-neutral-500' : urgent ? 'bg-red-50 text-red-700 border border-red-200' : 'bg-neutral-100 text-neutral-700'
      }`}
      role="timer"
      aria-live="off"
      aria-label={`剩余考试时间 ${label}`}
    >
      <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
        <circle cx="12" cy="12" r="10" /><path strokeLinecap="round" d="M12 6v6l4 2" />
      </svg>
      {label}
    </motion.div>
  )
}

// ─── MCQ question ─────────────────────────────────────────────────────────────
function McqQuestion({
  q,
  value,
  onChange,
  submitted,
}: {
  q: ExamQuestion
  value: string
  onChange: (v: string) => void
  submitted: boolean
}) {
  const opts = q.options ?? ['A', 'B', 'C', 'D']
  return (
    <fieldset className="space-y-2">
      <legend className="sr-only">选择题选项</legend>
      {opts.map((opt, i) => {
        const label = String.fromCharCode(65 + i) // A, B, C, D
        const checked = value === label
        return (
          <label
            key={label}
            className={`flex items-start gap-3 rounded-lg border p-3 cursor-pointer transition-colors ${
              submitted
                ? 'cursor-not-allowed opacity-70'
                : checked
                  ? 'border-orange-500 bg-orange-50'
                  : 'border-neutral-200 hover:border-orange-300 hover:bg-orange-50/50'
            }`}
          >
            <input
              type="radio"
              name={`q-${q.question_id}`}
              value={label}
              checked={checked}
              disabled={submitted}
              onChange={() => !submitted && onChange(label)}
              className="mt-0.5 accent-orange-600"
            />
            <span className="text-sm text-neutral-800">
              <span className="font-medium mr-2">{label}.</span>
              {opt}
            </span>
          </label>
        )
      })}
    </fieldset>
  )
}

// ─── Fill / Short answer question ────────────────────────────────────────────
function FillQuestion({
  q,
  value,
  onChange,
  submitted,
}: {
  q: ExamQuestion
  value: string
  onChange: (v: string) => void
  submitted: boolean
}) {
  const isShort = q.type === 'short_answer'
  return isShort ? (
    <textarea
      value={value}
      onChange={(e) => !submitted && onChange(e.target.value)}
      disabled={submitted}
      rows={4}
      placeholder="在此输入你的答案…"
      aria-label="简答题答案"
      className="w-full rounded-md border border-neutral-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500 disabled:bg-neutral-50 disabled:cursor-not-allowed resize-none"
    />
  ) : (
    <input
      type="text"
      value={value}
      onChange={(e) => !submitted && onChange(e.target.value)}
      disabled={submitted}
      placeholder="在此输入答案…"
      aria-label="填空题答案"
      className="w-full rounded-md border border-neutral-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500 disabled:bg-neutral-50 disabled:cursor-not-allowed"
    />
  )
}

// ─── Code question ────────────────────────────────────────────────────────────
function CodeQuestion({
  q,
  value,
  onChange,
  submitted,
  examSessionId,
  studentId,
}: {
  q: ExamQuestion
  value: string
  onChange: (v: string) => void
  submitted: boolean
  examSessionId: string
  studentId: string
}) {
  const [runResult, setRunResult] = useState<JudgeRunResult | null>(null)
  const [running, setRunning] = useState(false)

  async function handleRun() {
    if (running) return
    setRunning(true)
    try {
      const res = await lmsApi.judgeRun({
        exam_session_id: examSessionId,
        question_id: q.question_id,
        source_code: value,
        language: 'python',
      })
      setRunResult(res)
    } catch {
      setRunResult({ stdout: null, stderr: '运行失败，请稍后重试', compile_output: null, status: { id: 0, description: '错误' }, time: '0', memory: 0 })
    } finally {
      setRunning(false)
    }
  }

  return (
    <div className="space-y-2">
      <div className="rounded overflow-hidden border border-neutral-200" style={{ height: 220 }}>
        <MonacoEditorWrapper
          value={value}
          onChange={(v) => !submitted && onChange(v)}
          language="python"
          phase="independent"
          sessionId={`exam-${examSessionId}-${q.question_id}`}
          studentId={studentId}
        />
      </div>
      {!submitted && (
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleRun}
            disabled={running}
            className="rounded border border-neutral-300 px-3 py-1.5 text-xs font-medium text-neutral-600 hover:bg-neutral-50 disabled:opacity-50"
          >
            {running ? '运行中…' : '运行测试'}
          </button>
          <span className="text-xs text-neutral-400">考试期间仅供本地测试，不影响最终评分</span>
        </div>
      )}
      {runResult && (
        <div className="rounded bg-neutral-900 px-3 py-2 text-xs font-mono">
          {runResult.compile_output && (
            <p className="text-amber-400 mb-1">编译: {runResult.compile_output}</p>
          )}
          {runResult.stdout && <p className="text-green-400">{runResult.stdout}</p>}
          {runResult.stderr && <p className="text-red-400">{runResult.stderr}</p>}
          <p className="text-neutral-500 mt-1">状态: {runResult.status.description} · {runResult.time}s</p>
        </div>
      )}
    </div>
  )
}

// ─── Exam state machine ───────────────────────────────────────────────────────
type ExamPhase = 'loading' | 'active' | 'submitting' | 'submitted' | 'error'

interface ExamState {
  phase: ExamPhase
  session: ExamSession | null
  answers: Record<string, string>
  currentIdx: number
  tabSwitchCount: number
  errorMsg: string | null
  examResult: ExamResult | null
}

type ExamAction =
  | { type: 'LOADED'; session: ExamSession }
  | { type: 'ANSWER'; questionId: string; value: string }
  | { type: 'NAV'; idx: number }
  | { type: 'TAB_SWITCH' }
  | { type: 'SUBMITTING' }
  | { type: 'SUBMITTED' }
  | { type: 'RESULT_LOADED'; result: ExamResult }
  | { type: 'ERROR'; msg: string }

function examReducer(s: ExamState, a: ExamAction): ExamState {
  switch (a.type) {
    case 'LOADED':
      return { ...s, phase: 'active', session: a.session, answers: a.session.answers ?? {} }
    case 'ANSWER':
      return { ...s, answers: { ...s.answers, [a.questionId]: a.value } }
    case 'NAV':
      return { ...s, currentIdx: a.idx }
    case 'TAB_SWITCH':
      return { ...s, tabSwitchCount: s.tabSwitchCount + 1 }
    case 'SUBMITTING':
      return { ...s, phase: 'submitting' }
    case 'SUBMITTED':
      return { ...s, phase: 'submitted' }
    case 'RESULT_LOADED':
      return { ...s, examResult: a.result }
    case 'ERROR':
      return { ...s, phase: 'error', errorMsg: a.msg }
    default:
      return s
  }
}

const INITIAL: ExamState = {
  phase: 'loading',
  session: null,
  answers: {},
  currentIdx: 0,
  tabSwitchCount: 0,
  errorMsg: null,
  examResult: null,
}

// ─── Page ─────────────────────────────────────────────────────────────────────
export default function ExamPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: examSessionId } = use(params)
  const router = useRouter()
  const user = useUserStore((s) => s.user)
  const prefersReduced = useReducedMotion()
  const [state, dispatch] = useReducer(examReducer, INITIAL)
  const springNav = prefersReduced ? { duration: 0 } : { type: 'spring' as const, stiffness: 360, damping: 30 }

  // Start or resume exam session.
  // The URL param (examSessionId) is a task UUID, not a session UUID.
  // We call startExamSession to create/resume a session for this task,
  // then use the returned exam_session_id for all subsequent calls.
  useEffect(() => {
    if (!user) return
    lmsApi.startExamSession(examSessionId, user.id)
      .then((session) => dispatch({ type: 'LOADED', session }))
      .catch((e: unknown) => dispatch({ type: 'ERROR', msg: e instanceof Error ? e.message : '加载考试失败' }))
  }, [examSessionId, user])

  // handleSubmit ref — avoids stale closure in handleExpire while keeping
  // handleExpire stable across renders (CountdownTimer holds it in an effect dep).
  const handleSubmitRef = useRef<() => void>(() => undefined)

  // Anti-tab-switch detection
  useEffect(() => {
    if (state.phase !== 'active') return
    function handleVisibility() {
      if (document.hidden) {
        dispatch({ type: 'TAB_SWITCH' })
      }
    }
    document.addEventListener('visibilitychange', handleVisibility)
    return () => document.removeEventListener('visibilitychange', handleVisibility)
  }, [state.phase])

  // Stable callback passed to CountdownTimer; always calls the latest handleSubmit via ref.
  const handleExpire = useCallback(() => {
    handleSubmitRef.current()
  }, [])

  async function handleSubmit() {
    if (!state.session || state.phase !== 'active') return
    dispatch({ type: 'SUBMITTING' })
    try {
      await lmsApi.submitExam(state.session.exam_session_id, state.answers)
      dispatch({ type: 'SUBMITTED' })
      // Fetch per-question result immediately; failures are non-fatal
      lmsApi.getExamResult(state.session.exam_session_id)
        .then((result) => dispatch({ type: 'RESULT_LOADED', result }))
        .catch(() => { /* result unavailable — panel shows fallback */ })
    } catch (e) {
      dispatch({ type: 'ERROR', msg: e instanceof Error ? e.message : '提交失败' })
    }
  }

  // Keep ref current so handleExpire always calls the latest version.
  handleSubmitRef.current = handleSubmit

  const { phase, session, answers, currentIdx, tabSwitchCount, examResult } = state

  if (phase === 'loading') {
    return (
      <div className="max-w-3xl mx-auto space-y-4 animate-pulse">
        <div className="h-8 w-48 rounded bg-gray-200" />
        <div className="h-64 rounded-lg bg-gray-100" />
      </div>
    )
  }

  if (phase === 'error') {
    return (
      <div className="max-w-3xl mx-auto p-6 rounded-lg border bg-white shadow-sm">
        <p className="text-sm text-red-600 mb-3">{state.errorMsg ?? '考试加载失败'}</p>
        <button onClick={() => router.back()} className="text-sm text-orange-600 hover:underline">返回</button>
      </div>
    )
  }

  if (phase === 'submitted') {
    return (
      <div className="max-w-3xl mx-auto">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ type: 'tween', duration: 0.25, ease: 'easeOut' }}
          className="rounded-lg border bg-white shadow-sm overflow-hidden"
        >
          {/* Score header */}
          <div className="px-6 py-6 border-b border-neutral-100 flex items-center gap-4">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-green-100">
              <svg className="w-7 h-7 text-green-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4" />
              </svg>
            </div>
            <div>
              <h1 className="text-xl font-bold text-gray-900">考试已提交</h1>
              {examResult ? (
                <p className="text-2xl font-bold text-orange-600 mt-0.5">
                  {examResult.total_score} <span className="text-base font-normal text-gray-500">/ {examResult.max_score} 分</span>
                </p>
              ) : (
                <p className="text-sm text-gray-500 mt-0.5 animate-pulse">正在加载成绩…</p>
              )}
            </div>
          </div>

          {/* Per-question breakdown */}
          {examResult && (
            <ul className="divide-y divide-neutral-100" aria-label="各题详情">
              {examResult.questions.map((q, i) => {
                const isManual = q.is_manual_grading
                const isCorrect =
                  !isManual &&
                  q.correct_answer !== undefined &&
                  q.student_answer.trim().toLowerCase() === q.correct_answer.trim().toLowerCase()
                const isWrong =
                  !isManual &&
                  q.correct_answer !== undefined &&
                  !isCorrect

                return (
                  <li key={q.id} className="px-6 py-4 space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <span className="text-sm font-medium text-gray-700">第 {i + 1} 题</span>
                      {isManual ? (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-700">
                          <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                          </svg>
                          等待教师批改
                        </span>
                      ) : isCorrect ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-green-100 px-2.5 py-0.5 text-xs font-medium text-green-700" aria-label="正确">
                          <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                          </svg>
                          正确
                        </span>
                      ) : isWrong ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-medium text-red-700" aria-label="错误">
                          <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                          </svg>
                          错误
                        </span>
                      ) : null}
                    </div>

                    {!isManual && (
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <p className="text-xs text-gray-400 mb-0.5">你的答案</p>
                          <p className={`text-sm rounded px-2 py-1 ${isWrong ? 'bg-red-50 text-red-800' : 'bg-neutral-50 text-gray-800'}`}>
                            {q.student_answer || <span className="italic text-gray-400">（未作答）</span>}
                          </p>
                        </div>
                        {q.correct_answer !== undefined && (
                          <div>
                            <p className="text-xs text-gray-400 mb-0.5">正确答案</p>
                            <p className="text-sm rounded px-2 py-1 bg-green-50 text-green-800">{q.correct_answer}</p>
                          </div>
                        )}
                      </div>
                    )}

                    {isManual && q.student_answer && (
                      <div>
                        <p className="text-xs text-gray-400 mb-0.5">你的答案</p>
                        <p className="text-sm rounded px-2 py-1 bg-neutral-50 text-gray-800 whitespace-pre-wrap">{q.student_answer}</p>
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          )}

          {/* Footer */}
          <div className="px-6 py-4 border-t border-neutral-100 flex items-center justify-between">
            <button
              onClick={() => router.push(`/exams/${examSessionId}/reflection`)}
              className="rounded-md border border-orange-600 px-5 py-2 text-sm font-medium text-orange-600 hover:bg-orange-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
            >
              反思本次考试
            </button>
            <button
              onClick={() => router.push('/tasks')}
              className="rounded-md bg-orange-600 px-5 py-2 text-sm font-medium text-white hover:bg-orange-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
            >
              返回任务列表
            </button>
          </div>
        </motion.div>
      </div>
    )
  }

  if (!session) return null
  const questions = session.questions
  const current = questions[currentIdx]
  if (!current) return null

  const answeredCount = questions.filter((q) => (answers[q.question_id] ?? '').trim().length > 0).length
  const isSubmitting = phase === 'submitting'

  return (
    <div className="max-w-4xl mx-auto flex flex-col gap-4 min-h-[calc(100vh-8rem)]">
      {/* Proctoring notice — shown once at top of active exam (system-initiated tween) */}
      <motion.div
        initial={{ opacity: 0, y: -6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={TWEEN}
        className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 flex items-center gap-2 text-xs text-amber-800"
        role="status"
        aria-live="polite"
      >
        <svg className="h-4 w-4 shrink-0 text-amber-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
        </svg>
        <span>
          <span className="font-medium">考试监控已启动</span>
          <span className="ml-1">· 题目已按学生随机排序 · 切屏行为将被记录 · 计时结束后自动交卷</span>
        </span>
      </motion.div>

      {/* Header bar */}
      <div className="rounded-lg border bg-white shadow-sm px-4 py-3 flex items-center gap-4 flex-wrap">
        <div className="flex-1 min-w-0">
          <h1 className="text-base font-bold text-gray-900 truncate">{session.title}</h1>
          <p className="text-xs text-gray-500">
            已答 {answeredCount} / {questions.length} 题
            {tabSwitchCount > 0 && (
              <span className="ml-2 text-amber-600">
                · {tabSwitchCount} 次切屏（已记录）
              </span>
            )}
          </p>
        </div>
        <CountdownTimer endsAt={session.ends_at} onExpire={handleExpire} />
        <motion.button
          type="button"
          onClick={() => void handleSubmit()}
          disabled={isSubmitting}
          {...(!prefersReduced && { whileTap: { scale: 0.96 } })}
          transition={{ type: 'spring', stiffness: 420, damping: 20 }}
          className="rounded-md bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-700 disabled:opacity-60 disabled:cursor-not-allowed"
        >
          {isSubmitting ? '提交中…' : '交卷'}
        </motion.button>
      </div>

      <div className="flex gap-4 flex-1">
        {/* Question navigator sidebar */}
        <div className="w-36 shrink-0 space-y-2">
          <p className="text-xs font-medium text-gray-500 px-1">题目导航</p>
          <div className="grid grid-cols-4 gap-1">
            {questions.map((q, i) => {
              const answered = (answers[q.question_id] ?? '').trim().length > 0
              const isCurrent = i === currentIdx
              return (
                <motion.button
                  key={q.question_id}
                  type="button"
                  onClick={() => dispatch({ type: 'NAV', idx: i })}
                  {...(!prefersReduced && { whileTap: { scale: 0.9 } })}
                  transition={springNav}
                  aria-label={`第 ${i + 1} 题${answered ? '，已作答' : '，未作答'}${isCurrent ? '，当前题' : ''}`}
                  aria-current={isCurrent ? 'true' : undefined}
                  className={`h-8 w-8 rounded text-xs font-medium transition-colors ${
                    isCurrent
                      ? 'bg-orange-600 text-white'
                      : answered
                        ? 'bg-green-100 text-green-700'
                        : 'bg-neutral-100 text-neutral-500 hover:bg-neutral-200'
                  }`}
                >
                  {i + 1}
                </motion.button>
              )
            })}
          </div>
          <div className="space-y-1 pt-2 px-1">
            <div className="flex items-center gap-1.5 text-xs text-gray-500">
              <div className="h-3 w-3 rounded-sm bg-green-100" aria-hidden /> 已作答
            </div>
            <div className="flex items-center gap-1.5 text-xs text-gray-500">
              <div className="h-3 w-3 rounded-sm bg-neutral-100" aria-hidden /> 未作答
            </div>
          </div>
        </div>

        {/* Question content */}
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={currentIdx}
            initial={{ opacity: 0, x: 12 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -12 }}
            transition={TWEEN}
            className="flex-1 rounded-lg border bg-white shadow-sm p-5 space-y-4"
          >
            <div className="flex items-start gap-3">
              <span className="shrink-0 text-lg font-bold text-orange-600">{currentIdx + 1}.</span>
              <div className="flex-1 space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                    current.type === 'mcq' ? 'bg-blue-100 text-blue-700' :
                    current.type === 'fill' ? 'bg-purple-100 text-purple-700' :
                    current.type === 'code' ? 'bg-amber-100 text-amber-700' :
                    'bg-neutral-100 text-neutral-600'
                  }`}>
                    {current.type === 'mcq' ? '选择题' : current.type === 'fill' ? '填空题' : current.type === 'code' ? '编程题' : '简答题'}
                  </span>
                  {current.points !== undefined && (
                    <span className="text-xs text-gray-400">{current.points} 分</span>
                  )}
                </div>
                <p className="text-sm text-gray-800 leading-relaxed whitespace-pre-wrap">{current.content}</p>
              </div>
            </div>

            {/* Answer input */}
            <div className="ml-7">
              {current.type === 'mcq' && (
                <McqQuestion
                  q={current}
                  value={answers[current.question_id] ?? ''}
                  onChange={(v) => dispatch({ type: 'ANSWER', questionId: current.question_id, value: v })}
                  submitted={isSubmitting}
                />
              )}
              {(current.type === 'fill' || current.type === 'short_answer') && (
                <FillQuestion
                  q={current}
                  value={answers[current.question_id] ?? ''}
                  onChange={(v) => dispatch({ type: 'ANSWER', questionId: current.question_id, value: v })}
                  submitted={isSubmitting}
                />
              )}
              {current.type === 'code' && session && (
                <CodeQuestion
                  q={current}
                  value={answers[current.question_id] ?? (current.starter_code ?? '# 编写代码\n')}
                  onChange={(v) => dispatch({ type: 'ANSWER', questionId: current.question_id, value: v })}
                  submitted={isSubmitting}
                  examSessionId={session.exam_session_id}
                  studentId={user?.id ?? ''}
                />
              )}
            </div>

            {/* Prev / Next navigation */}
            <div className="flex items-center justify-between pt-2 border-t border-neutral-100 ml-7">
              <button
                type="button"
                onClick={() => dispatch({ type: 'NAV', idx: Math.max(0, currentIdx - 1) })}
                disabled={currentIdx === 0}
                className="rounded border border-neutral-300 px-3 py-1.5 text-sm text-neutral-600 hover:bg-neutral-50 disabled:opacity-30 disabled:cursor-not-allowed"
              >
                上一题
              </button>
              {currentIdx < questions.length - 1 ? (
                <button
                  type="button"
                  onClick={() => dispatch({ type: 'NAV', idx: currentIdx + 1 })}
                  className="rounded bg-orange-600 px-3 py-1.5 text-sm text-white hover:bg-orange-700"
                >
                  下一题
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleSubmit()}
                  disabled={isSubmitting}
                  className="rounded bg-orange-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-orange-700 disabled:opacity-60"
                >
                  {isSubmitting ? '提交中…' : '完成并交卷'}
                </button>
              )}
            </div>
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  )
}

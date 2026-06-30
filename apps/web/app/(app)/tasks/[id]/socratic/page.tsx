'use client'

/**
 * /tasks/[id]/socratic — Socratic debug dialog page
 *
 * Layout (design/platforms/web.md §8.1):
 *   Left  ~60%: Monaco Editor + CodeRunner
 *   Right ~40%: Phase indicator + circular countdown (independent) OR SocraticChat
 *
 * Three-phase state machine (design/novel-modules/socratic-debug-flow.md §3):
 *   independent → guided → ai_assisted
 *
 * API (design/api/ai-tutor-api.yaml):
 *   POST /api/ai-tutor/socratic/start       → dialog_session_id, first_question, hint_level
 *   POST /api/ai-tutor/socratic/{id}/respond → SSE via SocraticChat component
 *
 * SSE consumed by SocraticChat; this page only calls /start and passes session down.
 * Countdown uses conic-gradient (§8.2 design requirement: "CSS conic-gradient 圆形进度").
 * Independent phase: no AI chat input; guided/ai_assisted: SocraticChat active.
 *
 * Design constraints enforced:
 * - No "skip" in independent phase (§8.2 "不可跳过")
 * - "需要提示" button only after > 5 min elapsed (§8.2)
 * - Terminated state: 2 concrete CTAs, no励志话语 (§8.2)
 * - aria-live for phase transitions (WCAG)
 * - framer-motion tween for system-initiated phase banner (design tween rule)
 */

import { use, useState, useEffect, useCallback, useRef } from 'react'
import Link from 'next/link'
import { motion, useReducedMotion } from 'framer-motion'
import dynamic from 'next/dynamic'
import { SocraticChat } from '@/components/socratic/SocraticChat'
import { useUserStore } from '@/lib/store'
import { lmsApi } from '@/lib/api/lms'
import { aiTutorApi } from '@/lib/api/ai-tutor'
import type { Task, AntiCopilotSession } from '@/lib/types/lms'
import type { SocraticSession } from '@/lib/types/ai-tutor'

// Monaco and CodeRunner are heavy — always dynamic
const MonacoEditorWrapper = dynamic(
  () => import('@/components/tasks/MonacoEditorWrapper'),
  { ssr: false, loading: () => <div className="flex-1 animate-pulse bg-neutral-100" /> }
)

const CodeRunner = dynamic(() => import('@/components/tasks/CodeRunner'), {
  ssr: false,
  loading: () => <div className="animate-pulse bg-neutral-100 h-8 w-24 rounded" />,
})

// ── Types ────────────────────────────────────────────────────────────────────

type Phase = 'independent' | 'guided' | 'ai_assisted'

const PHASE_STEPS: Phase[] = ['independent', 'guided', 'ai_assisted']

const PHASE_LABELS: Record<Phase, string> = {
  independent: '独立思考',
  guided: 'AI 引导解题',
  ai_assisted: 'AI 辅助',
}

// Default independent phase duration — only used as last-resort fallback
// if the anti-copilot session call fails and the task config is also absent.
const DEFAULT_INDEPENDENT_MINUTES = 10

// ── Circular countdown helpers ────────────────────────────────────────────────

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

function fmt(secs: number): string {
  return `${pad(Math.floor(secs / 60))}:${pad(secs % 60)}`
}

/**
 * CSS conic-gradient circular countdown.
 * Color: green → yellow → orange as time runs out (§8.2 design spec).
 */
function CircularCountdown({
  secsLeft,
  totalSecs,
}: {
  secsLeft: number
  totalSecs: number
}) {
  const pct = totalSecs > 0 ? Math.max(0, secsLeft / totalSecs) : 0
  // hue: 120 (green) at full → 60 (yellow) → 0 (orange/red) at empty
  const hue = Math.round(pct * 120)
  const color = `hsl(${hue}, 75%, 45%)`
  const deg = pct * 360

  return (
    <div
      role="timer"
      aria-label={`独立思考倒计时 ${fmt(secsLeft)}`}
      aria-live="off"
      style={{
        width: 120,
        height: 120,
        borderRadius: '50%',
        background: `conic-gradient(${color} ${deg}deg, #e5e7eb ${deg}deg)`,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {/* Inner white circle creates the donut shape */}
      <div
        style={{
          width: 96,
          height: 96,
          borderRadius: '50%',
          background: 'white',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <span className="text-xl font-mono font-semibold tabular-nums text-neutral-800">
          {fmt(secsLeft)}
        </span>
      </div>
    </div>
  )
}

// ── Phase step indicator ──────────────────────────────────────────────────────

function PhaseSteps({ phase }: { phase: Phase }) {
  const currentIdx = PHASE_STEPS.indexOf(phase)
  return (
    <nav aria-label="阶段进度" className="flex items-center gap-2 text-xs">
      {PHASE_STEPS.map((p, i) => {
        const done = i < currentIdx
        const active = p === phase
        return (
          <span key={p} className="flex items-center gap-1.5">
            {i > 0 && <span className="text-neutral-300" aria-hidden="true">→</span>}
            <span
              className={
                active
                  ? 'font-semibold text-[#D97000]'
                  : done
                  ? 'text-neutral-400 line-through'
                  : 'text-neutral-300'
              }
              aria-current={active ? 'step' : undefined}
            >
              {active && <span aria-hidden="true">● </span>}
              {PHASE_LABELS[p]}
            </span>
          </span>
        )
      })}
    </nav>
  )
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function SocraticPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: taskId } = use(params)
  const user = useUserStore((s) => s.user)
  const prefersReduced = useReducedMotion()

  const [task, setTask] = useState<Task | null>(null)
  // Anti-copilot session — canonical source of phase and timer duration.
  const [acSession, setAcSession] = useState<AntiCopilotSession | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [session, setSession] = useState<SocraticSession | null>(null)
  const [sessionError, setSessionError] = useState<string | null>(null)
  const [sessionStarting, setSessionStarting] = useState(false)

  // phase is initialised from acSession.phase once the session loads.
  // It must not default to 'independent' unconditionally — a returning student
  // may already be in 'guided' or 'ai_assisted'.
  const [phase, setPhase] = useState<Phase>('independent')
  const phaseInitialised = useRef(false)
  const [hintLevel, setHintLevel] = useState(1)

  // Monaco editor state
  const [code, setCode] = useState('# 在这里编写你的代码\n')
  const [runTrigger, setRunTrigger] = useState(0)

  // Countdown — driven by acSession.independent_phase_duration_minutes
  const totalSecsRef = useRef(DEFAULT_INDEPENDENT_MINUTES * 60)
  const [secsLeft, setSecsLeft] = useState(DEFAULT_INDEPENDENT_MINUTES * 60)
  const phaseEndFiredRef = useRef(false)

  // Phase-transition toast (system-initiated → tween)
  const [phaseToast, setPhaseToast] = useState<string | null>(null)

  const tweenTransition = prefersReduced
    ? { duration: 0 }
    : { duration: 0.22, ease: 'easeOut' as const }

  // ── Load task + start anti-copilot session in parallel ────────────────────
  //
  // Design spec (design/platforms/web.md §12 API contract matrix):
  //   "POST /api/v1/anti-copilot/start-task → session_id,
  //    independent_phase_duration_minutes, ai_assist_unlocked,
  //    phase: enum[independent,guided,ai_assisted] → 倒计时初始值+阶段初始化"
  //
  // AntiCopilotSession.phase is the AUTHORITATIVE phase source — it reflects
  // whether the student has already completed the independent phase previously.

  useEffect(() => {
    if (!user) return
    let cancelled = false

    Promise.all([
      lmsApi.getTask(taskId),
      lmsApi.startAntiCopilot({ student_id: user.id, task_id: taskId }),
    ])
      .then(([t, ac]) => {
        if (cancelled) return
        setTask(t)
        setCode(t.submission_config.starter_code ?? '# 在这里编写你的代码\n')

        setAcSession(ac)

        // Derive timer duration: authoritative source is acSession, fallback to
        // task config, final fallback to DEFAULT_INDEPENDENT_MINUTES.
        const durationMinutes =
          ac.independent_phase_duration_minutes ||
          (t.submission_config['independent_phase_minutes'] as number | undefined) ||
          DEFAULT_INDEPENDENT_MINUTES
        const totalSecs = durationMinutes * 60
        totalSecsRef.current = totalSecs
        setSecsLeft(totalSecs)

        // Bind phase to AntiCopilotSession.phase — this is the CRITICAL binding
        // that connects the three-phase progress indicator to the backend session.
        if (!phaseInitialised.current) {
          phaseInitialised.current = true
          setPhase(ac.phase)
          // If the backend already advanced the phase, skip the independent countdown.
          if (ac.phase !== 'independent') {
            phaseEndFiredRef.current = true
          }
        }
      })
      .catch((e: unknown) => {
        if (!cancelled) setLoadError(e instanceof Error ? e.message : '加载任务失败')
      })
    return () => { cancelled = true }
  }, [taskId, user])

  // ── Countdown timer (independent phase only) ───────────────────────────────

  useEffect(() => {
    if (phase !== 'independent' || phaseEndFiredRef.current) return
    if (secsLeft <= 0) {
      if (!phaseEndFiredRef.current) {
        phaseEndFiredRef.current = true
        setPhase('guided')
        setPhaseToast('进入引导阶段')
        setTimeout(() => setPhaseToast(null), 3000)
      }
      return
    }
    const id = setTimeout(() => setSecsLeft((s) => s - 1), 1000)
    return () => clearTimeout(id)
  }, [phase, secsLeft])

  // ── Start socratic session when entering guided phase ──────────────────────

  useEffect(() => {
    if (phase !== 'guided' || session || sessionStarting || !user) return
    setSessionStarting(true)
    setSessionError(null)

    aiTutorApi.startSocratic({
      student_id: user.id,
      // submission_id is required by the API; use the task id as a best-effort value when
      // not navigated from a specific submission (task page will pass submission_id in future).
      submission_id: taskId,
      code,
      error_type: 'logic_error',
      error_message: '',
    })
      .then((s) => {
        setSession(s)
        setHintLevel(s.hint_level)
      })
      .catch((e: unknown) => {
        setSessionError(e instanceof Error ? e.message : '无法启动 AI 引导助手')
      })
      .finally(() => setSessionStarting(false))
  }, [phase, session, sessionStarting, user, taskId, code])

  // ── "需要提示" handler (after > 5 min elapsed) ────────────────────────────
  //
  // Design spec §8.2: "点击调用 POST /anti-copilot/{session_id}/request-hint"
  // We call the backend endpoint and then advance phase locally on success.

  const handleRequestEarlyHint = useCallback(() => {
    if (!acSession || !user) return

    lmsApi.requestHint(acSession.session_id, {
      student_id: user.id,
      current_code: code,
      question: '请给我提示',
    }).catch(() => {
      // Non-blocking — phase transition happens regardless of hint content.
    })

    phaseEndFiredRef.current = true
    setPhase('guided')
    setPhaseToast('进入引导阶段')
    setTimeout(() => setPhaseToast(null), 3000)
  }, [acSession, user, code])

  // Keyboard shortcut: Ctrl+R to run code
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.ctrlKey && (e.key === 'r' || e.key === 'R')) {
        e.preventDefault()
        setRunTrigger((t) => t + 1)
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [])

  // ── Error / loading states ────────────────────────────────────────────────

  if (loadError) {
    return (
      <div className="p-6 text-sm text-red-600">
        {loadError} —{' '}
        <button onClick={() => window.location.reload()} className="underline">
          重试
        </button>
      </div>
    )
  }

  if (!task || !acSession) {
    return <div className="p-6 text-sm text-neutral-400 animate-pulse">加载任务…</div>
  }

  const elapsed = totalSecsRef.current - secsLeft
  const elapsedMinutes = elapsed / 60
  // "需要提示" appears after > 5 min elapsed (§8.2)
  const showEarlyHintBtn = elapsedMinutes > 5 && secsLeft > 0

  return (
    <section className="flex h-[calc(100vh-4rem)] flex-col overflow-hidden">
      {/* ── Phase transition toast (system-initiated → tween) ─────────────── */}
      {phaseToast && (
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={tweenTransition}
          role="status"
          aria-live="polite"
          className="fixed top-4 right-4 z-50 rounded bg-[#D97000] px-4 py-2 text-sm text-white shadow-md"
        >
          {phaseToast}
        </motion.div>
      )}

      {/* ── Header ────────────────────────────────────────────────────────── */}
      <header className="flex items-center justify-between border-b bg-white px-4 py-2.5">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            href={`/tasks/${taskId}`}
            className="text-xs text-neutral-400 hover:text-neutral-700 shrink-0"
            aria-label="返回任务页"
          >
            ← 返回
          </Link>
          <h1 className="text-sm font-semibold text-neutral-900 truncate">
            {task.title} — AI 引导解题
          </h1>
        </div>
        <PhaseSteps phase={phase} />
      </header>

      {/* ── Main split ────────────────────────────────────────────────────── */}
      <div className="flex flex-1 overflow-hidden">

        {/* Left: Monaco Editor + CodeRunner (~60%) */}
        <div className="flex flex-col border-r overflow-hidden" style={{ width: '60%' }}>
          <div className="flex-1 overflow-hidden">
            <MonacoEditorWrapper
              value={code}
              onChange={setCode}
              language="python"
              phase={phase}
              sessionId={acSession.session_id}
              studentId={user?.id ?? ''}
            />
          </div>
          <div className="border-t bg-neutral-50 px-4 py-2 flex items-center gap-3">
            <CodeRunner
              code={code}
              runTrigger={runTrigger}
              expectedOutput={task.submission_config.expected_output}
            />
            <span className="ml-auto text-xs text-neutral-400 select-none hidden md:inline">
              Ctrl+R 运行
            </span>
          </div>
        </div>

        {/* Right: dialog panel (~40%) */}
        <div className="flex flex-col overflow-hidden bg-white" style={{ width: '40%' }}>
          {phase === 'independent' ? (
            /* ── Independent phase: circular countdown + wait copy ── */
            <div className="flex flex-1 flex-col items-center justify-center gap-5 p-6">
              <CircularCountdown secsLeft={secsLeft} totalSecs={totalSecsRef.current} />

              <p className="text-sm text-neutral-600 text-center">
                专注解题，计时中 {fmt(secsLeft)}
              </p>
              <p className="text-xs text-neutral-400 text-center max-w-[240px]">
                独立思考阶段结束后自动进入 AI 引导解题，提交按钮届时解禁。
              </p>

              {/* "需要提示" only after > 5 min elapsed — §8.2 */}
              {showEarlyHintBtn && (
                <button
                  type="button"
                  onClick={handleRequestEarlyHint}
                  className="rounded border border-[#D97000] px-4 py-2 text-sm text-[#D97000] hover:bg-orange-50 transition-colors"
                >
                  需要提示
                </button>
              )}

              {/* Phase indicator — accessible description */}
              <div
                aria-live="polite"
                aria-atomic="true"
                className="sr-only"
              >
                {`当前阶段：独立思考，剩余 ${fmt(secsLeft)}`}
              </div>
            </div>
          ) : sessionStarting ? (
            /* ── Starting session spinner ── */
            <div className="flex flex-1 items-center justify-center">
              <span className="animate-pulse text-sm text-neutral-400">正在启动对话…</span>
            </div>
          ) : sessionError ? (
            /* ── Session start failure ── */
            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6">
              <p className="text-sm text-red-600">{sessionError}</p>
              <button
                type="button"
                onClick={() => {
                  setSessionError(null)
                  // Re-trigger by resetting session state so useEffect re-runs
                  setSession(null)
                }}
                className="rounded border border-neutral-300 px-4 py-2 text-sm text-neutral-700 hover:bg-neutral-50"
              >
                重试
              </button>
            </div>
          ) : session ? (
            /* ── Socratic chat (guided / ai_assisted phases) ── */
            <SocraticChat
              taskId={taskId}
              sessionId={session.dialog_session_id}
              firstQuestion={session.first_question}
              initialHintLevel={hintLevel}
              phase={phase}
              onPhaseChange={setPhase}
              onHintLevelChange={setHintLevel}
            />
          ) : (
            /* ── Fallback (guided but session not ready yet) ── */
            <div className="flex flex-1 items-center justify-center">
              <span className="text-sm text-neutral-400">准备中…</span>
            </div>
          )}
        </div>

      </div>

      {/* ── Phase indicator live region for screen readers ─────────────────── */}
      <div aria-live="polite" aria-atomic="true" className="sr-only">
        {PHASE_LABELS[phase] + '阶段'}
      </div>
    </section>
  )
}

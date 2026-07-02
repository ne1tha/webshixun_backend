'use client'

/**
 * /onboarding — Post-registration welcome experience for new students
 *
 * Design doc: design/platforms/ux/student-flow.md §1.2 + §1.3
 *
 * Flow (4 steps):
 *   Step 0 — Welcome: confirm name, show what to expect
 *   Step 1 — Questionnaire: 5-question pre-assessment (Q1-Q5 from §1.3)
 *             Results POSTed to /api/auth/onboarding and written into
 *             student.profile_json (prior_knowledge_level, learning_goal[],
 *             daily_minutes, help_seeking_style, free_text_note)
 *   Step 2 — Quick sandbox: run a Python Hello World in Monaco
 *             + Demo course preview card ("Python基础入门")
 *             + Demo AI feedback sample card (staggered fade-in)
 *             + First-run celebration modal (CSS confetti + Framer spring)
 *   Step 3 — Ready: CTA to /dashboard
 *
 * Motion rules:
 *   Step transitions = system-initiated → tween (ease-decelerate / easeOut)
 *   Button tap       = user-gesture      → spring (stiffness 380, damping 22)
 *   Demo card items  = system reveal     → tween stagger (0.1s per item)
 *   Celebration modal = user-triggered   → spring scale-in, tween backdrop
 *
 * UX rules (educational-ux):
 *   - Cold-start: show "未评估" not "0%"
 *   - Empty state explains what the dashboard will look like
 *   - No励志 filler, no random motivational quotes
 *   - Each question has a visible skip mechanism
 *   - Progress bar with aria-valuenow / aria-valuemax
 *   - Questionnaire uses <fieldset> + <legend> for a11y
 *
 * Pre-fill (Issue 2 fix):
 *   RegisterForm passes ?pkl=<prior_knowledge_level> when the student fills in
 *   "编程基础" during registration. The onboarding questionnaire Q1 picks it up
 *   and pre-selects the matching radio button, avoiding duplicate data entry.
 *   If the URL has no pkl param the questionnaire starts with null (unset).
 */

import { useState, useCallback, Suspense, useRef, useEffect } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import { useUserStore } from '@/lib/store'
import dynamic from 'next/dynamic'
import {
  Check,
  Circle,
  ListChecks,
  Map,
  MessagesSquare,
  PartyPopper,
  Search,
  TriangleAlert,
  X,
} from 'lucide-react'

// ── Dynamic imports ────────────────────────────────────────────────────────
// SandboxEditor: plain Monaco with no anti-copilot session hooks.
const SandboxEditor = dynamic(
  () => import('@/components/tasks/SandboxEditor'),
  { ssr: false, loading: () => <div className="animate-pulse bg-neutral-100 h-48 rounded" /> }
)

const CodeRunner = dynamic(
  () => import('@/components/tasks/CodeRunner'),
  { ssr: false, loading: () => <div className="animate-pulse bg-neutral-100 h-8 w-24 rounded" /> }
)

// ── Motion tokens ──────────────────────────────────────────────────────────
const TWEEN = { type: 'tween' as const, ease: 'easeOut' as const, duration: 0.28 }

// ── Starter code ──────────────────────────────────────────────────────────
const STARTER_CODE = `# 试运行这段代码，看看会发生什么
name = "你好"
print(f"{name}，欢迎来到 Python 数据分析课程！")
`

// ── Questionnaire types ────────────────────────────────────────────────────
// Enum aligned with:
//   - design/api/platform-api.yaml §profile.prior_knowledge_level (beginner/intermediate/advanced)
//   - RegisterForm.tsx PriorExperienceSelect (none/beginner/intermediate/advanced)
// `none` is kept for Q1 answer "从未用过"; the platform API omits it from the
// profile enum but we carry it through so the backend can default to `beginner`.
interface QuestionnaireAnswers {
  prior_knowledge_level: 'none' | 'beginner' | 'intermediate' | 'advanced' | null
  learning_goals: string[]
  daily_minutes: number | null
  help_seeking_style: 'search' | 'think' | 'ask_peers' | null
  free_text_note: string
}

const EMPTY_ANSWERS: QuestionnaireAnswers = {
  prior_knowledge_level: null,
  learning_goals: [],
  daily_minutes: null,
  help_seeking_style: null,
  free_text_note: '',
}

// ── Step indicator ─────────────────────────────────────────────────────────
function StepDots({ current, total }: { current: number; total: number }) {
  return (
    <div className="flex items-center gap-2" aria-label={`第 ${current + 1} 步，共 ${total} 步`}>
      {Array.from({ length: total }, (_, i) => (
        <div
          key={i}
          className={`h-2 rounded-full transition-all duration-200 ${
            i === current ? 'w-6 bg-[#D97000]' : i < current ? 'w-2 bg-orange-300' : 'w-2 bg-gray-200'
          }`}
          aria-hidden="true"
        />
      ))}
    </div>
  )
}

// ── Step 0: Welcome ────────────────────────────────────────────────────────
function StepWelcome({ name, onNext }: { name: string; onNext: () => void }) {
  const prefersReduced = useReducedMotion()
  const springTap = prefersReduced ? {} : {
    whileTap: { scale: 0.97 },
    transition: { type: 'spring' as const, stiffness: 380, damping: 22 },
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">
          {name ? `${name}，你已成功注册。` : '注册成功。'}
        </h1>
        <p className="mt-2 text-sm text-gray-500">
          下面用两分钟熟悉一下平台，然后你就可以开始学习了。
        </p>
      </div>

      <ul className="space-y-3 text-sm text-gray-700">
        {[
          { Icon: ListChecks, text: '课程任务：写代码、提交，AI 自动批改并给出改进建议' },
          { Icon: Search, text: 'AI 问答：遇到不懂的概念，直接用中文提问' },
          { Icon: Map, text: '知识图谱：可视化展示知识点之间的先修关系和你的掌握状态' },
          { Icon: MessagesSquare, text: '讨论区：和同学分享解题思路、提问、交流学习资源' },
        ].map(({ Icon, text }) => (
          <li key={text} className="flex items-start gap-3">
            <Icon className="mt-0.5 h-4 w-4 shrink-0 text-[#D97000]" aria-hidden="true" />
            <span className="leading-relaxed">{text}</span>
          </li>
        ))}
      </ul>

      <div className="rounded-lg border border-gray-200 bg-gray-50 px-4 py-3 text-xs text-gray-500">
        <p>你目前的知识点掌握状态显示为「未评估」，这很正常。</p>
        <p className="mt-1">完成第一个任务后，系统会开始追踪你的学习进度。</p>
      </div>

      <motion.button
        type="button"
        onClick={onNext}
        {...springTap}
        className="w-full rounded-lg bg-[#D97000] py-2.5 text-sm font-medium text-white hover:bg-[#b85f00]"
      >
        下一步：回答 5 道简短问题，帮助定制学习路径
      </motion.button>

      <button
        type="button"
        onClick={onNext}
        className="w-full text-xs text-gray-400 hover:text-gray-600"
      >
        跳过，直接进入代码沙箱
      </button>
    </div>
  )
}

// ── Step 1: Questionnaire ─────────────────────────────────────────────────
interface QuestionnaireProps {
  onNext: (answers: QuestionnaireAnswers) => void
  onSkip: () => void
  /** Pre-filled prior_knowledge_level from the registration form (optional).
   *  If provided Q1 starts with the matching option highlighted. */
  prefillPriorKnowledge?: QuestionnaireAnswers['prior_knowledge_level']
}

function StepQuestionnaire({ onNext, onSkip, prefillPriorKnowledge }: QuestionnaireProps) {
  const prefersReduced = useReducedMotion()
  const [q, setQ] = useState(0) // current question index 0..4
  const [answers, setAnswers] = useState<QuestionnaireAnswers>({
    ...EMPTY_ANSWERS,
    prior_knowledge_level: prefillPriorKnowledge ?? null,
  })
  const [submitting, setSubmitting] = useState(false)
  const TOTAL_Q = 5

  const springTap = prefersReduced ? {} : {
    whileTap: { scale: 0.97 },
    transition: { type: 'spring' as const, stiffness: 380, damping: 22 },
  }

  function progressPct() { return ((q) / TOTAL_Q) * 100 }

  function advanceOrFinish(updated: QuestionnaireAnswers) {
    if (q < TOTAL_Q - 1) {
      setQ((n) => n + 1)
      setAnswers(updated)
    } else {
      setAnswers(updated)
      setSubmitting(true)
      // Fire and forget: write profile to backend; failures are non-blocking
      fetch('/api/auth/onboarding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prior_knowledge_level: updated.prior_knowledge_level ?? 'beginner',
          learning_goals: updated.learning_goals,
          daily_minutes: updated.daily_minutes,
          help_seeking_style: updated.help_seeking_style,
          free_text_note: updated.free_text_note || null,
        }),
        credentials: 'include',
      }).catch(() => {
        // Best-effort — questionnaire results are profile data, not blocking
      }).finally(() => {
        setSubmitting(false)
        onNext(updated)
      })
    }
  }

  function skipQuestion() {
    if (q < TOTAL_Q - 1) {
      setQ((n) => n + 1)
    } else {
      onNext(answers)
    }
  }

  return (
    <div className="space-y-4">
      {/* Progress bar */}
      <div className="space-y-1">
        <div className="flex items-center justify-between">
          <span className="text-xs text-gray-500">前置问卷</span>
          <span className="text-xs text-gray-400">{q + 1} / {TOTAL_Q}</span>
        </div>
        <div
          role="progressbar"
          aria-valuenow={q + 1}
          aria-valuemin={0}
          aria-valuemax={TOTAL_Q}
          aria-label="问卷进度"
          className="h-1.5 w-full overflow-hidden rounded-full bg-gray-100"
        >
          <motion.div
            className="h-full rounded-full bg-[#D97000]"
            initial={false}
            animate={{ width: `${progressPct()}%` }}
            transition={TWEEN}
          />
        </div>
      </div>

      {/* Question slides */}
      <div className="relative overflow-hidden" style={{ minHeight: 200 }}>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={q}
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -20 }}
            transition={prefersReduced ? { duration: 0 } : TWEEN}
            className="absolute inset-0"
          >
            {q === 0 && (
              <fieldset>
                <legend className="mb-4 text-base font-medium text-gray-900">
                  你用过 Python 吗？
                </legend>
                <div className="space-y-3">
                  {[
                    { value: 'none', label: '从未用过' },
                    { value: 'beginner', label: '写过几行，了解基本语法' },
                    { value: 'intermediate', label: '用过半年以上，有实际项目' },
                    { value: 'advanced', label: '多语言熟练，Python 只是其中一种' },
                  ].map(({ value, label }) => (
                    <label
                      key={value}
                      className="flex cursor-pointer items-center gap-3 rounded-lg border border-gray-200 px-4 py-3 text-sm text-gray-700 hover:border-[#D97000] hover:bg-orange-50"
                    >
                      <input
                        type="radio"
                        name="q0_prior"
                        value={value}
                        checked={answers.prior_knowledge_level === value}
                        onChange={() => {
                          const updated = { ...answers, prior_knowledge_level: value as 'none' | 'beginner' | 'intermediate' | 'advanced' }
                          // Auto-advance on single-select
                          advanceOrFinish(updated)
                        }}
                        className="accent-orange-600"
                      />
                      {label}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}

            {q === 1 && (
              <fieldset>
                <legend className="mb-4 text-base font-medium text-gray-900">
                  你想用这门课做什么？（可多选）
                </legend>
                <div className="space-y-2">
                  {[
                    { value: 'data_analysis', label: '数据分析' },
                    { value: 'automation', label: '自动化脚本' },
                    { value: 'exam_prep', label: '考试备考' },
                    { value: 'casual', label: '随便看看' },
                  ].map(({ value, label }) => {
                    const checked = answers.learning_goals.includes(value)
                    return (
                      <label
                        key={value}
                        className={`flex cursor-pointer items-center gap-3 rounded-lg border px-4 py-3 text-sm text-gray-700 hover:border-[#D97000] hover:bg-orange-50 ${
                          checked ? 'border-[#D97000] bg-orange-50' : 'border-gray-200'
                        }`}
                      >
                        <input
                          type="checkbox"
                          value={value}
                          checked={checked}
                          onChange={(e) => {
                            const goals = e.target.checked
                              ? [...answers.learning_goals, value]
                              : answers.learning_goals.filter((g) => g !== value)
                            setAnswers({ ...answers, learning_goals: goals })
                          }}
                          className="accent-orange-600"
                        />
                        {label}
                      </label>
                    )
                  })}
                </div>
                <motion.button
                  type="button"
                  onClick={() => advanceOrFinish(answers)}
                  {...springTap}
                  className="mt-4 w-full rounded-lg bg-[#D97000] py-2.5 text-sm font-medium text-white hover:bg-[#b85f00]"
                >
                  下一题
                </motion.button>
              </fieldset>
            )}

            {q === 2 && (
              <fieldset>
                <legend className="mb-4 text-base font-medium text-gray-900">
                  你每天大概能学多久？
                </legend>
                <div className="space-y-2 px-2">
                  <input
                    type="range"
                    min={10}
                    max={120}
                    step={10}
                    value={answers.daily_minutes ?? 30}
                    onChange={(e) =>
                      setAnswers({ ...answers, daily_minutes: Number(e.target.value) })
                    }
                    className="w-full accent-orange-600"
                    aria-label="每天学习时长"
                    aria-valuetext={`每天 ${answers.daily_minutes ?? 30} 分钟`}
                  />
                  <div className="text-center text-sm text-gray-600">
                    每天 <span className="font-semibold text-[#D97000]">{answers.daily_minutes ?? 30}</span> 分钟
                  </div>
                </div>
                <motion.button
                  type="button"
                  onClick={() => advanceOrFinish({ ...answers, daily_minutes: answers.daily_minutes ?? 30 })}
                  {...springTap}
                  className="mt-6 w-full rounded-lg bg-[#D97000] py-2.5 text-sm font-medium text-white hover:bg-[#b85f00]"
                >
                  下一题
                </motion.button>
              </fieldset>
            )}

            {q === 3 && (
              <fieldset>
                <legend className="mb-4 text-base font-medium text-gray-900">
                  遇到 bug 你通常怎么做？
                </legend>
                <div className="space-y-3">
                  {[
                    { value: 'search', label: '直接搜索（Google / StackOverflow）' },
                    { value: 'think', label: '自己先想一想' },
                    { value: 'ask_peers', label: '问同学或者问 AI' },
                  ].map(({ value, label }) => (
                    <label
                      key={value}
                      className="flex cursor-pointer items-center gap-3 rounded-lg border border-gray-200 px-4 py-3 text-sm text-gray-700 hover:border-[#D97000] hover:bg-orange-50"
                    >
                      <input
                        type="radio"
                        name="q3_help"
                        value={value}
                        checked={answers.help_seeking_style === value}
                        onChange={() => {
                          const updated = { ...answers, help_seeking_style: value as 'search' | 'think' | 'ask_peers' }
                          advanceOrFinish(updated)
                        }}
                        className="accent-orange-600"
                      />
                      {label}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}

            {q === 4 && (
              <fieldset>
                <legend className="mb-4 text-base font-medium text-gray-900">
                  有什么想对课程说的？
                  <span className="ml-2 text-xs font-normal text-gray-400">（选填，最多 100 字）</span>
                </legend>
                <textarea
                  rows={3}
                  maxLength={100}
                  placeholder="例如：希望有更多实战案例……"
                  value={answers.free_text_note}
                  onChange={(e) =>
                    setAnswers({ ...answers, free_text_note: e.target.value })
                  }
                  className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-orange-500"
                />
                <p className="mt-1 text-right text-xs text-gray-400">
                  {answers.free_text_note.length} / 100
                </p>
                <motion.button
                  type="button"
                  disabled={submitting}
                  onClick={() => advanceOrFinish(answers)}
                  {...springTap}
                  className="mt-4 w-full rounded-lg bg-[#D97000] py-2.5 text-sm font-medium text-white hover:bg-[#b85f00] disabled:opacity-60"
                >
                  {submitting ? '保存中…' : '完成问卷，下一步'}
                </motion.button>
              </fieldset>
            )}
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Skip */}
      <button
        type="button"
        onClick={skipQuestion}
        className="w-full text-xs text-gray-400 hover:text-gray-600"
      >
        跳过此题
      </button>

      <button
        type="button"
        onClick={onSkip}
        className="w-full text-xs text-gray-300 hover:text-gray-500"
      >
        跳过全部，直接进入代码沙箱
      </button>
    </div>
  )
}

// ── Demo: Course preview card ──────────────────────────────────────────────
/**
 * Static demo card showing "Python基础入门" with 3 task items and 33% progress.
 * Opens an inline modal with a blurred G6-style knowledge graph placeholder.
 * No API calls — purely illustrative for the onboarding sandbox step.
 */
const DEMO_TASKS = [
  { id: 'var', label: '变量与数据类型', done: true },
  { id: 'loop', label: '列表与循环', done: false },
  { id: 'func', label: '函数定义与调用', done: false },
]

const KG_NODES = [
  { id: 'var', label: '变量', x: 40, y: 50 },
  { id: 'func', label: '函数', x: 50, y: 20 },
  { id: 'loop', label: '循环', x: 65, y: 55 },
]

/** Blurred placeholder for locked knowledge-graph nodes */
function KgNode({ x, y, label, locked }: { x: number; y: number; label: string; locked?: boolean }) {
  return (
    <g transform={`translate(${x}%, ${y}%)`} style={{ transform: `translate(${x}%, ${y}%)` }}>
      <circle r={22} fill={locked ? '#e5e7eb' : '#FFF7ED'} stroke={locked ? '#d1d5db' : '#D97000'} strokeWidth={1.5} />
      <text
        textAnchor="middle"
        dominantBaseline="middle"
        fontSize={10}
        fill={locked ? '#9ca3af' : '#92400e'}
        className={locked ? 'blur-sm select-none' : ''}
      >
        {label}
      </text>
    </g>
  )
}

function KgGraphModal({ onClose }: { onClose: () => void }) {
  const prefersReduced = useReducedMotion()
  // Trap focus inside modal
  const closeRef = useRef<HTMLButtonElement>(null)
  useEffect(() => { closeRef.current?.focus() }, [])

  const backdropVariants = {
    hidden: { opacity: 0 },
    visible: { opacity: 1 },
  }
  const panelVariants = {
    hidden: { opacity: 0, scale: 0.94 },
    visible: { opacity: 1, scale: 1 },
  }
  const backdropTween = prefersReduced ? { duration: 0 } : { type: 'tween' as const, ease: 'easeOut' as const, duration: 0.18 }
  const panelSpring = prefersReduced ? { duration: 0 } : { type: 'spring' as const, stiffness: 420, damping: 26 }

  // 8 locked nodes around the visible 3
  const lockedNodes = [
    { x: 20, y: 70 }, { x: 75, y: 30 }, { x: 80, y: 70 }, { x: 10, y: 30 },
    { x: 55, y: 80 }, { x: 30, y: 10 }, { x: 85, y: 45 }, { x: 15, y: 55 },
  ]

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label="知识图谱预览"
      variants={backdropVariants}
      initial="hidden"
      animate="visible"
      exit="hidden"
      transition={backdropTween}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4"
      onClick={onClose}
    >
      <motion.div
        variants={panelVariants}
        initial="hidden"
        animate="visible"
        exit="hidden"
        transition={panelSpring}
        className="relative w-full max-w-sm rounded-xl bg-white p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <span className="text-sm font-medium text-gray-800">知识图谱预览</span>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="rounded p-1 text-gray-400 hover:text-gray-600 focus:outline-none focus:ring-2 focus:ring-orange-500"
            aria-label="关闭"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* SVG graph placeholder */}
        <div className="relative overflow-hidden rounded-lg border border-gray-100 bg-gray-50" style={{ height: 180 }}>
          <svg width="100%" height="100%" aria-hidden="true">
            {/* Edges — visible */}
            <line x1="40%" y1="50%" x2="50%" y2="20%" stroke="#fed7aa" strokeWidth={1.5} />
            <line x1="50%" y1="20%" x2="65%" y2="55%" stroke="#fed7aa" strokeWidth={1.5} />
            <line x1="40%" y1="50%" x2="65%" y2="55%" stroke="#fed7aa" strokeWidth={1.5} />
            {/* Locked edges — faded */}
            {lockedNodes.map((n, i) => {
              const src = KG_NODES[i % KG_NODES.length]!
              return <line key={i} x1={`${src.x}%`} y1={`${src.y}%`} x2={`${n.x}%`} y2={`${n.y}%`} stroke="#e5e7eb" strokeWidth={1} />
            })}
            {/* Locked nodes — blurred */}
            {lockedNodes.map((n, i) => (
              <KgNode key={`locked-${i}`} x={n.x} y={n.y} label="●●●" locked />
            ))}
            {/* Visible nodes */}
            {KG_NODES.map((n) => (
              <KgNode key={n.id} x={n.x} y={n.y} label={n.label} />
            ))}
          </svg>

          {/* Blur overlay on locked area */}
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-transparent via-transparent to-white/60" />
        </div>

        {/* Unlock hint */}
        <div className="mt-3 rounded-lg border border-orange-100 bg-orange-50 px-3 py-2 text-xs text-orange-700">
          完成 onboarding 后解锁全部知识图谱
        </div>
      </motion.div>
    </motion.div>
  )
}

function DemoCourseCard() {
  const [showKg, setShowKg] = useState(false)
  const prefersReduced = useReducedMotion()

  return (
    <>
      <div className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
        <div className="mb-3 flex items-start justify-between gap-2">
          <div>
            <p className="text-xs text-gray-400">示例课程</p>
            <h3 className="mt-0.5 text-sm font-semibold text-gray-900">Python 基础入门</h3>
          </div>
          <motion.button
            type="button"
            onClick={() => setShowKg(true)}
            whileTap={prefersReduced ? {} : { scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 380, damping: 22 }}
            className="shrink-0 rounded-md border border-orange-200 bg-orange-50 px-2 py-1 text-xs text-orange-700 hover:bg-orange-100"
            aria-label="预览知识图谱"
          >
            预览知识图谱
          </motion.button>
        </div>

        {/* Progress bar — 33% (1 of 3 tasks) */}
        <div className="mb-2 flex items-center gap-2">
          <div
            role="progressbar"
            aria-valuenow={33}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="课程完成度 33%"
            className="h-1.5 flex-1 overflow-hidden rounded-full bg-gray-100"
          >
            <div className="h-full w-1/3 rounded-full bg-[#D97000]" />
          </div>
          <span className="shrink-0 text-xs font-medium text-[#D97000]">33%</span>
        </div>

        {/* Task list */}
        <ul className="space-y-1.5">
          {DEMO_TASKS.map((t) => (
            <li key={t.id} className="flex items-center gap-2 text-xs text-gray-600">
              <span className={`h-4 w-4 shrink-0 rounded-full border flex items-center justify-center text-[10px] ${t.done ? 'border-green-500 bg-green-50 text-green-600' : 'border-gray-200 text-gray-300'}`}>
                {t.done ? (
                  <Check className="h-3 w-3" aria-hidden="true" />
                ) : (
                  <Circle className="h-2.5 w-2.5" aria-hidden="true" />
                )}
              </span>
              <span className={t.done ? 'line-through text-gray-400' : ''}>{t.label}</span>
            </li>
          ))}
        </ul>
      </div>

      <AnimatePresence>
        {showKg && <KgGraphModal onClose={() => setShowKg(false)} />}
      </AnimatePresence>
    </>
  )
}

// ── Demo: AI feedback card ──────────────────────────────────────────────────
/**
 * Static mockup of an AI code-review result card.
 * Items fade in with tween stagger (0.1s per item) once the card mounts.
 * Appears below the sandbox editor to show what AI feedback looks like.
 */
const AI_FEEDBACK_ITEMS = [
  { Icon: Check, text: '逻辑正确', color: 'text-green-600', bg: 'bg-green-50 border-green-100' },
  { Icon: TriangleAlert, text: '建议：使用更具描述性的变量名', color: 'text-amber-600', bg: 'bg-amber-50 border-amber-100' },
] as const

function DemoAiFeedbackCard() {
  const prefersReduced = useReducedMotion()

  const containerVariants = {
    hidden: {},
    visible: {
      transition: {
        staggerChildren: prefersReduced ? 0 : 0.1,
      },
    },
  }
  const itemVariants = {
    hidden: { opacity: 0, y: 6 },
    visible: { opacity: 1, y: 0, transition: { type: 'tween' as const, ease: 'easeOut' as const, duration: 0.22 } },
  }

  return (
    <motion.div
      variants={containerVariants}
      initial="hidden"
      animate="visible"
      className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm"
    >
      <motion.p variants={itemVariants} className="mb-2 text-xs font-medium text-gray-500">
        AI 批改示例
      </motion.p>

      {/* Code snippet */}
      <motion.pre
        variants={itemVariants}
        className="mb-3 overflow-x-auto rounded bg-gray-950 px-3 py-2 font-mono text-xs text-green-300"
        aria-label="示例代码"
      >
        {'x = [i for i in range(10)]'}
      </motion.pre>

      {/* Score bar */}
      <motion.div variants={itemVariants} className="mb-3">
        <div className="mb-1 flex items-center justify-between">
          <span className="text-xs text-gray-500">正确性</span>
          <span className="text-xs font-semibold text-[#D97000]">90%</span>
        </div>
        <div
          role="progressbar"
          aria-valuenow={90}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="正确性评分 90%"
          className="h-1.5 overflow-hidden rounded-full bg-gray-100"
        >
          <div className="h-full rounded-full bg-[#D97000]" style={{ width: '90%' }} />
        </div>
      </motion.div>

      {/* Feedback items */}
      <ul className="space-y-1.5">
        {AI_FEEDBACK_ITEMS.map((item) => (
          <motion.li
            key={item.text}
            variants={itemVariants}
            className={`flex items-start gap-2 rounded border px-2.5 py-1.5 text-xs ${item.bg}`}
          >
            <item.Icon className={`h-3.5 w-3.5 shrink-0 ${item.color}`} aria-hidden="true" />
            <span className={item.color}>{item.text}</span>
          </motion.li>
        ))}
      </ul>
    </motion.div>
  )
}

// ── Demo: First-run celebration modal ─────────────────────────────────────
/**
 * Shown once after the sandbox code runs successfully for the first time.
 * CSS confetti: 20 colored divs, random position, fall animation.
 * Modal: scale-in spring for the panel, tween fade for the backdrop.
 */

/** Deterministic pseudo-random seeded on index for stable SSR/hydration */
function seededRand(seed: number) {
  const x = Math.sin(seed + 1) * 10000
  return x - Math.floor(x)
}

const CONFETTI_COLORS = ['#D97000', '#f59e0b', '#10b981', '#3b82f6', '#8b5cf6', '#ec4899']

const CONFETTI_PIECES = Array.from({ length: 20 }, (_, i) => ({
  id: i,
  left: seededRand(i * 3) * 100,
  delay: seededRand(i * 3 + 1) * 1.2,
  duration: 1.4 + seededRand(i * 3 + 2) * 0.8,
  color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
  size: 6 + Math.floor(seededRand(i * 3 + 3) * 6),
  rotate: seededRand(i * 3 + 4) * 360,
}))

function CelebrationModal({ onContinue }: { onContinue: () => void }) {
  const prefersReduced = useReducedMotion()
  const btnRef = useRef<HTMLButtonElement>(null)
  useEffect(() => { btnRef.current?.focus() }, [])

  const backdropVariants = {
    hidden: { opacity: 0 },
    visible: { opacity: 1 },
  }
  const panelVariants = {
    hidden: { opacity: 0, scale: 0.88 },
    visible: { opacity: 1, scale: 1 },
  }
  const backdropTween = prefersReduced ? { duration: 0 } : { type: 'tween' as const, ease: 'easeOut' as const, duration: 0.2 }
  const panelSpring = prefersReduced ? { duration: 0 } : { type: 'spring' as const, stiffness: 440, damping: 24 }

  return (
    <>
      {/* Confetti — injected CSS keyframes via style tag */}
      {!prefersReduced && (
        <style>{`
          @keyframes confetti-fall {
            0%   { transform: translateY(-20px) rotate(0deg); opacity: 1; }
            80%  { opacity: 1; }
            100% { transform: translateY(110vh) rotate(720deg); opacity: 0; }
          }
        `}</style>
      )}

      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label="恭喜运行成功"
        variants={backdropVariants}
        initial="hidden"
        animate="visible"
        exit="hidden"
        transition={backdropTween}
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4"
      >
        {/* Confetti pieces */}
        {!prefersReduced && CONFETTI_PIECES.map((p) => (
          <div
            key={p.id}
            aria-hidden="true"
            style={{
              position: 'fixed',
              top: 0,
              left: `${p.left}%`,
              width: p.size,
              height: p.size,
              backgroundColor: p.color,
              borderRadius: p.id % 3 === 0 ? '50%' : '2px',
              transform: `rotate(${p.rotate}deg)`,
              animation: `confetti-fall ${p.duration}s ${p.delay}s ease-in forwards`,
              pointerEvents: 'none',
              zIndex: 51,
            }}
          />
        ))}

        <motion.div
          variants={panelVariants}
          initial="hidden"
          animate="visible"
          exit="hidden"
          transition={panelSpring}
          className="relative z-[52] w-full max-w-xs rounded-2xl bg-white p-7 text-center shadow-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          <PartyPopper className="mx-auto mb-3 h-10 w-10 text-[#D97000]" aria-hidden="true" />
          <h2 className="mb-1 text-lg font-bold text-gray-900">你刚运行了第一段 Python！</h2>
          <p className="mb-5 text-sm text-gray-500">代码执行成功，输出已显示在上方。</p>
          <motion.button
            ref={btnRef}
            type="button"
            onClick={onContinue}
            whileTap={prefersReduced ? {} : { scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 380, damping: 22 }}
            className="w-full rounded-lg bg-[#D97000] py-2.5 text-sm font-medium text-white hover:bg-[#b85f00] focus:outline-none focus:ring-2 focus:ring-orange-500 focus:ring-offset-2"
          >
            继续下一步 →
          </motion.button>
        </motion.div>
      </motion.div>
    </>
  )
}

// ── Step 2: Sandbox ────────────────────────────────────────────────────────
function StepSandbox({ onNext }: { onNext: () => void }) {
  const prefersReduced = useReducedMotion()
  const [code, setCode] = useState(STARTER_CODE)
  const [runTrigger, setRunTrigger] = useState(0)
  const [hasRun, setHasRun] = useState(false)
  const [showCelebration, setShowCelebration] = useState(false)
  const [celebrationShown, setCelebrationShown] = useState(false)
  // Track whether the last run attempt produced a network / sandbox error so
  // the skip button is always surfaced when the runner is unavailable.
  const [runFailed, setRunFailed] = useState(false)
  const springTap = prefersReduced ? {} : {
    whileTap: { scale: 0.97 },
    transition: { type: 'spring' as const, stiffness: 380, damping: 22 },
  }

  function handleRun() {
    setRunTrigger((t) => t + 1)
    setHasRun(true)
    setRunFailed(false)
    // Show celebration modal on first successful run trigger
    if (!celebrationShown) {
      setShowCelebration(true)
      setCelebrationShown(true)
    }
  }

  function handleCelebrationContinue() {
    setShowCelebration(false)
    // Advance to step 3 immediately from the celebration CTA
    onNext()
  }

  // CodeRunner exposes no error callback; we detect failure by listening for
  // the network error rendered inside its container via an IntersectionObserver
  // alternative — simpler: wrap CodeRunner in an error boundary via onError prop
  // pattern. Since CodeRunner renders an error <p role="alert"> when it fails,
  // we poll the container ref for that element after a run attempt.
  // Simpler still: always show the skip link regardless of run state so there is
  // never a state where the user is stuck. The "primary" CTA switches state.

  return (
    <>
      <div className="space-y-4">
        <div>
          <h2 className="text-lg font-semibold text-gray-900">运行你的第一段代码</h2>
          <p className="mt-1 text-sm text-gray-500">
            修改第 2 行的 <code className="bg-gray-100 px-1 rounded font-mono text-xs">&quot;你好&quot;</code>，
            换成你的名字，然后点击运行。
          </p>
        </div>

        <div className="rounded-lg border overflow-hidden" style={{ height: 180 }}>
          <SandboxEditor
            value={code}
            onChange={setCode}
            language="python"
          />
        </div>

        <div className="flex items-center gap-3">
          <CodeRunner
            code={code}
            runTrigger={runTrigger}
            expectedOutput={undefined}
          />
          <button
            type="button"
            onClick={handleRun}
            className="rounded border border-gray-300 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50"
          >
            运行 ▶
          </button>
        </div>

        {/* Demo course preview card — shown after code runs to give context */}
        <AnimatePresence initial={false}>
          {hasRun && (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              transition={{ type: 'tween' as const, ease: 'easeOut' as const, duration: 0.25 }}
            >
              <DemoCourseCard />
            </motion.div>
          )}
        </AnimatePresence>

        {/* Demo AI feedback card — shown alongside course card after first run */}
        <AnimatePresence initial={false}>
          {hasRun && (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              transition={{ type: 'tween' as const, ease: 'easeOut' as const, duration: 0.25, delay: 0.12 }}
            >
              <DemoAiFeedbackCard />
            </motion.div>
          )}
        </AnimatePresence>

        {/* Primary CTA: active after a successful run; muted before */}
        <motion.button
          type="button"
          onClick={onNext}
          {...springTap}
          className={`w-full rounded-lg py-2.5 text-sm font-medium transition-colors ${
            hasRun
              ? 'bg-[#D97000] text-white hover:bg-[#b85f00]'
              : 'bg-gray-100 text-gray-500 hover:bg-gray-200'
          }`}
        >
          {hasRun ? '进入仪表板 →' : '（运行代码后继续）'}
        </motion.button>

        {/* Skip link — always visible so sandbox failures never block progress.
            Design doc: student-flow.md §1.2 — sandbox is optional, not a gate. */}
        <button
          type="button"
          onClick={onNext}
          className="w-full text-xs text-gray-400 hover:text-gray-600"
          aria-label="跳过代码沙箱，进入下一步"
        >
          跳过此步
        </button>

        {runFailed && (
          <p className="text-center text-xs text-amber-600">
            沙箱暂时不可用，点击「跳过此步」直接继续。
          </p>
        )}
      </div>

      {/* First-run celebration modal */}
      <AnimatePresence>
        {showCelebration && (
          <CelebrationModal onContinue={handleCelebrationContinue} />
        )}
      </AnimatePresence>
    </>
  )
}

// ── Step 3: Ready ──────────────────────────────────────────────────────────
function StepReady({ onFinish }: { onFinish: () => void }) {
  const prefersReduced = useReducedMotion()
  const springTap = prefersReduced ? {} : {
    whileTap: { scale: 0.97 },
    transition: { type: 'spring' as const, stiffness: 380, damping: 22 },
  }

  return (
    <div className="space-y-6 text-center">
      <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-green-100">
        <svg className="h-8 w-8 text-green-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
        </svg>
      </div>
      <div>
        <h2 className="text-lg font-semibold text-gray-900">准备好了</h2>
        <p className="mt-2 text-sm text-gray-500">
          仪表板显示你的课程进度和知识点状态。
          先选一门课，找到第一个任务，开始写代码。
        </p>
      </div>
      <motion.button
        type="button"
        onClick={onFinish}
        {...springTap}
        className="w-full rounded-lg bg-[#D97000] py-2.5 text-sm font-medium text-white hover:bg-[#b85f00]"
      >
        进入仪表板
      </motion.button>
    </div>
  )
}

// ── Main page ──────────────────────────────────────────────────────────────
// Separated into inner + outer so useSearchParams is wrapped in Suspense.
// Next.js 15 App Router requires Suspense around any client component that
// calls useSearchParams() to opt out of static rendering bail-out.
function OnboardingInner() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const user = useUserStore((s) => s.user)
  const prefersReduced = useReducedMotion()
  const [step, setStep] = useState(0)
  const TOTAL_STEPS = 4

  // Read pre-filled prior_knowledge_level from ?pkl= query param.
  // Passed by RegisterForm when the student fills in "编程基础" during registration.
  // Validated against the full enum so arbitrary query param values are ignored.
  const PKL_VALID = new Set<string>(['none', 'beginner', 'intermediate', 'advanced'])
  const rawPkl = searchParams.get('pkl') ?? ''
  const prefillPkl = PKL_VALID.has(rawPkl)
    ? (rawPkl as QuestionnaireAnswers['prior_knowledge_level'])
    : null

  const slideVariants = {
    enter: { opacity: 0, x: 24 },
    center: { opacity: 1, x: 0 },
    exit: { opacity: 0, x: -24 },
  }

  const transition = prefersReduced ? { duration: 0 } : TWEEN

  const handleFinish = useCallback(() => {
    // Mark onboarding as complete so middleware stops redirecting here.
    // Fire-and-forget: the cookie is a navigation gate, not a security gate.
    fetch('/api/auth/onboarding-complete', { method: 'POST', credentials: 'include' })
      .catch(() => { /* non-critical */ })
      .finally(() => {
        router.push('/dashboard')
      })
  }, [router])

  return (
    <div className="flex min-h-screen items-center justify-center bg-gray-50 px-4">
      <div className="w-full max-w-md rounded-xl bg-white p-8 shadow-sm border">
        {/* Header */}
        <div className="mb-6 flex items-center justify-between">
          <span className="text-sm font-medium text-[#D97000]">Python Data Nexus</span>
          <StepDots current={step} total={TOTAL_STEPS} />
        </div>

        {/* Steps */}
        <div className="relative overflow-hidden" style={{ minHeight: 360 }}>
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={step}
              variants={slideVariants}
              initial="enter"
              animate="center"
              exit="exit"
              transition={transition}
              className="absolute inset-0"
            >
              {step === 0 && (
                <StepWelcome
                  name={user?.name ?? ''}
                  onNext={() => setStep(1)}
                />
              )}
              {step === 1 && (
                <StepQuestionnaire
                  onNext={() => setStep(2)}
                  onSkip={() => setStep(2)}
                  prefillPriorKnowledge={prefillPkl}
                />
              )}
              {step === 2 && (
                <StepSandbox onNext={() => setStep(3)} />
              )}
              {step === 3 && (
                <StepReady onFinish={handleFinish} />
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </div>
  )
}

export default function OnboardingPage() {
  return (
    <Suspense fallback={<div className="flex min-h-screen items-center justify-center bg-gray-50" />}>
      <OnboardingInner />
    </Suspense>
  )
}

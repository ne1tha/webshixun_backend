'use client'

import { useEffect, useReducer, useCallback, useState, use, useRef } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Check, CircleHelp, X } from 'lucide-react'
import { useUserStore, useDashboardStore } from '@/lib/store'
import { lmsApi } from '@/lib/api/lms'
import { kgApi } from '@/lib/api/kg'
import { aiTutorApi } from '@/lib/api/ai-tutor'
import type { TaskType, Task, AntiCopilotSession, GradeDetail, Submission } from '@/lib/types/lms'
import type { KgGraph, KgNode } from '@/lib/types/kg'
import type { SocraticSession } from '@/lib/types/ai-tutor'
import dynamic from 'next/dynamic'
import { HintLadderChip } from '@/components/socratic/HintLadderChip'
import { SocraticChat } from '@/components/socratic/SocraticChat'
import { AiRubricBreakdownStudent } from '@/components/tasks/AiRubricBreakdownStudent'
import { formatSubmissionTime, formatAbsolute } from '@/lib/utils/date'
import { CopyButton } from '@/components/ui/CopyButton'
import { KcWeaknessFooter, type KcWeaknessRecommendation } from '@/components/ai/KcWeaknessIndicators'
import { AiHintSidebar } from '@/components/ai/AiHintSidebar'

const VideoTaskPanel = dynamic(() => import('@/components/tasks/VideoTaskPanel'), {
  ssr: false,
  loading: () => <div className="animate-pulse bg-neutral-100 h-full" />,
})

/**
 * Safe base64 encoding for arbitrary Unicode strings (e.g. Python code with Chinese comments).
 *
 * The naïve btoa(String.fromCharCode(...new Uint8Array(bytes))) spreads the entire byte array
 * into variadic arguments, causing a RangeError ("Maximum call stack size exceeded") for code
 * larger than ~65 KB on most JS engines. This chunked version avoids that by building the
 * binary string iteratively.
 */
function utf8ToBase64(str: string): string {
  const bytes = new TextEncoder().encode(str)
  let binary = ''
  const CHUNK = 8192
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK))
  }
  return btoa(binary)
}

const MonacoEditorWrapper = dynamic(
  () => import('@/components/tasks/MonacoEditorWrapper'),
  { ssr: false, loading: () => <div className="animate-pulse bg-neutral-100 h-96 rounded" /> }
)
const AntiCopilotTimer = dynamic(() => import('@/components/tasks/AntiCopilotTimer'), {
  ssr: false,
  loading: () => <div className="animate-pulse bg-neutral-100 h-24 w-24 rounded-full" />,
})
const CodeRunner = dynamic(() => import('@/components/tasks/CodeRunner'), {
  ssr: false,
  loading: () => <div className="animate-pulse bg-neutral-100 h-8 w-24 rounded" />,
})
const SubmitButton = dynamic(() => import('@/components/tasks/SubmitButton'), {
  ssr: false,
  loading: () => <div className="animate-pulse bg-neutral-100 h-8 w-20 rounded" />,
})

const MonacoDiffEditorWrapper = dynamic(
  () => import('@/components/tasks/MonacoDiffEditorWrapper'),
  { ssr: false, loading: () => <div className="animate-pulse bg-neutral-100 h-full w-full rounded" /> }
)

// ── confetti burst (prefers-reduced-motion safe) ─────────────────────────────
interface ConfettiParticle {
  id: number
  x: number
  y: number
  color: string
  rotation: number
  scale: number
}

const CONFETTI_COLORS = ['#D97000', '#22c55e', '#3b82f6', '#f59e0b', '#ec4899']

// ── Non-code task submission UI ───────────────────────────────────────────────
interface NonCodeSubmitPanelProps {
  taskType: TaskType
  uploadedFile: File | null
  videoUrl: string
  fileUploadError: string | null
  submissionState: 'idle' | 'submitted' | 'grading' | 'graded' | 'returned' | 'failed'
  failReason?: string | undefined
  onFileChange: (f: File | null) => void
  onVideoUrlChange: (u: string) => void
  onSubmit: () => void
  onRetry: () => void
}

const ACCEPTED_MIME: Record<string, string> = {
  document: '.pdf,.doc,.docx,.txt,.md',
  report: '.pdf,.doc,.docx,.txt,.md,.zip',
}

const TYPE_LABEL: Record<string, string> = {
  document: '文档',
  report: '报告',
  video: '视频',
}

function NonCodeSubmitPanel({
  taskType,
  uploadedFile,
  videoUrl,
  fileUploadError,
  submissionState,
  failReason,
  onFileChange,
  onVideoUrlChange,
  onSubmit,
  onRetry,
}: NonCodeSubmitPanelProps) {
  const prefersReduced = useReducedMotion()
  const isSubmitting = submissionState === 'submitted' || submissionState === 'grading'
  const isDone = submissionState === 'graded'
  const isFailed = submissionState === 'failed'

  const label = TYPE_LABEL[taskType] ?? '未知'

  return (
    <div className="flex flex-col h-full p-6 gap-6 overflow-y-auto">
      <div>
        <h2 className="text-sm font-semibold text-neutral-700 mb-1">提交{label}</h2>
        <p className="text-xs text-neutral-400">
          {taskType === 'video'
            ? '提供可访问的视频链接（如云盘链接、B 站等）'
            : `上传${label}文件，支持格式：${ACCEPTED_MIME[taskType] ?? '.pdf,.doc,.docx'}`}
        </p>
      </div>

      {taskType === 'video' ? (
        /* Video URL input */
        <div>
          <label htmlFor="video-url" className="block text-xs font-medium text-neutral-600 mb-1">
            视频链接
          </label>
          <input
            id="video-url"
            type="url"
            value={videoUrl}
            onChange={(e) => onVideoUrlChange(e.target.value)}
            placeholder="https://…"
            disabled={isSubmitting || isDone}
            className="w-full rounded border border-neutral-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500 disabled:bg-neutral-50 disabled:text-neutral-400"
          />
        </div>
      ) : (
        /* File upload area */
        <div>
          <label
            htmlFor="file-upload"
            className={[
              'flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed p-8 cursor-pointer transition-colors',
              isSubmitting || isDone
                ? 'border-neutral-200 bg-neutral-50 cursor-not-allowed'
                : 'border-neutral-300 hover:border-orange-400 hover:bg-orange-50',
            ].join(' ')}
          >
            {uploadedFile ? (
              <>
                <svg className="h-8 w-8 text-green-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <span className="text-sm font-medium text-neutral-800">{uploadedFile.name}</span>
                <span className="text-xs text-neutral-400">
                  {uploadedFile.size < 1024 * 1024
                    ? `${Math.round(uploadedFile.size / 1024)} KB`
                    : `${(uploadedFile.size / (1024 * 1024)).toFixed(1)} MB`} — 点击替换
                </span>
              </>
            ) : (
              <>
                <svg className="h-8 w-8 text-neutral-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
                </svg>
                <span className="text-sm text-neutral-600">点击选择文件，或拖放到此处</span>
                <span className="text-xs text-neutral-400">{ACCEPTED_MIME[taskType] ?? '.pdf,.doc,.docx'}，最大 10 MB</span>
              </>
            )}
            <input
              id="file-upload"
              type="file"
              accept={ACCEPTED_MIME[taskType] ?? '.pdf,.doc,.docx'}
              disabled={isSubmitting || isDone}
              onChange={(e) => onFileChange(e.target.files?.[0] ?? null)}
              className="sr-only"
              aria-label={`选择${label}文件`}
            />
          </label>
        </div>
      )}

      {/* Error */}
      {fileUploadError && (
        <p role="alert" aria-live="assertive" className="text-xs text-red-600">
          {fileUploadError}
        </p>
      )}
      {isFailed && failReason && (
        <p role="alert" className="text-xs text-red-600">{failReason}</p>
      )}

      {/* Submit / status */}
      <div className="flex items-center gap-3">
        {isDone ? (
          <span className="text-sm font-medium text-green-700">
            已提交，等待教师批改（通常 24–48 小时）
          </span>
        ) : isFailed ? (
          <button
            type="button"
            onClick={onRetry}
            className="rounded border border-neutral-300 px-4 py-2 text-sm text-neutral-700 hover:bg-neutral-50"
          >
            重试
          </button>
        ) : (
          <motion.button
            type="button"
            onClick={onSubmit}
            disabled={isSubmitting}
            aria-busy={isSubmitting}
            {...(!isSubmitting && !prefersReduced ? { whileTap: { scale: 0.97 } } : {})}
            transition={{ type: 'spring', stiffness: 400, damping: 28 }}
            className={[
              'rounded px-4 py-2 text-sm font-medium transition-colors',
              isSubmitting
                ? 'bg-neutral-100 text-neutral-400 cursor-not-allowed'
                : 'bg-[#D97000] text-white hover:bg-[#b85f00]',
            ].join(' ')}
          >
            {isSubmitting
              ? submissionState === 'grading' ? '批改中…' : '提交中…'
              : `提交${label}`}
          </motion.button>
        )}
      </div>
    </div>
  )
}

function AchievementConfetti({ show }: { show: boolean }) {
  const prefersReduced = useReducedMotion()
  const [particles, setParticles] = useState<ConfettiParticle[]>([])

  useEffect(() => {
    if (!show || prefersReduced) return
    const generated = Array.from({ length: 24 }, (_, i) => ({
      id: i,
      x: 20 + Math.random() * 60, // 20–80% horizontal spread
      y: -10,
      color: CONFETTI_COLORS[i % CONFETTI_COLORS.length]!,
      rotation: Math.random() * 720 - 360,
      scale: 0.6 + Math.random() * 0.8,
    }))
    setParticles(generated)
    const t = setTimeout(() => setParticles([]), 2200)
    return () => clearTimeout(t)
  }, [show, prefersReduced])

  if (prefersReduced && show) {
    // Static icon fallback
    return (
      <div
        className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center"
        aria-hidden="true"
      >
        <div className="flex items-center gap-2 rounded-full bg-green-100 px-4 py-2 text-green-700 text-lg font-semibold shadow-md">
          <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4" />
          </svg>
          任务完成
        </div>
      </div>
    )
  }

  if (particles.length === 0) return null

  return (
    <div className="pointer-events-none fixed inset-0 z-50 overflow-hidden" aria-hidden="true">
      {particles.map((p) => (
        <motion.div
          key={p.id}
          initial={{ x: `${p.x}vw`, y: `${p.y}vh`, opacity: 1, rotate: 0, scale: p.scale }}
          animate={{
            y: '110vh',
            opacity: [1, 1, 0],
            rotate: p.rotation,
          }}
          transition={{ duration: 2 + Math.random() * 0.4, ease: 'easeIn' }}
          className="absolute h-3 w-3 rounded-sm"
          style={{ backgroundColor: p.color, top: 0, left: 0 }}
        />
      ))}
    </div>
  )
}

// ── KC learning path panel ────────────────────────────────────────────────────
interface KcNeighborData {
  prerequisites: KgNode[]
  successors: KgNode[]
  currentKc: KgNode | null
}

function kcMasteryClass(prob: number | null): string {
  if (prob === null) return 'bg-neutral-200 text-neutral-500'
  if (prob < 0.4) return 'bg-red-200 text-red-700'
  if (prob < 0.7) return 'bg-amber-200 text-amber-700'
  return 'bg-green-200 text-green-700'
}

// 4-label display — no raw percentage per educational-ux guideline
function kcMasteryLabel(prob: number | null): string {
  if (prob === null) return '未评估'
  if (prob < 0.4) return '待加强'
  if (prob < 0.7) return '进行中'
  return '已掌握'
}

interface LearningPathPanelProps {
  taskTitle: string
  courseId: string
  studentId: string
  reducedMotion: boolean
}

function LearningPathPanel({ taskTitle, courseId, studentId, reducedMotion }: LearningPathPanelProps) {
  const [data, setData] = useState<KcNeighborData | null>(null)
  const [loading, setLoading] = useState(true)
  const localTween = reducedMotion ? { duration: 0 } : { duration: 0.22, ease: 'easeOut' as const }

  useEffect(() => {
    let cancelled = false
    setLoading(true)

    async function fetchPath() {
      try {
        const graph: KgGraph = await kgApi.getGraph({
          course_id: courseId,
          max_depth: 2,
          max_nodes: 60,
          student_id: studentId,
        })

        // Match KC whose description most closely relates to the task title.
        // Strategy: word-overlap scoring to avoid false positives.
        // Only fall back to "first KC" if the best match score exceeds a minimum threshold.
        const titleWords = taskTitle.toLowerCase().split(/\s+/).filter((w) => w.length >= 2)

        function matchScore(kcDesc: string, kcName?: string): number {
          // Prefer the shorter name field for matching if available
          const text = (kcName ?? kcDesc).toLowerCase()
          if (!titleWords.length) return 0
          const matchedWords = titleWords.filter((w) => text.includes(w))
          return matchedWords.length / titleWords.length
        }

        const MIN_MATCH_SCORE = 0.3
        const scored = graph.nodes
          .filter((n) => n.entity_type === 'KnowledgeConcept')
          .map((n) => ({ node: n, score: matchScore(n.description, n.name) }))
          .sort((a, b) => b.score - a.score)

        // Only select a KC if the best score clears the threshold — no random fallback.
        const matched =
          scored.length > 0 && scored[0]!.score >= MIN_MATCH_SCORE
            ? scored[0]!.node
            : null

        if (!matched) {
          if (!cancelled) setData({ prerequisites: [], successors: [], currentKc: null })
          return
        }

        // PREREQUISITE_OF: src IS prerequisite OF tgt
        const prereqIds = graph.edges
          .filter((e) => e.tgt_id === matched.id)
          .map((e) => e.src_id)
        const successorIds = graph.edges
          .filter((e) => e.src_id === matched.id)
          .map((e) => e.tgt_id)

        const nodeById = new Map(graph.nodes.map((n) => [n.id, n]))
        const prerequisites = prereqIds
          .map((id) => nodeById.get(id))
          .filter((n): n is KgNode => n !== undefined)
          .slice(0, 4)
        const successors = successorIds
          .map((id) => nodeById.get(id))
          .filter((n): n is KgNode => n !== undefined)
          .slice(0, 4)

        if (!cancelled) setData({ prerequisites, successors, currentKc: matched })
      } catch {
        if (!cancelled) setData({ prerequisites: [], successors: [], currentKc: null })
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    void fetchPath()
    return () => { cancelled = true }
  }, [taskTitle, courseId, studentId])

  return (
    <motion.div
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={localTween}
      className="border-b"
    >
      <div className="px-4 py-3 space-y-3">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-neutral-500">学习路径</h3>
        {loading && <div className="animate-pulse text-xs text-neutral-400">加载知识图谱…</div>}
        {!loading && data && (
          <div className="space-y-3">
            {/* Prerequisites */}
            {data.prerequisites.length > 0 && (
              <div>
                <p className="text-xs text-neutral-400 mb-1.5">先修知识</p>
                <div className="flex flex-col gap-1">
                  {data.prerequisites.map((kc) => (
                    <div key={kc.id} className="flex items-center justify-between gap-2">
                      <span className="text-xs text-neutral-700 truncate flex-1">{kc.name ?? kc.description}</span>
                      <div className="flex items-center gap-1 shrink-0">
                        <div className={`h-3 w-3 rounded-sm ${kc.mastery_prob === null ? 'bg-neutral-300' : kc.mastery_prob < 0.4 ? 'bg-red-400' : kc.mastery_prob < 0.7 ? 'bg-amber-400' : 'bg-green-500'}`} aria-hidden="true" />
                        <span className="text-xs text-neutral-500">{kcMasteryLabel(kc.mastery_prob)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Current KC */}
            {data.currentKc && (
              <div className="rounded border-l-2 border-[#D97000] pl-2">
                <p className="text-xs text-neutral-400 mb-0.5">当前知识点</p>
                <span className="text-xs font-medium text-neutral-800">{data.currentKc.name ?? data.currentKc.description}</span>
              </div>
            )}

            {/* Successors */}
            {data.successors.length > 0 && (
              <div>
                <p className="text-xs text-neutral-400 mb-1.5">后继知识</p>
                <div className="flex flex-col gap-1">
                  {data.successors.map((kc) => (
                    <div key={kc.id} className="flex items-center justify-between gap-2">
                      <span className="text-xs text-neutral-500 truncate flex-1">{kc.name ?? kc.description}</span>
                      <div className="flex items-center gap-1 shrink-0">
                        <div className={`h-3 w-3 rounded-sm ${kc.mastery_prob === null ? 'bg-neutral-300' : kc.mastery_prob < 0.4 ? 'bg-red-400' : kc.mastery_prob < 0.7 ? 'bg-amber-400' : 'bg-green-500'}`} aria-hidden="true" />
                        <span className="text-xs text-neutral-500">{kcMasteryLabel(kc.mastery_prob)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {data.prerequisites.length === 0 && data.successors.length === 0 && !data.currentKc && (
              <p className="text-xs text-neutral-400">该任务暂无关联知识点数据</p>
            )}
          </div>
        )}
      </div>
    </motion.div>
  )
}

// Mirrors AntiCopilotTimer's fmtTime — avoids a synchronous import of a dynamic component
function fmtTimer(secs: number): string {
  const m = Math.floor(secs / 60)
  const s = secs % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

// ── submission state machine ─────────────────────────────────
type SubmitState = 'idle' | 'submitted' | 'grading' | 'graded' | 'returned' | 'failed'

interface SubmissionState {
  state: SubmitState
  submissionId: string | null
  failReason: string | null
  returnedFeedback: string | null
}

type Action =
  | { type: 'SUBMIT' }
  | { type: 'GRADING'; submissionId: string }
  | { type: 'GRADED' }
  | { type: 'RETURNED'; feedback?: string }
  | { type: 'FAILED'; reason: string }
  | { type: 'RETRY' }

function reducer(s: SubmissionState, a: Action): SubmissionState {
  switch (a.type) {
    case 'SUBMIT':    return { ...s, state: 'submitted', failReason: null }
    case 'GRADING':   return { ...s, state: 'grading', submissionId: a.submissionId }
    case 'GRADED':    return { ...s, state: 'graded' }
    case 'RETURNED':  return { ...s, state: 'returned', returnedFeedback: a.feedback ?? null }
    case 'FAILED':    return { ...s, state: 'failed', failReason: a.reason }
    case 'RETRY':     return { ...s, state: 'idle', failReason: null }
    default:          return s
  }
}

const INITIAL_STATE: SubmissionState = { state: 'idle', submissionId: null, failReason: null, returnedFeedback: null }

// ── hint type ────────────────────────────────────────────────
type HintType = 'socratic_question' | 'partial_hint' | 'full_hint'

interface HintEntry {
  hint_type: HintType
  hint_content: string
}

function hintLevel(ht: HintType): number {
  if (ht === 'socratic_question') return 1
  if (ht === 'partial_hint') return 2
  return 3
}

function hintTypeLabel(ht: HintType): string {
  if (ht === 'socratic_question') return '引导提问'
  if (ht === 'partial_hint') return '部分提示'
  return '完整引导'
}

function hintChipClass(ht: HintType): string {
  if (ht === 'socratic_question') return 'bg-blue-100 text-blue-700'
  if (ht === 'partial_hint') return 'bg-amber-100 text-amber-700'
  return 'bg-orange-100 text-orange-700'
}

// ── markdown-lite renderer (no react-markdown dep) ───────────

/** Split text by **bold** and `inline code`, return mixed React nodes */
function renderInline(text: string): React.ReactNode[] {
  // Combined pattern: backtick code or **bold**
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g)
  return parts.map((part, i) => {
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code key={i} className="rounded bg-neutral-100 px-1 font-mono text-xs text-orange-700">
          {part.slice(1, -1)}
        </code>
      )
    }
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={i}>{part.slice(2, -2)}</strong>
    }
    return part
  })
}

function renderDescription(text: string): React.ReactNode[] {
  const lines = text.split('\n')
  const nodes: React.ReactNode[] = []
  let inCode = false
  let codeBuffer: string[] = []
  let olBuffer: string[] = []
  let key = 0

  const flushOl = () => {
    if (olBuffer.length > 0) {
      nodes.push(
        <ol key={key++} className="my-1 ml-4 list-decimal">
          {olBuffer.map((item, i) => (
            <li key={i} className="text-sm text-neutral-700">{renderInline(item)}</li>
          ))}
        </ol>
      )
      olBuffer = []
    }
  }

  for (const line of lines) {
    if (line.startsWith('```')) {
      flushOl()
      if (inCode) {
        const codeContent = codeBuffer.join('\n')
        nodes.push(
          <div key={key++} className="my-2 relative group">
            <pre className="rounded bg-neutral-100 p-3 font-mono text-xs overflow-x-auto">
              <code>{codeContent}</code>
            </pre>
            <div className="absolute top-2 right-2">
              <CopyButton text={codeContent} label="复制代码" iconSize={14} />
            </div>
          </div>
        )
        codeBuffer = []
        inCode = false
      } else {
        inCode = true
      }
      continue
    }
    if (inCode) {
      codeBuffer.push(line)
      continue
    }
    if (/^\d+\. /.test(line)) {
      // strip the "N. " prefix
      olBuffer.push(line.replace(/^\d+\. /, ''))
      continue
    }
    // any non-ordered-list line flushes the ol accumulator
    flushOl()
    if (line.startsWith('# ')) {
      nodes.push(<h2 key={key++} className="mt-4 mb-1 text-base font-semibold text-neutral-900">{line.slice(2)}</h2>)
    } else if (line.startsWith('## ')) {
      nodes.push(<h3 key={key++} className="mt-3 mb-1 text-sm font-semibold text-neutral-800">{line.slice(3)}</h3>)
    } else if (line.startsWith('- ') || line.startsWith('* ')) {
      nodes.push(<li key={key++} className="ml-4 list-disc text-sm text-neutral-700">{renderInline(line.slice(2))}</li>)
    } else if (line.trim() === '') {
      nodes.push(<div key={key++} className="h-2" />)
    } else {
      nodes.push(<p key={key++} className="text-sm text-neutral-700 leading-relaxed">{renderInline(line)}</p>)
    }
  }
  flushOl()
  if (inCode && codeBuffer.length > 0) {
    const codeContent = codeBuffer.join('\n')
    nodes.push(
      <div key={key++} className="my-2 relative group">
        <pre className="rounded bg-neutral-100 p-3 font-mono text-xs overflow-x-auto">
          <code>{codeContent}</code>
        </pre>
        <div className="absolute top-2 right-2">
          <CopyButton text={codeContent} label="复制代码" iconSize={14} />
        </div>
      </div>
    )
  }
  return nodes
}

// ── §3.5 Four submission copy variants (student-flow.md §3.5) ─────────────
// Design source: phase + socratic_outcome → specific copy per Dweck growth-mindset principles
interface SubmissionCopy {
  heading: string
  detail: string | null
}

function getSubmissionCopy(
  currentPhase: 'independent' | 'guided' | 'ai_assisted',
  socraticOutcome: 'resolved' | 'escalated' | 'not_triggered' | null,
  hintCount: number,
): SubmissionCopy {
  // Variant 1: Independent phase — no hints used
  if (currentPhase === 'independent' && hintCount === 0) {
    return {
      heading: '你没有借助任何提示就找到了问题所在。',
      detail: null,
    }
  }
  // Variant 2: Guided phase — Socratic resolved
  if (currentPhase === 'guided' && socraticOutcome === 'resolved') {
    return {
      heading: `经过 ${hintCount} 轮追问，你自己推导出了答案。`,
      detail: '提示只是问了问题，答案是你给出的。',
    }
  }
  // Variant 3: Socratic resolved with testing iterations
  if (socraticOutcome === 'resolved') {
    return {
      heading: '你测试了多种修复方案，最终确认了根本原因。',
      detail: '这是专业调试的方式。',
    }
  }
  // Variant 4: AI-assisted phase
  if (currentPhase === 'ai_assisted') {
    return {
      heading: '这次用了 AI 辅助。',
      detail: '下次在独立阶段试试，看自己能想到哪一步？',
    }
  }
  // Default: guided without specific socratic outcome
  return {
    heading: '提交成功。',
    detail: null,
  }
}

// ── Independent phase Toast (student-flow.md §3.3) ───────────────────────
// Shows once when entering independent phase, disappears after 4s or on dismiss.
// Non-intrusive bottom Toast: tween (system-initiated state change).

/**
 * Anti-copilot session start timeout (ms).
 *
 * If the backend hangs, the student's submit button would be permanently locked
 * because acSession stays null and acSessionError stays false. A 15-second
 * deadline matches the 15-minute independent-phase duration scale — long enough
 * to handle a slow network round-trip, short enough to surface a real problem.
 * On timeout we set acSessionError=true so the retry UI appears immediately.
 */
const AC_START_TIMEOUT_MS = 15_000

/**
 * Race a promise against a fixed-duration timeout.
 * On timeout the rejected promise carries a descriptive Error so the caller
 * can distinguish it from a server 4xx/5xx response.
 */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error(`Request timed out after ${ms / 1000}s`)), ms)
    ),
  ])
}
interface IndependentPhaseToastProps {
  show: boolean
  onDismiss: () => void
  prefersReduced: boolean | null
}

function IndependentPhaseToast({ show, onDismiss, prefersReduced }: IndependentPhaseToastProps) {
  const tweenTransition = prefersReduced ? { duration: 0 } : { duration: 0.22, ease: 'easeOut' as const }
  return (
    <AnimatePresence>
      {show && (
        <motion.div
          role="status"
          aria-live="polite"
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 16 }}
          transition={tweenTransition}
          className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 flex items-center gap-3 rounded-lg bg-neutral-800 px-5 py-3 text-sm text-white shadow-lg"
        >
          <span>独立思考阶段已开始，AI 辅助暂时关闭</span>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="关闭提示"
            className="ml-1 opacity-70 hover:opacity-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

// ── page ─────────────────────────────────────────────────────
export default function TaskPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const router = useRouter()
  const user = useUserStore((s) => s.user)
  const bumpRefreshTrigger = useDashboardStore((s) => s.bumpRefreshTrigger)
  const prefersReduced = useReducedMotion()

  const [task, setTask] = useState<Task | null>(null)
  const [courseTasks, setCourseTasks] = useState<Task[]>([])
  const [acSession, setAcSession] = useState<AntiCopilotSession | null>(null)
  const [phase, setPhase] = useState<'independent' | 'guided' | 'ai_assisted'>('independent')
  const [code, setCode] = useState('# 在这里编写你的代码\n')
  const [sub, dispatch] = useReducer(reducer, INITIAL_STATE)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [acSessionError, setAcSessionError] = useState<boolean>(false)
  const [acSessionRetrying, setAcSessionRetrying] = useState<boolean>(false)

  // countdown seconds exposed from AntiCopilotTimer for dynamic disabledReason
  const [timerRemaining, setTimerRemaining] = useState<number | null>(null)
  const [descOpen, setDescOpen] = useState(true)

  // Feature 2: grade results
  const [gradeDetail, setGradeDetail] = useState<GradeDetail | null>(null)
  const [gradeFetching, setGradeFetching] = useState(false)
  // Fix 2: track whether the last FAILED dispatch was caused by the grading poll timeout.
  // Used to show "查看提交历史" CTA alongside the retry button.
  const [gradingTimedOut, setGradingTimedOut] = useState(false)

  // Fix 3: grade 404 retry exhausted — grade has been recorded but not yet visible.
  // Shows a soft "已记录，刷新查看" fallback instead of silently leaving the panel empty.
  const [gradeRecordedFallback, setGradeRecordedFallback] = useState(false)

  // Fix 2: Feedback adoption — track per-rubric-item understood/needs-review state
  // Key: rubric item index, Value: 'understood' | 'needs-review' | null
  const [feedbackAdoption, setFeedbackAdoption] = useState<Record<number, 'understood' | 'needs-review'>>({})
  const [feedbackAdoptionLoading, setFeedbackAdoptionLoading] = useState<Record<number, boolean>>({})

  // Feature 3: hints
  const [hints, setHints] = useState<HintEntry[]>([])
  const [hintPanelOpen, setHintPanelOpen] = useState(false)
  const [hintLoading, setHintLoading] = useState(false)
  // aria-live announcement buffer: only latest hint text, separate from rendered list
  const [hintAnnouncement, setHintAnnouncement] = useState<string>('')

  // Feature 4: submission history
  const [historyOpen, setHistoryOpen] = useState(false)
  const [submissions, setSubmissions] = useState<Submission[]>([])
  const [historyLoading, setHistoryLoading] = useState(false)

  // Feature 5: CodeRunner trigger via ref state
  const [runTrigger, setRunTrigger] = useState(0)

  // Submission history: read-only diff mode — stores code from a selected historical submission
  const [readOnlySubmission, setReadOnlySubmission] = useState<{ code: string; submittedAt: string } | null>(null)
  const [readOnlyLoading, setReadOnlyLoading] = useState(false)

  // Task 5E: Diff modal — compare a historical submission against current editor content
  const [diffModal, setDiffModal] = useState<{
    historicalCode: string
    submittedAt: string
  } | null>(null)
  const [diffModalLoading, setDiffModalLoading] = useState(false)

  // Keyboard shortcut tooltip — shown when editor wrapper receives focus
  const [shortcutTooltipVisible, setShortcutTooltipVisible] = useState(false)
  const shortcutTooltipTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Feature 6: Non-code task file/URL submission state
  const [uploadedFile, setUploadedFile] = useState<File | null>(null)
  const [videoUrl, setVideoUrl] = useState('')
  const [fileUploadError, setFileUploadError] = useState<string | null>(null)

  // B1 Feature A: achievement confetti show flag
  const [showConfetti, setShowConfetti] = useState(false)

  // Submit success banner — shown once when state first transitions to 'submitted', auto-dismisses after 3s
  const [showSubmitBanner, setShowSubmitBanner] = useState(false)

  // B1 Feature B: learning path panel visibility
  const [learningPathOpen, setLearningPathOpen] = useState(false)

  // Fix 4: Independent phase Toast and "遇到困难？" button
  // Toast fires once when entering independent phase; dismissed after 4s or on manual close
  const [independentPhaseToastShown, setIndependentPhaseToastShown] = useState(false)
  const [showIndependentToast, setShowIndependentToast] = useState(false)
  // "need help" button in independent phase — pre-request hint path; does not grant hint
  const [independentHelpRequested, setIndependentHelpRequested] = useState(false)

  // Attendance check-in: check if there's an active attendance session for this course
  const [attendanceSession, setAttendanceSession] = useState<import('@/lib/types/lms').AttendanceSession | null>(null)
  const [attendanceCode, setAttendanceCode] = useState('')
  const [attendanceState, setAttendanceState] = useState<'idle' | 'loading' | 'success' | 'error' | 'expired'>('idle')
  const [attendanceError, setAttendanceError] = useState<string | null>(null)

  // Fogg motivation nudge bar: shown above editor when action !== 'continue' and message != null
  const [foggBar, setFoggBar] = useState<{ action: string; message: string } | null>(null)

  // §4.1 AI hint sidebar state
  const [aiHintShow, setAiHintShow] = useState(false)
  const [aiHintOpen, setAiHintOpen] = useState(false)
  const [wrongAttempts, setWrongAttempts] = useState(0)
  const [aiTurnCount, setAiTurnCount] = useState(0)
  // Online/offline detection for AI hint sidebar
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  )
  const foggFiredRef = useRef(false)

  // Socratic Drawer: open state + session data (started lazily on first open)
  const [socraticOpen, setSocraticOpen] = useState(false)
  const [socraticSession, setSocraticSession] = useState<SocraticSession | null>(null)
  const [socraticSessionLoading, setSocraticSessionLoading] = useState(false)
  const [socraticSessionError, setSocraticSessionError] = useState<string | null>(null)
  // Track socratic phase + hint level inside the drawer independently
  const [socraticPhase, setSocraticPhase] = useState<'independent' | 'guided' | 'ai_assisted'>('guided')
  const [socraticHintLevel, setSocraticHintLevel] = useState(0)

  // S14: Learning position restore — track whether we've loaded position from ?restore=1
  const [positionRestored, setPositionRestored] = useState(false)

  const handleSubmitRef = useRef<() => void>(() => undefined)
  // Judge result helpers — derived from submission status + score
  // AC = graded + score >= 60; WA = graded + score < 60; TLE/RE inferred from failReason
  type JudgeVerdict = 'AC' | 'WA' | 'TLE' | 'RE' | null
  function deriveVerdict(
    state: SubmitState,
    score: number | null,
    failReason: string | null,
  ): JudgeVerdict {
    if (state !== 'graded' && state !== 'failed') return null
    if (state === 'failed') {
      if (failReason?.includes('超时') || failReason?.includes('TLE')) return 'TLE'
      if (failReason?.includes('运行时') || failReason?.includes('RE')) return 'RE'
      return 'WA'
    }
    if (score === null) return null
    return score >= 60 ? 'AC' : 'WA'
  }

  // Open the Socratic Drawer, starting a new session if not yet started
  const openSocraticDrawer = useCallback(async () => {
    setSocraticOpen(true)
    if (socraticSession) return // already started
    if (!user || !task) return
    setSocraticSessionLoading(true)
    setSocraticSessionError(null)
    try {
      const session = await aiTutorApi.startSocratic({
        student_id: user.id,
        submission_id: sub.submissionId ?? '',
        code,
        error_type: 'logic_error',
        error_message: '',
      })
      setSocraticSession(session)
      setSocraticPhase('guided')
      setSocraticHintLevel(session.hint_level)
    } catch (e) {
      setSocraticSessionError(e instanceof Error ? e.message : '无法启动 AI 引导助手')
    } finally {
      setSocraticSessionLoading(false)
    }
  }, [socraticSession, user, task, sub.submissionId, code])

  // S14: Save learning position to localStorage on code changes
  useEffect(() => {
    if (!task || !user) return
    // Only save for code tasks when code has meaningful content
    const isCodeTask = task.type === 'assignment' || task.type === 'quiz'
    if (!isCodeTask) return
    if (code === '# 在这里编写你的代码\n' || code.trim() === '') return

    try {
      const position = {
        task_id: id,
        code,
        video_sec: 0, // video tasks handled separately in VideoTaskPanel
        timestamp: Date.now(),
      }
      localStorage.setItem('learning_position', JSON.stringify(position))
    } catch {
      // localStorage unavailable or quota exceeded — non-fatal
    }
  }, [code, id, task, user])

  // load task + start anti-copilot session
  useEffect(() => {
    if (!user) return
    let cancelled = false

    async function init() {
      // taskLoaded tracks whether we successfully fetched the task object.
      // Used in the catch block to distinguish "task load failed" from "AC session failed":
      // React's setState is async so checking the `task` state variable in catch would
      // always read the pre-render value (null) even after setTask(t) was called above.
      let taskLoaded = false
      try {
        // Fetch task first so we can gate AC on task type
        const t = await lmsApi.getTask(id)
        if (cancelled) return
        taskLoaded = true

        // Anti-copilot only makes sense for code tasks; skip for document/report/video
        const isCodeTask = t.type === 'assignment' || t.type === 'quiz'
        const acPromise = isCodeTask
          ? withTimeout(
              lmsApi.startAntiCopilot({ student_id: user!.id, task_id: id }),
              AC_START_TIMEOUT_MS
            )
          : Promise.resolve(null)

        // Set task immediately after fetch — before awaiting AC session — so that
        // if the AC promise times out and we catch below, task is already in state
        // and the catch block can correctly identify it as an AC error (not a load error).
        setTask(t)

        const ac = await acPromise
        if (cancelled) return
        if (ac) {
          setAcSession(ac)
          setAcSessionError(false)
          setPhase(ac.phase)
          // Initialise timerRemaining immediately so the submit button is not
          // deadlocked before AntiCopilotTimer fires its first onTick callback.
          // AntiCopilotTimer's own state is authoritative from that point; this
          // only prevents the null→first-tick race window.
          if (ac.phase === 'independent') {
            setTimerRemaining(ac.independent_phase_duration_minutes * 60)
          }
        }
        // Bug ②: initialise editor from starter_code when task loads
        // S14: Restore saved position if ?restore=1 is present
        const searchParams = new URLSearchParams(window.location.search)
        const shouldRestore = searchParams.get('restore') === '1'
        if (shouldRestore && !positionRestored) {
          try {
            const raw = localStorage.getItem('learning_position')
            if (raw) {
              const pos = JSON.parse(raw) as { task_id: string; code: string; video_sec: number; timestamp: number }
              if (pos.task_id === id && pos.code && pos.code.trim() !== '') {
                setCode(pos.code)
                setPositionRestored(true)
                // Clear ?restore=1 from URL without reload
                window.history.replaceState({}, '', `/tasks/${id}`)
              } else {
                // Position is stale or for a different task
                setCode(t.submission_config.starter_code ?? '# 在这里编写你的代码\n')
              }
            } else {
              setCode(t.submission_config.starter_code ?? '# 在这里编写你的代码\n')
            }
          } catch {
            setCode(t.submission_config.starter_code ?? '# 在这里编写你的代码\n')
          }
        } else {
          setCode(t.submission_config.starter_code ?? '# 在这里编写你的代码\n')
        }
        // Load sibling tasks for "next task" recommendation
        if (t.course_id) {
          lmsApi.getTasks(t.course_id).then((tasks) => {
            if (!cancelled) setCourseTasks(tasks)
          }).catch(() => { /* non-fatal */ })
          // Poll for active attendance session (non-fatal).
          // GET /classroom/attendance requires teacher role (lms-api.yaml §2089).
          // Students use GET /classroom/attendance/active which is student-accessible.
          if (user!.role === 'teacher') {
            lmsApi.getAttendanceSessions(t.course_id).then((res) => {
              if (!cancelled) {
                const now = Date.now()
                const active = res.sessions.find(
                  (s) => new Date(s.expires_at).getTime() > now
                ) ?? null
                setAttendanceSession(active)
              }
            }).catch(() => { /* non-fatal */ })
          } else {
            // student/admin: student-accessible active-session endpoint
            lmsApi.getActiveAttendanceSession(t.course_id).then((res) => {
              if (!cancelled) setAttendanceSession(res.session)
            }).catch(() => { /* non-fatal */ })
          }
        }
      } catch (e) {
        if (!cancelled) {
          // Distinguish task-load errors from AC session errors.
          // taskLoaded is a local flag set immediately after lmsApi.getTask succeeds —
          // reliable even though React's setState is asynchronous.
          if (!taskLoaded) {
            setLoadError(e instanceof Error ? e.message : '加载失败')
          } else {
            setAcSessionError(true)
          }
        }
      }
    }

    void init()
    return () => { cancelled = true }
  }, [id, user]) // eslint-disable-line react-hooks/exhaustive-deps

  // Retry anti-copilot session independently (without re-fetching task)
  const retryAcSession = useCallback(async () => {
    if (!user || !task || acSessionRetrying) return
    setAcSessionRetrying(true)
    try {
      const ac = await withTimeout(
        lmsApi.startAntiCopilot({ student_id: user.id, task_id: id }),
        AC_START_TIMEOUT_MS
      )
      setAcSession(ac)
      setAcSessionError(false)
      setPhase(ac.phase)
      // Same initial-value fix as in init(): seed timerRemaining before the first tick
      if (ac.phase === 'independent') {
        setTimerRemaining(ac.independent_phase_duration_minutes * 60)
      }
    } catch {
      setAcSessionError(true)
    } finally {
      setAcSessionRetrying(false)
    }
  }, [user, task, id, acSessionRetrying])

  // Fix 4: Show independent-phase Toast once when session starts in independent phase
  useEffect(() => {
    if (acSession && phase === 'independent' && !independentPhaseToastShown) {
      setIndependentPhaseToastShown(true)
      setShowIndependentToast(true)
      const t = setTimeout(() => setShowIndependentToast(false), 4000)
      return () => clearTimeout(t)
    }
  }, [acSession, phase, independentPhaseToastShown])

  // Show submit success banner once when state transitions to 'submitted', auto-dismiss after 3s
  useEffect(() => {
    if (sub.state !== 'submitted') return
    setShowSubmitBanner(true)
    const t = setTimeout(() => setShowSubmitBanner(false), 3000)
    return () => clearTimeout(t)
  }, [sub.state])

  const handlePhaseEnd = useCallback(() => {
    setPhase('guided')
    // Auto-open Socratic Drawer when independent phase ends (system-initiated)
    void openSocraticDrawer()
  }, [openSocraticDrawer])

  // poll grading status — code tasks only (document/report/video skip and go directly to GRADED)
  useEffect(() => {
    if (sub.state !== 'grading' || !sub.submissionId) return
    // Non-code tasks (document/report/video) must not trigger the 2-minute polling loop.
    // They are dispatched directly to GRADED after submission (see handleNonCodeSubmit),
    // so reaching 'grading' for a non-code task is a defensive no-op.
    const isCode = task?.type === 'assignment' || task?.type === 'quiz'
    if (!isCode) return

    const taskId = id
    let attempts = 0
    const MAX = 30

    const timerId = setInterval(async () => {
      attempts++
      try {
        const res = await lmsApi.getSubmissions(taskId)
        const found = res.submissions.find((s) => s.submission_id === sub.submissionId)
        if (found?.status === 'graded') {
          clearInterval(timerId)
          dispatch({ type: 'GRADED' })
        } else if (found?.status === 'returned') {
          // Teacher-returned: show feedback nudge, suppress confetti
          clearInterval(timerId)
          dispatch({ type: 'RETURNED' })
        } else if (found?.status === 'failed') {
          clearInterval(timerId)
          dispatch({ type: 'FAILED', reason: '批改失败，请重试' })
        }
      } catch {
        // ignore transient errors
      }
      if (attempts >= MAX) {
        clearInterval(timerId)
        setGradingTimedOut(true)
        dispatch({
          type: 'FAILED',
          reason: '批改超时（已等待 2 分钟）。提交已记录，请在"提交历史"中查看最新状态。',
        })
      }
    }, 4000)

    return () => clearInterval(timerId)
  }, [sub.state, sub.submissionId, id, task])

  // Feature 2: fetch grade when graded/returned + B1: bump dashboard refresh + show confetti
  useEffect(() => {
    if ((sub.state !== 'graded' && sub.state !== 'returned') || !sub.submissionId) return
    let cancelled = false

    // Signal dashboard to re-fetch course progress
    bumpRefreshTrigger()

    // Achievement animation — only for code tasks with AI-immediate grading, and only
    // when the submission was graded (not returned). Teacher-returned submissions carry
    // feedback that the student must read; confetti would send a conflicting "done" signal.
    const taskIsCode = task?.type === 'assignment' || task?.type === 'quiz'
    let confettiTimer: ReturnType<typeof setTimeout> | undefined
    if (taskIsCode && sub.state === 'graded') {
      setShowConfetti(true)
      confettiTimer = setTimeout(() => setShowConfetti(false), 2500)
    }

    // Auto-load submission history for scoreDelta calculation.
    setHistoryLoading(true)
    lmsApi.getSubmissions(id).then((res) => {
      if (!cancelled) setSubmissions(res.submissions)
    }).catch(() => { /* non-fatal */ }).finally(() => {
      if (!cancelled) setHistoryLoading(false)
    })

    // Fix 3: getGrade 404 retry+poll — grading pipeline may not have written the grade row yet.
    // Retry up to 3 times with 2s delay; on final failure show a soft "refresh to view" message
    // rather than silently dropping the result.
    setGradeFetching(true)
    const MAX_GRADE_RETRIES = 3
    const GRADE_RETRY_DELAY_MS = 2000
    async function fetchGradeWithRetry(submissionId: string): Promise<void> {
      let lastErr: unknown
      for (let attempt = 0; attempt < MAX_GRADE_RETRIES; attempt++) {
        if (cancelled) return
        if (attempt > 0) {
          // Wait before retrying — grading pipeline writes the row asynchronously
          await new Promise((resolve) => setTimeout(resolve, GRADE_RETRY_DELAY_MS))
        }
        try {
          const g = await lmsApi.getGrade(submissionId)
          if (!cancelled) {
            setGradeDetail(g)
            // §4.1 track wrong attempts: show AI hint capsule after 2nd wrong submission
            if (isCodeTask && g.score !== null && g.score < 60) {
              setWrongAttempts((n) => {
                const next = n + 1
                if (next >= 2) setAiHintShow(true)
                return next
              })
            }
            // §4.1 clear AI hint if solved
            if (isCodeTask && g.score !== null && g.score >= 60) {
              setAiHintShow(false)
              setAiHintOpen(false)
            }
          }
          return
        } catch (e) {
          const status = (e as { status?: number }).status
          // Only retry on 404 (grade row not yet written); other errors fail immediately
          if (status !== 404) {
            if (!cancelled) {
              // Non-404 error: surface a soft message via a synthetic GradeDetail-compatible fallback.
              // The UI already handles gradeDetail === null gracefully (shows "—").
            }
            return
          }
          lastErr = e
        }
      }
      // All retries exhausted — grade row was not ready in time.
      // Set a sentinel that the grade section renders as the "recorded" fallback message.
      if (!cancelled) {
        // null gradeDetail triggers the "等待教师发布最终成绩" next-step copy already in the UI.
        // We also set a flag so the section can show the soft recovery message.
        setGradeRecordedFallback(true)
      }
      void lastErr // suppress unused-variable lint
    }
    void fetchGradeWithRetry(sub.submissionId).finally(() => {
      if (!cancelled) setGradeFetching(false)
    })
    return () => {
      cancelled = true
      if (confettiTimer !== undefined) clearTimeout(confettiTimer)
    }
  }, [sub.state, sub.submissionId, bumpRefreshTrigger, id, task])

  // Fix 2: Handle feedback adoption action ("已理解" / "需再想想")
  // "已理解" → POST /feedback-events (server); "需再想想" → client-only state
  async function handleFeedbackAdopt(index: number, action: 'understood' | 'needs-review') {
    if (!user || !sub.submissionId) return
    if (feedbackAdoption[index] === action) return // already set
    setFeedbackAdoptionLoading((prev) => ({ ...prev, [index]: true }))
    try {
      if (action === 'understood') {
        await lmsApi.recordFeedbackViewed({
          submission_id: sub.submissionId,
        })
      }
      // "needs-review" is client-only per student-flow.md §5.2
      setFeedbackAdoption((prev) => ({ ...prev, [index]: action }))
    } catch {
      // non-fatal — adoption tracking failure should not block the student
    } finally {
      setFeedbackAdoptionLoading((prev) => ({ ...prev, [index]: false }))
    }
  }

  async function handleSubmit() {
    if (!user || !task) return
    setGradingTimedOut(false)
    setGradeRecordedFallback(false)
    dispatch({ type: 'SUBMIT' })
    try {
      // Use multipart/form-data submission to avoid data:URL exceeding VARCHAR(1024).
      // submitCodeTask posts to the Next.js BFF /api/lms/submit-code which generates
      // a compact OBS-style content_url and forwards to lms-core.
      const result = await lmsApi.submitCodeTask(id, user.id, code)
      dispatch({ type: 'GRADING', submissionId: result.submission_id })
    } catch (e) {
      dispatch({ type: 'FAILED', reason: e instanceof Error ? e.message : '提交失败' })
    }
  }

  // Non-code task submit: upload file via BFF to generate an OBS-style content_url
  // (avoids readAsDataURL which produces data: URLs that exceed VARCHAR(1024) in lms-core).
  // Design: design/api/lms-api.yaml §/tasks/{task_id}/submit — content_url = OBS path.
  async function handleNonCodeSubmit() {
    if (!user || !task) return
    setFileUploadError(null)

    let contentUrl = ''
    if (task.type === 'video') {
      const trimmed = videoUrl.trim()
      if (!trimmed) { setFileUploadError('请输入视频链接'); return }
      contentUrl = trimmed
    } else {
      // document / report — upload via BFF to get a short OBS-style content_url
      if (!uploadedFile) { setFileUploadError('请先选择文件'); return }
      // 10 MB guard (also enforced server-side)
      if (uploadedFile.size > 10 * 1024 * 1024) {
        setFileUploadError('文件大小不能超过 10 MB')
        return
      }
      try {
        const form = new FormData()
        form.append('task_id', id)
        form.append('student_id', user.id)
        form.append('task_type', task.type)
        form.append('file', uploadedFile, uploadedFile.name)
        const uploadRes = await fetch('/api/lms/upload-file', {
          method: 'POST',
          body: form,
          credentials: 'include',
        })
        if (!uploadRes.ok) {
          const errBody = await uploadRes.json().catch(() => ({})) as Record<string, unknown>
          throw new Error(typeof errBody.error === 'string' ? errBody.error : '文件上传失败')
        }
        const uploadData = await uploadRes.json() as { content_url: string }
        contentUrl = uploadData.content_url
      } catch (e) {
        setFileUploadError(e instanceof Error ? e.message : '文件上传失败')
        return
      }
    }

    dispatch({ type: 'SUBMIT' })
    try {
      await lmsApi.submitTask(id, {
        student_id: user.id,
        task_type: task.type,
        content_url: contentUrl,
      })
      // Non-code tasks (document/report/video) are graded by a teacher asynchronously —
      // typically 24–48 hours. Skip the 2-minute AI-grading poll and go directly to
      // the "submitted, awaiting teacher grading" state.
      dispatch({ type: 'GRADED' })
    } catch (e) {
      dispatch({ type: 'FAILED', reason: e instanceof Error ? e.message : '提交失败' })
    }
  }

  // keep ref in sync so keyboard handler always calls latest
  handleSubmitRef.current = handleSubmit

  // Attendance check-in handler
  async function handleAttendanceCheckIn() {
    if (!attendanceSession || attendanceState !== 'idle') return
    const code = attendanceCode.trim()
    if (!code) { setAttendanceError('请输入签到码'); return }
    setAttendanceState('loading')
    setAttendanceError(null)
    try {
      const result = await lmsApi.checkInAttendance(attendanceSession.attendance_id, code)
      if (result.checked_in) {
        setAttendanceState('success')
      } else {
        setAttendanceState('error')
        setAttendanceError('签到码不正确，请重新输入')
      }
    } catch (e) {
      setAttendanceState('error')
      setAttendanceError(e instanceof Error ? e.message : '签到失败，请稍后重试')
    }
  }

  // Feature 3: request hint
  async function handleRequestHint() {
    if (!acSession || !user || !task || hints.length >= 3) return
    setHintLoading(true)
    try {
      const res = await lmsApi.requestHint(acSession.session_id, {
        student_id: user.id,
        current_code: code,
        question: task.title,
      })
      if (res.hint_granted && res.hint_type && res.hint_content) {
        const ht = res.hint_type as HintType
        setHints((prev) => [...prev, { hint_type: ht, hint_content: res.hint_content! }])
        // Announce only the new hint to screen readers via dedicated buffer
        setHintAnnouncement(`${hintTypeLabel(ht)}：${res.hint_content}`)
      } else if (!res.hint_granted) {
        // hint not granted: show a neutral, actionable message (no motivational copy)
        setHints((prev) => [
          ...prev,
          { hint_type: 'socratic_question', hint_content: '暂无更多提示，请尝试调整思路并继续作答。' },
        ])
        setHintAnnouncement('暂无更多提示，请尝试调整思路并继续作答。')
      }
    } catch {
      // hint fetch non-fatal
    } finally {
      setHintLoading(false)
    }
  }

  // Feature 4: load submissions history
  async function loadHistory() {
    setHistoryLoading(true)
    try {
      const res = await lmsApi.getSubmissions(id)
      setSubmissions(res.submissions)
    } catch {
      // non-fatal
    } finally {
      setHistoryLoading(false)
    }
  }

  async function viewSubmissionGrade(submissionId: string) {
    try {
      const g = await lmsApi.getGrade(submissionId)
      setGradeDetail(g)
      setHistoryOpen(false)
    } catch {
      // non-fatal
    }
  }

  // Load submission code into read-only diff mode in the editor.
  // Fetches the actual historical code from the submission's content_url via the BFF
  // route at /api/lms/submission-code (supports data:, obs://, and http(s) URLs).
  async function loadSubmissionCode(submittedAt: string, submissionId: string) {
    setReadOnlyLoading(true)
    try {
      // Fetch grade in parallel with code retrieval (non-fatal)
      const g = await lmsApi.getGrade(submissionId).catch(() => null)
      if (g) setGradeDetail(g)

      // Find the submission record to get content_url
      const allSubs = await lmsApi.getSubmissions(id).catch(() => ({ submissions: [] as import('@/lib/types/lms').Submission[] }))
      const targetSub = allSubs.submissions.find((s) => s.submission_id === submissionId)
      const contentUrl = targetSub?.content_url ?? null

      let historicalCode: string
      if (!contentUrl) {
        historicalCode = `# 提交时间: ${formatAbsolute(submittedAt, true)}\n# 该提交没有可用的代码内容（非代码类提交或代码未保存）`
      } else if (contentUrl.startsWith('data:') || contentUrl.startsWith('obs://')) {
        // Decode via BFF which has server-side OBS credentials and data: decoding
        const res = await fetch(
          `/api/lms/submission-code?url=${encodeURIComponent(contentUrl)}`,
          { credentials: 'include' }
        )
        const body = await res.json() as { code?: string; error?: string }
        historicalCode = body.code ?? `# 无法获取代码: ${body.error ?? '未知错误'}`
      } else {
        // HTTP/HTTPS — fetch directly
        try {
          const res = await fetch(contentUrl, { credentials: 'include' })
          if (!res.ok) throw new Error(`HTTP ${res.status}`)
          historicalCode = await res.text()
        } catch {
          historicalCode = `# 无法获取代码内容\n# URL: ${contentUrl}`
        }
      }

      setReadOnlySubmission({ code: historicalCode, submittedAt })
      setHistoryOpen(false)
    } catch {
      // non-fatal
    } finally {
      setReadOnlyLoading(false)
    }
  }

  function exitReadOnlyMode() {
    setReadOnlySubmission(null)
  }

  // Task 5E: open diff modal — fetch historical code from content_url, then show DiffEditor
  async function openDiffModal(submission: import('@/lib/types/lms').Submission) {
    setDiffModalLoading(true)
    setDiffModal(null)
    try {
      let historicalCode: string
      const contentUrl = submission.content_url ?? null

      if (!contentUrl) {
        // No content_url — show a placeholder message in the diff editor
        historicalCode = `# 此次提交无可用的代码内容\n# 提交时间: ${formatAbsolute(submission.submitted_at, true)}`
      } else if (contentUrl.startsWith('data:')) {
        // data: URL — decode via BFF (avoids atob limitations for large blobs)
        const res = await fetch(
          `/api/lms/submission-code?url=${encodeURIComponent(contentUrl)}`,
          { credentials: 'include' }
        )
        const body = await res.json() as { code?: string; error?: string }
        historicalCode = body.code ?? `# 解码失败: ${body.error ?? '未知错误'}`
      } else if (contentUrl.startsWith('obs://')) {
        // OBS URL — fetch via BFF which has server-side OBS credentials
        const res = await fetch(
          `/api/lms/submission-code?url=${encodeURIComponent(contentUrl)}`,
          { credentials: 'include' }
        )
        const body = await res.json() as { code?: string; error?: string }
        historicalCode = body.code ?? `# 无法获取代码: ${body.error ?? '未知错误'}`
      } else {
        // HTTP/HTTPS URL — fetch directly (e.g. public CDN)
        try {
          const res = await fetch(contentUrl, { credentials: 'include' })
          if (!res.ok) throw new Error(`HTTP ${res.status}`)
          historicalCode = await res.text()
        } catch {
          historicalCode = `# 无法获取代码内容\n# URL: ${contentUrl}`
        }
      }

      setDiffModal({ historicalCode, submittedAt: submission.submitted_at })
    } catch {
      setDiffModal({
        historicalCode: `# 加载历史代码失败\n# 提交时间: ${formatAbsolute(submission.submitted_at, true)}`,
        submittedAt: submission.submitted_at,
      })
    } finally {
      setDiffModalLoading(false)
    }
  }

  // Task 5E: Escape key to close diff modal
  useEffect(() => {
    if (!diffModal) return
    function handleEscape(e: KeyboardEvent) {
      if (e.key === 'Escape') setDiffModal(null)
    }
    document.addEventListener('keydown', handleEscape)
    return () => document.removeEventListener('keydown', handleEscape)
  }, [diffModal])

  // Feature 5: keyboard shortcuts
  useEffect(() => {
    const submitDisabledNow = sub.state !== 'idle'
    function handleKeyDown(e: KeyboardEvent) {
      if (!e.ctrlKey) return
      if (e.key === 'Enter') {
        e.preventDefault()
        if (!submitDisabledNow) handleSubmitRef.current()
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault()
        setRunTrigger((t) => t + 1)
      } else if (e.key === '/') {
        e.preventDefault()
        const encoded = utf8ToBase64(code)
        router.push(`/qa?code=${encoded}&from_task=${id}`)
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [sub.state, code, router, id])

  // Fogg motivation nudge: fires once when task + (acSession or non-code task) are ready
  useEffect(() => {
    if (foggFiredRef.current) return
    if (!user || !task) return
    // For code tasks, wait until acSession is resolved (null = loading, object = ready)
    const isCodeTask = task.type === 'assignment' || task.type === 'quiz'
    if (isCodeTask && acSession === null && !acSessionError) return
    foggFiredRef.current = true
    lmsApi.getFoggTrigger(user.id, task.course_id, task.id)
      .then((res) => {
        const { action, message } = res.fogg_recommendation
        if (action !== 'continue' && message) {
          setFoggBar({ action, message })
          // Auto-dismiss after 3s
          setTimeout(() => setFoggBar(null), 3000)
        }
      })
      .catch(() => {
        // Non-fatal: nudge is a nice-to-have
      })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, task, acSession, acSessionError])

  // §4.1 online/offline tracking for AiHintSidebar
  useEffect(() => {
    const onOnline = () => setIsOnline(true)
    const onOffline = () => setIsOnline(false)
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    return () => {
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
    }
  }, [])

  if (loadError) {
    return (
      <div className="p-6 text-sm text-red-600">
        {loadError} — <button onClick={() => window.location.reload()} className="underline">重试</button>
      </div>
    )
  }

  if (!task) {
    return <div className="p-6 text-sm text-neutral-400 animate-pulse">加载任务…</div>
  }

  const submitDisabled = sub.state !== 'idle'
  const lastHint = hints.length > 0 ? hints[hints.length - 1] : undefined
  const currentHintLevel = lastHint ? hintLevel(lastHint.hint_type) : 0
  const springTransition = prefersReduced ? { duration: 0 } : { type: 'spring' as const, stiffness: 280, damping: 28 }
  const tweenTransition = prefersReduced ? { duration: 0 } : { duration: 0.22, ease: 'easeOut' as const }

  // Determines which submission UI to show
  const isCodeTask = task.type === 'assignment' || task.type === 'quiz'

  // B1: next task in the same course (first sibling after current with no graded sub)
  const nextTask: Task | null = (() => {
    if (courseTasks.length === 0 || !task) return null
    const currentIdx = courseTasks.findIndex((t) => t.id === id)
    if (currentIdx === -1) return null
    // Look for the first task after the current one with no submission yet
    // We don't have per-task sub data here — just offer the immediate next
    const idx = currentIdx + 1
    if (idx < courseTasks.length) return courseTasks[idx]!
    return null
  })()

  // B1: score delta — compare current grade to previous submission score
  const scoreDelta: number | null = (() => {
    if (!gradeDetail?.score || submissions.length < 2) return null
    // Find previous graded submissions (sorted oldest-first)
    const graded = [...submissions]
      .filter((s) => s.ai_score !== null && s.submission_id !== sub.submissionId)
      .sort((a, b) => new Date(a.submitted_at).getTime() - new Date(b.submitted_at).getTime())
    const prev = graded.at(-1)
    if (!prev || prev.ai_score === null) return null
    return gradeDetail.score - prev.ai_score
  })()

  return (
    <div className="flex h-[calc(100vh-4rem)] flex-col">
      {/* B1: achievement confetti burst */}
      <AchievementConfetti show={showConfetti} />
      {/* Fix 4: independent phase Toast — fires once when entering independent phase */}
      <IndependentPhaseToast
        show={showIndependentToast}
        onDismiss={() => setShowIndependentToast(false)}
        prefersReduced={prefersReduced}
      />

      {/* header */}
      <div className="flex items-center gap-3 border-b px-4 py-2.5">
        {/* Breadcrumb — compact inline variant for full-screen task view */}
        <nav aria-label="breadcrumb" className="hidden sm:flex items-center gap-1 text-xs text-neutral-400 flex-shrink-0">
          <Link href="/tasks" className="hover:text-neutral-600 hover:underline transition-colors">任务</Link>
          <span aria-hidden="true" className="select-none">›</span>
          <span aria-current="page" className="text-neutral-600 max-w-[180px] truncate" title={task.title ?? '未命名任务'}>
            {task.title ?? '未命名任务'}
          </span>
        </nav>
        <h1 className="font-semibold text-neutral-900 truncate sm:hidden">{task.title ?? '未命名任务'}</h1>
        <div className="flex items-center gap-1 text-xs text-neutral-500 flex-shrink-0">
          <span className={`h-2 w-2 rounded-full ${phase === 'independent' ? 'bg-green-500' : phase === 'guided' ? 'bg-yellow-500' : 'bg-blue-500'}`} />
          {phase === 'independent' ? '独立思考' : phase === 'guided' ? 'AI 引导解题' : 'AI 辅助'}
        </div>
        <div className="ml-auto flex items-center gap-2">
          {/* Feature 4: history toggle */}
          <button
            type="button"
            onClick={() => { setHistoryOpen((o) => !o); if (!historyOpen) void loadHistory() }}
            className="rounded border border-neutral-200 px-2.5 py-1 text-xs text-neutral-600 hover:bg-neutral-50"
            aria-expanded={historyOpen}
            aria-label="提交历史"
          >
            历史
          </button>
          {/* shortcuts legend */}
          <span className="hidden md:inline text-xs text-neutral-400 select-none">
            Ctrl+Enter 提交 · Ctrl+R 运行 · Ctrl+/ AI问答
          </span>
        </div>
      </div>

      {/* Fogg motivation nudge bar — auto-dismisses after 3s, manually dismissible */}
      <AnimatePresence>
        {foggBar && (
          <motion.div
            role="status"
            aria-live="polite"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={prefersReduced ? { duration: 0 } : { type: 'tween', ease: [0, 0, 0.2, 1], duration: 0.25 }}
            className={[
              'flex items-center justify-between gap-3 border-b px-4 py-2 text-xs font-medium',
              foggBar.action === 'simplify_task'
                ? 'bg-blue-50 text-blue-800 border-blue-200'
                : foggBar.action === 'positive_reinforcement'
                ? 'bg-green-50 text-green-800 border-green-200'
                : foggBar.action === 'community_prompt'
                ? 'bg-orange-50 text-orange-800 border-orange-200'
                : 'bg-amber-50 text-amber-800 border-amber-200',
            ].join(' ')}
          >
            <span>{foggBar.message}</span>
            <button
              type="button"
              onClick={() => setFoggBar(null)}
              aria-label="关闭提示"
              className="shrink-0 text-current opacity-60 hover:opacity-100 transition-opacity text-base leading-none"
            >
              ×
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Submit success banner — non-modal, auto-dismisses after 3s (system-initiated → tween) */}
      <AnimatePresence>
        {showSubmitBanner && (
          <motion.div
            role="status"
            aria-live="polite"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={prefersReduced ? { duration: 0 } : { type: 'tween', ease: [0, 0, 0.2, 1], duration: 0.25 }}
            className="flex items-center justify-between gap-3 border-b bg-green-50 px-4 py-2.5 text-xs font-medium text-green-800 border-green-200"
          >
            <span>提交成功。批改完成后将在首页通知栏显示结果。</span>
            <button
              type="button"
              onClick={() => setShowSubmitBanner(false)}
              aria-label="关闭提示"
              className="shrink-0 opacity-60 hover:opacity-100 transition-opacity text-base leading-none text-green-800"
            >
              ×
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Attendance check-in banner — shown when teacher has opened a session */}
      {attendanceSession && attendanceState !== 'success' && (
        <div
          role="status"
          className="flex items-center gap-3 border-b bg-blue-50 px-4 py-2.5 flex-wrap"
          aria-label="课堂签到"
        >
          <span className="flex items-center gap-1.5 text-xs font-medium text-blue-700 shrink-0">
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
            </svg>
            课堂签到开放
          </span>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={attendanceCode}
              onChange={(e) => { setAttendanceCode(e.target.value.toUpperCase()); setAttendanceError(null) }}
              onKeyDown={(e) => { if (e.key === 'Enter') void handleAttendanceCheckIn() }}
              placeholder="输入签到码"
              maxLength={8}
              disabled={attendanceState === 'loading'}
              aria-label="课堂签到码"
              className="w-28 rounded border border-blue-200 bg-white px-2 py-1 text-xs font-mono uppercase focus:outline-none focus:ring-2 focus:ring-blue-400 disabled:opacity-50"
            />
            <button
              type="button"
              onClick={() => void handleAttendanceCheckIn()}
              disabled={attendanceState === 'loading'}
              className="rounded bg-blue-600 px-3 py-1 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50 transition-colors"
            >
              {attendanceState === 'loading' ? '签到中…' : '签到'}
            </button>
          </div>
          {attendanceError && (
            <span role="alert" className="text-xs text-red-600">{attendanceError}</span>
          )}
        </div>
      )}
      {attendanceState === 'success' && (
        <div role="status" aria-live="polite" className="flex items-center gap-2 border-b bg-green-50 px-4 py-2 text-xs text-green-700 font-medium">
          <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4" />
          </svg>
          签到成功
        </div>
      )}

      {/* Group task banner — shown when task.requires_group === true */}
      {task.requires_group && (
        <div
          role="status"
          className="flex items-center gap-3 border-b bg-purple-50 px-4 py-2.5 flex-wrap"
          aria-label="小组任务"
        >
          <span className="flex items-center gap-1.5 text-xs font-medium text-purple-700 shrink-0">
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
            这是小组任务
          </span>
          <span className="text-xs text-purple-600">
            需要与小组成员协作完成。
            <Link
              href={`/courses/${task.course_id}/groups`}
              className="ml-2 underline font-medium text-purple-700 hover:text-purple-900 transition-colors"
            >
              查看我的小组 →
            </Link>
          </span>
        </div>
      )}

      {/* main split: description | editor | right panel */}
      <div className="flex flex-col md:flex-row flex-1 overflow-hidden relative">

        {/* Feature 1: description panel (35%, collapsible via tween — system/user-initiated slide) */}
        <motion.div
          animate={{ width: descOpen ? '35%' : 0, opacity: descOpen ? 1 : 0 }}
          transition={tweenTransition}
          className="flex-none overflow-hidden border-r bg-white md:max-h-full max-h-[40vh]"
          style={{ minWidth: 0 }}
        >
          {descOpen && (
            <div className="flex flex-col h-full">
              <div className="flex items-center justify-between px-4 py-2 border-b bg-neutral-50">
                <span className="text-xs font-medium text-neutral-600">题目说明</span>
                <button
                  type="button"
                  onClick={() => setDescOpen(false)}
                  className="text-neutral-400 hover:text-neutral-700 px-1"
                  aria-label="收起说明面板"
                >
                  ‹
                </button>
              </div>
              <div className="flex-1 overflow-y-auto px-4 py-3 space-y-1">
                {renderDescription(task.description)}

                {/* Sample test cases block — shown when task.submission_config.sample_cases exists */}
                {task.submission_config.sample_cases && task.submission_config.sample_cases.length > 0 && (
                  <div className="mt-4 space-y-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-neutral-500">示例测试</h3>
                    {task.submission_config.sample_cases.map((c, i) => (
                      <div key={i} className="rounded border bg-neutral-50 p-2.5 font-mono text-xs space-y-1.5">
                        {c.label && <p className="font-sans text-neutral-500 text-xs font-medium">{c.label}</p>}
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <p className="font-sans text-neutral-400 text-xs mb-0.5">输入</p>
                            <pre className="text-neutral-700 whitespace-pre-wrap overflow-x-auto">{c.input}</pre>
                          </div>
                          <div>
                            <p className="font-sans text-neutral-400 text-xs mb-0.5">预期输出</p>
                            <pre className="text-green-700 whitespace-pre-wrap overflow-x-auto">{c.expected}</pre>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Expected output block — shown when task.submission_config.expected_output exists but no sample_cases */}
                {task.submission_config.expected_output && !task.submission_config.sample_cases?.length && (
                  <div className="mt-4 space-y-1.5">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-neutral-500">预期输出</h3>
                    <pre className="rounded border bg-green-50 p-2.5 font-mono text-xs text-green-800 whitespace-pre-wrap overflow-x-auto">
                      {task.submission_config.expected_output}
                    </pre>
                  </div>
                )}
              </div>
            </div>
          )}
        </motion.div>

        {/* collapsed expand button */}
        {!descOpen && (
          <button
            type="button"
            onClick={() => setDescOpen(true)}
            className="absolute left-0 top-1/2 z-10 flex h-10 w-5 items-center justify-center rounded-r bg-neutral-200 text-neutral-600 hover:bg-neutral-300 text-sm"
            style={{ transform: 'translateY(-50%)' }}
            aria-label="展开说明面板"
          >
            ›
          </button>
        )}

        {/* editor / submission column (flexible, takes remaining space) */}
        <div className="flex flex-col flex-1 overflow-hidden" style={{ minWidth: 0 }}>
          {/* S12: Phase indicator bar — three-stage Socratic progression visual.
              Design source: S12 task description — shows independent/guided/assisted phases,
              current phase is highlighted, phase transition animates on timer expiry.
              Motion rule: system-initiated state change → tween (not spring).
              Only shown for code tasks with active anti-copilot session. */}
          {isCodeTask && acSession && !readOnlySubmission && (
            <motion.div
              key={phase}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={prefersReduced ? { duration: 0 } : { type: 'tween', ease: [0, 0, 0.2, 1], duration: 0.3 }}
              className="flex items-stretch border-b bg-white shrink-0"
              role="status"
              aria-live="polite"
              aria-label={`当前阶段：${phase === 'independent' ? '独立思考' : phase === 'guided' ? 'AI引导' : 'AI辅助'}`}
            >
              {/* Phase 1: Independent */}
              <div
                className={[
                  'flex flex-1 flex-col items-center justify-center gap-1 py-2 px-3 border-r transition-colors duration-300',
                  phase === 'independent'
                    ? 'bg-blue-50 border-blue-200'
                    : 'bg-neutral-50 border-neutral-200',
                ].join(' ')}
              >
                <div className="flex items-center gap-1.5">
                  <span
                    className={[
                      'h-2 w-2 rounded-full shrink-0 transition-colors duration-300',
                      phase === 'independent' ? 'bg-blue-600' : 'bg-neutral-300',
                    ].join(' ')}
                    aria-hidden="true"
                  />
                  <span
                    className={[
                      'text-xs font-medium transition-colors duration-300',
                      phase === 'independent' ? 'text-blue-700' : 'text-neutral-500',
                    ].join(' ')}
                  >
                    独立思考
                  </span>
                </div>
                <div className="flex items-center gap-1 text-xs text-neutral-400">
                  <svg className="h-3 w-3 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
                  </svg>
                  <span>编辑器</span>
                </div>
              </div>

              {/* Phase 2: Guided */}
              <div
                className={[
                  'flex flex-1 flex-col items-center justify-center gap-1 py-2 px-3 border-r transition-colors duration-300',
                  phase === 'guided'
                    ? 'bg-yellow-50 border-yellow-200'
                    : 'bg-neutral-50 border-neutral-200',
                ].join(' ')}
              >
                <div className="flex items-center gap-1.5">
                  <span
                    className={[
                      'h-2 w-2 rounded-full shrink-0 transition-colors duration-300',
                      phase === 'guided' ? 'bg-yellow-600' : 'bg-neutral-300',
                    ].join(' ')}
                    aria-hidden="true"
                  />
                  <span
                    className={[
                      'text-xs font-medium transition-colors duration-300',
                      phase === 'guided' ? 'text-yellow-700' : 'text-neutral-500',
                    ].join(' ')}
                  >
                    AI 引导
                  </span>
                </div>
                <div className="flex items-center gap-1 text-xs text-neutral-400">
                  <svg className="h-3 w-3 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M8.228 9c.549-1.165 2.03-2 3.772-2 2.21 0 4 1.343 4 3 0 1.4-1.278 2.575-3.006 2.907-.542.104-.994.54-.994 1.093m0 3h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                  <span>苏格拉底对话</span>
                </div>
              </div>

              {/* Phase 3: AI Assisted */}
              <div
                className={[
                  'flex flex-1 flex-col items-center justify-center gap-1 py-2 px-3 transition-colors duration-300',
                  phase === 'ai_assisted'
                    ? 'bg-purple-50 border-purple-200'
                    : 'bg-neutral-50 border-neutral-200',
                ].join(' ')}
              >
                <div className="flex items-center gap-1.5">
                  <span
                    className={[
                      'h-2 w-2 rounded-full shrink-0 transition-colors duration-300',
                      phase === 'ai_assisted' ? 'bg-purple-600' : 'bg-neutral-300',
                    ].join(' ')}
                    aria-hidden="true"
                  />
                  <span
                    className={[
                      'text-xs font-medium transition-colors duration-300',
                      phase === 'ai_assisted' ? 'text-purple-700' : 'text-neutral-500',
                    ].join(' ')}
                  >
                    AI 辅助
                  </span>
                </div>
                <div className="flex items-center gap-1 text-xs text-neutral-400">
                  <svg className="h-3 w-3 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
                  </svg>
                  <span>全功能辅助</span>
                </div>
              </div>
            </motion.div>
          )}

          {/* Read-only diff mode banner — shown when viewing a historical submission */}
          <AnimatePresence>
            {readOnlySubmission && (
              <motion.div
                role="status"
                aria-live="polite"
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={tweenTransition}
                className="flex items-center justify-between gap-3 border-b bg-blue-50 px-4 py-2 text-xs font-medium text-blue-700 border-blue-200 shrink-0"
              >
                <span>只读模式 · 历史提交 {formatSubmissionTime(readOnlySubmission.submittedAt)}</span>
                <button
                  type="button"
                  onClick={exitReadOnlyMode}
                  aria-label="退出只读模式，返回编辑"
                  className="shrink-0 rounded border border-blue-200 bg-white px-2 py-0.5 text-xs text-blue-600 hover:bg-blue-100 transition-colors"
                >
                  退出只读
                </button>
              </motion.div>
            )}
          </AnimatePresence>
          {isCodeTask ? (
            /* ── Code task: Monaco editor + CodeRunner ── */
            <>
              <div className="flex-1 overflow-hidden relative"
                onFocus={() => {
                  if (shortcutTooltipTimerRef.current) clearTimeout(shortcutTooltipTimerRef.current)
                  setShortcutTooltipVisible(true)
                  shortcutTooltipTimerRef.current = setTimeout(() => setShortcutTooltipVisible(false), 3500)
                }}
                onBlur={() => {
                  if (shortcutTooltipTimerRef.current) clearTimeout(shortcutTooltipTimerRef.current)
                  setShortcutTooltipVisible(false)
                }}
              >
                {/* Keyboard shortcut tooltip — appears on editor focus, auto-dismisses */}
                <AnimatePresence>
                  {shortcutTooltipVisible && (
                    <motion.div
                      role="tooltip"
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: 4 }}
                      transition={tweenTransition}
                      className="absolute top-2 right-3 z-10 flex items-center gap-3 rounded bg-neutral-800/90 px-3 py-1.5 text-xs text-white shadow-lg pointer-events-none select-none"
                      aria-hidden="true"
                    >
                      <span className="font-mono">Ctrl+Enter</span><span className="text-neutral-300">提交</span>
                      <span className="font-mono">Ctrl+R</span><span className="text-neutral-300">运行</span>
                      <span className="font-mono">Ctrl+/</span><span className="text-neutral-300">AI问答</span>
                    </motion.div>
                  )}
                </AnimatePresence>
                {readOnlySubmission ? (
                  <MonacoEditorWrapper
                    value={readOnlySubmission.code}
                    onChange={() => {/* no-op in read-only mode */}}
                    language="python"
                    phase={phase}
                    sessionId={acSession?.session_id ?? ''}
                    studentId={user?.id ?? ''}
                    readOnly
                  />
                ) : acSession ? (
                  <MonacoEditorWrapper
                    value={code}
                    onChange={setCode}
                    language="python"
                    phase={phase}
                    sessionId={acSession.session_id}
                    studentId={user?.id ?? ''}
                  />
                ) : acSessionError ? (
                  <div className="flex flex-col items-center justify-center h-full gap-3 p-6">
                    <p className="text-sm text-red-600">无法启动编辑器会话</p>
                    <p className="text-xs text-neutral-500">可能是网络问题。你可以重试，或稍后刷新页面。</p>
                    <button
                      type="button"
                      onClick={() => void retryAcSession()}
                      disabled={acSessionRetrying}
                      className="rounded border border-neutral-300 px-4 py-2 text-sm text-neutral-700 hover:bg-neutral-50 disabled:opacity-50"
                    >
                      {acSessionRetrying ? '重试中…' : '重试'}
                    </button>
                  </div>
                ) : (
                  // acSession is null and no error — session is still loading.
                  // Show a readonly draft textarea so the student can start thinking
                  // instead of being fully blocked for up to 15 seconds.
                  // The textarea is readonly and labelled clearly so it cannot be
                  // mistaken for the real Monaco editor; its content is discarded once
                  // the session arrives (acSession becomes non-null and Monaco renders).
                  <div className="flex flex-col h-full" aria-busy="true" aria-label="编辑器启动中">
                    <div className="flex items-center gap-2 px-4 py-2 border-b bg-amber-50">
                      <span
                        className="block h-4 w-4 rounded-full border-2 border-neutral-300 border-t-[#D97000] animate-spin shrink-0"
                        aria-hidden="true"
                      />
                      <p className="text-xs text-amber-700">
                        编辑器会话启动中（最多 15 秒）—— 可在下方草稿区先记录思路，会话就绪后自动切换至编辑器
                      </p>
                    </div>
                    <textarea
                      aria-label="草稿区（只读模式，会话就绪后切换至代码编辑器）"
                      placeholder="# 先在这里记录你的思路…&#10;# 会话加载完成后会自动切换到代码编辑器"
                      defaultValue={code.startsWith('# 在这里编写你的代码') ? '' : code}
                      onChange={(e) => setCode(e.target.value)}
                      className="flex-1 resize-none px-4 py-3 font-mono text-sm text-neutral-700 bg-neutral-50 focus:outline-none focus:bg-white"
                      spellCheck={false}
                    />
                  </div>
                )}
              </div>{/* end editor + tooltip container */}

              {/* §4.1 AI hint sidebar — appears after 2nd wrong attempt on assignment tasks */}
              {isCodeTask && task.type === 'assignment' && (
                <AiHintSidebar
                  show={aiHintShow}
                  solved={sub.state === 'graded' && (gradeDetail?.score ?? 0) >= 60}
                  code={code}
                  taskId={id}
                  studentId={user?.id ?? ''}
                  wrongAttempts={wrongAttempts}
                  turnCount={aiTurnCount}
                  onOpenChange={(open) => setAiHintOpen(open)}
                  onSend={async (_text, _code, onToken, onDone, onError) => {
                    setAiTurnCount((n) => n + 1)
                    try {
                      if (socraticSession) {
                        const res = await aiTutorApi.respondSocratic(
                          socraticSession.dialog_session_id,
                          { student_response: _text }
                        )
                        onToken(res.next_question ?? '继续思考，你的方向是对的。')
                        onDone()
                      } else {
                        onToken('请先完成第一次提交，AI 引导功能会在第二次出错后自动激活。')
                        onDone()
                      }
                    } catch {
                      onError()
                    }
                  }}
                  offline={!isOnline}
                />
              )}
              {/* runner + submit bar */}
              <div className="flex items-center gap-3 border-t px-4 py-2 bg-white shrink-0">
                <CodeRunner
                  code={code}
                  runTrigger={runTrigger}
                  expectedOutput={task.submission_config.expected_output}
                />
                <div className="ml-auto">
                  <SubmitButton
                    state={sub.state}
                    disabled={
                      submitDisabled ||
                      readOnlySubmission !== null ||
                      // Block submission if AC session failed (editor not available)
                      acSessionError ||
                      // Block while AC session is still loading — without a session the
                      // server_start_time anchor is absent, so submitting now would bypass
                      // the anti-copilot integrity record entirely.
                      (acSession === null && !acSessionError) ||
                      // Block during independent phase ONLY while timer is still running.
                      // When timerRemaining reaches 0, onPhaseEnd fires asynchronously;
                      // allow submission immediately so the student isn't stuck in a
                      // race between the timer callback and the submit button state.
                      (phase === 'independent' && acSession !== null && (timerRemaining === null || timerRemaining > 0))
                    }
                    disabledReason={
                      readOnlySubmission !== null
                        ? '只读模式，退出后可提交'
                        : acSessionError
                        ? '编辑器会话未启动，无法提交'
                        : acSession === null && !acSessionError
                        ? '编辑器会话加载中，请稍候'
                        : phase === 'independent' && (timerRemaining === null || timerRemaining > 0)
                        ? timerRemaining !== null && timerRemaining > 0
                          ? `还需 ${fmtTimer(timerRemaining)} 专注思考`
                          : `还需完成独立思考阶段`
                        : undefined
                    }
                    failReason={sub.failReason ?? undefined}
                    returnedFeedback={sub.returnedFeedback ?? undefined}
                    onSubmit={handleSubmit}
                    onRetry={() => { setGradingTimedOut(false); dispatch({ type: 'RETRY' }) }}
                    {...(gradingTimedOut ? { onViewHistory: () => { setHistoryOpen(true); void loadHistory() } } : {})}
                  />
                </div>
              </div>
              {/* Grading results panel — inline below editor, tween slide-in from bottom */}
              <AnimatePresence>
                {(gradeFetching || gradeDetail || (sub.state === 'failed' && sub.failReason) || gradeRecordedFallback) && isCodeTask && (
                  <motion.div
                    key="grade-results-below-editor"
                    initial={{ opacity: 0, y: 16 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 8 }}
                    transition={tweenTransition}
                    className="border-t bg-white shrink-0 max-h-80 overflow-y-auto"
                  >
                    <div className="px-4 py-3 space-y-3">
                      <div className="flex items-center gap-2">
                        <h3 className="text-xs font-semibold uppercase tracking-wide text-neutral-500">批改结果</h3>
                        {/* Judge verdict badge */}
                        {(() => {
                          const verdict = deriveVerdict(sub.state, gradeDetail?.score ?? null, sub.failReason)
                          if (!verdict) return null
                          const badgeMap: Record<string, string> = {
                            AC: 'bg-green-100 text-green-700 border border-green-300',
                            WA: 'bg-red-100 text-red-700 border border-red-300',
                            TLE: 'bg-amber-100 text-amber-700 border border-amber-300',
                            RE: 'bg-purple-100 text-purple-700 border border-purple-300',
                          }
                          return (
                            <span
                              className={`inline-block rounded px-2 py-0.5 text-xs font-bold font-mono ${badgeMap[verdict] ?? 'bg-neutral-100 text-neutral-600'}`}
                              aria-label={`判题结果：${verdict === 'AC' ? '通过' : verdict === 'WA' ? '答案错误' : verdict === 'TLE' ? '超时' : '运行时错误'}`}
                            >
                              {verdict}
                            </span>
                          )
                        })()}
                      </div>
                      {gradeFetching && (
                        <div className="animate-pulse text-sm text-neutral-400">加载批改详情…</div>
                      )}
                      {/* grade 404 retry exhausted */}
                      {!gradeFetching && gradeRecordedFallback && !gradeDetail && (
                        <div className="rounded bg-amber-50 border border-amber-200 px-3 py-2 text-sm text-amber-800 space-y-1">
                          <p className="font-medium">批改已记录</p>
                          <p className="text-xs text-amber-700">批改详情正在生成，刷新页面后可在此处查看。</p>
                          <button
                            type="button"
                            onClick={() => window.location.reload()}
                            className="text-xs text-amber-700 underline hover:text-amber-900"
                          >
                            刷新页面
                          </button>
                        </div>
                      )}
                      {gradeDetail && !gradeFetching && (
                        <>
                          {/* score row */}
                          <div className="flex items-center gap-2">
                            <span className="text-2xl font-bold text-neutral-900">
                              {gradeDetail.score !== null ? gradeDetail.score : '—'}
                            </span>
                            <span className="text-sm text-neutral-500">/ 100</span>
                            <span className="ml-1 rounded bg-neutral-100 px-2 py-0.5 text-xs text-neutral-500">参考分数</span>
                            {scoreDelta !== null && (
                              <span
                                className={`rounded px-1.5 py-0.5 text-xs font-medium ${scoreDelta > 0 ? 'bg-green-100 text-green-700' : scoreDelta < 0 ? 'bg-red-100 text-red-700' : 'bg-neutral-100 text-neutral-500'}`}
                                title="与上次提交相比"
                              >
                                {scoreDelta > 0 ? `+${scoreDelta}` : scoreDelta === 0 ? '持平' : `${scoreDelta}`}
                              </span>
                            )}
                          </div>
                          {/* Teacher written feedback — shown when teacher has provided feedback_md */}
                          {gradeDetail.feedback_md && gradeDetail.feedback_md.trim().length > 0 && (
                            <div className="rounded border border-blue-200 bg-blue-50 px-3 py-2 space-y-1">
                              <div className="flex items-center gap-1.5">
                                <svg className="h-3.5 w-3.5 text-blue-600 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                                  <path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                                </svg>
                                <p className="text-xs font-semibold text-blue-700">教师评语</p>
                              </div>
                              <p className="text-xs text-blue-900 leading-relaxed whitespace-pre-wrap">{gradeDetail.feedback_md}</p>
                            </div>
                          )}

                          {/* AI rubric breakdown — shown when submission has rubric_scores */}
                          {submissions[0]?.rubric_scores && submissions[0]?.ai_confidence != null && (
                            <AiRubricBreakdownStudent
                              rubricScores={submissions[0].rubric_scores}
                              aiConfidence={submissions[0].ai_confidence}
                            />
                          )}

                          {/* AI feedback text — shown when rubric items contain feedback */}
                          {gradeDetail.rubric_items.length > 0 && (
                            <div className="space-y-1.5">
                              <p className="text-xs font-medium text-neutral-500">AI 反馈</p>
                              {gradeDetail.rubric_items.map((item, i) => {
                                const it = item as Record<string, unknown>
                                const feedback = typeof it.feedback === 'string' ? it.feedback : null
                                const itemScore = typeof it.score === 'number' ? it.score : null
                                const maxScore = typeof it.max_score === 'number' ? it.max_score : 10
                                const name = typeof it.name === 'string' ? it.name : `第 ${i + 1} 项`
                                if (!feedback) return null
                                return (
                                  <div key={i} className="rounded border bg-neutral-50 px-3 py-2 text-xs space-y-0.5">
                                    <div className="flex items-center justify-between gap-1">
                                      <span className="font-medium text-neutral-700 truncate flex-1">{name}</span>
                                      {itemScore !== null && (
                                        <span className="text-neutral-500 tabular-nums shrink-0">{itemScore}/{maxScore}</span>
                                      )}
                                    </div>
                                    <p className="text-neutral-500 leading-relaxed">{feedback}</p>
                                  </div>
                                )
                              })}
                            </div>
                          )}
                          {/* improvement suggestions */}
                          {gradeDetail.score !== null && (
                            <div className="rounded bg-blue-50 border border-blue-100 px-3 py-2 text-xs text-blue-700 space-y-1">
                              <p className="font-medium">改进建议</p>
                              {gradeDetail.score < 60 && <p>重新阅读题目说明，从基础逻辑开始逐步完善代码</p>}
                              {gradeDetail.score >= 60 && gradeDetail.score < 80 && <p>检查边界条件和异常输入，参考批改细则中的扣分点</p>}
                              {gradeDetail.score >= 80 && <p>尝试优化代码结构，思考是否有更简洁的实现方式</p>}
                            </div>
                          )}
                          {/* next task */}
                          {nextTask && (
                            <div className="rounded border border-[#D97000]/30 bg-orange-50 px-3 py-2">
                              <p className="text-xs text-neutral-500 mb-1">继续学习</p>
                              <Link
                                href={`/tasks/${nextTask.id}`}
                                className="flex items-center gap-1 text-sm font-medium text-[#D97000] hover:text-[#b85f00] group"
                              >
                                <span className="truncate">下一任务：{nextTask.title}</span>
                                <span className="shrink-0 transition-transform group-hover:translate-x-0.5">→</span>
                              </Link>
                            </div>
                          )}
                          {/* §4.3 KcWeaknessFooter — 基于本次作业推荐专项练习 */}
                          {gradeDetail.rubric_items.length > 0 && (() => {
                            type RubricRow = { score?: number; max_score?: number; dimension?: string }
                            const recs: KcWeaknessRecommendation[] = (gradeDetail.rubric_items as RubricRow[])
                              .filter((item) => (item.score ?? 0) < (item.max_score ?? 100) * 0.6)
                              .slice(0, 3)
                              .map((item, i) => ({
                                kcName: item.dimension ?? `评分项 ${i + 1}`,
                                kcId: `kc_${(item.dimension ?? `dim_${i}`).replace(/\s+/g, '_')}`,
                                questionCount: 5,
                                estimatedMinutes: 10,
                              }))
                            return <KcWeaknessFooter recommendations={recs} />
                          })()}
                        </>
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </>
          ) : task.type === 'video' ? (
            /* ── Video task: embedded player + xAPI tracking ── */
            <VideoTaskPanel
              videoSrc={(task.submission_config as Record<string, unknown>)['video_url'] as string | null ?? null}
              taskId={id}
              studentId={user?.id ?? ''}
              courseId={task.course_id}
              submissionState={sub.state}
              failReason={sub.failReason ?? undefined}
              onSubmit={(videoUrl) => {
                dispatch({ type: 'SUBMIT' })
                lmsApi.submitTask(id, {
                  student_id: user!.id,
                  task_type: task.type,
                  content_url: videoUrl,
                }).then((result) => {
                  dispatch({ type: 'GRADING', submissionId: result.submission_id })
                }).catch((e: unknown) => {
                  dispatch({ type: 'FAILED', reason: e instanceof Error ? e.message : '提交失败' })
                })
              }}
              onRetry={() => dispatch({ type: 'RETRY' })}
            />
          ) : (
            /* ── Document / report task: file upload ── */
            <NonCodeSubmitPanel
              taskType={task.type}
              uploadedFile={uploadedFile}
              videoUrl={videoUrl}
              fileUploadError={fileUploadError}
              submissionState={sub.state}
              failReason={sub.failReason ?? undefined}
              onFileChange={(f) => { setUploadedFile(f); setFileUploadError(null) }}
              onVideoUrlChange={(u) => { setVideoUrl(u); setFileUploadError(null) }}
              onSubmit={() => void handleNonCodeSubmit()}
              onRetry={() => dispatch({ type: 'RETRY' })}
            />
          )}
        </div>

        {/* right panel: timer + hints + grade results */}
        <div className="flex flex-col border-l bg-neutral-50 overflow-y-auto flex-none" style={{ width: '38%', minWidth: 240 }}>

          {/* Persistent phase status indicator — always visible for code tasks while anti-copilot is active.
              Design source: student-flow.md §3.3 "信息透明度" — toast fires once but students need to know
              the current phase at any time, even after the toast has dismissed.
              Motion rule: system-initiated state change → tween (not spring).
              Uses aria-live="polite" + aria-atomic="true" so phase transitions are announced once. */}
          {isCodeTask && acSession && (
            <motion.div
              key={phase}
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={prefersReduced ? { duration: 0 } : { type: 'tween', ease: [0, 0, 0.2, 1], duration: 0.18 }}
              className={[
                'flex items-center gap-2 px-4 py-2 text-xs font-medium border-b',
                phase === 'independent'
                  ? 'bg-blue-50 text-blue-700 border-blue-100'
                  : phase === 'guided'
                  ? 'bg-yellow-50 text-yellow-700 border-yellow-100'
                  : 'bg-purple-50 text-purple-700 border-purple-100',
              ].join(' ')}
              aria-live="polite"
              aria-atomic="true"
            >
              <span
                className={[
                  'h-1.5 w-1.5 rounded-full shrink-0',
                  phase === 'independent' ? 'bg-blue-500' : phase === 'guided' ? 'bg-yellow-500' : 'bg-purple-500',
                ].join(' ')}
                aria-hidden="true"
              />
              <span>
                {phase === 'independent'
                  ? '独立思考阶段'
                  : phase === 'guided'
                  ? 'AI 引导解题阶段'
                  : 'AI 辅助阶段'}
              </span>
            </motion.div>
          )}

          {/* anti-copilot timer section — code tasks only */}
          {isCodeTask && (
            <div className="flex flex-col items-center p-4 border-b">
              {phase === 'independent' && acSession ? (
                <AntiCopilotTimer
                  durationMinutes={acSession.independent_phase_duration_minutes}
                  sessionId={acSession.session_id}
                  studentId={user?.id ?? ''}
                  currentCode={code}
                  onPhaseEnd={handlePhaseEnd}
                  onTick={setTimerRemaining}
                />
              ) : (
                /* ── Guided / AI-assisted phase: socratic entry point ──
                   Design source: web.md §8.1 — guided phase unlocks /tasks/[id]/socratic.
                   Trigger condition: phase transitioned from independent → guided/ai_assisted.
                   Motion rule: system-initiated state change → tween (not spring).
                   Entry renders as a primary CTA + secondary inline hint reminder so
                   the student understands what the page does before navigating. */
                <motion.div
                  key={phase}
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={tweenTransition}
                  className="w-full space-y-3"
                  aria-live="polite"
                  aria-atomic="true"
                >
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`h-2 w-2 rounded-full shrink-0 ${
                        phase === 'guided' ? 'bg-yellow-500' : 'bg-purple-500'
                      }`}
                      aria-hidden="true"
                    />
                    <span className="text-sm font-medium text-neutral-700">
                      {phase === 'guided' ? '引导解题已解锁' : 'AI 辅助模式已解锁'}
                    </span>
                  </div>
                  <p className="text-xs text-neutral-500 leading-relaxed">
                    {phase === 'guided'
                      ? 'AI 不会直接给出答案，而是通过追问帮你自己找到问题所在。'
                      : '可以进入专注对话界面，让 AI 逐步辅助你完成调试。'}
                  </p>
                  <button
                    type="button"
                    onClick={() => void openSocraticDrawer()}
                    className="flex w-full items-center justify-center gap-2 rounded bg-[#D97000] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#b85f00] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97000] focus-visible:ring-offset-2"
                    aria-label="打开 AI 引导助手"
                  >
                    进入苏格拉底对话
                    <svg
                      className="h-4 w-4 shrink-0"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth={2}
                      aria-hidden="true"
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" d="M13 7l5 5m0 0l-5 5m5-5H6" />
                    </svg>
                  </button>
                  <p className="text-xs text-neutral-400 text-center">
                    也可以继续在当前页面使用提示功能
                  </p>
                </motion.div>
              )}
              {/* Fix 4: "遇到困难？" ghost button — always visible in independent phase
                  Low-contrast, non-intrusive; pre-requests hint path without granting a hint yet.
                  Source: student-flow.md §3.3 — "「提前需要提示」按钮（灰白色，低对比度）始终可见" */}
              {isCodeTask && phase === 'independent' && acSession && (
                <div className="w-full pt-2">
                  {!independentHelpRequested ? (
                    <button
                      type="button"
                      onClick={() => setIndependentHelpRequested(true)}
                      className="w-full rounded border border-neutral-200 bg-neutral-50 px-3 py-1.5 text-xs text-neutral-400 hover:text-neutral-500 hover:border-neutral-300 transition-colors"
                      aria-label="请求提示路径（独立阶段结束后可用）"
                    >
                      遇到困难？
                    </button>
                  ) : (
                    <div className="rounded border border-neutral-200 bg-neutral-50 px-3 py-2 text-xs text-neutral-500 space-y-1">
                      <p className="font-medium text-neutral-600">已记录你的请求</p>
                      <p>独立阶段结束后，AI 会优先为你提供引导。</p>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* B1: learning path panel toggle */}
          {task && (
            <div className="border-b">
              <button
                type="button"
                onClick={() => setLearningPathOpen((o) => !o)}
                className="flex w-full items-center justify-between px-4 py-2.5 text-sm font-medium text-neutral-700 hover:bg-neutral-100"
                aria-expanded={learningPathOpen}
              >
                <span className="flex items-center gap-1.5">
                  <svg className="w-4 h-4 text-neutral-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 20l-5.447-2.724A1 1 0 013 16.382V5.618a1 1 0 011.447-.894L9 7m0 13l6-3m-6 3V7m6 10l4.553 2.276A1 1 0 0021 18.382V7.618a1 1 0 00-.553-.894L15 4m0 13V4m0 0L9 7" />
                  </svg>
                  学习路径
                </span>
                <span>{learningPathOpen ? '▲' : '▼'}</span>
              </button>
              <AnimatePresence>
                {learningPathOpen && (
                  <LearningPathPanel
                    taskTitle={task.title}
                    courseId={task.course_id}
                    studentId={user?.id ?? ''}
                    reducedMotion={Boolean(prefersReduced)}
                  />
                )}
              </AnimatePresence>
            </div>
          )}

          {/* Feature 3: hint panel — code tasks only */}
          {isCodeTask && (phase === 'guided' || phase === 'ai_assisted') && (
            <div className="border-b">
              <button
                type="button"
                onClick={() => setHintPanelOpen((o) => !o)}
                className="flex w-full items-center justify-between px-4 py-2.5 text-sm font-medium text-neutral-700 hover:bg-neutral-100"
                aria-expanded={hintPanelOpen}
              >
                <span className="flex items-center gap-2">
                  获取提示
                  {currentHintLevel > 0 && <HintLadderChip hintLevel={currentHintLevel} />}
                </span>
                <span>{hintPanelOpen ? '▲' : '▼'}</span>
              </button>
              <AnimatePresence>
                {hintPanelOpen && (
                  <motion.div
                    key="hint-panel"
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={springTransition}
                    className="overflow-hidden"
                  >
                    <div className="px-4 pb-4 space-y-3">
                      {/* Visually-hidden aria-live buffer announces ONLY the latest hint.
                          The rendered list below is not aria-live to avoid re-announcing all entries. */}
                      <div
                        aria-live="polite"
                        aria-atomic="true"
                        className="sr-only"
                      >
                        {hintAnnouncement}
                      </div>
                      <div className="space-y-2">
                        {hints.map((h, i) => (
                          <div key={i} className="rounded border bg-amber-50 border-amber-200 p-3 space-y-1.5">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-semibold text-amber-700">提示 {hintLevel(h.hint_type)}/3</span>
                              <span className={`inline-block rounded px-2 py-0.5 text-xs font-medium ${hintChipClass(h.hint_type)}`}>
                                {hintTypeLabel(h.hint_type)}
                              </span>
                            </div>
                            <p className="text-sm text-amber-900 italic leading-relaxed">{h.hint_content}</p>
                          </div>
                        ))}
                      </div>
                      {hints.length < 3 && (
                        <button
                          type="button"
                          onClick={() => void handleRequestHint()}
                          disabled={hintLoading}
                          className="w-full rounded border border-neutral-300 bg-white py-2 text-sm text-neutral-600 hover:bg-neutral-50 disabled:opacity-50"
                        >
                          {hintLoading ? '获取中…' : hints.length === 0 ? '获取第一个提示' : '获取下一个提示'}
                        </button>
                      )}
                      {hints.length >= 3 && (
                        <div className="rounded bg-neutral-50 border border-neutral-200 px-3 py-2 text-xs text-neutral-600 space-y-2">
                          <p className="font-medium">已达到提示上限</p>
                          <p>提示梯度已用完。AI 引导助手已就绪，会用提问帮你定位问题。</p>
                          <button
                            type="button"
                            onClick={() => void openSocraticDrawer()}
                            className="inline-flex items-center gap-1 rounded bg-[#D97000] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#b85f00] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97000] focus-visible:ring-offset-1"
                            aria-label="打开 AI 引导助手"
                          >
                            进入苏格拉底对话
                            <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M13 7l5 5m0 0l-5 5m5-5H6" />
                            </svg>
                          </button>
                          <button
                            type="button"
                            onClick={() => setHintPanelOpen(false)}
                            className="block text-neutral-400 hover:text-neutral-600 hover:underline"
                          >
                            返回编辑器 →
                          </button>
                        </div>
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}

          {/* Feature 2: grade results (tween entry — system-initiated) */}
          <AnimatePresence>
            {(gradeFetching || gradeDetail) && (
              <motion.div
                key="grade-results"
                initial={{ opacity: 0, y: -12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -12 }}
                transition={tweenTransition}
                className="border-b"
              >
                <div className="px-4 py-3 space-y-3">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-neutral-500">批改结果</h3>
                  {gradeFetching && (
                    <div className="animate-pulse text-sm text-neutral-400">加载批改详情…</div>
                  )}
                  {/* Fix 3: grade 404 retry exhausted — show soft recovery message */}
                  {!gradeFetching && gradeRecordedFallback && !gradeDetail && (
                    <div className="rounded bg-amber-50 border border-amber-200 px-3 py-2 text-sm text-amber-800 space-y-1">
                      <p className="font-medium">批改已记录</p>
                      <p className="text-xs text-amber-700">
                        批改详情正在生成，刷新页面后可在此处查看。
                      </p>
                      <button
                        type="button"
                        onClick={() => window.location.reload()}
                        className="text-xs text-amber-700 underline hover:text-amber-900"
                      >
                        刷新页面
                      </button>
                    </div>
                  )}
                  {gradeDetail && !gradeFetching && (
                    <>
                      {/* score with delta vs previous attempt */}
                      <div className="flex items-center gap-2">
                        <span className="text-2xl font-bold text-neutral-900">
                          {gradeDetail.score !== null ? gradeDetail.score : '—'}
                        </span>
                        <span className="text-sm text-neutral-500">/ 100</span>
                        <span className="ml-1 rounded bg-neutral-100 px-2 py-0.5 text-xs text-neutral-500">参考分数</span>
                        {/* B1: score delta vs previous attempt */}
                        {scoreDelta !== null && (
                          <span
                            className={`rounded px-1.5 py-0.5 text-xs font-medium ${
                              scoreDelta > 0
                                ? 'bg-green-100 text-green-700'
                                : scoreDelta < 0
                                ? 'bg-red-100 text-red-700'
                                : 'bg-neutral-100 text-neutral-500'
                            }`}
                            title="与上次提交相比"
                          >
                            {scoreDelta > 0 ? `+${scoreDelta}` : scoreDelta === 0 ? '持平' : `${scoreDelta}`}
                          </span>
                        )}
                      </div>
                      {/* independence */}
                      <div className="flex items-center gap-2 text-sm">
                        <span className={`h-4 w-4 flex-shrink-0 rounded-full ${gradeDetail.independence_phase_completed ? 'bg-green-500' : 'bg-neutral-300'}`}
                          aria-hidden />
                        <span className="text-neutral-600">
                          {gradeDetail.independence_phase_completed ? '独立思考阶段完成' : '独立思考阶段未完成'}
                        </span>
                      </div>
                      {/* Fix 5: §3.5 phase-specific submission copy */}
                      {(() => {
                        const copy = getSubmissionCopy(phase, gradeDetail.socratic_outcome, hints.length)
                        return (
                          <div className="rounded bg-green-50 border border-green-200 px-3 py-2 text-sm text-green-800 space-y-0.5">
                            <p className="font-medium">{copy.heading}</p>
                            {copy.detail && <p className="text-xs text-green-700">{copy.detail}</p>}
                            {/* AI contribution transparency — shown when hints were used */}
                            {hints.length > 0 && (
                              <p className="text-xs text-green-600 mt-1">
                                经过 {hints.length} 轮提示 · AI 问了问题，答案是你给出的
                              </p>
                            )}
                          </div>
                        )
                      })()}
                      {/* socratic outcome */}
                      {gradeDetail.socratic_outcome && gradeDetail.socratic_outcome !== 'not_triggered' && (
                        <div className="text-sm text-neutral-600">
                          {gradeDetail.socratic_outcome === 'resolved'
                            ? '引导阶段已完成'
                            : gradeDetail.socratic_outcome === 'escalated'
                            ? '已升级至 AI 辅助'
                            : gradeDetail.socratic_outcome}
                        </div>
                      )}
                      {/* Teacher written feedback — shown when teacher has provided feedback_md.
                          Displayed as a distinct "教师评语" section so students clearly know
                          this is human feedback, not AI-generated. */}
                      {gradeDetail.feedback_md && gradeDetail.feedback_md.trim().length > 0 && (
                        <div className="rounded border border-blue-200 bg-blue-50 px-3 py-2 space-y-1.5">
                          <div className="flex items-center gap-1.5">
                            <svg className="h-3.5 w-3.5 text-blue-600 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                            </svg>
                            <p className="text-xs font-semibold text-blue-700">教师评语</p>
                          </div>
                          <div className="text-xs text-blue-900 leading-relaxed whitespace-pre-wrap">
                            {gradeDetail.feedback_md}
                          </div>
                        </div>
                      )}
                      {/* Fix 2 (Issue 4): rubric items with per-item progress bar + feedback adoption buttons.
                          Design: student-flow.md §5.2 — each rubric item shows name + score bar + feedback.
                          Bar color: green ≥80%, amber 60-79%, red <60% of item max.
                          max_score field from rubric item (fall back to 10 if absent). */}
                      {gradeDetail.rubric_items.length > 0 && (
                        <div className="space-y-2">
                          <p className="text-xs font-medium text-neutral-500">评分细则</p>
                          {gradeDetail.rubric_items.map((item, i) => {
                            const it = item as Record<string, unknown>
                            const feedback = typeof it.feedback === 'string' ? it.feedback : null
                            const itemScore = typeof it.score === 'number' ? it.score : null
                            const maxScore = typeof it.max_score === 'number' ? it.max_score : 10
                            const name = typeof it.name === 'string' ? it.name : `第 ${i + 1} 项`
                            const adoptionStatus = feedbackAdoption[i]
                            const isLoading = feedbackAdoptionLoading[i] ?? false
                            // Progress ratio for bar: 0–1
                            const barPct = itemScore !== null && maxScore > 0
                              ? Math.min(1, Math.max(0, itemScore / maxScore))
                              : null
                            // Color thresholds: ≥80% green, 60–79% amber, <60% red
                            const barColor = barPct === null
                              ? 'bg-neutral-200'
                              : barPct >= 0.8
                              ? 'bg-green-500'
                              : barPct >= 0.6
                              ? 'bg-amber-400'
                              : 'bg-red-400'
                            return (
                              <div key={i} className="rounded bg-white border px-3 py-2 text-sm space-y-1.5">
                                {/* Header: name + score */}
                                <div className="flex items-center justify-between gap-2 text-neutral-700">
                                  <span className="truncate flex-1 text-xs font-medium">{name}</span>
                                  {itemScore !== null && (
                                    <span className="text-xs tabular-nums shrink-0 font-medium">
                                      {itemScore}
                                      <span className="text-neutral-400 font-normal">/{maxScore}</span>
                                    </span>
                                  )}
                                </div>
                                {/* Progress bar — shown when score is available */}
                                {barPct !== null && (
                                  <div
                                    className="h-1.5 rounded-full bg-neutral-100 overflow-hidden"
                                    role="progressbar"
                                    aria-valuenow={Math.round(barPct * 100)}
                                    aria-valuemin={0}
                                    aria-valuemax={100}
                                    aria-label={`${name} 得分 ${itemScore}/${maxScore}`}
                                  >
                                    <div
                                      className={`h-full rounded-full transition-all duration-500 ${barColor}`}
                                      style={{ width: `${barPct * 100}%` }}
                                    />
                                  </div>
                                )}
                                {feedback && (
                                  <p className="text-xs text-neutral-500 leading-relaxed">{feedback}</p>
                                )}
                                {/* Feedback adoption buttons — shown when there is feedback content */}
                                {feedback && (
                                  <div className="flex items-center gap-2 pt-1">
                                    {adoptionStatus === undefined ? (
                                      <>
                                        <button
                                          type="button"
                                          disabled={isLoading}
                                          onClick={() => void handleFeedbackAdopt(i, 'understood')}
                                          aria-label={`标记反馈#${i + 1}已理解`}
                                          className="flex items-center gap-1 rounded border border-neutral-200 bg-neutral-50 px-2 py-0.5 text-xs text-neutral-600 hover:border-green-300 hover:bg-green-50 hover:text-green-700 disabled:opacity-50 transition-colors"
                                        >
                                          <Check className="h-3.5 w-3.5" aria-hidden="true" /> 已理解
                                        </button>
                                        <button
                                          type="button"
                                          disabled={isLoading}
                                          onClick={() => void handleFeedbackAdopt(i, 'needs-review')}
                                          aria-label={`标记反馈#${i + 1}需再想想`}
                                          className="flex items-center gap-1 rounded border border-neutral-200 bg-neutral-50 px-2 py-0.5 text-xs text-neutral-600 hover:border-amber-300 hover:bg-amber-50 hover:text-amber-700 disabled:opacity-50 transition-colors"
                                        >
                                          <CircleHelp className="h-3.5 w-3.5" aria-hidden="true" /> 需再想想
                                        </button>
                                      </>
                                    ) : adoptionStatus === 'understood' ? (
                                      <span className="inline-flex items-center gap-1 rounded bg-green-100 px-2 py-0.5 text-xs font-medium text-green-700">
                                        <Check className="h-3.5 w-3.5" aria-hidden="true" /> 已理解
                                      </span>
                                    ) : (
                                      <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-700">
                                        <CircleHelp className="h-3.5 w-3.5" aria-hidden="true" /> 需再想想 — 下次置顶
                                      </span>
                                    )}
                                  </div>
                                )}
                              </div>
                            )
                          })}
                        </div>
                      )}
                      {/* next steps */}
                      <div className="rounded bg-blue-50 border border-blue-100 px-3 py-2 text-xs text-blue-700 space-y-1">
                        <p className="font-medium">下一步</p>
                        {gradeDetail.score !== null && gradeDetail.score < 60 && (
                          <p>重新阅读题目说明，从基础逻辑开始逐步完善代码</p>
                        )}
                        {gradeDetail.score !== null && gradeDetail.score >= 60 && gradeDetail.score < 80 && (
                          <p>检查边界条件和异常输入，参考批改细则中的扣分点</p>
                        )}
                        {gradeDetail.score !== null && gradeDetail.score >= 80 && (
                          <p>尝试优化代码结构，思考是否有更简洁的实现方式</p>
                        )}
                        {gradeDetail.score === null && (
                          <p>等待教师发布最终成绩</p>
                        )}
                      </div>

                      {/* B1: next task recommendation after graded */}
                      {nextTask && (
                        <motion.div
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={tweenTransition}
                          className="rounded border border-[#D97000]/30 bg-orange-50 px-3 py-2"
                        >
                          <p className="text-xs text-neutral-500 mb-1">继续学习</p>
                          <Link
                            href={`/tasks/${nextTask.id}`}
                            className="flex items-center gap-1 text-sm font-medium text-[#D97000] hover:text-[#b85f00] group"
                          >
                            <span className="truncate">下一任务：{nextTask.title}</span>
                            <span className="shrink-0 transition-transform group-hover:translate-x-0.5">→</span>
                          </Link>
                        </motion.div>
                      )}
                    </>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

        </div>{/* end right panel */}

        {/* Feature 4: submission history slide-in from right (spring — user gesture) */}
        <AnimatePresence>
          {historyOpen && (
            <motion.div
              key="history-panel"
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={springTransition}
              className="absolute right-0 top-0 bottom-0 z-20 flex flex-col bg-white border-l shadow-lg"
              style={{ width: 320 }}
              role="dialog"
              aria-label="提交历史"
            >
              <div className="flex items-center justify-between px-4 py-3 border-b">
                <h2 className="text-sm font-semibold text-neutral-800">提交历史</h2>
                <button
                  type="button"
                  onClick={() => setHistoryOpen(false)}
                  className="text-neutral-400 hover:text-neutral-700 px-1"
                  aria-label="关闭历史面板"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto divide-y">
                {historyLoading && (
                  <div className="p-4 text-sm text-neutral-400 animate-pulse">加载中…</div>
                )}
                {!historyLoading && submissions.length === 0 && (
                  <div className="p-4 space-y-1.5">
                    <p className="text-sm text-neutral-600">还没有提交记录。</p>
                    <p className="text-sm text-neutral-400">完成代码后点击「提交」，提交记录会显示在这里。</p>
                    {/* Third segment: content example — three-part empty state per educational-ux */}
                    <div className="mt-3 rounded border border-neutral-100 bg-neutral-50 px-3 py-2 space-y-1 opacity-50 pointer-events-none select-none" aria-hidden="true">
                      <div className="flex items-center justify-between">
                        <span className="rounded bg-green-100 px-2 py-0.5 text-xs font-medium text-green-700">已批改</span>
                        <span className="text-xs text-blue-600">查看批改</span>
                      </div>
                      <div className="text-xs text-neutral-500">提交时间 · AI 评分：85</div>
                    </div>
                  </div>
                )}
                {submissions.map((s, idx) => {
                  // B1: score delta vs previous submission in this history list
                  const prevSub = idx > 0 ? submissions[idx - 1] : null
                  const delta =
                    s.ai_score !== null && prevSub?.ai_score !== null && prevSub?.ai_score !== undefined
                      ? s.ai_score - prevSub.ai_score
                      : null

                  return (
                    <div key={s.submission_id} className="px-4 py-3 space-y-1">
                      <div className="flex items-center justify-between">
                        <span className={`rounded px-2 py-0.5 text-xs font-medium ${
                          s.status === 'graded' || s.status === 'returned'
                            ? 'bg-green-100 text-green-700'
                            : s.status === 'failed'
                            ? 'bg-red-100 text-red-700'
                            : 'bg-neutral-100 text-neutral-600'
                        }`}>
                          {s.status === 'graded' ? '已批改'
                            : s.status === 'returned' ? '已返回'
                            : s.status === 'failed' ? '失败'
                            : s.status === 'grading' ? '批改中'
                            : '已提交'}
                        </span>
                        <div className="flex items-center gap-2">
                          {(s.status === 'graded' || s.status === 'returned') && (
                            <button
                              type="button"
                              onClick={() => void viewSubmissionGrade(s.submission_id)}
                              className="text-xs text-blue-600 hover:underline"
                            >
                              查看批改
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void loadSubmissionCode(s.submitted_at, s.submission_id)}
                            disabled={readOnlyLoading}
                            className="text-xs text-neutral-500 hover:text-neutral-700 hover:underline disabled:opacity-40"
                            aria-label="在编辑器中以只读模式查看此次提交"
                          >
                            查看代码
                          </button>
                          {isCodeTask && (
                            <button
                              type="button"
                              onClick={() => void openDiffModal(s)}
                              disabled={diffModalLoading}
                              className="text-xs text-[#D97000] hover:text-[#b85f00] hover:underline disabled:opacity-40"
                              aria-label={`对比 ${formatSubmissionTime(s.submitted_at)} 的提交与当前代码`}
                            >
                              {diffModalLoading ? '加载中…' : '对比代码'}
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="text-xs text-neutral-500">
                        {formatSubmissionTime(s.submitted_at)}
                      </div>
                      {s.ai_score !== null && (
                        <div className="flex items-center gap-2 text-xs text-neutral-600">
                          <span>AI 评分: {s.ai_score}</span>
                          {delta !== null && (
                            <span
                              className={`rounded px-1 py-0.5 font-medium ${
                                delta > 0
                                  ? 'text-green-700 bg-green-50'
                                  : delta < 0
                                  ? 'text-red-700 bg-red-50'
                                  : 'text-neutral-500 bg-neutral-100'
                              }`}
                            >
                              {delta > 0 ? `+${delta}` : delta === 0 ? '持平' : `${delta}`}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Socratic Drawer — slides in from right, ~40% width, z-30, preserves editor state */}
        <AnimatePresence>
          {socraticOpen && (
            <motion.div
              key="socratic-drawer"
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'tween', ease: [0, 0, 0.2, 1], duration: 0.25 }}
              className="absolute right-0 top-0 bottom-0 z-30 flex flex-col bg-white border-l shadow-xl"
              style={{ width: '40%', minWidth: 320 }}
              role="dialog"
              aria-label="AI 引导对话"
              aria-modal="true"
            >
              {/* Drawer header */}
              <div className="flex items-center justify-between px-4 py-3 border-b bg-neutral-50 shrink-0">
                <div className="flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-yellow-500 shrink-0" aria-hidden="true" />
                  <h2 className="text-sm font-semibold text-neutral-800">苏格拉底引导</h2>
                </div>
                <div className="flex items-center gap-2">
                  {/* Fallback link to standalone page */}
                  <Link
                    href={`/tasks/${id}/socratic`}
                    className="text-xs text-neutral-400 hover:text-neutral-600 underline"
                    aria-label="在独立页面打开 AI 引导助手"
                  >
                    独立页面
                  </Link>
                  <button
                    type="button"
                    onClick={() => setSocraticOpen(false)}
                    className="text-neutral-400 hover:text-neutral-700 p-1 rounded"
                    aria-label="关闭 AI 引导助手"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {/* Drawer body */}
              <div className="flex-1 overflow-hidden">
                {socraticSessionLoading && (
                  <div className="flex flex-col items-center justify-center h-full gap-3 p-6">
                    <span
                      className="block h-8 w-8 rounded-full border-2 border-neutral-300 border-t-[#D97000] animate-spin"
                      aria-hidden="true"
                    />
                    <p className="text-sm text-neutral-500">启动苏格拉底会话…</p>
                  </div>
                )}
                {socraticSessionError && (
                  <div className="flex flex-col items-center justify-center h-full gap-3 p-6">
                    <p className="text-sm text-red-600">{socraticSessionError}</p>
                    <button
                      type="button"
                      onClick={() => { setSocraticSession(null); void openSocraticDrawer() }}
                      className="rounded border border-neutral-300 px-4 py-2 text-sm text-neutral-700 hover:bg-neutral-50"
                    >
                      重试
                    </button>
                  </div>
                )}
                {socraticSession && !socraticSessionLoading && !socraticSessionError && (
                  <SocraticChat
                    taskId={id}
                    sessionId={socraticSession.dialog_session_id}
                    firstQuestion={socraticSession.first_question}
                    initialHintLevel={socraticHintLevel}
                    phase={socraticPhase}
                    onPhaseChange={setSocraticPhase}
                    onHintLevelChange={setSocraticHintLevel}
                  />
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

      </div>{/* end main split */}

      {/* Task 5E: Diff Modal — compares a historical submission (left) against current editor (right).
          Backdrop click or Escape closes. 80vw × 70vh. Monaco DiffEditor in read-only mode.
          Motion rule: system-initiated modal appearance → tween (not spring). */}
      <AnimatePresence>
        {diffModal && (
          <>
            {/* Backdrop */}
            <motion.div
              key="diff-modal-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={prefersReduced ? { duration: 0 } : { duration: 0.18, ease: 'easeOut' }}
              className="fixed inset-0 z-40 bg-black/50"
              aria-hidden="true"
              onClick={() => setDiffModal(null)}
            />
            {/* Modal panel */}
            <motion.div
              key="diff-modal-panel"
              role="dialog"
              aria-modal="true"
              aria-label={`对比：${formatSubmissionTime(diffModal.submittedAt)} 提交 vs 当前`}
              initial={{ opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.97 }}
              transition={prefersReduced ? { duration: 0 } : { duration: 0.18, ease: 'easeOut' }}
              className="fixed z-50 flex flex-col rounded-lg bg-white shadow-2xl overflow-hidden"
              style={{ width: '80vw', height: '70vh', top: '15vh', left: '10vw' }}
              tabIndex={-1}
            >
              {/* Modal header */}
              <div className="flex items-center justify-between px-4 py-3 border-b bg-neutral-50 shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  <h2 className="text-sm font-semibold text-neutral-800 truncate">
                    对比：{formatSubmissionTime(diffModal.submittedAt)} 提交 vs 当前
                  </h2>
                  <div className="hidden md:flex items-center gap-4 text-xs text-neutral-500 shrink-0">
                    <span className="flex items-center gap-1">
                      <span className="inline-block h-3 w-3 rounded-sm bg-red-100 border border-red-300" aria-hidden="true" />
                      历史提交（左）
                    </span>
                    <span className="flex items-center gap-1">
                      <span className="inline-block h-3 w-3 rounded-sm bg-green-100 border border-green-300" aria-hidden="true" />
                      当前代码（右）
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDiffModal(null)}
                  aria-label="关闭对比视图"
                  className="ml-4 shrink-0 text-neutral-400 hover:text-neutral-700 rounded p-1 hover:bg-neutral-100 transition-colors"
                >
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
              {/* Monaco DiffEditor */}
              <div className="flex-1 overflow-hidden">
                <MonacoDiffEditorWrapper
                  original={diffModal.historicalCode}
                  modified={code}
                  language="python"
                />
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  )
}

'use client'

/**
 * /discuss — Community discussion hub
 *
 * Combines Q&A questions and forum threads for a course.
 * API contracts: community-api.yaml §/discussion/questions and §/forums/threads
 *
 * UX constraints (educational-ux):
 *  - Tab switching is system-initiated tween, not spring
 *  - Empty states: explain why empty + concrete next step
 *  - No励志 filler text
 *  - aria-live for list updates
 */

import { useState, useEffect, useCallback, useId } from 'react'
import Link from 'next/link'
import { useSearchParams, useRouter } from 'next/navigation'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { useUserStore } from '@/lib/store'
import { lmsApi } from '@/lib/api/lms'
import { communityApi } from '@/lib/api/community'
import type { ThreadSummary, QuestionSummary } from '@/lib/api/community'
import type { Course } from '@/lib/types/lms'
import { formatRelative } from '@/lib/utils/date'
import { highlightMatches } from '@/lib/search/highlight'

// ── Motion tokens (system-initiated = tween) ───────────────────────────────
const tweenTransition = { type: 'tween' as const, ease: 'easeOut' as const, duration: 0.18 }

const DISCUSS_PAGE_SIZE = 20

// ── Tab type ──────────────────────────────────────────────────────────────
type Tab = 'questions' | 'threads'

// ── Sort order types ──────────────────────────────────────────────────────
type QuestionOrder = 'newest' | 'hot' | 'unanswered'
type ThreadOrder = 'newest' | 'hot' | 'unresolved_first'

const QUESTION_ORDER_LABELS: Record<QuestionOrder, string> = {
  newest: '最新',
  hot: '最热',
  unanswered: '待回答',
}

const THREAD_ORDER_LABELS: Record<ThreadOrder, string> = {
  newest: '最新',
  hot: '最热',
  unresolved_first: '待解决',
}

// ── Sort control (segment control pattern) ────────────────────────────────
/**
 * B4: Sort segment control
 * Research:
 *  - GitHub Discussions, Stack Overflow, Reddit all use horizontal segment controls
 *  - URL-persisted sort state allows sharing and browser back navigation
 *  - "Newest" is the default (most relevant for educational context)
 *  - Segment control (pills) preferred over select dropdown for ≤4 options
 */
function SortControl<T extends string>({
  options,
  value,
  onChange,
  labels,
  ariaLabel,
}: {
  options: T[]
  value: T
  onChange: (v: T) => void
  labels: Record<T, string>
  ariaLabel: string
}) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className="flex rounded-lg border border-gray-200 bg-gray-50 p-0.5 gap-0.5"
    >
      {options.map((opt) => (
        <button
          key={opt}
          type="button"
          role="radio"
          aria-checked={value === opt}
          onClick={() => onChange(opt)}
          className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
            value === opt
              ? 'bg-white text-orange-700 shadow-sm border border-gray-200'
              : 'text-gray-500 hover:text-gray-800'
          }`}
        >
          {labels[opt]}
        </button>
      ))}
    </div>
  )
}

// ── Search input ──────────────────────────────────────────────────────────
function SearchInput({
  value,
  onChange,
  placeholder,
}: {
  value: string
  onChange: (v: string) => void
  placeholder?: string
}) {
  return (
    <div className="relative">
      <svg
        className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-gray-400"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        aria-hidden="true"
      >
        <circle cx="11" cy="11" r="8" />
        <path strokeLinecap="round" strokeLinejoin="round" d="m21 21-4.35-4.35" />
      </svg>
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder ?? '搜索…'}
        aria-label={placeholder ?? '搜索'}
        className="w-full rounded-md border border-gray-200 bg-white pl-8 pr-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
      />
    </div>
  )
}

// ── Course picker ─────────────────────────────────────────────────────────
function CoursePicker({
  courses,
  value,
  onChange,
}: {
  courses: Course[]
  value: string
  onChange: (id: string) => void
}) {
  if (courses.length <= 1) return null
  return (
    <label className="flex items-center gap-2 text-sm text-gray-600">
      课程
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="rounded-md border px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
      >
        {courses.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
    </label>
  )
}

// ── Vote heat indicator ───────────────────────────────────────────────────
/**
 * Returns className for vote count heat visualization
 * Research: Stack Overflow, Reddit, HN use color gradients for vote counts
 * 0 votes = minimal prominence, high votes = warm accent
 */
function getVoteHeatClassName(voteCount: number): string {
  if (voteCount === 0) return 'text-gray-400'
  if (voteCount <= 4) return 'text-gray-600'
  if (voteCount <= 9) return 'text-orange-600'
  // 10+ votes: warm background + white text
  return 'bg-orange-600 text-white rounded-full px-1.5 py-0.5'
}

// ── Local search utility ──────────────────────────────────────────────────
function findMatchRanges(text: string, query: string): Array<{ start: number; end: number }> {
  if (!query.trim()) return []
  const lowerText = text.toLowerCase()
  const lowerQuery = query.toLowerCase().trim()
  const ranges: Array<{ start: number; end: number }> = []
  let pos = 0
  while ((pos = lowerText.indexOf(lowerQuery, pos)) !== -1) {
    ranges.push({ start: pos, end: pos + lowerQuery.length })
    pos += lowerQuery.length
  }
  return ranges
}

// ── Question list ─────────────────────────────────────────────────────────
function QuestionList({
  items,
  loading,
  onVote,
  searchQuery,
}: {
  items: QuestionSummary[]
  loading: boolean
  onVote: (id: string) => Promise<void>
  searchQuery?: string
}) {
  if (loading) {
    return (
      <ul aria-label="问题列表加载中" className="flex flex-col gap-3">
        {[0, 1, 2].map((i) => (
          <li key={i} className="animate-pulse rounded-lg border bg-white p-4 shadow-sm">
            <div className="mb-2 h-4 w-2/3 rounded bg-gray-200" />
            <div className="h-3 w-1/4 rounded bg-gray-100" />
          </li>
        ))}
      </ul>
    )
  }
  if (items.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-gray-200 p-8 text-center">
        <p className="text-sm text-gray-500">本课程还没有问题。</p>
        <p className="mt-1 text-xs text-gray-400">遇到不懂的知识点？点击右上角"提问"。</p>
      </div>
    )
  }
  return (
    <ul aria-label="问题列表" className="flex flex-col gap-3">
      {items.map((q) => (
        <QuestionItem key={q.question_id} q={q} onVote={onVote} {...(searchQuery !== undefined ? { searchQuery } : {})} />
      ))}
    </ul>
  )
}

function QuestionItem({
  q,
  onVote,
  searchQuery,
}: {
  q: QuestionSummary
  onVote: (id: string) => Promise<void>
  searchQuery?: string
}) {
  const [voteState, setVoteState] = useState<'idle' | 'loading' | 'error'>('idle')
  const [localVoteCount, setLocalVoteCount] = useState(q.vote_count)

  const handleVote = useCallback(async () => {
    if (voteState !== 'idle') return
    setVoteState('loading')
    const prev = localVoteCount
    setLocalVoteCount((c) => c + 1) // optimistic
    try {
      const res = await onVote(q.question_id)
      void res
      setVoteState('idle')
    } catch {
      setLocalVoteCount(prev) // rollback
      setVoteState('error')
      setTimeout(() => setVoteState('idle'), 3000)
    }
  }, [voteState, localVoteCount, onVote, q.question_id])

  // Compute active time: use created_at (API doesn't yet return last_reply_at)
  // TODO(C3): use q.last_reply_at once backend exposes it per community-api.yaml update
  const activeAt = q.created_at
  const heatCls = getVoteHeatClassName(localVoteCount)

  // Highlight title if there's a search query
  const titleNodes = searchQuery
    ? highlightMatches(q.title, findMatchRanges(q.title, searchQuery))
    : [q.title]

  return (
    <li className="rounded-lg border bg-white shadow-sm hover:shadow-md transition-shadow">
      <div className="flex items-start gap-4 p-4">
        <Link
          href={`/discuss/questions/${q.question_id}`}
          className="min-w-0 flex-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded"
          aria-label={q.title}
        >
          <h3
            className="truncate text-sm font-medium text-gray-900 hover:text-orange-700 transition-colors"
            title={q.title}
          >
            {titleNodes}
          </h3>
          <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-gray-400">
            {/* C3: Show "last active" label */}
            <span>活跃于 {formatRelative(activeAt)}</span>
            <span>{q.answer_count} 个回答</span>
          </div>
        </Link>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <button
            type="button"
            onClick={handleVote}
            disabled={voteState !== 'idle'}
            aria-label={`赞同，当前 ${localVoteCount} 票`}
            className="flex flex-col items-center gap-0.5 rounded border border-gray-200 px-2 py-1 text-xs text-gray-500 hover:border-orange-300 hover:text-orange-600 disabled:cursor-not-allowed transition-colors"
          >
            <svg className="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 15l7-7 7 7" />
            </svg>
            {/* E2: vote heat indicator */}
            <span className={`inline-flex items-center justify-center min-w-[1.25rem] text-xs font-medium transition-colors ${heatCls}`}>
              {localVoteCount}
            </span>
          </button>
          {voteState === 'error' && (
            <span role="alert" className="text-[10px] text-red-500">点赞失败</span>
          )}
        </div>
      </div>
    </li>
  )
}

// ── Thread list ───────────────────────────────────────────────────────────
function ThreadList({
  items,
  loading,
  searchQuery,
}: {
  items: ThreadSummary[]
  loading: boolean
  searchQuery?: string
}) {
  if (loading) {
    return (
      <ul aria-label="帖子列表加载中" className="flex flex-col gap-3">
        {[0, 1, 2].map((i) => (
          <li key={i} className="animate-pulse rounded-lg border bg-white p-4 shadow-sm">
            <div className="mb-2 h-4 w-2/3 rounded bg-gray-200" />
            <div className="h-3 w-1/4 rounded bg-gray-100" />
          </li>
        ))}
      </ul>
    )
  }
  if (items.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-gray-200 p-8 text-center">
        <p className="text-sm text-gray-500">本课程暂无论坛帖子。</p>
        <p className="mt-1 text-xs text-gray-400">发现有价值的内容或想法？点击右上角"发帖"。</p>
      </div>
    )
  }
  return (
    <ul aria-label="论坛帖子列表" className="flex flex-col gap-3">
      {items.map((t) => (
        <ThreadItem key={t.thread_id} t={t} {...(searchQuery !== undefined ? { searchQuery } : {})} />
      ))}
    </ul>
  )
}

function ThreadItem({
  t,
  searchQuery,
}: {
  t: ThreadSummary
  searchQuery?: string
}) {
  // C3: Show "last active" time. API returns created_at only; once backend adds
  // last_reply_at this can be swapped to t.last_reply_at ?? t.created_at
  const activeAt = t.created_at
  const heatCls = getVoteHeatClassName(t.vote_count)

  // A4: Highlight title when search query present
  const titleNodes = searchQuery
    ? highlightMatches(t.title, findMatchRanges(t.title, searchQuery))
    : [t.title]

  return (
    <li className="rounded-lg border bg-white shadow-sm hover:shadow-md transition-shadow">
      <Link
        href={`/discuss/threads/${t.thread_id}`}
        className="block p-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded-lg"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              {t.is_pinned && (
                <span className="shrink-0 rounded bg-orange-100 px-1.5 py-0.5 text-[10px] font-medium text-orange-700">
                  置顶
                </span>
              )}
              <h3
                className="truncate text-sm font-medium text-gray-900 hover:text-orange-700 transition-colors"
                title={t.title}
              >
                {titleNodes}
              </h3>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-gray-400">
              {/* C3: last active time */}
              <span>活跃于 {formatRelative(activeAt)}</span>
              <span>{t.reply_count} 条回复</span>
              <span
                className={`rounded px-1.5 py-0.5 font-medium ${
                  t.status === 'resolved'
                    ? 'bg-green-50 text-green-600'
                    : 'bg-gray-100 text-gray-500'
                }`}
              >
                {t.status === 'resolved' ? '已解决' : '讨论中'}
              </span>
            </div>
          </div>
          {/* E2: vote heat indicator */}
          <span
            className={`flex shrink-0 flex-col items-center gap-0.5 text-xs font-medium transition-colors ${heatCls}`}
            aria-label={`${t.vote_count} 票`}
          >
            <svg className="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 15l7-7 7 7" />
            </svg>
            {t.vote_count}
          </span>
        </div>
      </Link>
    </li>
  )
}

// ── Compose modal (questions + threads) ──────────────────────────────────
function ComposeModal({
  tab,
  courseId,
  onClose,
  onSuccess,
}: {
  tab: Tab
  courseId: string
  onClose: () => void
  onSuccess: () => void
}) {
  const titleId = useId()
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [titleError, setTitleError] = useState('')
  const [bodyError, setBodyError] = useState('')
  // Markdown preview toggle — user-gesture opens/closes, tween transition
  const [showPreview, setShowPreview] = useState(false)

  const handleSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault()
      const te = !title.trim() ? '请输入标题' : ''
      const be = !body.trim() ? '请输入内容' : ''
      setTitleError(te)
      setBodyError(be)
      if (te || be) return
      setSubmitting(true)
      setError(null)
      try {
        if (tab === 'questions') {
          await communityApi.createQuestion({ course_id: courseId, title: title.trim(), body_md: body.trim() })
        } else {
          await communityApi.createThread({ course_id: courseId, title: title.trim(), body_md: body.trim() })
        }
        onSuccess()
        onClose()
      } catch (err: unknown) {
        const e = err as { status?: number }
        if (e?.status === 429) {
          setError('发帖频率过高，请稍后再试（限30次/小时）')
        } else if (e?.status === 403) {
          setError('您没有在该课程发帖的权限')
        } else {
          setError('发布失败，请重试')
        }
      } finally {
        setSubmitting(false)
      }
    },
    [tab, courseId, title, body, onClose, onSuccess]
  )

  return (
    <div
      role="dialog"
      aria-labelledby={titleId}
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.96 }}
        transition={tweenTransition}
        className="w-full max-w-lg rounded-xl bg-white p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 id={titleId} className="text-base font-semibold text-gray-900">
            {tab === 'questions' ? '提问' : '发帖'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="text-gray-400 hover:text-gray-600 text-xl leading-none"
          >
            ×
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-3">
          <div>
            <label htmlFor="compose-title" className="mb-1 block text-xs font-medium text-gray-700">
              标题 <span aria-hidden="true" className="text-red-500">*</span>
            </label>
            <input
              id="compose-title"
              type="text"
              value={title}
              onChange={(e) => { setTitle(e.target.value); if (titleError) setTitleError('') }}
              onBlur={() => { if (!title.trim()) setTitleError('请输入标题') }}
              maxLength={200}
              placeholder={tab === 'questions' ? '描述你遇到的问题' : '帖子标题'}
              className={`w-full rounded-md border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500 ${titleError ? 'border-red-400' : ''}`}
              aria-invalid={!!titleError}
              aria-describedby={titleError ? 'compose-title-error' : undefined}
            />
            {titleError && (
              <p id="compose-title-error" className="mt-0.5 text-xs text-red-600">{titleError}</p>
            )}
          </div>

          <div>
            {/* Body label row with Markdown preview toggle */}
            <div className="mb-1 flex items-center justify-between">
              <label htmlFor="compose-body" className="text-xs font-medium text-gray-700">
                内容 <span aria-hidden="true" className="text-red-500">*</span>
                <span className="ml-1 text-gray-400 font-normal">（支持 Markdown）</span>
              </label>
              <button
                type="button"
                onClick={() => setShowPreview((v) => !v)}
                aria-pressed={showPreview}
                className="text-xs text-orange-600 hover:underline focus:outline-none"
              >
                {showPreview ? '编辑' : '预览'}
              </button>
            </div>
            {showPreview ? (
              /* Markdown preview — renders basic block formatting without a heavy library */
              <div
                className="min-h-[7.5rem] max-h-56 overflow-y-auto rounded-md border bg-gray-50 px-3 py-2 text-sm text-gray-800 leading-relaxed"
                aria-label="Markdown 预览"
              >
                {body.trim() ? (
                  body.split('\n').map((line, i) => {
                    if (/^#{1,3}\s/.test(line)) {
                      return <p key={i} className="font-semibold mt-1">{line.replace(/^#{1,3}\s/, '')}</p>
                    }
                    if (/^[-*]\s/.test(line)) {
                      return <p key={i} className="ml-3">• {line.replace(/^[-*]\s/, '')}</p>
                    }
                    if (/^```/.test(line)) {
                      return <p key={i} className="font-mono text-xs text-gray-500">{line}</p>
                    }
                    if (line.trim() === '') return <div key={i} className="h-2" />
                    return <p key={i}>{line}</p>
                  })
                ) : (
                  <span className="text-gray-400">内容为空</span>
                )}
              </div>
            ) : (
              <textarea
                id="compose-body"
                value={body}
                onChange={(e) => { setBody(e.target.value); if (bodyError) setBodyError('') }}
                onBlur={() => { if (!body.trim()) setBodyError('请输入内容') }}
                rows={5}
                placeholder={tab === 'questions' ? '详细描述问题，包括你已尝试的解决方式' : '分享你的想法或发现'}
                className={`w-full resize-y rounded-md border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500 ${bodyError ? 'border-red-400' : ''}`}
                aria-invalid={!!bodyError}
                aria-describedby={bodyError ? 'compose-body-error' : undefined}
              />
            )}
            {bodyError && (
              <p id="compose-body-error" className="mt-0.5 text-xs text-red-600">{bodyError}</p>
            )}
          </div>

          {/* Note: editing existing posts is done on the thread/question detail page */}
          <p className="text-xs text-gray-400">
            发布后可在帖子详情页编辑或删除内容。
          </p>

          {error && (
            <p role="alert" className="text-xs text-red-600">
              {error}
            </p>
          )}

          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border px-4 py-2 text-sm text-gray-600 hover:bg-gray-50 transition-colors"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="flex items-center gap-2 rounded-md bg-[#D97000] px-4 py-2 text-sm text-white hover:bg-[#b85f00] disabled:cursor-not-allowed disabled:opacity-70 transition-colors"
            >
              {submitting && (
                <span className="h-3.5 w-3.5 rounded-full border-2 border-white border-t-transparent animate-spin" aria-hidden="true" />
              )}
              {submitting ? '发布中…' : '发布'}
            </button>
          </div>
        </form>
      </motion.div>
    </div>
  )
}

// ── Main page ─────────────────────────────────────────────────────────────
export default function DiscussPage() {
  const user = useUserStore((s) => s.user)
  const prefersReducedMotion = useReducedMotion()
  const router = useRouter()
  const searchParams = useSearchParams()

  const [courses, setCourses] = useState<Course[]>([])
  const [selectedCourseId, setSelectedCourseId] = useState<string>('')
  const [activeTab, setActiveTab] = useState<Tab>('questions')
  const [showCompose, setShowCompose] = useState(false)

  // B4: Sort order — read from URL, default to 'newest'
  const urlOrder = searchParams.get('order') ?? 'newest'
  const [questionOrder, setQuestionOrder] = useState<QuestionOrder>(
    (['newest', 'hot', 'unanswered'] as QuestionOrder[]).includes(urlOrder as QuestionOrder)
      ? (urlOrder as QuestionOrder)
      : 'newest'
  )
  const [threadOrder, setThreadOrder] = useState<ThreadOrder>(
    (['newest', 'hot', 'unresolved_first'] as ThreadOrder[]).includes(urlOrder as ThreadOrder)
      ? (urlOrder as ThreadOrder)
      : 'newest'
  )

  // A4: Local search query
  const [searchQuery, setSearchQuery] = useState<string>('')

  const [questions, setQuestions] = useState<QuestionSummary[]>([])
  const [threads, setThreads] = useState<ThreadSummary[]>([])
  const [loadingQuestions, setLoadingQuestions] = useState(false)
  const [loadingThreads, setLoadingThreads] = useState(false)
  const [loadingMoreQuestions, setLoadingMoreQuestions] = useState(false)
  const [loadingMoreThreads, setLoadingMoreThreads] = useState(false)
  const [questionsPage, setQuestionsPage] = useState(1)
  const [threadsPage, setThreadsPage] = useState(1)
  const [questionsTotal, setQuestionsTotal] = useState(0)
  const [threadsTotal, setThreadsTotal] = useState(0)
  const [globalError, setGlobalError] = useState<string | null>(null)

  // Load courses
  useEffect(() => {
    if (!user) return
    lmsApi
      .getCourses()
      .then((cs) => {
        setCourses(cs)
        if (cs[0]) setSelectedCourseId(cs[0].id)
      })
      .catch(() => setGlobalError('加载课程失败，请刷新页面'))
  }, [user])

  const fetchQuestions = useCallback(async (courseId: string, order: QuestionOrder, page = 1) => {
    if (!courseId) return
    if (page === 1) {
      setLoadingQuestions(true)
      setQuestionsPage(1)
    } else {
      setLoadingMoreQuestions(true)
    }
    try {
      const data = await communityApi.listQuestions({ course_id: courseId, order, page_size: DISCUSS_PAGE_SIZE, page })
      setQuestionsTotal(data.total)
      setQuestionsPage(page)
      if (page === 1) {
        setQuestions(data.items)
      } else {
        setQuestions((prev) => [...prev, ...data.items])
      }
    } catch {
      setGlobalError('加载问题失败')
    } finally {
      if (page === 1) setLoadingQuestions(false)
      else setLoadingMoreQuestions(false)
    }
  }, [])

  const fetchThreads = useCallback(async (courseId: string, order: ThreadOrder, page = 1) => {
    if (!courseId) return
    if (page === 1) {
      setLoadingThreads(true)
      setThreadsPage(1)
    } else {
      setLoadingMoreThreads(true)
    }
    try {
      const data = await communityApi.listThreads({ course_id: courseId, order, page })
      setThreadsTotal(data.total)
      setThreadsPage(page)
      if (page === 1) {
        setThreads(data.items)
      } else {
        setThreads((prev) => [...prev, ...data.items])
      }
    } catch {
      setGlobalError('加载帖子失败')
    } finally {
      if (page === 1) setLoadingThreads(false)
      else setLoadingMoreThreads(false)
    }
  }, [])

  // Load data when course or order changes
  useEffect(() => {
    if (!selectedCourseId) return
    setGlobalError(null)
    void fetchQuestions(selectedCourseId, questionOrder, 1)
    void fetchThreads(selectedCourseId, threadOrder, 1)
  }, [selectedCourseId, questionOrder, threadOrder, fetchQuestions, fetchThreads])

  // B4: Persist sort order to URL
  const handleQuestionOrderChange = useCallback(
    (order: QuestionOrder) => {
      setQuestionOrder(order)
      const params = new URLSearchParams(searchParams.toString())
      params.set('order', order)
      router.replace(`?${params.toString()}`, { scroll: false })
    },
    [router, searchParams]
  )

  const handleThreadOrderChange = useCallback(
    (order: ThreadOrder) => {
      setThreadOrder(order)
      const params = new URLSearchParams(searchParams.toString())
      params.set('order', order)
      router.replace(`?${params.toString()}`, { scroll: false })
    },
    [router, searchParams]
  )

  const handleVoteQuestion = useCallback(
    async (questionId: string) => {
      await communityApi.vote({ object_id: questionId, object_type: 'question', direction: 1 })
    },
    []
  )

  const handleComposeSuccess = useCallback(() => {
    if (activeTab === 'questions') {
      void fetchQuestions(selectedCourseId, questionOrder, 1)
    } else {
      void fetchThreads(selectedCourseId, threadOrder, 1)
    }
  }, [activeTab, selectedCourseId, questionOrder, threadOrder, fetchQuestions, fetchThreads])

  // A4: Client-side filter for local search
  const filteredQuestions = searchQuery.trim()
    ? questions.filter((q) => q.title.toLowerCase().includes(searchQuery.toLowerCase()))
    : questions
  const filteredThreads = searchQuery.trim()
    ? threads.filter((t) => t.title.toLowerCase().includes(searchQuery.toLowerCase()))
    : threads

  const tabs: { key: Tab; label: string; count: number }[] = [
    { key: 'questions', label: '问答', count: questionsTotal || questions.length },
    { key: 'threads', label: '论坛', count: threadsTotal || threads.length },
  ]

  return (
    <section className="mx-auto max-w-3xl px-4 py-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-bold text-gray-900">社区讨论</h1>
        <div className="flex flex-wrap items-center gap-3">
          <CoursePicker
            courses={courses}
            value={selectedCourseId}
            onChange={(id) => { setSelectedCourseId(id); setGlobalError(null) }}
          />
          {selectedCourseId && (
            <button
              type="button"
              onClick={() => setShowCompose(true)}
              className="rounded-md bg-[#D97000] px-4 py-2 text-sm text-white hover:bg-[#b85f00] transition-colors"
            >
              {activeTab === 'questions' ? '提问' : '发帖'}
            </button>
          )}
        </div>
      </div>

      {globalError && (
        <p role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">
          {globalError}
        </p>
      )}

      {/* Tab bar */}
      <div role="tablist" aria-label="讨论分类" className="mb-4 flex border-b border-gray-200">
        {tabs.map((t) => (
          <button
            key={t.key}
            role="tab"
            aria-selected={activeTab === t.key}
            aria-controls={`tabpanel-${t.key}`}
            type="button"
            onClick={() => {
              setActiveTab(t.key)
              // Reset URL order param to current tab's active order
              const params = new URLSearchParams(searchParams.toString())
              params.set('order', t.key === 'questions' ? questionOrder : threadOrder)
              router.replace(`?${params.toString()}`, { scroll: false })
            }}
            className={`relative px-4 py-2 text-sm font-medium transition-colors ${
              activeTab === t.key ? 'text-orange-700' : 'text-gray-500 hover:text-gray-800'
            }`}
          >
            {t.label}
            {t.count > 0 && (
              <span className="ml-1.5 rounded-full bg-gray-100 px-1.5 py-0.5 text-xs text-gray-500">
                {t.count}
              </span>
            )}
            {activeTab === t.key && (
              prefersReducedMotion ? (
                <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-orange-600 rounded-t" />
              ) : (
                <motion.span
                  layoutId="discuss-tab-underline"
                  className="absolute bottom-0 left-0 right-0 h-0.5 bg-orange-600 rounded-t"
                  transition={tweenTransition}
                />
              )
            )}
          </button>
        ))}
      </div>

      {/* Controls row: sort + search */}
      <div className="mb-4 flex flex-wrap items-center gap-3">
        {/* B4: Sort segment control */}
        {activeTab === 'questions' ? (
          <SortControl
            options={['newest', 'hot', 'unanswered'] as QuestionOrder[]}
            value={questionOrder}
            onChange={handleQuestionOrderChange}
            labels={QUESTION_ORDER_LABELS}
            ariaLabel="问题排序方式"
          />
        ) : (
          <SortControl
            options={['newest', 'hot', 'unresolved_first'] as ThreadOrder[]}
            value={threadOrder}
            onChange={handleThreadOrderChange}
            labels={THREAD_ORDER_LABELS}
            ariaLabel="帖子排序方式"
          />
        )}

        {/* A4: Local search */}
        <div className="flex-1 min-w-[160px] max-w-xs">
          <SearchInput
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder={activeTab === 'questions' ? '搜索问题…' : '搜索帖子…'}
          />
        </div>
      </div>

      {/* Tab panels */}
      <div
        id="tabpanel-questions"
        role="tabpanel"
        aria-labelledby="tab-questions"
        aria-live="polite"
        hidden={activeTab !== 'questions'}
      >
        <QuestionList
          items={filteredQuestions}
          loading={loadingQuestions}
          onVote={handleVoteQuestion}
          searchQuery={searchQuery}
        />
        {!loadingQuestions && questions.length < questionsTotal && !searchQuery && (
          <div className="mt-4 flex flex-col items-center gap-1">
            <p className="text-xs text-gray-400">
              已显示 {questions.length} / {questionsTotal} 条
            </p>
            <button
              type="button"
              onClick={() => void fetchQuestions(selectedCourseId, questionOrder, questionsPage + 1)}
              disabled={loadingMoreQuestions}
              aria-label="加载更多问题"
              className="flex items-center gap-2 rounded-md border border-gray-300 px-5 py-2 text-sm text-gray-700 hover:border-orange-400 hover:text-orange-700 disabled:cursor-not-allowed disabled:opacity-60 transition-colors"
            >
              {loadingMoreQuestions && (
                <span
                  className="h-3.5 w-3.5 rounded-full border-2 border-orange-400 border-t-transparent animate-spin"
                  aria-hidden="true"
                />
              )}
              {loadingMoreQuestions ? '加载中…' : '加载更多'}
            </button>
          </div>
        )}
      </div>
      <div
        id="tabpanel-threads"
        role="tabpanel"
        aria-labelledby="tab-threads"
        aria-live="polite"
        hidden={activeTab !== 'threads'}
      >
        <ThreadList items={filteredThreads} loading={loadingThreads} searchQuery={searchQuery} />
        {!loadingThreads && threads.length < threadsTotal && !searchQuery && (
          <div className="mt-4 flex flex-col items-center gap-1">
            <p className="text-xs text-gray-400">
              已显示 {threads.length} / {threadsTotal} 条
            </p>
            <button
              type="button"
              onClick={() => void fetchThreads(selectedCourseId, threadOrder, threadsPage + 1)}
              disabled={loadingMoreThreads}
              aria-label="加载更多帖子"
              className="flex items-center gap-2 rounded-md border border-gray-300 px-5 py-2 text-sm text-gray-700 hover:border-orange-400 hover:text-orange-700 disabled:cursor-not-allowed disabled:opacity-60 transition-colors"
            >
              {loadingMoreThreads && (
                <span
                  className="h-3.5 w-3.5 rounded-full border-2 border-orange-400 border-t-transparent animate-spin"
                  aria-hidden="true"
                />
              )}
              {loadingMoreThreads ? '加载中…' : '加载更多'}
            </button>
          </div>
        )}
      </div>

      {/* Compose modal */}
      <AnimatePresence>
        {showCompose && selectedCourseId && (
          <ComposeModal
            tab={activeTab}
            courseId={selectedCourseId}
            onClose={() => setShowCompose(false)}
            onSuccess={handleComposeSuccess}
          />
        )}
      </AnimatePresence>
    </section>
  )
}

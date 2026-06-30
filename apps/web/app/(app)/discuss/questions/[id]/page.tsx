'use client'

/**
 * /discuss/questions/[id] — Question detail with answers
 *
 * UX constraints (educational-ux):
 *  - Skeleton loading: 3 answer skeletons
 *  - Empty state: specific next step, no励志 filler
 *  - Inline validation before submit (not after)
 *  - Spring for user-gesture (vote), tween for system-initiated (load)
 *  - Escape closes no modals here (inline forms only)
 *  - aria-live on answer list
 */

import { useState, useEffect, useCallback, useRef } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { motion, useReducedMotion } from 'framer-motion'
import { useUserStore } from '@/lib/store'
import { communityApi } from '@/lib/api/community'
import type { QuestionDetail, AnswerSummary } from '@/lib/api/community'
import { formatRelative } from '@/lib/utils/date'

// ── Motion tokens ──────────────────────────────────────────────────────────
const tweenFade = { type: 'tween' as const, ease: 'easeOut' as const, duration: 0.15 }
const springVote = { type: 'spring' as const, stiffness: 400, damping: 30 }

// ── Up arrow icon ─────────────────────────────────────────────────────────
function UpArrow() {
  return (
    <svg className="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M5 15l7-7 7 7" />
    </svg>
  )
}

// ── Vote button ───────────────────────────────────────────────────────────
function VoteButton({
  count,
  onVote,
  label,
}: {
  count: number
  onVote: () => Promise<void>
  label: string
}) {
  const prefersReducedMotion = useReducedMotion()
  const [state, setState] = useState<'idle' | 'loading' | 'error'>('idle')
  const [localCount, setLocalCount] = useState(count)

  const handleClick = useCallback(async () => {
    if (state !== 'idle') return
    setState('loading')
    const prev = localCount
    setLocalCount((c) => c + 1)
    try {
      await onVote()
      setState('idle')
    } catch {
      setLocalCount(prev)
      setState('error')
      setTimeout(() => setState('idle'), 3000)
    }
  }, [state, localCount, onVote])

  return (
    <div className="flex shrink-0 flex-col items-center gap-0.5">
      <motion.button
        type="button"
        onClick={handleClick}
        disabled={state !== 'idle'}
        aria-label={label}
        whileTap={prefersReducedMotion ? {} : { scale: 0.92 }}
        transition={springVote}
        className="flex flex-col items-center gap-0.5 rounded border border-gray-200 px-2 py-1 text-xs text-gray-500 hover:border-orange-300 hover:text-orange-600 disabled:cursor-not-allowed transition-colors"
      >
        <UpArrow />
        <span>{localCount}</span>
      </motion.button>
      {state === 'error' && (
        <span role="alert" className="text-[10px] text-red-500">失败</span>
      )}
    </div>
  )
}

// ── Answer skeleton ───────────────────────────────────────────────────────
function AnswerSkeleton() {
  return (
    <li className="animate-pulse rounded-lg border bg-white p-4 shadow-sm">
      <div className="mb-3 h-3 w-1/4 rounded bg-gray-200" />
      <div className="space-y-2">
        <div className="h-3 w-full rounded bg-gray-100" />
        <div className="h-3 w-5/6 rounded bg-gray-100" />
        <div className="h-3 w-3/4 rounded bg-gray-100" />
      </div>
    </li>
  )
}

// ── Answer item ───────────────────────────────────────────────────────────
function AnswerItem({
  answer,
  canAccept,
  onAccept,
  onVote,
}: {
  answer: AnswerSummary
  canAccept: boolean
  onAccept: (answerId: string) => Promise<void>
  onVote: (answerId: string) => Promise<void>
}) {
  const [accepting, setAccepting] = useState(false)
  const [acceptError, setAcceptError] = useState<string | null>(null)

  const handleAccept = useCallback(async () => {
    if (accepting) return
    setAccepting(true)
    setAcceptError(null)
    try {
      await onAccept(answer.answer_id)
    } catch {
      setAcceptError('标记失败，请重试')
      setTimeout(() => setAcceptError(null), 3000)
    } finally {
      setAccepting(false)
    }
  }, [accepting, onAccept, answer.answer_id])

  return (
    <li
      className={`rounded-lg border bg-white p-4 shadow-sm ${
        answer.is_accepted ? 'border-green-400 ring-1 ring-green-300' : ''
      }`}
    >
      <div className="flex items-start gap-3">
        <VoteButton
          count={answer.vote_count}
          onVote={() => onVote(answer.answer_id)}
          label={`赞同该回答，当前 ${answer.vote_count} 票`}
        />
        <div className="min-w-0 flex-1">
          {answer.is_accepted && (
            <span className="mb-2 inline-flex items-center gap-1 rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-700">
              <svg className="h-3 w-3" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
              </svg>
              最佳答案
            </span>
          )}
          <pre className="whitespace-pre-wrap break-words font-sans text-sm text-gray-800 leading-relaxed">
            {answer.body_md}
          </pre>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs text-gray-400">
              <span className="font-medium text-gray-600">{answer.author_name}</span>
              <span>{formatRelative(answer.created_at)}</span>
            </div>
            {canAccept && !answer.is_accepted && (
              <div className="flex flex-col items-end gap-1">
                <button
                  type="button"
                  onClick={handleAccept}
                  disabled={accepting}
                  className="rounded border border-green-300 px-2 py-0.5 text-xs text-green-700 hover:bg-green-50 disabled:cursor-not-allowed transition-colors"
                >
                  {accepting ? '处理中…' : '标记最佳答案'}
                </button>
                {acceptError && (
                  <span role="alert" className="text-[10px] text-red-500">{acceptError}</span>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </li>
  )
}

// ── Answer form ───────────────────────────────────────────────────────────
function AnswerForm({ onSubmit }: { onSubmit: (body: string) => Promise<void> }) {
  const [body, setBody] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  const validate = useCallback((value: string): string | null => {
    if (!value.trim()) return '回答内容不能为空'
    if (value.trim().length < 10) return '回答至少需要 10 个字符'
    return null
  }, [])

  const handleChange = useCallback((e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value
    setBody(val)
    // inline validation as user types (after first attempt)
    if (error !== null) {
      setError(validate(val))
    }
  }, [error, validate])

  const handleSubmit = useCallback(async (e: React.FormEvent) => {
    e.preventDefault()
    const err = validate(body)
    if (err) {
      setError(err)
      textareaRef.current?.focus()
      return
    }
    setError(null)
    setSubmitting(true)
    try {
      await onSubmit(body.trim())
      setBody('')
      setError(null)
      setSubmitted(true)
      setTimeout(() => setSubmitted(false), 3000)
    } catch (ex: unknown) {
      const cast = ex as { status?: number }
      if (cast?.status === 429) {
        setError('提交频率过高，请稍后再试')
      } else {
        setError('提交失败，请重试')
      }
    } finally {
      setSubmitting(false)
    }
  }, [body, onSubmit, validate])

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3" noValidate>
      <label htmlFor="answer-body" className="text-sm font-medium text-gray-800">
        写下你的回答
      </label>
      <textarea
        id="answer-body"
        ref={textareaRef}
        value={body}
        onChange={handleChange}
        rows={5}
        placeholder="详细描述你的解答或分析思路"
        aria-describedby={error ? 'answer-error' : undefined}
        aria-invalid={error ? 'true' : 'false'}
        className={`w-full resize-y rounded-md border px-3 py-2 text-sm focus:outline-none focus:ring-2 ${
          error ? 'border-red-400 focus:ring-red-400' : 'focus:ring-orange-500'
        }`}
      />
      {error && (
        <p id="answer-error" role="alert" className="text-xs text-red-600">
          {error}
        </p>
      )}
      <div className="flex items-center justify-end gap-3">
        {submitted && (
          <span role="status" className="text-xs font-medium text-green-600">
            回答已提交
          </span>
        )}
        <button
          type="submit"
          disabled={submitting}
          className="flex items-center gap-2 rounded-md bg-[#D97000] px-4 py-2 text-sm text-white hover:bg-[#b85f00] disabled:cursor-not-allowed disabled:opacity-70 transition-colors"
        >
          {submitting && (
            <span className="h-3.5 w-3.5 rounded-full border-2 border-white border-t-transparent animate-spin" aria-hidden="true" />
          )}
          {submitting ? '提交中…' : '提交回答'}
        </button>
      </div>
    </form>
  )
}

// ── Page ──────────────────────────────────────────────────────────────────
export default function QuestionDetailPage() {
  const { id } = useParams<{ id: string }>()
  const user = useUserStore((s) => s.user)
  const isTeacher = useUserStore((s) => s.isTeacher)()

  const [question, setQuestion] = useState<QuestionDetail | null>(null)
  const [answers, setAnswers] = useState<AnswerSummary[]>([])
  const [loadingQ, setLoadingQ] = useState(true)
  const [loadingA, setLoadingA] = useState(true)
  const [pageError, setPageError] = useState<string | null>(null)

  const canAcceptAnswer = question !== null && (isTeacher || question.author_id === user?.id)

  const fetchQuestion = useCallback(async () => {
    setLoadingQ(true)
    try {
      const q = await communityApi.getQuestion(id)
      setQuestion(q)
    } catch {
      setPageError('加载问题失败，请刷新页面')
    } finally {
      setLoadingQ(false)
    }
  }, [id])

  const fetchAnswers = useCallback(async () => {
    setLoadingA(true)
    try {
      const data = await communityApi.listAnswers(id, { page_size: 50 })
      setAnswers(data.items)
    } catch {
      // non-fatal, list stays empty
    } finally {
      setLoadingA(false)
    }
  }, [id])

  useEffect(() => {
    void fetchQuestion()
    void fetchAnswers()
  }, [fetchQuestion, fetchAnswers])

  const handleVoteQuestion = useCallback(async () => {
    await communityApi.vote({ object_id: id, object_type: 'question', direction: 1 })
  }, [id])

  const handleVoteAnswer = useCallback(async (answerId: string) => {
    await communityApi.voteAnswer(answerId, 1)
  }, [])

  const handleAccept = useCallback(async (answerId: string) => {
    await communityApi.acceptAnswer(answerId)
    // refresh answer list to show updated badge
    void fetchAnswers()
  }, [fetchAnswers])

  const handleSubmitAnswer = useCallback(async (bodyMd: string) => {
    await communityApi.createAnswer(id, { body_md: bodyMd })
    void fetchAnswers()
    if (question) {
      setQuestion((q) => q ? { ...q, answer_count: q.answer_count + 1 } : q)
    }
  }, [id, fetchAnswers, question])

  // Skeleton for question
  if (loadingQ) {
    return (
      <section className="mx-auto max-w-3xl px-4 py-8">
        <div className="animate-pulse space-y-4">
          <div className="h-3 w-1/3 rounded bg-gray-200" />
          <div className="h-6 w-2/3 rounded bg-gray-300" />
          <div className="space-y-2">
            <div className="h-3 w-full rounded bg-gray-100" />
            <div className="h-3 w-5/6 rounded bg-gray-100" />
          </div>
        </div>
      </section>
    )
  }

  if (pageError || !question) {
    return (
      <section className="mx-auto max-w-3xl px-4 py-8">
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {pageError ?? '问题不存在'}
        </p>
      </section>
    )
  }

  return (
    <motion.section
      className="mx-auto max-w-3xl px-4 py-8"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={tweenFade}
    >
      {/* Breadcrumbs */}
      <nav aria-label="面包屑导航" className="mb-4 flex items-center gap-1 text-xs text-gray-400">
        <Link href="/discuss" className="hover:text-orange-600 transition-colors">
          社区讨论
        </Link>
        <span aria-hidden="true">/</span>
        <span className="text-gray-600">问题详情</span>
      </nav>

      {/* Question card */}
      <div className="mb-6 rounded-xl border bg-white p-5 shadow-sm">
        <div className="flex items-start gap-4">
          <VoteButton
            count={question.vote_count}
            onVote={handleVoteQuestion}
            label={`赞同该问题，当前 ${question.vote_count} 票`}
          />
          <div className="min-w-0 flex-1">
            <h1 className="text-lg font-semibold text-gray-900 leading-snug">{question.title}</h1>
            <pre className="mt-3 whitespace-pre-wrap break-words font-sans text-sm text-gray-700 leading-relaxed">
              {question.body_md}
            </pre>
            <div className="mt-4 flex flex-wrap items-center gap-3 text-xs text-gray-400">
              <span className="font-medium text-gray-600">{question.author_name}</span>
              <span>{formatRelative(question.created_at)}</span>
              <span>{question.answer_count} 个回答</span>
            </div>
          </div>
        </div>
      </div>

      {/* Answers section */}
      <div className="mb-6">
        <h2 className="mb-3 text-base font-semibold text-gray-800">
          {loadingA ? '回答' : `${answers.length} 个回答`}
        </h2>

        {loadingA ? (
          <ul aria-label="回答加载中" className="flex flex-col gap-3">
            <AnswerSkeleton />
            <AnswerSkeleton />
            <AnswerSkeleton />
          </ul>
        ) : answers.length === 0 ? (
          <div className="rounded-lg border border-dashed border-gray-200 p-8 text-center">
            <p className="text-sm text-gray-500">还没有人回答这个问题。你知道答案吗？</p>
            <p className="mt-1 text-xs text-gray-400">在下方写下你的解答，帮助其他同学。</p>
          </div>
        ) : (
          <ul aria-label="回答列表" aria-live="polite" className="flex flex-col gap-3">
            {answers.map((a) => (
              <AnswerItem
                key={a.answer_id}
                answer={a}
                canAccept={canAcceptAnswer}
                onAccept={handleAccept}
                onVote={handleVoteAnswer}
              />
            ))}
          </ul>
        )}
      </div>

      {/* New answer form */}
      <div className="rounded-xl border bg-white p-5 shadow-sm">
        <AnswerForm onSubmit={handleSubmitAnswer} />
      </div>
    </motion.section>
  )
}

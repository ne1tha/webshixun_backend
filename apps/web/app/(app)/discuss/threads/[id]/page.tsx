'use client'

/**
 * /discuss/threads/[id] — Thread detail with replies
 *
 * UX constraints (educational-ux):
 *  - Skeleton loading: 3 reply skeletons
 *  - Empty state: specific next step, no励志 filler
 *  - Inline validation before submit
 *  - Spring for user-gesture (vote), tween for system-initiated (load)
 *  - aria-live on reply list
 */

import { useState, useEffect, useCallback, useRef } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { motion, useReducedMotion } from 'framer-motion'
import { useUserStore } from '@/lib/store'
import { communityApi } from '@/lib/api/community'
import type { ThreadDetail, ReplySummary } from '@/lib/api/community'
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

// ── Reply skeleton ────────────────────────────────────────────────────────
function ReplySkeleton() {
  return (
    <li className="animate-pulse rounded-lg border bg-white p-4 shadow-sm">
      <div className="mb-3 h-3 w-1/4 rounded bg-gray-200" />
      <div className="space-y-2">
        <div className="h-3 w-full rounded bg-gray-100" />
        <div className="h-3 w-5/6 rounded bg-gray-100" />
        <div className="h-3 w-2/3 rounded bg-gray-100" />
      </div>
    </li>
  )
}

// ── Reply item ────────────────────────────────────────────────────────────
function ReplyItem({
  reply,
  onVote,
}: {
  reply: ReplySummary
  onVote: (replyId: string) => Promise<void>
}) {
  return (
    <li className="rounded-lg border bg-white p-4 shadow-sm">
      <div className="flex items-start gap-3">
        <VoteButton
          count={reply.vote_count}
          onVote={() => onVote(reply.reply_id)}
          label={`赞同该回复，当前 ${reply.vote_count} 票`}
        />
        <div className="min-w-0 flex-1">
          <pre className="whitespace-pre-wrap break-words font-sans text-sm text-gray-800 leading-relaxed">
            {reply.body_md}
          </pre>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-gray-400">
            <span className="font-medium text-gray-600">{reply.author_name}</span>
            <span>{formatRelative(reply.created_at)}</span>
          </div>
        </div>
      </div>
    </li>
  )
}

// ── Reply form ────────────────────────────────────────────────────────────
function ReplyForm({ onSubmit }: { onSubmit: (body: string) => Promise<void> }) {
  const [body, setBody] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  const validate = useCallback((value: string): string | null => {
    if (!value.trim()) return '回复内容不能为空'
    if (value.trim().length < 5) return '回复至少需要 5 个字符'
    return null
  }, [])

  const handleChange = useCallback((e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value
    setBody(val)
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
      <label htmlFor="reply-body" className="text-sm font-medium text-gray-800">
        写下你的回复
      </label>
      <textarea
        id="reply-body"
        ref={textareaRef}
        value={body}
        onChange={handleChange}
        rows={4}
        placeholder="分享你的想法或补充信息"
        aria-describedby={error ? 'reply-error' : undefined}
        aria-invalid={error ? 'true' : 'false'}
        className={`w-full resize-y rounded-md border px-3 py-2 text-sm focus:outline-none focus:ring-2 ${
          error ? 'border-red-400 focus:ring-red-400' : 'focus:ring-orange-500'
        }`}
      />
      {error && (
        <p id="reply-error" role="alert" className="text-xs text-red-600">
          {error}
        </p>
      )}
      <div className="flex items-center justify-end gap-3">
        {submitted && (
          <span role="status" className="text-xs font-medium text-green-600">
            回复已发布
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
          {submitting ? '提交中…' : '发表回复'}
        </button>
      </div>
    </form>
  )
}

// ── Status badge ──────────────────────────────────────────────────────────
function StatusBadge({ status }: { status: 'open' | 'resolved' }) {
  return (
    <span
      className={`inline-flex rounded px-2 py-0.5 text-xs font-medium ${
        status === 'resolved'
          ? 'bg-green-100 text-green-700'
          : 'bg-gray-100 text-gray-600'
      }`}
    >
      {status === 'resolved' ? '已解决' : '讨论中'}
    </span>
  )
}

// ── Page ──────────────────────────────────────────────────────────────────
export default function ThreadDetailPage() {
  const { id } = useParams<{ id: string }>()
  const user = useUserStore((s) => s.user)
  const isTeacher = useUserStore((s) => s.isTeacher)()

  const [thread, setThread] = useState<ThreadDetail | null>(null)
  const [replies, setReplies] = useState<ReplySummary[]>([])
  const [loadingT, setLoadingT] = useState(true)
  const [loadingR, setLoadingR] = useState(true)
  const [pageError, setPageError] = useState<string | null>(null)
  const [resolving, setResolving] = useState(false)
  const [resolveError, setResolveError] = useState<string | null>(null)

  const canResolve = thread !== null && (isTeacher || thread.author_id === user?.id)

  const fetchThread = useCallback(async () => {
    setLoadingT(true)
    try {
      const t = await communityApi.getThread(id)
      setThread(t)
    } catch {
      setPageError('加载帖子失败，请刷新页面')
    } finally {
      setLoadingT(false)
    }
  }, [id])

  const fetchReplies = useCallback(async () => {
    setLoadingR(true)
    try {
      const data = await communityApi.listReplies(id, { page_size: 100 })
      setReplies(data.items)
    } catch {
      // non-fatal
    } finally {
      setLoadingR(false)
    }
  }, [id])

  useEffect(() => {
    void fetchThread()
    void fetchReplies()
  }, [fetchThread, fetchReplies])

  const handleVoteThread = useCallback(async () => {
    await communityApi.vote({ object_id: id, object_type: 'post', direction: 1 })
  }, [id])

  const handleVoteReply = useCallback(async (replyId: string) => {
    await communityApi.voteReply(replyId, 1)
  }, [])

  const handleToggleResolve = useCallback(async () => {
    if (!thread || resolving) return
    setResolving(true)
    setResolveError(null)
    try {
      const newResolved = thread.status !== 'resolved'
      const result = await communityApi.resolveThread(id, newResolved)
      setThread((t) => t ? { ...t, status: result.status } : t)
    } catch {
      // Server update failed — surface feedback so user knows to retry
      setResolveError('操作失败，请重试')
      setTimeout(() => setResolveError(null), 4000)
    } finally {
      setResolving(false)
    }
  }, [thread, resolving, id])

  const handleSubmitReply = useCallback(async (bodyMd: string) => {
    await communityApi.createReply(id, { body_md: bodyMd })
    void fetchReplies()
  }, [id, fetchReplies])

  // Skeleton for thread
  if (loadingT) {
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

  if (pageError || !thread) {
    return (
      <section className="mx-auto max-w-3xl px-4 py-8">
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {pageError ?? '帖子不存在'}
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
        <span className="text-gray-600">帖子详情</span>
      </nav>

      {/* Thread card */}
      <div className="mb-6 rounded-xl border bg-white p-5 shadow-sm">
        <div className="flex items-start gap-4">
          <VoteButton
            count={thread.vote_count}
            onVote={handleVoteThread}
            label={`赞同该帖子，当前 ${thread.vote_count} 票`}
          />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              {thread.is_pinned && (
                <span className="shrink-0 rounded bg-orange-100 px-1.5 py-0.5 text-[10px] font-medium text-orange-700">
                  置顶
                </span>
              )}
              <StatusBadge status={thread.status} />
              <h1 className="text-lg font-semibold text-gray-900 leading-snug">{thread.title}</h1>
            </div>
            <pre className="mt-3 whitespace-pre-wrap break-words font-sans text-sm text-gray-700 leading-relaxed">
              {thread.body_md}
            </pre>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3 text-xs text-gray-400">
                <span className="font-medium text-gray-600">{thread.author_name}</span>
                <span>{formatRelative(thread.created_at)}</span>
                <span>{replies.length} 条回复</span>
              </div>
              {canResolve && (
                <div className="flex flex-col items-end gap-1">
                  <button
                    type="button"
                    onClick={handleToggleResolve}
                    disabled={resolving}
                    className={`rounded border px-3 py-1 text-xs transition-colors disabled:cursor-not-allowed ${
                      thread.status === 'resolved'
                        ? 'border-gray-300 text-gray-600 hover:bg-gray-50'
                        : 'border-green-400 text-green-700 hover:bg-green-50'
                    }`}
                  >
                    {resolving
                      ? '处理中…'
                      : thread.status === 'resolved'
                      ? '取消已解决'
                      : '标记为已解决'}
                  </button>
                  {resolveError && (
                    <span role="alert" className="text-[10px] text-red-500">{resolveError}</span>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Replies section */}
      <div className="mb-6">
        <h2 className="mb-3 text-base font-semibold text-gray-800">
          {loadingR ? '回复' : `${replies.length} 条回复`}
        </h2>

        {loadingR ? (
          <ul aria-label="回复加载中" className="flex flex-col gap-3">
            <ReplySkeleton />
            <ReplySkeleton />
            <ReplySkeleton />
          </ul>
        ) : replies.length === 0 ? (
          <div className="rounded-lg border border-dashed border-gray-200 p-8 text-center">
            <p className="text-sm text-gray-500">还没有人回复这个帖子。</p>
            <p className="mt-1 text-xs text-gray-400">在下方写下你的想法或补充信息。</p>
          </div>
        ) : (
          <ul aria-label="回复列表" aria-live="polite" className="flex flex-col gap-3">
            {replies.map((r) => (
              <ReplyItem
                key={r.reply_id}
                reply={r}
                onVote={handleVoteReply}
              />
            ))}
          </ul>
        )}
      </div>

      {/* New reply form */}
      <div className="rounded-xl border bg-white p-5 shadow-sm">
        <ReplyForm onSubmit={handleSubmitReply} />
      </div>
    </motion.section>
  )
}

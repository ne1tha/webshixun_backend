'use client'

/**
 * Student poll voting page  /poll/[pollId]
 *
 * - Shows poll question + options
 * - Single vote (optimistic UI)
 * - Shows results after voting with 8-second polling (WebSocket push is primary
 *   path; polling is the degraded fallback for clients without a live connection)
 */

import { useEffect, useState, useCallback, useRef } from 'react'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import { useParams } from 'next/navigation'
import { lmsApi } from '@/lib/api/lms'
import type { ClassroomPoll } from '@/lib/types/lms'

const TWEEN = { type: 'tween', ease: [0, 0, 0.2, 1], duration: 0.22 } as const
const SPRING = { type: 'spring', stiffness: 360, damping: 30 } as const

/** Poll result interval when the poll is open and the student has voted. */
const RESULT_POLL_INTERVAL_MS = 8_000

export default function StudentPollPage() {
  const { pollId } = useParams<{ pollId: string }>()
  const prefersReduced = useReducedMotion()
  const [poll, setPoll] = useState<ClassroomPoll | null>(null)
  const [voted, setVoted] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [voting, setVoting] = useState(false)
  const resultTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)

  // Load the poll directly by ID using the dedicated GET /classroom/polls/{id} endpoint.
  useEffect(() => {
    if (!pollId) return
    lmsApi.getPoll(pollId).then((p) => {
      setPoll(p)
    }).catch((err: { status?: number; message?: string }) => {
      if ((err as { status?: number }).status === 404) setError('找不到该投票')
      else setError((err as Error).message ?? '加载失败')
    }).finally(() => setLoading(false))
  }, [pollId])

  // 8-second result polling while the poll is open and the student has voted.
  // WebSocket push (via layout PollNotificationListener) is the primary update
  // channel; this loop is the degraded fallback for when WS is unavailable.
  useEffect(() => {
    if (!pollId || !voted || poll?.status !== 'open') {
      if (resultTimerRef.current) {
        clearInterval(resultTimerRef.current)
        resultTimerRef.current = null
      }
      return
    }
    resultTimerRef.current = setInterval(async () => {
      try {
        const updated = await lmsApi.getPoll(pollId)
        setPoll(updated)
        // Stop polling if the teacher has closed the poll
        if (updated.status !== 'open' && resultTimerRef.current) {
          clearInterval(resultTimerRef.current)
          resultTimerRef.current = null
        }
      } catch {
        // Transient error — keep retrying
      }
    }, RESULT_POLL_INTERVAL_MS)

    return () => {
      if (resultTimerRef.current) {
        clearInterval(resultTimerRef.current)
        resultTimerRef.current = null
      }
    }
  }, [pollId, voted, poll?.status])

  const handleVote = useCallback(async (optionId: string) => {
    if (!poll || voting || voted) return
    setVoting(true)
    // Optimistic
    setVoted(optionId)
    try {
      await lmsApi.votePoll(poll.poll_id, optionId)
      // Re-fetch to get accurate counts
      lmsApi.getPoll(poll.poll_id).then((updated) => {
        setPoll(updated)
      }).catch(() => { /* no-op */ })
    } catch {
      setVoted(null) // rollback optimistic
    } finally {
      setVoting(false)
    }
  }, [poll, voted, voting])

  if (loading) {
    return (
      <div className="max-w-sm mx-auto mt-16 space-y-3 animate-pulse">
        <div className="h-8 bg-gray-200 rounded" />
        <div className="h-12 bg-gray-100 rounded" />
        <div className="h-12 bg-gray-100 rounded" />
      </div>
    )
  }

  if (error || !poll) {
    return (
      <div role="alert" className="max-w-sm mx-auto mt-16 text-center text-sm text-red-600">
        {error ?? '加载失败'}
      </div>
    )
  }

  if (poll.status !== 'open' && !voted) {
    return (
      <div className="max-w-sm mx-auto mt-16 text-center text-sm text-gray-500">
        该投票已结束
      </div>
    )
  }

  const total = poll.total_votes + (voted ? 0 : 0) // count comes from server

  return (
    <div className="max-w-sm mx-auto mt-8 space-y-4">
      <h1 className="text-base font-semibold text-gray-900">{poll.question}</h1>
      {!voted ? (
        <ul className="space-y-2" role="list" aria-label="投票选项">
          {poll.options.map((opt) => (
            <li key={opt.option_id}>
              <motion.button
                whileTap={prefersReduced ? {} : { scale: 0.97 }}
                transition={SPRING}
                onClick={() => handleVote(opt.option_id)}
                disabled={voting}
                className="w-full text-left rounded-lg border border-gray-200 px-4 py-3 text-sm text-gray-700 hover:border-orange-400 hover:bg-orange-50 disabled:opacity-50 transition-colors"
              >
                {opt.label}
              </motion.button>
            </li>
          ))}
        </ul>
      ) : (
        <AnimatePresence>
          <motion.div
            initial={prefersReduced ? {} : { opacity: 0, y: 8 }}
            animate={prefersReduced ? {} : { opacity: 1, y: 0 }}
            transition={TWEEN}
            className="space-y-3"
            aria-live="polite"
          >
            <p className="text-xs text-green-700 font-medium">已投票，感谢参与</p>
            {poll.options.map((opt) => {
              const pct = total > 0 ? ((opt.vote_count ?? 0) / total) * 100 : 0
              return (
                <div key={opt.option_id} className="space-y-0.5">
                  <div className="flex justify-between text-xs text-gray-600">
                    <span className={opt.option_id === voted ? 'font-semibold text-orange-700' : ''}>{opt.label}</span>
                    <span>{(opt.vote_count ?? 0)} ({pct.toFixed(0)}%)</span>
                  </div>
                  <div className="h-2 rounded-full bg-gray-100 overflow-hidden">
                    <motion.div
                      className={`h-full rounded-full ${opt.option_id === voted ? 'bg-orange-500' : 'bg-gray-300'}`}
                      initial={{ width: 0 }}
                      animate={{ width: `${pct}%` }}
                      transition={TWEEN}
                    />
                  </div>
                </div>
              )
            })}
            <p className="text-xs text-gray-400">
              共 {total} 票
              {poll.status === 'open' && (
                <span className="ml-2 text-gray-300">· 每 8 秒更新</span>
              )}
            </p>
          </motion.div>
        </AnimatePresence>
      )}
    </div>
  )
}

'use client'

import { useEffect, useState, use } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useUserStore } from '@/lib/store'
import { lmsApi } from '@/lib/api/lms'
import type { ExamReflectionAccess, ExamReflectionResponse } from '@/lib/types/lms'

const TWEEN = { type: 'tween', duration: 0.2, ease: 'easeOut' } as const

type Phase = 'loading' | 'locked' | 'form' | 'submitting' | 'submitted' | 'error'

interface ReflectionState {
  phase: Phase
  access: ExamReflectionAccess | null
  q1: string
  q2: string
  q3: string
  result: ExamReflectionResponse | null
  errorMsg: string | null
}

export default function ExamReflectionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: examSessionId } = use(params)
  const router = useRouter()
  const user = useUserStore((s) => s.user)
  const prefersReduced = useReducedMotion()

  const [state, setState] = useState<ReflectionState>({
    phase: 'loading',
    access: null,
    q1: '',
    q2: '',
    q3: '',
    result: null,
    errorMsg: null,
  })

  useEffect(() => {
    if (!user) return
    lmsApi
      .getExamReflectionAccess(examSessionId)
      .then((access) => {
        setState((s) => ({
          ...s,
          phase: access.can_access_reflection ? 'form' : 'locked',
          access,
        }))
      })
      .catch((e: unknown) =>
        setState((s) => ({
          ...s,
          phase: 'error',
          errorMsg: e instanceof Error ? e.message : '加载失败',
        }))
      )
  }, [examSessionId, user])

  async function handleSubmit() {
    if (!state.q1.trim() || !state.q2.trim() || !state.q3.trim()) {
      setState((s) => ({ ...s, errorMsg: '请回答所有三个问题' }))
      return
    }

    setState((s) => ({ ...s, phase: 'submitting', errorMsg: null }))

    try {
      const result = await lmsApi.submitExamReflection(examSessionId, {
        q1_hardest: state.q1,
        q2_strategy: state.q2,
        q3_resources_needed: state.q3,
      })
      setState((s) => ({ ...s, phase: 'submitted', result }))
    } catch (e) {
      setState((s) => ({
        ...s,
        phase: 'form',
        errorMsg: e instanceof Error ? e.message : '提交失败，请稍后重试',
      }))
    }
  }

  const { phase, access, q1, q2, q3, result, errorMsg } = state

  if (phase === 'loading') {
    return (
      <div className="max-w-2xl mx-auto space-y-4 animate-pulse">
        <div className="h-8 w-48 rounded bg-gray-200" />
        <div className="h-64 rounded-lg bg-gray-100" />
      </div>
    )
  }

  if (phase === 'error') {
    return (
      <div className="max-w-2xl mx-auto p-6 rounded-lg border bg-white shadow-sm">
        <p className="text-sm text-red-600 mb-3">{errorMsg ?? '反思页面加载失败'}</p>
        <button onClick={() => router.back()} className="text-sm text-orange-600 hover:underline">
          返回
        </button>
      </div>
    )
  }

  if (phase === 'locked' && access) {
    return (
      <div className="max-w-2xl mx-auto">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={TWEEN}
          className="rounded-lg border bg-white shadow-sm p-8 text-center"
        >
          <div className="flex justify-center mb-4">
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-amber-100">
              <svg
                className="w-8 h-8 text-amber-600"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
                aria-hidden
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
                />
              </svg>
            </div>
          </div>
          <h1 className="text-xl font-bold text-gray-900 mb-2">考后反思尚未开放</h1>
          <p className="text-sm text-gray-600 mb-6">
            反思将在考试提交后 24 小时开放。
            <br />
            剩余 <span className="font-medium text-orange-600">{access.hours_until_unlock}</span> 小时
          </p>
          <button
            onClick={() => router.push('/tasks')}
            className="rounded-md bg-orange-600 px-5 py-2 text-sm font-medium text-white hover:bg-orange-700"
          >
            返回任务列表
          </button>
        </motion.div>
      </div>
    )
  }

  if (phase === 'submitted' && result) {
    return (
      <div className="max-w-2xl mx-auto">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={TWEEN}
          className="rounded-lg border bg-white shadow-sm overflow-hidden"
        >
          <div className="px-6 py-6 border-b border-neutral-100 flex items-center gap-4">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-green-100">
              <svg
                className="w-7 h-7 text-green-600"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2.5}
                aria-hidden
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4" />
              </svg>
            </div>
            <div>
              <h1 className="text-xl font-bold text-gray-900">反思已提交</h1>
              <p className="text-sm text-gray-500 mt-0.5">
                已为你识别出 {result.weak_kc_ids.length} 个薄弱知识点
              </p>
            </div>
          </div>

          <div className="px-6 py-5 space-y-4">
            <div>
              <h2 className="text-sm font-medium text-gray-700 mb-2">薄弱知识点</h2>
              <p className="text-xs text-gray-500 mb-3">
                点击知识点卡片可跳转至知识图谱，查看详细说明和相关资源。系统已自动为你安排间隔复习任务。
              </p>
              <div className="grid grid-cols-1 gap-2">
                {result.weak_kc_ids.map((kcId) => (
                  <Link
                    key={kcId}
                    href={`/knowledge-graph/${kcId}`}
                    className="flex items-center gap-3 rounded-lg border border-orange-200 bg-orange-50 px-4 py-3 text-sm text-gray-800 hover:bg-orange-100 transition-colors"
                  >
                    <svg
                      className="w-5 h-5 text-orange-600 shrink-0"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth={2}
                      aria-hidden
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
                      />
                    </svg>
                    <span className="font-medium">{kcId}</span>
                    <svg
                      className="w-4 h-4 text-orange-600 ml-auto"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth={2}
                      aria-hidden
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                    </svg>
                  </Link>
                ))}
              </div>
            </div>
          </div>

          <div className="px-6 py-4 border-t border-neutral-100 flex justify-end">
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

  // Form phase
  return (
    <div className="max-w-2xl mx-auto">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={TWEEN}
        className="rounded-lg border bg-white shadow-sm overflow-hidden"
      >
        <div className="px-6 py-6 border-b border-neutral-100">
          <h1 className="text-xl font-bold text-gray-900">考后反思</h1>
          <p className="text-sm text-gray-500 mt-1">
            回答以下三个问题，帮助你总结考试经验并识别薄弱环节。
          </p>
        </div>

        <div className="px-6 py-5 space-y-6">
          {/* Q1 */}
          <div>
            <label htmlFor="q1" className="block text-sm font-medium text-gray-700 mb-2">
              1. 哪道题最难？为什么？
            </label>
            <textarea
              id="q1"
              value={q1}
              onChange={(e) => setState((s) => ({ ...s, q1: e.target.value }))}
              rows={4}
              placeholder="描述让你感到困难的题目，以及你认为难点在哪里…"
              className="w-full rounded-md border border-neutral-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500 resize-none"
            />
          </div>

          {/* Q2 */}
          <div>
            <label htmlFor="q2" className="block text-sm font-medium text-gray-700 mb-2">
              2. 你的解题策略总结
            </label>
            <textarea
              id="q2"
              value={q2}
              onChange={(e) => setState((s) => ({ ...s, q2: e.target.value }))}
              rows={4}
              placeholder="回顾你在考试中使用的方法、思路和时间分配…"
              className="w-full rounded-md border border-neutral-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500 resize-none"
            />
          </div>

          {/* Q3 */}
          <div>
            <label htmlFor="q3" className="block text-sm font-medium text-gray-700 mb-2">
              3. 你需要什么资源来提升？
            </label>
            <textarea
              id="q3"
              value={q3}
              onChange={(e) => setState((s) => ({ ...s, q3: e.target.value }))}
              rows={4}
              placeholder="例如：更多练习题、视频讲解、答疑、复习资料等…"
              className="w-full rounded-md border border-neutral-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500 resize-none"
            />
          </div>

          {errorMsg && (
            <div className="rounded-md bg-red-50 border border-red-200 px-3 py-2 text-sm text-red-700">
              {errorMsg}
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-neutral-100 flex items-center justify-between">
          <button
            type="button"
            onClick={() => router.back()}
            className="text-sm text-gray-600 hover:text-gray-800"
          >
            取消
          </button>
          <motion.button
            type="button"
            onClick={() => void handleSubmit()}
            disabled={phase === 'submitting'}
            {...(!prefersReduced && { whileTap: { scale: 0.96 } })}
            transition={{ type: 'spring', stiffness: 420, damping: 20 }}
            className="rounded-md bg-orange-600 px-5 py-2 text-sm font-medium text-white hover:bg-orange-700 disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
          >
            {phase === 'submitting' ? '提交中…' : '提交反思'}
          </motion.button>
        </div>
      </motion.div>
    </div>
  )
}

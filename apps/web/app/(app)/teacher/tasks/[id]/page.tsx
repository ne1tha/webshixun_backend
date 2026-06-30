'use client'

/**
 * Teacher: Task Detail — /teacher/tasks/[id]
 *
 * Design source: design/goals/E2-teacher-flow.md §场景5 任务管理
 * API: GET /tasks/{id}, GET /tasks/{id}/submissions (lms-api.yaml)
 *
 * Features:
 * - Task metadata display (title, type, deadline, description)
 * - Submission count with link to grade page
 * - Classroom poll launch entry point (design/goals/E2-teacher-flow.md §场景4)
 *   — makes /teacher/poll discoverable from the task context
 *
 * Motion: tween for system-initiated, spring for user-gesture.
 */

import { use, useEffect, useState } from 'react'
import Link from 'next/link'
import { motion, useReducedMotion } from 'framer-motion'
import { useUserStore } from '@/lib/store'
import { lmsApi } from '@/lib/api/lms'
import { notFound } from 'next/navigation'
import type { Task, Submission, TaskType } from '@/lib/types/lms'
import { formatAbsolute, formatDueDate } from '@/lib/utils/date'

const TWEEN_SYSTEM = { type: 'tween', ease: [0, 0, 0.2, 1], duration: 0.22 } as const
const SPRING_GESTURE = { type: 'spring', stiffness: 360, damping: 30 } as const

const TASK_TYPE_LABELS: Record<TaskType, string> = {
  assignment: '作业',
  quiz: '测验',
  video: '视频',
  document: '文档',
  report: '报告',
  exam: '考试',
}

const TASK_TYPE_COLORS: Record<TaskType, string> = {
  assignment: 'bg-blue-100 text-blue-700',
  quiz: 'bg-purple-100 text-purple-700',
  video: 'bg-teal-100 text-teal-700',
  document: 'bg-amber-100 text-amber-700',
  report: 'bg-rose-100 text-rose-700',
  exam: 'bg-indigo-100 text-indigo-700',
}

function StatCard({ label, value, href, linkLabel }: {
  label: string
  value: string | number
  href?: string
  linkLabel?: string
}) {
  return (
    <div className="rounded-lg border bg-white p-4 shadow-sm flex flex-col gap-2">
      <p className="text-xs text-gray-500">{label}</p>
      <p className="text-2xl font-bold text-gray-900 tabular-nums">{value}</p>
      {href && linkLabel && (
        <motion.div whileHover={{ scale: 1.03 }} transition={SPRING_GESTURE} className="inline-block">
          <Link
            href={href}
            className="inline-block rounded-md bg-orange-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-orange-700"
          >
            {linkLabel}
          </Link>
        </motion.div>
      )}
    </div>
  )
}

function DeadlineText({ deadline }: { deadline: string | null }) {
  if (!deadline) return <span className="text-gray-500">无截止时间</span>
  const { urgent } = formatDueDate(deadline)
  const isOverdue = new Date(deadline) < new Date()
  return (
    <span className={isOverdue ? 'text-red-600 font-medium' : urgent ? 'text-amber-700' : 'text-gray-700'}>
      {formatAbsolute(deadline, true)}
      {isOverdue && <span className="ml-1 text-xs font-normal text-red-500">（已过期）</span>}
    </span>
  )
}

export default function TeacherTaskDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const user = useUserStore((s) => s.user)
  const reducedMotion = useReducedMotion() ?? false

  const [task, setTask] = useState<Task | null>(null)
  const [submissions, setSubmissions] = useState<Submission[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notFoundFlag, setNotFoundFlag] = useState(false)

  useEffect(() => {
    if (!user) return
    Promise.all([
      lmsApi.getTask(id),
      lmsApi.getSubmissions(id),
    ])
      .then(([t, subs]) => {
        setTask(t)
        setSubmissions(subs.submissions)
      })
      .catch((e: unknown) => {
        const err = e as { status?: number }
        if (err?.status === 404) { setNotFoundFlag(true); return }
        setError(e instanceof Error ? (e as Error).message : '加载失败')
      })
      .finally(() => setLoading(false))
  }, [id, user])

  if (notFoundFlag) notFound()

  const ungradedCount = submissions.filter(
    (s) => s.status !== 'returned' && s.status !== 'graded'
  ).length

  return (
    <section className="pb-24 max-w-2xl">
      {/* Back navigation */}
      <nav className="mb-4">
        <Link href="/teacher/tasks" className="text-sm text-orange-600 hover:underline">
          ← 返回任务列表
        </Link>
      </nav>

      {error && <p role="alert" className="mb-4 text-sm text-red-600">{error}</p>}

      {loading && (
        <div className="space-y-4" aria-busy="true" aria-label="加载任务详情">
          <div className="h-8 w-2/3 animate-pulse rounded bg-gray-200" />
          <div className="h-4 w-1/4 animate-pulse rounded bg-gray-100" />
          <div className="h-24 animate-pulse rounded bg-gray-100" />
        </div>
      )}

      {!loading && task && (
        <motion.div
          initial={reducedMotion ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={TWEEN_SYSTEM}
        >
          {/* Task header */}
          <div className="mb-6">
            <div className="flex items-center gap-3 mb-2 flex-wrap">
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${TASK_TYPE_COLORS[task.type] ?? 'bg-gray-100 text-gray-700'}`}>
                {TASK_TYPE_LABELS[task.type] ?? '未知'}
              </span>
              <h1 className="text-2xl font-bold text-gray-900">{task.title}</h1>
            </div>
            <p className="text-sm text-gray-500">
              截止时间：<DeadlineText deadline={task.deadline} />
            </p>
          </div>

          {/* Description */}
          {task.description && (
            <div className="mb-6 rounded-lg border bg-white p-4 shadow-sm">
              <h2 className="text-sm font-semibold text-gray-700 mb-2">任务描述</h2>
              <p className="text-sm text-gray-600 whitespace-pre-wrap">{task.description}</p>
            </div>
          )}

          {/* Stats */}
          <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3">
            <StatCard
              label="总提交数"
              value={submissions.length}
              href={`/teacher/tasks/${id}/grade`}
              linkLabel="进入批改"
            />
            <StatCard
              label="待批改"
              value={ungradedCount}
              {...(ungradedCount > 0 ? {
                href: `/teacher/tasks/${id}/grade`,
                linkLabel: `批改 ${ungradedCount} 份`,
              } : {})}
            />
            <StatCard
              label="已批改"
              value={submissions.length - ungradedCount}
            />
          </div>

          {/* ── Classroom poll entry (Fix 4) ───────────────────────────────────
               Design source: design/goals/E2-teacher-flow.md §场景4
               The /teacher/poll page implements full poll management. This card
               makes it discoverable from the task context — teacher can launch a
               poll alongside a specific task (e.g., mid-task comprehension check).
          ─────────────────────────────────────────────────────────────────── */}
          <div className="rounded-lg border border-orange-100 bg-orange-50 p-4 shadow-sm">
            <div className="flex items-start gap-3">
              <svg
                className="h-5 w-5 mt-0.5 shrink-0 text-orange-600"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={1.5}
                aria-hidden="true"
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
              <div className="flex-1 min-w-0">
                <h2 className="text-sm font-semibold text-gray-800 mb-1">课堂互动</h2>
                <p className="text-xs text-gray-600 mb-3">
                  在本任务讲解期间发起投票或签到，实时收集学生反馈，了解掌握情况。
                </p>
                <motion.div whileHover={{ scale: 1.03 }} transition={SPRING_GESTURE} className="inline-block">
                  <Link
                    href="/teacher/poll"
                    className="inline-flex items-center gap-1.5 rounded-md bg-orange-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-orange-700"
                  >
                    <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M15 15l-2 5L9 9l11 4-5 2zm0 0l5 5" />
                    </svg>
                    发起课堂投票 / 签到
                  </Link>
                </motion.div>
              </div>
            </div>
          </div>
        </motion.div>
      )}
    </section>
  )
}

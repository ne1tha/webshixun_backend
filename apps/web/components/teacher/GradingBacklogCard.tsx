'use client'

/**
 * GradingBacklogCard — teacher dashboard widget
 *
 * Shows per-task pending submission counts (where status === 'submitted' or 'grading').
 * Sorted by pending count desc, then by oldest submission date.
 * Clicking a task row navigates to /teacher/tasks/[id]/grade.
 *
 * Data: GET /tasks?course_id + GET /tasks/:id/submissions for each task.
 * Fetched lazily when courseId prop changes.
 *
 * Motion: tween for system-initiated data loads.
 */

import { useEffect, useState, useCallback } from 'react'
import Link from 'next/link'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import { lmsApi } from '@/lib/api/lms'
import type { Task, Submission } from '@/lib/types/lms'

const TWEEN = { type: 'tween', ease: [0, 0, 0.2, 1], duration: 0.22 } as const

interface BacklogRow {
  task: Task
  pendingCount: number
  totalCount: number
  /** ISO timestamp of oldest pending submission */
  oldestPending: string | null
}

function buildRows(tasks: Task[], subsByTask: Map<string, Submission[]>): BacklogRow[] {
  const PENDING_STATUSES = new Set<string>(['submitted', 'grading'])
  return tasks
    .map((task): BacklogRow => {
      const subs = subsByTask.get(task.id) ?? []
      const pending = subs.filter((s) => PENDING_STATUSES.has(s.status))
      const oldest = pending.length > 0
        ? pending.reduce((min, s) => s.submitted_at < min ? s.submitted_at : min, pending[0]!.submitted_at)
        : null
      return {
        task,
        pendingCount: pending.length,
        totalCount: subs.length,
        oldestPending: oldest,
      }
    })
    .filter((r) => r.totalCount > 0)
    .sort((a, b) => {
      const pd = b.pendingCount - a.pendingCount
      if (pd !== 0) return pd
      if (a.oldestPending && b.oldestPending) return a.oldestPending.localeCompare(b.oldestPending)
      return 0
    })
}

function formatAge(isoDate: string | null): string {
  if (!isoDate) return ''
  const diffMs = Date.now() - new Date(isoDate).getTime()
  const hours = Math.floor(diffMs / 3600_000)
  if (hours < 1) return '刚刚'
  if (hours < 24) return `${hours}h 前`
  return `${Math.floor(hours / 24)}d 前`
}

export default function GradingBacklogCard({ courseId }: { courseId: string }) {
  const prefersReduced = useReducedMotion()
  const [rows, setRows] = useState<BacklogRow[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [collapsed, setCollapsed] = useState(false)

  const load = useCallback(async (id: string) => {
    setLoading(true)
    setError(null)
    try {
      const tasks = await lmsApi.getTasks(id)
      const subsByTask = new Map<string, Submission[]>()
      await Promise.all(
        tasks.map(async (task) => {
          try {
            const { submissions } = await lmsApi.getSubmissions(task.id)
            subsByTask.set(task.id, submissions)
          } catch {
            subsByTask.set(task.id, [])
          }
        })
      )
      setRows(buildRows(tasks, subsByTask))
    } catch (e) {
      setError(e instanceof Error ? e.message : '加载失败')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (courseId) void load(courseId)
  }, [courseId, load])

  const totalPending = rows.reduce((acc, r) => acc + r.pendingCount, 0)

  return (
    <div className="rounded-lg border bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold text-gray-700">任务批改积压</h2>
          {!loading && totalPending > 0 && (
            <motion.span
              initial={prefersReduced ? {} : { scale: 0.8, opacity: 0 }}
              animate={prefersReduced ? {} : { scale: 1, opacity: 1 }}
              transition={TWEEN}
              className="inline-flex items-center justify-center rounded-full bg-orange-600 px-2 py-0.5 text-xs font-medium text-white min-w-[1.25rem]"
              aria-label={`${totalPending} 份待批改`}
            >
              {totalPending}
            </motion.span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {!loading && rows.length > 0 && (
            <button
              type="button"
              onClick={() => void load(courseId)}
              className="text-xs text-gray-400 hover:text-orange-600 transition-colors"
              aria-label="刷新批改积压"
            >
              刷新
            </button>
          )}
          {rows.length > 0 && (
            <button
              type="button"
              onClick={() => setCollapsed((c) => !c)}
              aria-expanded={!collapsed}
              aria-label={collapsed ? '展开批改积压列表' : '折叠批改积压列表'}
              className="text-gray-400 hover:text-gray-600 transition-colors"
            >
              <svg className={`w-4 h-4 transition-transform ${collapsed ? '' : 'rotate-180'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
              </svg>
            </button>
          )}
        </div>
      </div>

      {error && (
        <p role="alert" className="text-xs text-red-600 mb-2">{error}</p>
      )}

      {loading && (
        <div className="space-y-2 animate-pulse">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-8 rounded bg-gray-100" />
          ))}
        </div>
      )}

      {!loading && rows.length === 0 && !error && (
        <p className="text-xs text-gray-400">所有任务提交均已批改完毕。</p>
      )}

      <AnimatePresence>
        {!loading && !collapsed && rows.length > 0 && (
          <motion.div
            key="table"
            initial={prefersReduced ? {} : { opacity: 0, height: 0 }}
            animate={prefersReduced ? {} : { opacity: 1, height: 'auto' }}
            exit={prefersReduced ? {} : { opacity: 0, height: 0 }}
            transition={TWEEN}
            className="overflow-hidden"
          >
            <div className="overflow-x-auto">
              <table className="w-full text-xs" aria-label="任务批改积压列表">
                <thead>
                  <tr className="text-left text-gray-400">
                    <th className="py-1 font-medium">任务</th>
                    <th className="py-1 font-medium text-right">待批改</th>
                    <th className="py-1 font-medium text-right hidden sm:table-cell">合计</th>
                    <th className="py-1 font-medium text-right hidden sm:table-cell">最久等待</th>
                    <th className="py-1 w-16" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {rows.map((row) => (
                    <motion.tr
                      key={row.task.id}
                      layout
                      transition={TWEEN}
                      className="hover:bg-gray-50"
                    >
                      <td className="py-2 pr-2 font-medium text-gray-800 max-w-[160px] truncate">
                        {row.task.title}
                      </td>
                      <td className="py-2 text-right tabular-nums">
                        {row.pendingCount > 0 ? (
                          <span className="font-semibold text-orange-600">{row.pendingCount}</span>
                        ) : (
                          <span className="text-gray-400">0</span>
                        )}
                      </td>
                      <td className="py-2 text-right tabular-nums text-gray-400 hidden sm:table-cell">
                        {row.totalCount}
                      </td>
                      <td className="py-2 text-right text-gray-400 hidden sm:table-cell">
                        {row.oldestPending ? formatAge(row.oldestPending) : '—'}
                      </td>
                      <td className="py-2 text-right">
                        <Link
                          href={`/teacher/tasks/${row.task.id}/grade`}
                          className="text-orange-600 hover:text-orange-700 hover:underline font-medium"
                        >
                          批改
                        </Link>
                      </td>
                    </motion.tr>
                  ))}
                </tbody>
              </table>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

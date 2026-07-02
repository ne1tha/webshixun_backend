'use client'

/**
 * Teacher: Task List — /teacher/tasks
 *
 * Design source: design/goals/E2-teacher-flow.md §场景5 任务管理
 * API: GET /courses/{course_id}/tasks (lms-api.yaml)
 *
 * Features:
 * - Course selector
 * - Task list with type badge, deadline, status
 * - Filter by type and deadline (overdue / upcoming / all) — persisted to URL
 * - Filter chips: active filters shown as removable chips
 * - Batch operations: select all with indeterminate state, bulk delete, bulk deadline change
 * - Links to: create new task, grade submissions, edit task
 * - Inline delete with AnimatePresence exit animation
 *
 * Motion: tween for system-initiated state changes, spring for user-gesture interactions.
 * Design source: §E包前端实施指南 — batch operations reference from /teacher/resources/review
 */

import { useEffect, useState, useCallback, useRef } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import { useUserStore } from '@/lib/store'
import { lmsApi } from '@/lib/api/lms'
import type { Course, Task, TaskType } from '@/lib/types/lms'
import { formatDueDate } from '@/lib/utils/date'

const TWEEN_SYSTEM = { type: 'tween', ease: [0, 0, 0.2, 1], duration: 0.22 } as const
const SPRING_GESTURE = { type: 'spring', stiffness: 360, damping: 30 } as const

type DeadlineFilter = 'all' | 'overdue' | 'upcoming'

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

function TaskRowSkeleton() {
  return (
    <li className="flex items-center gap-3 rounded-lg border border-gray-100 bg-white px-4 py-3 animate-pulse">
      <div className="h-4 w-14 rounded bg-gray-200" />
      <div className="flex-1 h-4 rounded bg-gray-200" />
      <div className="h-4 w-24 rounded bg-gray-100" />
      <div className="h-4 w-16 rounded bg-gray-100" />
    </li>
  )
}

function DeadlineBadge({ deadline }: { deadline: string | null }) {
  if (!deadline) {
    return <span className="text-xs text-gray-400">无截止时间</span>
  }
  const { text: relText, urgent } = formatDueDate(deadline)
  const isOverdue = deadline ? new Date(deadline) < new Date() : false

  return (
    <span
      className={`text-xs font-medium tabular-nums ${
        isOverdue ? 'text-red-600' : urgent ? 'text-amber-600' : 'text-gray-500'
      }`}
    >
      {new Date(deadline).toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' })}
      <span className="ml-1 font-normal text-gray-400">（{relText}）</span>
    </span>
  )
}

interface TaskRowProps {
  task: Task
  index: number
  reducedMotion: boolean
  selected: boolean
  onSelect: (id: string, checked: boolean) => void
  onDeleteRequest: (task: Task) => void
}

function TaskRow({ task, index, reducedMotion, selected, onSelect, onDeleteRequest }: TaskRowProps) {
  const typeLabel = TASK_TYPE_LABELS[task.type] ?? '未知'
  const typeColor = TASK_TYPE_COLORS[task.type] ?? 'bg-gray-100 text-gray-700'

  return (
    <motion.li
      layout
      initial={reducedMotion ? false : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -8, transition: { duration: 0.18 } }}
      transition={{ ...TWEEN_SYSTEM, delay: index * 0.04 }}
      className="flex flex-wrap items-center gap-3 rounded-lg border border-gray-100 bg-white px-4 py-3 hover:border-orange-200 transition-colors"
    >
      {/* Batch select checkbox */}
      <input
        type="checkbox"
        checked={selected}
        onChange={(e) => onSelect(task.id, e.target.checked)}
        className="h-4 w-4 shrink-0 rounded border-gray-300 accent-orange-600"
        aria-label={`选择任务 ${task.title}`}
      />
      <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${typeColor}`}>
        {typeLabel}
      </span>
      {/* Section assignment tag: shown when task is targeted to specific sections */}
      {task.section_assignments && task.section_assignments.length > 0 && (
        <span
          className="shrink-0 rounded px-2 py-0.5 text-xs font-medium bg-blue-50 text-blue-700 border border-blue-200"
          title={task.section_assignments.map((s) => s.section_code).join('、')}
          aria-label={`仅发布给：${task.section_assignments.map((s) => s.section_code).join('、')}`}
        >
          {task.section_assignments.length === 1
            ? `${task.section_assignments[0]!.section_code}专属`
            : `${task.section_assignments.length}个班级`}
        </span>
      )}
      <span className="flex-1 min-w-0 text-sm font-medium text-gray-800 truncate" title={task.title}>
        {task.title}
      </span>
      <DeadlineBadge deadline={task.deadline} />
      <div className="flex items-center gap-2 shrink-0">
        <motion.div whileHover={{ scale: 1.04 }} transition={SPRING_GESTURE}>
          <Link
            href={`/teacher/tasks/${task.id}`}
            className="rounded border border-gray-200 px-3 py-1 text-xs text-gray-600 hover:bg-gray-50 transition-colors"
          >
            详情
          </Link>
        </motion.div>
        <motion.div whileHover={{ scale: 1.04 }} transition={SPRING_GESTURE}>
          <Link
            href={`/teacher/tasks/${task.id}/edit`}
            className="rounded border border-orange-200 px-3 py-1 text-xs text-orange-700 hover:bg-orange-50 transition-colors"
          >
            编辑
          </Link>
        </motion.div>
        <motion.div whileHover={{ scale: 1.04 }} transition={SPRING_GESTURE}>
          <Link
            href={`/teacher/tasks/${task.id}/grade`}
            className="rounded bg-orange-600 px-3 py-1 text-xs font-medium text-white hover:bg-orange-700 transition-colors"
          >
            批改
          </Link>
        </motion.div>
        <motion.div whileHover={{ scale: 1.04 }} transition={SPRING_GESTURE}>
          <button
            type="button"
            onClick={() => onDeleteRequest(task)}
            className="rounded border border-red-200 px-3 py-1 text-xs text-red-600 hover:bg-red-50 transition-colors"
            aria-label={`删除任务 ${task.title}`}
          >
            删除
          </button>
        </motion.div>
      </div>
    </motion.li>
  )
}

// ── Delete confirmation dialog ─────────────────────────────────────────────

interface DeleteConfirmDialogProps {
  task: Task
  onConfirm: () => void
  onCancel: () => void
  deleting: boolean
  reducedMotion: boolean
}

function DeleteConfirmDialog({ task, onConfirm, onCancel, deleting, reducedMotion }: DeleteConfirmDialogProps) {
  const cancelRef = useRef<HTMLButtonElement>(null)

  // Focus cancel on mount, close on Escape
  useEffect(() => {
    cancelRef.current?.focus()
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onCancel()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onCancel])

  return (
    <>
      {/* Backdrop */}
      <motion.div
        key="delete-backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={reducedMotion ? { duration: 0 } : { duration: 0.18 }}
        className="fixed inset-0 z-40 bg-black/30"
        aria-hidden="true"
        onClick={onCancel}
      />
      {/* Dialog */}
      <motion.div
        key="delete-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="delete-dialog-title"
        aria-describedby="delete-dialog-desc"
        initial={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.95 }}
        transition={reducedMotion ? { duration: 0 } : { type: 'tween', duration: 0.18, ease: 'easeOut' }}
        className="fixed left-1/2 top-1/2 z-50 w-full max-w-sm -translate-x-1/2 -translate-y-1/2 rounded-xl bg-white p-6 shadow-xl"
      >
        <h2 id="delete-dialog-title" className="text-base font-semibold text-gray-900 mb-2">
          确认删除任务
        </h2>
        <p id="delete-dialog-desc" className="text-sm text-gray-600 mb-5">
          确认删除任务《<span className="font-medium text-gray-900">{task.title}</span>》？
          <span className="block mt-1 text-red-600 font-medium">此操作不可撤销</span>
        </p>
        <div className="flex justify-end gap-3">
          <button
            ref={cancelRef}
            type="button"
            onClick={onCancel}
            disabled={deleting}
            className="rounded border border-gray-300 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50"
          >
            取消
          </button>
          <motion.button
            type="button"
            onClick={onConfirm}
            disabled={deleting}
            {...(!reducedMotion ? { whileTap: { scale: 0.97 } } : {})}
            transition={{ type: 'spring', stiffness: 400, damping: 28 }}
            className="rounded bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50 flex items-center gap-1.5"
          >
            {deleting ? (
              <>
                <span className="h-3.5 w-3.5 rounded-full border-2 border-white border-t-transparent animate-spin" aria-hidden="true" />
                删除中…
              </>
            ) : '确认删除'}
          </motion.button>
        </div>
      </motion.div>
    </>
  )
}

export default function TeacherTasksPage() {
  const user = useUserStore((s) => s.user)
  const reducedMotion = useReducedMotion() ?? false
  const router = useRouter()
  const searchParams = useSearchParams()

  const [courses, setCourses] = useState<Course[]>([])
  const [courseId, setCourseId] = useState('')
  const [coursesLoading, setCoursesLoading] = useState(true)
  const [coursesError, setCoursesError] = useState<string | null>(null)

  const [tasks, setTasks] = useState<Task[]>([])
  const [tasksLoading, setTasksLoading] = useState(false)
  const [tasksError, setTasksError] = useState<string | null>(null)

  // Initialize filters from URL search params (B2: URL persistence)
  const [typeFilter, setTypeFilter] = useState<TaskType | 'all'>(() => {
    const t = searchParams.get('type')
    if (t && ['assignment', 'quiz', 'video', 'document', 'report', 'exam'].includes(t)) {
      return t as TaskType
    }
    return 'all'
  })
  const [deadlineFilter, setDeadlineFilter] = useState<DeadlineFilter>(() => {
    const d = searchParams.get('due')
    if (d === 'overdue' || d === 'upcoming') return d
    return 'all'
  })

  // Batch selection state (D4: batch operations)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())

  // Batch deadline change modal
  const [showBatchDeadlineModal, setShowBatchDeadlineModal] = useState(false)
  const [batchDeadlineDate, setBatchDeadlineDate] = useState('')
  const [batchDeadlineTime, setBatchDeadlineTime] = useState('23:59')
  const [batchDeadlineSubmitAttempted, setBatchDeadlineSubmitAttempted] = useState(false)

  // Batch delete modal
  const [showBatchDeleteModal, setShowBatchDeleteModal] = useState(false)

  // Batch processing state
  const [batchProcessing, setBatchProcessing] = useState(false)
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number } | null>(null)

  // Delete state (single task)
  const [deleteTarget, setDeleteTarget] = useState<Task | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [deleteToast, setDeleteToast] = useState<string | null>(null)

  // Sync filters to URL (B2: URL persistence)
  useEffect(() => {
    const params = new URLSearchParams()
    if (typeFilter !== 'all') params.set('type', typeFilter)
    if (deadlineFilter !== 'all') params.set('due', deadlineFilter)
    const query = params.toString()
    router.replace(query ? `/teacher/tasks?${query}` : '/teacher/tasks', { scroll: false })
  }, [typeFilter, deadlineFilter, router])

  // Keyboard shortcuts: ⌘+Delete = batch delete (D4)
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const meta = e.metaKey || e.ctrlKey
      if (!meta) return
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedIds.size > 0 && !batchProcessing) {
        e.preventDefault()
        setShowBatchDeleteModal(true)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [selectedIds, batchProcessing])

  // Load teacher's courses
  useEffect(() => {
    if (!user) return
    setCoursesLoading(true)
    lmsApi.getCourses()
      .then((data) => {
        setCourses(data)
        if (data[0]) setCourseId(data[0].id)
        setCoursesError(null)
      })
      .catch((e: unknown) => {
        setCoursesError(e instanceof Error ? e.message : '课程加载失败')
      })
      .finally(() => setCoursesLoading(false))
  }, [user])

  // Load tasks when course changes
  useEffect(() => {
    if (!courseId) return
    let cancelled = false
    setTasksLoading(true)
    setTasksError(null)
    lmsApi.getTasks(courseId)
      .then((data) => {
        if (!cancelled) {
          setTasks(data)
          setTasksLoading(false)
          setSelectedIds(new Set()) // clear selection on course change
        }
      })
      .catch((e: unknown) => {
        if (!cancelled) {
          setTasksError(e instanceof Error ? e.message : '任务加载失败')
          setTasksLoading(false)
        }
      })
    return () => { cancelled = true }
  }, [courseId])

  const filteredTasks = tasks.filter((t) => {
    if (typeFilter !== 'all' && t.type !== typeFilter) return false
    if (deadlineFilter !== 'all') {
      const now = new Date()
      const d = t.deadline ? new Date(t.deadline) : null
      if (deadlineFilter === 'overdue') {
        if (!d || d >= now) return false
      } else if (deadlineFilter === 'upcoming') {
        if (!d || d < now) return false
      }
    }
    return true
  })

  const handleCourseChange = useCallback((id: string) => {
    setCourseId(id)
    setTypeFilter('all')
    setDeadlineFilter('all')
    setSelectedIds(new Set())
  }, [])

  // B3: Clear individual filter (filter chips)
  const clearTypeFilter = useCallback(() => setTypeFilter('all'), [])
  const clearDeadlineFilter = useCallback(() => setDeadlineFilter('all'), [])
  const clearAllFilters = useCallback(() => {
    setTypeFilter('all')
    setDeadlineFilter('all')
  }, [])

  // D4: Batch selection handlers
  const handleSelect = useCallback((id: string, checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (checked) next.add(id)
      else next.delete(id)
      return next
    })
  }, [])

  const allSelected = filteredTasks.length > 0 && selectedIds.size === filteredTasks.length
  const someSelected = selectedIds.size > 0 && !allSelected

  function handleSelectAll(checked: boolean) {
    if (checked) {
      setSelectedIds(new Set(filteredTasks.map((t) => t.id)))
    } else {
      setSelectedIds(new Set())
    }
  }

  // D4: Batch deadline change
  async function handleBatchDeadlineSubmit() {
    setBatchDeadlineSubmitAttempted(true)
    if (!batchDeadlineDate) return
    const ids = Array.from(selectedIds)
    if (ids.length === 0) return

    const newDeadline = `${batchDeadlineDate}T${batchDeadlineTime}:00`
    setBatchProcessing(true)
    setBatchProgress({ done: 0, total: ids.length })

    let done = 0
    await Promise.all(
      ids.map(async (id) => {
        await lmsApi.updateTask(id, { deadline: newDeadline }).catch(() => null)
        done += 1
        setBatchProgress({ done, total: ids.length })
      })
    )

    // Refresh tasks after bulk update
    await lmsApi.getTasks(courseId).then(setTasks).catch(() => null)

    const count = ids.length
    setSelectedIds(new Set())
    setBatchProcessing(false)
    setBatchProgress(null)
    setShowBatchDeadlineModal(false)
    setDeleteToast(`已修改 ${count} 个任务的截止时间`)
    setTimeout(() => setDeleteToast(null), 3500)
  }

  // D4: Batch delete
  async function handleBatchDeleteConfirm() {
    const ids = Array.from(selectedIds)
    if (ids.length === 0) return

    setBatchProcessing(true)
    setBatchProgress({ done: 0, total: ids.length })

    let done = 0
    await Promise.all(
      ids.map(async (id) => {
        await lmsApi.deleteTask(id).catch(() => null)
        done += 1
        setBatchProgress({ done, total: ids.length })
      })
    )

    setTasks((prev) => prev.filter((t) => !selectedIds.has(t.id)))
    const count = ids.length
    setSelectedIds(new Set())
    setBatchProcessing(false)
    setBatchProgress(null)
    setShowBatchDeleteModal(false)
    setDeleteToast(`已删除 ${count} 个任务`)
    setTimeout(() => setDeleteToast(null), 3500)
  }

  const handleDeleteConfirm = useCallback(async () => {
    if (!deleteTarget) return
    setDeleting(true)
    setDeleteError(null)
    try {
      await lmsApi.deleteTask(deleteTarget.id)
      const title = deleteTarget.title
      setTasks((prev) => prev.filter((t) => t.id !== deleteTarget.id))
      setDeleteTarget(null)
      setDeleteToast(`已删除任务《${title}》`)
      setTimeout(() => setDeleteToast(null), 3500)
    } catch (e) {
      setDeleteError(e instanceof Error ? e.message : '删除失败，请重试')
    } finally {
      setDeleting(false)
    }
  }, [deleteTarget])

  return (
    <section className="pb-24">
      <div className="mb-6 flex items-center justify-between gap-3 flex-wrap">
        <h1 className="text-2xl font-bold text-gray-900">任务管理</h1>
        <motion.div whileHover={{ scale: 1.03 }} transition={SPRING_GESTURE}>
          <Link
            href="/teacher/tasks/new"
            className="flex items-center gap-1.5 rounded-md bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-700"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
            </svg>
            新建任务
          </Link>
        </motion.div>
      </div>

      {/* Course selector */}
      <div className="mb-4">
        {coursesLoading ? (
          <div className="h-10 w-72 animate-pulse rounded bg-gray-100" />
        ) : coursesError ? (
          <p role="alert" className="text-sm text-red-600">{coursesError}</p>
        ) : (
          <select
            value={courseId}
            onChange={(e) => handleCourseChange(e.target.value)}
            aria-label="选择课程"
            className="w-72 rounded border border-gray-300 px-3 py-2 text-sm bg-white focus:border-orange-500 focus:outline-none"
          >
            {courses.length === 0 && (
              <option value="" disabled>暂无课程</option>
            )}
            {courses.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        )}
      </div>

      {/* Filters */}
      {tasks.length > 0 && (
        <div className="mb-4 flex flex-wrap gap-2">
          {/* Type filter */}
          <div className="flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5">
            <span className="text-xs text-gray-500 shrink-0">类型</span>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as TaskType | 'all')}
              className="text-xs bg-transparent focus:outline-none text-gray-700"
              aria-label="按任务类型筛选"
            >
              <option value="all">全部</option>
              {(Object.entries(TASK_TYPE_LABELS) as [TaskType, string][]).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
          </div>
          {/* Deadline filter */}
          <div className="flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5">
            <span className="text-xs text-gray-500 shrink-0">截止</span>
            <select
              value={deadlineFilter}
              onChange={(e) => setDeadlineFilter(e.target.value as DeadlineFilter)}
              className="text-xs bg-transparent focus:outline-none text-gray-700"
              aria-label="按截止时间筛选"
            >
              <option value="all">全部</option>
              <option value="overdue">已过期</option>
              <option value="upcoming">未截止</option>
            </select>
          </div>
          <span className="self-center text-xs text-gray-400">{filteredTasks.length} 个任务</span>
        </div>
      )}

      {/* B3: Filter chips — show active filters as removable chips */}
      {(typeFilter !== 'all' || deadlineFilter !== 'all') && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <span className="text-xs text-gray-500">已激活筛选：</span>
          {typeFilter !== 'all' && (
            <motion.button
              type="button"
              onClick={clearTypeFilter}
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              transition={{ duration: 0.15 }}
              className="flex items-center gap-1.5 rounded-full bg-orange-100 px-2.5 py-1 text-xs font-medium text-orange-700 hover:bg-orange-200 transition-colors"
              aria-label={`清除类型筛选：${TASK_TYPE_LABELS[typeFilter]}`}
            >
              类型：{TASK_TYPE_LABELS[typeFilter]}
              <span aria-hidden="true" className="text-orange-500">×</span>
            </motion.button>
          )}
          {deadlineFilter !== 'all' && (
            <motion.button
              type="button"
              onClick={clearDeadlineFilter}
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              transition={{ duration: 0.15 }}
              className="flex items-center gap-1.5 rounded-full bg-orange-100 px-2.5 py-1 text-xs font-medium text-orange-700 hover:bg-orange-200 transition-colors"
              aria-label={`清除截止筛选：${deadlineFilter === 'overdue' ? '已过期' : '未截止'}`}
            >
              截止：{deadlineFilter === 'overdue' ? '已过期' : '未截止'}
              <span aria-hidden="true" className="text-orange-500">×</span>
            </motion.button>
          )}
          <button
            type="button"
            onClick={clearAllFilters}
            className="text-xs text-gray-500 underline hover:text-gray-700"
          >
            清除全部
          </button>
        </div>
      )}

      {/* D4: Select-all checkbox — shown when tasks exist */}
      {filteredTasks.length > 0 && !tasksLoading && (
        <div className="mb-2 flex items-center gap-2 px-1">
          <input
            type="checkbox"
            id="select-all-tasks"
            checked={allSelected}
            ref={(el) => {
              if (el) el.indeterminate = someSelected
            }}
            onChange={(e) => handleSelectAll(e.target.checked)}
            className="h-4 w-4 rounded border-gray-300 accent-orange-600"
          />
          <label htmlFor="select-all-tasks" className="text-sm text-gray-600 select-none">
            全选（共 {filteredTasks.length} 个任务）
          </label>
        </div>
      )}

      {tasksError && (
        <p role="alert" className="mb-4 text-sm text-red-600">{tasksError}</p>
      )}

      {deleteError && (
        <p role="alert" className="mb-4 text-sm text-red-600">{deleteError}</p>
      )}

      {tasksLoading && (
        <ul className="flex flex-col gap-2" aria-busy="true" aria-label="加载任务列表">
          {[0, 1, 2].map((i) => <TaskRowSkeleton key={i} />)}
        </ul>
      )}

      {!tasksLoading && !tasksError && courseId && filteredTasks.length === 0 && (
        <div className="rounded-lg border border-dashed border-gray-200 bg-white p-8 text-center">
          <p className="text-sm text-gray-500 mb-1">
            {tasks.length === 0 ? '该课程暂无任务。' : '没有符合筛选条件的任务。'}
          </p>
          {tasks.length === 0 && (
            <p className="text-sm text-gray-400 mb-4">新建任务后，学生可在课程页查看并提交。</p>
          )}
          {tasks.length === 0 && (
            <Link
              href="/teacher/tasks/new"
              className="inline-block rounded-md bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-700"
            >
              新建第一个任务
            </Link>
          )}
        </div>
      )}

      <AnimatePresence mode="popLayout">
        {!tasksLoading && filteredTasks.length > 0 && (
          <motion.ul
            key={`${courseId}-${typeFilter}-${deadlineFilter}`}
            initial={reducedMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={TWEEN_SYSTEM}
            className="flex flex-col gap-2"
            aria-label="任务列表"
          >
            <AnimatePresence mode="popLayout" initial={false}>
              {filteredTasks.map((task, i) => (
                <TaskRow
                  key={task.id}
                  task={task}
                  index={i}
                  reducedMotion={reducedMotion}
                  selected={selectedIds.has(task.id)}
                  onSelect={handleSelect}
                  onDeleteRequest={setDeleteTarget}
                />
              ))}
            </AnimatePresence>
          </motion.ul>
        )}
      </AnimatePresence>

      {/* Delete confirmation dialog */}
      <AnimatePresence>
        {deleteTarget && (
          <DeleteConfirmDialog
            task={deleteTarget}
            onConfirm={() => void handleDeleteConfirm()}
            onCancel={() => { setDeleteTarget(null); setDeleteError(null) }}
            deleting={deleting}
            reducedMotion={reducedMotion ?? false}
          />
        )}
      </AnimatePresence>

      {/* Delete success toast */}
      {deleteToast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-lg bg-green-700 px-4 py-2.5 text-sm font-medium text-white shadow-lg"
        >
          {deleteToast}
        </div>
      )}

      {/* D4: Sticky batch action bar */}
      {selectedIds.size > 0 && (
        <div className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 shadow-[0_-2px_8px_rgba(0,0,0,0.08)] p-4 flex items-center gap-3 z-40">
          <span className="text-sm text-gray-600 mr-auto">已选 {selectedIds.size} 个任务</span>

          {/* Progress indicator shown during batch processing */}
          {batchProcessing && batchProgress && (
            <span
              role="status"
              aria-live="polite"
              className="text-sm text-orange-700 font-medium"
            >
              正在处理 {batchProgress.done}/{batchProgress.total}…
            </span>
          )}

          <button
            onClick={() => setShowBatchDeadlineModal(true)}
            disabled={batchProcessing}
            className="rounded border border-orange-300 px-4 py-2 text-sm text-orange-700 hover:bg-orange-50 disabled:opacity-60 transition-colors"
          >
            批量修改截止时间
          </button>
          <button
            onClick={() => setShowBatchDeleteModal(true)}
            disabled={batchProcessing}
            className="rounded border border-red-300 px-4 py-2 text-sm text-red-600 hover:bg-red-50 disabled:opacity-60 transition-colors"
          >
            批量删除（{selectedIds.size}）
          </button>
        </div>
      )}

      {/* D4: Batch deadline change modal */}
      {showBatchDeadlineModal && (
        <div
          className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center"
          onClick={(e) => { if (e.target === e.currentTarget) setShowBatchDeadlineModal(false) }}
          role="dialog"
          aria-modal="true"
          aria-label="批量修改截止时间"
        >
          <div
            className="bg-white rounded-lg p-6 w-full max-w-md shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="font-semibold text-gray-900 mb-3">批量修改截止时间</h2>
            <p className="text-xs text-gray-500 mb-3">
              此截止时间将应用于所选的 {selectedIds.size} 个任务。
            </p>
            <div className="space-y-3 mb-4">
              <div>
                <label htmlFor="batch-deadline-date" className="block text-sm font-medium text-gray-700 mb-1">
                  截止日期
                </label>
                <input
                  id="batch-deadline-date"
                  type="date"
                  value={batchDeadlineDate}
                  onChange={(e) => setBatchDeadlineDate(e.target.value)}
                  className={`w-full rounded border px-3 py-2 text-sm focus:outline-none ${
                    batchDeadlineSubmitAttempted && !batchDeadlineDate
                      ? 'border-red-500 focus:border-red-500'
                      : 'border-gray-300 focus:border-orange-500'
                  }`}
                  aria-required="true"
                  aria-invalid={batchDeadlineSubmitAttempted && !batchDeadlineDate}
                />
                {batchDeadlineSubmitAttempted && !batchDeadlineDate && (
                  <p role="alert" className="mt-1 text-xs text-red-600">请选择截止日期</p>
                )}
              </div>
              <div>
                <label htmlFor="batch-deadline-time" className="block text-sm font-medium text-gray-700 mb-1">
                  截止时间
                </label>
                <input
                  id="batch-deadline-time"
                  type="time"
                  value={batchDeadlineTime}
                  onChange={(e) => setBatchDeadlineTime(e.target.value)}
                  className="w-full rounded border border-gray-300 px-3 py-2 text-sm focus:border-orange-500 focus:outline-none"
                />
              </div>
            </div>
            <div className="flex justify-end gap-3">
              <button
                onClick={() => {
                  setShowBatchDeadlineModal(false)
                  setBatchDeadlineSubmitAttempted(false)
                }}
                className="rounded border border-gray-300 px-4 py-2 text-sm text-gray-600 hover:bg-gray-50"
              >
                取消
              </button>
              <button
                onClick={() => void handleBatchDeadlineSubmit()}
                disabled={batchProcessing}
                className="rounded bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-700 disabled:opacity-60"
              >
                {batchProcessing ? '处理中…' : '确认修改'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* D4: Batch delete modal */}
      {showBatchDeleteModal && (
        <div
          className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center"
          onClick={(e) => { if (e.target === e.currentTarget) setShowBatchDeleteModal(false) }}
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="batch-delete-title"
        >
          <div
            className="bg-white rounded-lg p-6 w-full max-w-md shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="batch-delete-title" className="font-semibold text-gray-900 mb-2">
              批量删除任务
            </h2>
            <p className="text-sm text-gray-600 mb-1">
              确认删除所选的 <span className="font-medium text-gray-900">{selectedIds.size}</span> 个任务？
            </p>
            <p className="text-sm text-red-600 font-medium mb-5">此操作不可撤销</p>
            <div className="flex justify-end gap-3">
              <button
                onClick={() => setShowBatchDeleteModal(false)}
                disabled={batchProcessing}
                className="rounded border border-gray-300 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50"
              >
                取消
              </button>
              <button
                onClick={() => void handleBatchDeleteConfirm()}
                disabled={batchProcessing}
                className="rounded bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50 flex items-center gap-1.5"
              >
                {batchProcessing ? (
                  <>
                    <span className="h-3.5 w-3.5 rounded-full border-2 border-white border-t-transparent animate-spin" aria-hidden="true" />
                    删除中…
                  </>
                ) : '确认删除'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}

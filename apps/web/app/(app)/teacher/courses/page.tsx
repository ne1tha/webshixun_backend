'use client'

/**
 * Teacher: Course Management — /teacher/courses
 *
 * Design source: design/platforms/ux/teacher-flow.md §场景1
 * API: GET /api/lms/courses (filter by teacher_id from user store)
 *      PATCH /api/lms/courses/:id (CourseUpdateRequest: { name?, status? })
 *
 * Educational UX constraints:
 *   - Empty state: specific reason + CTA, no 励志话语
 *   - Status badge: amber=draft, green=published
 *   - Status toggle requires explicit confirmation before publish
 *   - Skeleton: 3 cards, animate-pulse
 *   - Inline edit modal: Escape + backdrop click to close
 */

import { useState, useEffect, useCallback, useRef, useId } from 'react'
import Link from 'next/link'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import { lmsApi } from '@/lib/api/lms'
import { useUserStore } from '@/lib/store'
import type { Course } from '@/lib/types/lms'
import { formatAbsolute } from '@/lib/utils/date'

// ── Types ───────────────────────────────────────────────────────────────────

type ToastType = 'success' | 'error' | 'info'

interface ToastState {
  id: number
  message: string
  type: ToastType
}

interface EditState {
  courseId: string
  name: string
  status: 'draft' | 'published' | 'archived'
}

// ── Toast ────────────────────────────────────────────────────────────────────

let toastCounter = 0

function Toast({
  toast,
  onDismiss,
  reduced,
}: {
  toast: ToastState
  onDismiss: (id: number) => void
  reduced: boolean | null
}) {
  useEffect(() => {
    const t = setTimeout(() => onDismiss(toast.id), 3500)
    return () => clearTimeout(t)
  }, [toast.id, onDismiss])

  const colorMap: Record<ToastType, string> = {
    success: 'bg-emerald-600 text-white',
    error: 'bg-red-600 text-white',
    info: 'bg-slate-700 text-white',
  }

  return (
    <motion.div
      role="status"
      aria-live="polite"
      layout
      initial={reduced ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={reduced ? { opacity: 1, y: 0 } : { opacity: 0, y: 12 }}
      transition={{ duration: 0.2, ease: 'easeOut' }}
      className={`flex items-center gap-2 rounded-lg px-4 py-3 shadow-lg text-sm font-medium ${colorMap[toast.type]}`}
    >
      {toast.message}
      <button
        onClick={() => onDismiss(toast.id)}
        className="ml-2 opacity-70 hover:opacity-100 transition-opacity"
        aria-label="关闭提示"
      >
        ×
      </button>
    </motion.div>
  )
}

// ── Edit Modal ────────────────────────────────────────────────────────────────

function EditModal({
  edit,
  onClose,
  onSave,
  reduced,
}: {
  edit: EditState
  onClose: () => void
  onSave: (courseId: string, name: string, status: EditState['status']) => Promise<void>
  reduced: boolean | null
}) {
  const [name, setName] = useState(edit.name)
  const [status, setStatus] = useState<EditState['status']>(edit.status)
  const [saving, setSaving] = useState(false)
  const [nameError, setNameError] = useState<string | null>(null)
  const nameId = useId()
  const statusId = useId()
  const firstInputRef = useRef<HTMLInputElement>(null)

  // Focus first input on open
  useEffect(() => {
    firstInputRef.current?.focus()
  }, [])

  // Escape to close
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handler)
    return () => document.removeEventListener('keydown', handler)
  }, [onClose])

  const validateName = (v: string) => {
    if (!v.trim()) return '课程名称不能为空'
    if (v.trim().length > 100) return '课程名称不能超过 100 个字符'
    return null
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const err = validateName(name)
    if (err) { setNameError(err); return }
    setSaving(true)
    try {
      await onSave(edit.courseId, name.trim(), status)
      onClose()
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-modal-title"
    >
      {/* Backdrop */}
      <motion.div
        className="absolute inset-0 bg-black/50"
        initial={reduced ? false : { opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={reduced ? { opacity: 1 } : { opacity: 0 }}
        transition={{ duration: 0.15 }}
        onClick={onClose}
        aria-hidden="true"
      />
      {/* Panel */}
      <motion.div
        className="relative z-10 w-full max-w-md rounded-xl bg-white shadow-2xl p-6"
        initial={reduced ? false : { opacity: 0, scale: 0.96, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={reduced ? { opacity: 1, scale: 1, y: 0 } : { opacity: 0, scale: 0.96, y: 8 }}
        transition={{ type: 'tween', duration: 0.18, ease: 'easeOut' }}
      >
        <h2 id="edit-modal-title" className="text-lg font-semibold text-slate-900 mb-5">
          编辑课程
        </h2>
        <form onSubmit={handleSubmit} noValidate>
          <div className="mb-4">
            <label htmlFor={nameId} className="block text-sm font-medium text-slate-700 mb-1">
              课程名称
            </label>
            <input
              ref={firstInputRef}
              id={nameId}
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value)
                if (nameError) setNameError(validateName(e.target.value))
              }}
              onBlur={() => setNameError(validateName(name))}
              className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                nameError ? 'border-red-400' : 'border-slate-300'
              }`}
              aria-describedby={nameError ? `${nameId}-error` : undefined}
              aria-invalid={!!nameError}
            />
            {nameError && (
              <p id={`${nameId}-error`} className="mt-1 text-xs text-red-500" role="alert">
                {nameError}
              </p>
            )}
          </div>
          <div className="mb-6">
            <label htmlFor={statusId} className="block text-sm font-medium text-slate-700 mb-1">
              状态
            </label>
            <select
              id={statusId}
              value={status}
              onChange={(e) => setStatus(e.target.value as EditState['status'])}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="draft">草稿</option>
              <option value="published">已发布</option>
              <option value="archived">已归档</option>
            </select>
          </div>
          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50 transition-colors"
            >
              {saving ? '保存中…' : '保存'}
            </button>
          </div>
        </form>
      </motion.div>
    </div>
  )
}

// ── Confirm Dialog ────────────────────────────────────────────────────────────

function ConfirmDialog({
  message,
  onConfirm,
  onCancel,
  reduced,
}: {
  message: string
  onConfirm: () => void
  onCancel: () => void
  reduced: boolean | null
}) {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel()
    }
    document.addEventListener('keydown', handler)
    return () => document.removeEventListener('keydown', handler)
  }, [onCancel])

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
    >
      <motion.div
        className="absolute inset-0 bg-black/50"
        initial={reduced ? false : { opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={reduced ? { opacity: 1 } : { opacity: 0 }}
        transition={{ duration: 0.15 }}
        onClick={onCancel}
        aria-hidden="true"
      />
      <motion.div
        className="relative z-10 w-full max-w-sm rounded-xl bg-white shadow-2xl p-6"
        initial={reduced ? false : { opacity: 0, scale: 0.96, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={reduced ? { opacity: 1, scale: 1, y: 0 } : { opacity: 0, scale: 0.96, y: 8 }}
        transition={{ type: 'tween', duration: 0.18, ease: 'easeOut' }}
      >
        <p className="text-sm text-slate-700 mb-5">{message}</p>
        <div className="flex justify-end gap-3">
          <button
            onClick={onCancel}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors"
          >
            取消
          </button>
          <button
            onClick={onConfirm}
            className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 transition-colors"
          >
            确认发布
          </button>
        </div>
      </motion.div>
    </div>
  )
}

// ── Skeleton Card ─────────────────────────────────────────────────────────────

function SkeletonCard() {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 animate-pulse">
      <div className="flex items-start justify-between mb-3">
        <div className="h-5 w-48 bg-slate-200 rounded" />
        <div className="h-5 w-16 bg-slate-200 rounded-full" />
      </div>
      <div className="h-4 w-32 bg-slate-100 rounded mb-4" />
      <div className="flex gap-2">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-8 w-20 bg-slate-100 rounded-lg" />
        ))}
      </div>
    </div>
  )
}

// ── Status Badge ──────────────────────────────────────────────────────────────

function StatusBadge({ status }: { status: string }) {
  if (status === 'published') {
    return (
      <span className="inline-flex items-center rounded-full bg-green-100 px-2.5 py-0.5 text-xs font-medium text-green-700">
        已发布
      </span>
    )
  }
  if (status === 'archived') {
    return (
      <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-500">
        已归档
      </span>
    )
  }
  // draft
  return (
    <span className="inline-flex items-center rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-700">
      草稿
    </span>
  )
}

// ── Course Card ───────────────────────────────────────────────────────────────

interface CourseCardProps {
  course: Course
  onEdit: (course: Course) => void
  onPublish: (course: Course) => void
  onToast: (message: string, type: ToastType) => void
  reduced: boolean | null
  sectionStats?: { count: number; students: number } | undefined
}

function CourseCard({ course, onEdit, onPublish, reduced, sectionStats }: Omit<CourseCardProps, 'onToast'>) {
  const createdDate = formatAbsolute(course.created_at)

  return (
    <motion.div
      layout
      initial={reduced ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: 'tween', duration: 0.2, ease: 'easeOut' }}
      className="rounded-xl border border-slate-200 bg-white p-5 hover:border-slate-300 hover:shadow-sm transition-all"
    >
      <div className="flex items-start justify-between gap-3 mb-2">
        <h2 className="text-base font-semibold text-slate-900 leading-snug">{course.name}</h2>
        <StatusBadge status={course.status} />
      </div>
      <p className="text-xs text-slate-400 mb-1">创建于 {createdDate}</p>
      {/* G-web-ux.md §2.3: section count + student count */}
      {sectionStats !== undefined && (
        <p className="text-xs text-slate-500 mb-4">
          已开设 {sectionStats.count} 个班级（共 {sectionStats.students} 名学生）
        </p>
      )}
      {sectionStats === undefined && <div className="mb-4" />}
      <div className="flex flex-wrap gap-2">
        <button
          onClick={() => onEdit(course)}
          className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:border-slate-300 transition-colors"
        >
          编辑课程
        </button>
        <Link
          href={`/teacher/courses/${encodeURIComponent(course.id)}/sections`}
          className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:border-slate-300 transition-colors"
        >
          管理班级
        </Link>
        <Link
          href={`/teacher/courses/${encodeURIComponent(course.id)}/materials`}
          className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:border-slate-300 transition-colors"
        >
          管理材料
        </Link>
        <Link
          href={`/teacher/courses/${encodeURIComponent(course.id)}`}
          className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:border-slate-300 transition-colors"
        >
          查看学生
        </Link>
        <Link
          href="/teacher/dashboard#analytics"
          className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:border-slate-300 transition-colors"
        >
          统计数据
        </Link>
        {course.status === 'draft' && (
          <button
            onClick={() => onPublish(course)}
            className="rounded-lg bg-green-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-green-700 transition-colors"
          >
            发布课程
          </button>
        )}
      </div>
    </motion.div>
  )
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function TeacherCoursesPage() {
  const reduced = useReducedMotion()
  const user = useUserStore((s) => s.user)

  const [courses, setCourses] = useState<Course[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [editTarget, setEditTarget] = useState<EditState | null>(null)
  const [publishTarget, setPublishTarget] = useState<Course | null>(null)
  const [toasts, setToasts] = useState<ToastState[]>([])
  // G-web-ux.md §2.3: section stats per course (section count + total students)
  const [sectionStats, setSectionStats] = useState<Map<string, { count: number; students: number }>>(new Map())

  const addToast = useCallback((message: string, type: ToastType) => {
    const id = ++toastCounter
    setToasts((prev) => [...prev, { id, message, type }])
  }, [])

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id))
  }, [])

  // Fetch teacher's courses
  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    lmsApi
      .getCourses()
      .then((all) => {
        if (cancelled) return
        // Filter to only this teacher's courses
        const mine = user
          ? all.filter((c) => c.teacher_id === user.id)
          : all
        setCourses(mine)
        // Load section stats for all courses in parallel (non-blocking)
        void Promise.allSettled(mine.map((c) => lmsApi.getSections(c.id))).then((results) => {
          if (cancelled) return
          const stats = new Map<string, { count: number; students: number }>()
          mine.forEach((c, i) => {
            const r = results[i]!
            if (r.status === 'fulfilled') {
              const secs = r.value.data ?? []
              stats.set(c.id, {
                count: secs.length,
                students: secs.reduce((sum, s) => sum + (s.current_enrollment ?? 0), 0),
              })
            }
          })
          setSectionStats(stats)
        })
      })
      .catch(() => {
        if (cancelled) return
        setError('课程加载失败，请刷新重试')
      })
      .finally(() => {
        if (cancelled) return
        setLoading(false)
      })
    return () => { cancelled = true }
  }, [user])

  const handleEdit = useCallback((course: Course) => {
    setEditTarget({
      courseId: course.id,
      name: course.name,
      status: course.status as EditState['status'],
    })
  }, [])

  const handleEditSave = useCallback(
    async (courseId: string, name: string, status: EditState['status']) => {
      const updated = await lmsApi.updateCourse(courseId, { name, status })
      setCourses((prev) =>
        prev.map((c) =>
          c.id === courseId ? { ...c, name: updated.name, status: updated.status } : c
        )
      )
      addToast('课程已更新', 'success')
    },
    [addToast]
  )

  const handlePublishConfirm = useCallback(async () => {
    if (!publishTarget) return
    try {
      const updated = await lmsApi.updateCourse(publishTarget.id, { status: 'published' })
      setCourses((prev) =>
        prev.map((c) =>
          c.id === publishTarget.id ? { ...c, status: updated.status } : c
        )
      )
      addToast('课程已发布，学生现在可以看到', 'success')
    } catch {
      addToast('发布失败，请重试', 'error')
    } finally {
      setPublishTarget(null)
    }
  }, [publishTarget, addToast])

  return (
    <div className="min-h-screen bg-slate-50">
      <div className="mx-auto max-w-4xl px-4 py-8">
        {/* Breadcrumbs */}
        <nav aria-label="面包屑" className="mb-6">
          <ol className="flex items-center gap-1.5 text-sm text-slate-500">
            <li>
              <Link href="/teacher/dashboard" className="hover:text-slate-700 transition-colors">
                首页
              </Link>
            </li>
            <li aria-hidden="true">›</li>
            <li className="text-slate-900 font-medium" aria-current="page">
              课程管理
            </li>
          </ol>
        </nav>

        {/* Header */}
        <div className="flex items-center justify-between mb-6">
          <h1 className="text-2xl font-bold text-slate-900">课程管理</h1>
          <Link
            href="/teacher/courses/new"
            className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 transition-colors"
          >
            新建课程
          </Link>
        </div>

        {/* Error state */}
        {error && (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 mb-6"
          >
            {error}
          </div>
        )}

        {/* Loading skeletons */}
        {loading && (
          <div className="space-y-4">
            <SkeletonCard />
            <SkeletonCard />
            <SkeletonCard />
          </div>
        )}

        {/* Empty state */}
        {!loading && !error && courses.length === 0 && (
          <div className="rounded-xl border border-slate-200 bg-white px-6 py-12 text-center">
            <p className="text-slate-500 mb-1">您还没有创建课程</p>
            <p className="text-sm text-slate-400 mb-5">
              创建第一门课程后，您就可以添加任务、管理材料并跟踪学生进度。
            </p>
            <Link
              href="/teacher/courses/new"
              className="inline-flex rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 transition-colors"
            >
              新建第一门课程
            </Link>
          </div>
        )}

        {/* Course list */}
        {!loading && !error && courses.length > 0 && (
          <div className="space-y-4">
            <AnimatePresence mode="popLayout">
              {courses.map((course) => (
                <CourseCard
                  key={course.id}
                  course={course}
                  onEdit={handleEdit}
                  onPublish={setPublishTarget}
                  reduced={reduced}
                  {...(sectionStats.has(course.id) ? { sectionStats: sectionStats.get(course.id)! } : {})}
                />
              ))}
            </AnimatePresence>
          </div>
        )}
      </div>

      {/* Edit modal */}
      <AnimatePresence>
        {editTarget && (
          <EditModal
            edit={editTarget}
            onClose={() => setEditTarget(null)}
            onSave={handleEditSave}
            reduced={reduced}
          />
        )}
      </AnimatePresence>

      {/* Publish confirm dialog */}
      <AnimatePresence>
        {publishTarget && (
          <ConfirmDialog
            message="确认发布课程？学生将可见。"
            onConfirm={handlePublishConfirm}
            onCancel={() => setPublishTarget(null)}
            reduced={reduced}
          />
        )}
      </AnimatePresence>

      {/* Toast stack */}
      <div
        aria-live="polite"
        className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 flex flex-col items-center gap-2 pointer-events-none"
      >
        <AnimatePresence>
          {toasts.map((t) => (
            <div key={t.id} className="pointer-events-auto">
              <Toast toast={t} onDismiss={dismissToast} reduced={reduced} />
            </div>
          ))}
        </AnimatePresence>
      </div>
    </div>
  )
}

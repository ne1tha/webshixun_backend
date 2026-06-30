'use client'

/**
 * Teacher: Course Enrollment Management — /teacher/courses/[courseId]
 *
 * Design source: design/platforms/ux/teacher-flow.md §场景1 — enrollment management
 * API:
 *   GET  /api/lms/courses/:id                     — course metadata
 *   GET  /api/lms/courses/:id/students             — enrolled student list
 *
 * Educational UX constraints:
 *   - Empty state: specific reason + CTA, no 励志话语
 *   - Skeleton: 5 row stubs, animate-pulse
 *   - Trust level label: 0–3 mapped to descriptive strings
 *   - Tween for list load (system-initiated)
 *   - Spring for row hover (user-gesture)
 */

import { useState, useEffect, useCallback } from 'react'
import Link from 'next/link'
import { use } from 'react'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import { lmsApi } from '@/lib/api/lms'
import type { Course, CourseStudent } from '@/lib/types/lms'
import { formatAbsolute } from '@/lib/utils/date'
import { generateCSV, downloadCSV } from '@/lib/utils/csv'

// ── Motion tokens ──────────────────────────────────────────────────────────
const TWEEN = { type: 'tween' as const, ease: 'easeOut' as const, duration: 0.18 }

// ── Trust level label ──────────────────────────────────────────────────────
const TRUST_LABELS: Record<0 | 1 | 2 | 3, { label: string; className: string }> = {
  0: { label: '新成员', className: 'bg-gray-100 text-gray-500' },
  1: { label: '活跃成员', className: 'bg-blue-100 text-blue-600' },
  2: { label: '贡献者', className: 'bg-green-100 text-green-700' },
  3: { label: '可信成员', className: 'bg-orange-100 text-orange-700' },
}

function TrustBadge({ level }: { level: 0 | 1 | 2 | 3 }) {
  const { label, className } = TRUST_LABELS[level] ?? TRUST_LABELS[0]
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${className}`}>
      {label}
    </span>
  )
}

// ── Skeleton row ───────────────────────────────────────────────────────────
function SkeletonRow() {
  return (
    <tr className="animate-pulse">
      <td className="px-4 py-3"><div className="h-4 w-32 rounded bg-gray-200" /></td>
      <td className="px-4 py-3"><div className="h-4 w-40 rounded bg-gray-100" /></td>
      <td className="px-4 py-3"><div className="h-4 w-24 rounded bg-gray-100" /></td>
      <td className="px-4 py-3"><div className="h-5 w-16 rounded-full bg-gray-100" /></td>
      <td className="px-4 py-3"><div className="h-4 w-16 rounded bg-gray-100" /></td>
    </tr>
  )
}

// ── Student row ────────────────────────────────────────────────────────────
function StudentRow({
  student,
  reduced,
}: {
  student: CourseStudent
  reduced: boolean | null
}) {
  const enrolledDate = formatAbsolute(student.enrollment_date)

  return (
    <motion.tr
      layout
      initial={reduced ? false : { opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={TWEEN}
      className="border-b border-gray-100 hover:bg-gray-50 transition-colors"
    >
      <td className="px-4 py-3 text-sm font-medium text-gray-900">{student.name}</td>
      <td className="px-4 py-3 text-sm text-gray-500">{student.email}</td>
      <td className="px-4 py-3 text-sm text-gray-500">{enrolledDate}</td>
      <td className="px-4 py-3">
        <TrustBadge level={student.trust_level} />
      </td>
      <td className="px-4 py-3">
        <Link
          href={`/teacher/students/${encodeURIComponent(student.student_id)}`}
          className="text-xs font-medium text-orange-600 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded"
        >
          查看详情
        </Link>
      </td>
    </motion.tr>
  )
}

// ── Page ───────────────────────────────────────────────────────────────────
export default function CourseEnrollmentPage({ params }: { params: Promise<{ courseId: string }> }) {
  const { courseId } = use(params)
  const reduced = useReducedMotion()

  const [course, setCourse] = useState<Course | null>(null)
  const [students, setStudents] = useState<CourseStudent[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [courseData, studentsData] = await Promise.all([
        lmsApi.getCourse(courseId),
        lmsApi.getCourseStudents(courseId),
      ])
      setCourse(courseData)
      setStudents(studentsData.students)
    } catch {
      setError('加载数据失败，请刷新重试')
    } finally {
      setLoading(false)
    }
  }, [courseId])

  useEffect(() => {
    void load()
  }, [load])

  const filtered = search.trim()
    ? students.filter(
        (s) =>
          s.name.toLowerCase().includes(search.toLowerCase()) ||
          s.email.toLowerCase().includes(search.toLowerCase())
      )
    : students

  // F3: Export student list to CSV
  const handleExportStudents = useCallback(() => {
    if (students.length === 0) return

    const headers = ['学生ID', '姓名', '邮箱', '报名时间', '当前进度百分比']
    const rows = students.map((s) => [
      s.student_id,
      s.name,
      s.email,
      formatAbsolute(s.enrollment_date),
      '', // progress percentage — not available in CourseStudent type, would need separate API call
    ])

    const csv = generateCSV(headers, rows)
    const timestamp = new Date().toISOString().slice(0, 10).replace(/-/g, '')
    const courseName = course?.name.replace(/[^a-zA-Z0-9_一-龥]/g, '_') ?? 'course'
    downloadCSV(csv, `${courseName}_students_${timestamp}.csv`)
  }, [students, course])

  return (
    <div className="min-h-screen bg-slate-50">
      <div className="mx-auto max-w-5xl px-4 py-8">
        {/* Breadcrumbs */}
        <nav aria-label="面包屑" className="mb-6">
          <ol className="flex items-center gap-1.5 text-sm text-slate-500">
            <li>
              <Link href="/teacher/dashboard" className="hover:text-slate-700 transition-colors">
                首页
              </Link>
            </li>
            <li aria-hidden="true">›</li>
            <li>
              <Link href="/teacher/courses" className="hover:text-slate-700 transition-colors">
                课程管理
              </Link>
            </li>
            <li aria-hidden="true">›</li>
            <li className="text-slate-900 font-medium" aria-current="page">
              {course?.name ?? '课程详情'}
            </li>
          </ol>
        </nav>

        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">
              {course?.name ?? '课程详情'}
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              {loading ? '加载中…' : `${students.length} 名学生已报名`}
            </p>
          </div>
          <div className="flex gap-2 flex-wrap">
            {!loading && !error && students.length > 0 && (
              <button
                type="button"
                onClick={handleExportStudents}
                className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors"
              >
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                </svg>
                导出名单
              </button>
            )}
            <Link
              href={`/teacher/courses/${encodeURIComponent(courseId)}/materials`}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors"
            >
              管理材料
            </Link>
            <Link
              href="/teacher/courses"
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors"
            >
              返回课程列表
            </Link>
          </div>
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

        {/* Search */}
        {!loading && !error && students.length > 0 && (
          <div className="mb-4">
            <label htmlFor="student-search" className="sr-only">
              搜索学生
            </label>
            <input
              id="student-search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="按姓名或邮箱搜索…"
              className="w-full max-w-sm rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
            />
          </div>
        )}

        {/* Table */}
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <table className="w-full text-left" aria-label="已报名学生列表">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50">
                <th scope="col" className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  姓名
                </th>
                <th scope="col" className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  邮箱
                </th>
                <th scope="col" className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  报名时间
                </th>
                <th scope="col" className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  信任等级
                </th>
                <th scope="col" className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  操作
                </th>
              </tr>
            </thead>
            <tbody>
              {loading && (
                <>
                  <SkeletonRow />
                  <SkeletonRow />
                  <SkeletonRow />
                  <SkeletonRow />
                  <SkeletonRow />
                </>
              )}
              {!loading && !error && filtered.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-12 text-center">
                    {search.trim() ? (
                      <p className="text-sm text-slate-500">
                        没有匹配 "{search}" 的学生。
                      </p>
                    ) : (
                      <>
                        <p className="text-sm text-slate-500">该课程还没有学生报名。</p>
                        <p className="mt-1 text-xs text-slate-400">
                          发布课程后，学生可在课程列表中找到并自助报名。
                        </p>
                      </>
                    )}
                  </td>
                </tr>
              )}
              <AnimatePresence mode="popLayout">
                {!loading && filtered.map((student) => (
                  <StudentRow
                    key={student.student_id}
                    student={student}
                    reduced={reduced}
                  />
                ))}
              </AnimatePresence>
            </tbody>
          </table>
        </div>

        {/* Footer summary */}
        {!loading && !error && filtered.length > 0 && (
          <p className="mt-3 text-xs text-slate-400">
            显示 {filtered.length} / {students.length} 名学生
          </p>
        )}
      </div>
    </div>
  )
}

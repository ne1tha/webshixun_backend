'use client'

/**
 * Admin Semesters Management — /admin/semesters
 * G-lms-foundation-patch.md Phase 1 & 3
 */

import { useEffect, useState, useCallback } from 'react'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import { Plus, ChevronDown, ChevronRight, X, AlertTriangle, Trash2, Calendar } from 'lucide-react'
import { lmsApi } from '@/lib/api/lms'
import Link from 'next/link'

const TWEEN = { type: 'tween', ease: [0, 0, 0.2, 1], duration: 0.22 } as const

interface AcademicYear {
  academic_year_id: string
  name: string
  start_date: string
  end_date: string
}

interface Semester {
  semester_id: string
  academic_year_id: string
  name: string
  term_order: number
  start_date: string
  end_date: string
  enrollment_start: string
  enrollment_end: string
  is_current: boolean
}

export default function SemestersPage() {
  const reduced = useReducedMotion()
  const [years, setYears] = useState<AcademicYear[]>([])
  const [semesters, setSemesters] = useState<Semester[]>([])
  const [loading, setLoading] = useState(true)
  const [showCreate, setShowCreate] = useState(false)
  const [expanded, setExpanded] = useState<Set<string>>(new Set())

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [yearsRes, semestersRes] = await Promise.all([
        lmsApi.getAcademicYears({ page: 1, page_size: 100 }),
        lmsApi.getSemesters({ page: 1, page_size: 500 }),
      ])
      setYears(yearsRes.data)
      setSemesters(semestersRes.data)
      if (yearsRes.data.length > 0 && yearsRes.data[0]) {
        setExpanded(new Set([yearsRes.data[0].academic_year_id]))
      }
    } catch {
      setYears([])
      setSemesters([])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  const toggleYear = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const handleDelete = async (id: string, name: string) => {
    if (!confirm(`确认删除学期"${name}"？`)) return
    try {
      await lmsApi.deleteSemester(id)
      load()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '删除失败'
      alert(msg)
    }
  }

  if (loading) {
    return (
      <div className="p-6 space-y-4">
        {[1, 2].map((i) => (
          <div key={i} className="h-32 bg-gray-100 animate-pulse rounded-lg" />
        ))}
      </div>
    )
  }

  if (years.length === 0) {
    return (
      <div className="p-6">
        <h1 className="text-2xl font-semibold text-gray-900 mb-6">学期管理</h1>
        <div className="text-center py-12 bg-yellow-50 rounded-lg border-2 border-yellow-200">
          <Calendar size={48} className="mx-auto text-yellow-600 mb-4" />
          <h3 className="text-lg font-medium text-gray-900 mb-2">系统尚未创建学年，无法创建学期</h3>
          <p className="text-sm text-gray-600 mb-4">
            学期从属于学年。请先创建学年，再创建学期。
          </p>
          <Link
            href="/admin/academic-years"
            className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded-md hover:bg-blue-700"
          >
            前往创建学年
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold text-gray-900">学期管理</h1>
        <button
          onClick={() => setShowCreate(true)}
          className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded-md hover:bg-blue-700 transition-colors"
        >
          <Plus size={16} />
          创建学期
        </button>
      </div>

      <div className="space-y-3">
        {years.map((year) => {
          const yearSemesters = semesters.filter((s) => s.academic_year_id === year.academic_year_id)
          const isExpanded = expanded.has(year.academic_year_id)
          return (
            <div key={year.academic_year_id} className="bg-white border border-gray-200 rounded-lg overflow-hidden">
              <button
                onClick={() => toggleYear(year.academic_year_id)}
                className="w-full flex items-center justify-between p-4 text-left hover:bg-gray-50 transition-colors"
              >
                <div className="flex items-center gap-3">
                  {isExpanded ? <ChevronDown size={20} /> : <ChevronRight size={20} />}
                  <h3 className="text-lg font-semibold text-gray-900">{year.name}</h3>
                  <span className="text-sm text-gray-500">（{yearSemesters.length} 个学期）</span>
                </div>
              </button>
              <AnimatePresence initial={false}>
                {isExpanded && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={reduced ? { duration: 0 } : TWEEN}
                    className="border-t border-gray-200 overflow-hidden"
                  >
                    <div className="p-4 space-y-2 bg-gray-50">
                      {yearSemesters.length === 0 ? (
                        <p className="text-sm text-gray-500 text-center py-4">该学年尚无学期</p>
                      ) : (
                        yearSemesters.map((sem) => (
                          <SemesterCard
                            key={sem.semester_id}
                            semester={sem}
                            onDelete={() => handleDelete(sem.semester_id, sem.name)}
                            onUpdated={load}
                          />
                        ))
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )
        })}
      </div>

      <AnimatePresence>
        {showCreate && (
          <CreateSemesterModal
            years={years}
            onClose={() => setShowCreate(false)}
            onCreated={() => {
              setShowCreate(false)
              load()
            }}
          />
        )}
      </AnimatePresence>
    </div>
  )
}

function SemesterCard({
  semester,
  onDelete,
  onUpdated,
}: {
  semester: Semester
  onDelete: () => void
  onUpdated: () => void
}) {
  const [editing, setEditing] = useState(false)
  return (
    <>
      <div className="bg-white rounded-md p-3 flex items-start justify-between border border-gray-200 hover:border-gray-300 transition-colors">
        <div className="flex-1">
          <div className="flex items-center gap-2 mb-1">
            <h4 className="font-medium text-gray-900">{semester.name}</h4>
            {semester.is_current && (
              <span className="px-2 py-0.5 bg-green-100 text-green-800 text-xs font-medium rounded">当前</span>
            )}
            <span className="text-xs text-gray-500">Term {semester.term_order}</span>
          </div>
          <div className="text-sm text-gray-600 space-y-0.5">
            <div>学期：{semester.start_date} ~ {semester.end_date}</div>
            <div className="text-xs">选课：{semester.enrollment_start} ~ {semester.enrollment_end}</div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setEditing(true)}
            className="px-3 py-1.5 text-sm text-blue-700 hover:bg-blue-50 rounded transition-colors"
          >
            编辑
          </button>
          <button
            onClick={onDelete}
            className="p-1.5 text-red-600 hover:bg-red-50 rounded transition-colors"
            title="删除学期"
          >
            <Trash2 size={16} />
          </button>
        </div>
      </div>
      {editing && <EditSemesterModal semester={semester} onClose={() => setEditing(false)} onUpdated={onUpdated} />}
    </>
  )
}

function CreateSemesterModal({
  years,
  onClose,
  onCreated,
}: {
  years: AcademicYear[]
  onClose: () => void
  onCreated: () => void
}) {
  const reduced = useReducedMotion()
  const [form, setForm] = useState({
    academic_year_id: years.length > 0 && years[0] ? years[0].academic_year_id : '',
    name: '',
    term_order: 1,
    start_date: '',
    end_date: '',
    enrollment_start: '',
    enrollment_end: '',
    is_current: false,
  })
  const [isPending, setIsPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)

    if (!form.academic_year_id) {
      setError('请选择学年')
      return
    }
    if (form.end_date <= form.start_date) {
      setError('学期结束日期必须晚于开始日期')
      return
    }
    if (form.enrollment_end > form.start_date) {
      setError('选课结束时间不能晚于学期开始日期')
      return
    }

    setIsPending(true)
    try {
      await lmsApi.createSemester(form)
      onCreated()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '创建失败'
      setError(msg)
    } finally {
      setIsPending(false)
    }
  }

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={reduced ? { duration: 0 } : TWEEN}
      className="fixed inset-0 bg-black/30 flex items-center justify-center z-50 p-4"
      onClick={onClose}
    >
      <motion.div
        initial={{ scale: 0.95, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.95, opacity: 0 }}
        transition={reduced ? { duration: 0 } : TWEEN}
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-lg shadow-xl w-full max-w-lg p-6 max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-xl font-semibold text-gray-900">创建学期</h2>
          <button onClick={onClose} className="p-1 text-gray-400 hover:text-gray-600">
            <X size={20} />
          </button>
        </div>

        {error && (
          <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-md flex items-start gap-2">
            <AlertTriangle size={16} className="text-red-600 mt-0.5 flex-shrink-0" />
            <p className="text-sm text-red-800">{error}</p>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              所属学年 <span className="text-red-500">*</span>
            </label>
            <select
              value={form.academic_year_id}
              onChange={(e) => setForm((f) => ({ ...f, academic_year_id: e.target.value }))}
              required
              className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
            >
              {years.map((year) => (
                <option key={year.academic_year_id} value={year.academic_year_id}>
                  {year.name}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                学期名称 <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="秋季学期"
                required
                className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                学期顺序 <span className="text-red-500">*</span>
              </label>
              <select
                value={form.term_order}
                onChange={(e) => setForm((f) => ({ ...f, term_order: parseInt(e.target.value) }))}
                required
                className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
              >
                <option value={1}>第1学期</option>
                <option value={2}>第2学期</option>
                <option value={3}>第3学期（短学期）</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                学期开始 <span className="text-red-500">*</span>
              </label>
              <input
                type="date"
                value={form.start_date}
                onChange={(e) => setForm((f) => ({ ...f, start_date: e.target.value }))}
                required
                className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                学期结束 <span className="text-red-500">*</span>
              </label>
              <input
                type="date"
                value={form.end_date}
                onChange={(e) => setForm((f) => ({ ...f, end_date: e.target.value }))}
                required
                className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                选课开始 <span className="text-red-500">*</span>
              </label>
              <input
                type="date"
                value={form.enrollment_start}
                onChange={(e) => setForm((f) => ({ ...f, enrollment_start: e.target.value }))}
                required
                className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                选课结束 <span className="text-red-500">*</span>
              </label>
              <input
                type="date"
                value={form.enrollment_end}
                onChange={(e) => setForm((f) => ({ ...f, enrollment_end: e.target.value }))}
                required
                className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
              />
              <p className="text-xs text-gray-500 mt-1">选课结束时间不能晚于学期开始日期</p>
            </div>
          </div>

          <div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={form.is_current}
                onChange={(e) => setForm((f) => ({ ...f, is_current: e.target.checked }))}
                className="w-4 h-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
              />
              设为当前学期
            </label>
          </div>

          <div className="flex gap-3 pt-2">
            <button
              type="submit"
              disabled={isPending}
              className="flex-1 px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded-md hover:bg-blue-700 disabled:opacity-50 transition-colors"
            >
              {isPending ? '创建中...' : '创建'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border border-gray-300 text-gray-700 text-sm font-medium rounded-md hover:bg-gray-50 transition-colors"
            >
              取消
            </button>
          </div>
        </form>
      </motion.div>
    </motion.div>
  )
}

function EditSemesterModal({
  semester,
  onClose,
  onUpdated,
}: {
  semester: Semester
  onClose: () => void
  onUpdated: () => void
}) {
  const reduced = useReducedMotion()
  const [form, setForm] = useState({
    name: semester.name,
    start_date: semester.start_date,
    end_date: semester.end_date,
    enrollment_start: semester.enrollment_start,
    enrollment_end: semester.enrollment_end,
    is_current: semester.is_current,
  })
  const [isPending, setIsPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)

    if (form.end_date <= form.start_date) {
      setError('学期结束日期必须晚于开始日期')
      return
    }
    if (form.enrollment_end > form.start_date) {
      setError('选课结束时间不能晚于学期开始日期')
      return
    }

    setIsPending(true)
    try {
      await lmsApi.updateSemester(semester.semester_id, form)
      onUpdated()
      onClose()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '更新失败'
      setError(msg)
    } finally {
      setIsPending(false)
    }
  }

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={reduced ? { duration: 0 } : TWEEN}
      className="fixed inset-0 bg-black/30 flex items-center justify-center z-50 p-4"
      onClick={onClose}
    >
      <motion.div
        initial={{ scale: 0.95, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.95, opacity: 0 }}
        transition={reduced ? { duration: 0 } : TWEEN}
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-lg shadow-xl w-full max-w-lg p-6 max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-xl font-semibold text-gray-900">编辑学期</h2>
          <button onClick={onClose} className="p-1 text-gray-400 hover:text-gray-600">
            <X size={20} />
          </button>
        </div>

        {error && (
          <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-md flex items-start gap-2">
            <AlertTriangle size={16} className="text-red-600 mt-0.5 flex-shrink-0" />
            <p className="text-sm text-red-800">{error}</p>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              学期名称 <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              required
              className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                学期开始 <span className="text-red-500">*</span>
              </label>
              <input
                type="date"
                value={form.start_date}
                onChange={(e) => setForm((f) => ({ ...f, start_date: e.target.value }))}
                required
                className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                学期结束 <span className="text-red-500">*</span>
              </label>
              <input
                type="date"
                value={form.end_date}
                onChange={(e) => setForm((f) => ({ ...f, end_date: e.target.value }))}
                required
                className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                选课开始 <span className="text-red-500">*</span>
              </label>
              <input
                type="date"
                value={form.enrollment_start}
                onChange={(e) => setForm((f) => ({ ...f, enrollment_start: e.target.value }))}
                required
                className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                选课结束 <span className="text-red-500">*</span>
              </label>
              <input
                type="date"
                value={form.enrollment_end}
                onChange={(e) => setForm((f) => ({ ...f, enrollment_end: e.target.value }))}
                required
                className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={form.is_current}
                onChange={(e) => setForm((f) => ({ ...f, is_current: e.target.checked }))}
                className="w-4 h-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
              />
              设为当前学期
            </label>
          </div>

          <div className="flex gap-3 pt-2">
            <button
              type="submit"
              disabled={isPending}
              className="flex-1 px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded-md hover:bg-blue-700 disabled:opacity-50 transition-colors"
            >
              {isPending ? '保存中...' : '保存'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border border-gray-300 text-gray-700 text-sm font-medium rounded-md hover:bg-gray-50 transition-colors"
            >
              取消
            </button>
          </div>
        </form>
      </motion.div>
    </motion.div>
  )
}

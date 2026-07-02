'use client'

/**
 * Admin Academic Years Management — /admin/academic-years
 * G-lms-foundation-patch.md Phase 1 & 3
 */

import { useEffect, useState, useCallback } from 'react'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import { Plus, Calendar, CheckCircle2, X, AlertTriangle, Trash2 } from 'lucide-react'
import { lmsApi } from '@/lib/api/lms'

const TWEEN = { type: 'tween', ease: [0, 0, 0.2, 1], duration: 0.22 } as const

interface AcademicYear {
  academic_year_id: string
  name: string
  start_date: string
  end_date: string
  is_current: boolean
  created_at: string
}

export default function AcademicYearsPage() {
  const reduced = useReducedMotion()
  const [years, setYears] = useState<AcademicYear[]>([])
  const [loading, setLoading] = useState(true)
  const [showCreate, setShowCreate] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await lmsApi.getAcademicYears({ page: 1, page_size: 100 })
      setYears(res.data)
    } catch {
      setYears([])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  const handleCreated = () => {
    setShowCreate(false)
    load()
  }

  const handleDelete = async (id: string, name: string) => {
    if (!confirm(`确认删除学年"${name}"？`)) return
    try {
      await lmsApi.deleteAcademicYear(id)
      load()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '删除失败'
      alert(msg)
    }
  }

  if (loading) {
    return (
      <div className="p-6 space-y-4">
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-24 bg-gray-100 animate-pulse rounded-lg" />
        ))}
      </div>
    )
  }

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold text-gray-900">学年管理</h1>
        <button
          onClick={() => setShowCreate(true)}
          className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded-md hover:bg-blue-700 transition-colors"
        >
          <Plus size={16} />
          创建学年
        </button>
      </div>

      {years.length === 0 ? (
        <div className="text-center py-12 bg-gray-50 rounded-lg border border-gray-200">
          <Calendar size={48} className="mx-auto text-gray-400 mb-4" />
          <h3 className="text-lg font-medium text-gray-900 mb-2">系统尚未创建任何学年</h3>
          <p className="text-sm text-gray-600 mb-4">
            学年是学期的容器，创建学年后才能创建学期和班级。
          </p>
          <button
            onClick={() => setShowCreate(true)}
            className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded-md hover:bg-blue-700"
          >
            <Plus size={16} />
            创建第一个学年
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {years.map((year) => (
            <YearCard
              key={year.academic_year_id}
              year={year}
              onEdit={() => setEditingId(year.academic_year_id)}
              onDelete={() => handleDelete(year.academic_year_id, year.name)}
              onUpdated={load}
            />
          ))}
        </div>
      )}

      <AnimatePresence>
        {showCreate && <CreateYearModal onClose={() => setShowCreate(false)} onCreated={handleCreated} />}
        {editingId && (
          <EditYearModal
            yearId={editingId}
            year={years.find((y) => y.academic_year_id === editingId)!}
            onClose={() => setEditingId(null)}
            onUpdated={load}
          />
        )}
      </AnimatePresence>
    </div>
  )
}

function YearCard({
  year,
  onEdit,
  onDelete,
  onUpdated,
}: {
  year: AcademicYear
  onEdit: () => void
  onDelete: () => void
  onUpdated: () => void
}) {
  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.95 }}
      transition={TWEEN}
      className="bg-white border border-gray-200 rounded-lg p-4 hover:border-gray-300 transition-colors"
    >
      <div className="flex items-start justify-between">
        <div className="flex-1">
          <div className="flex items-center gap-3 mb-2">
            <h3 className="text-lg font-semibold text-gray-900">{year.name}</h3>
            {year.is_current && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-green-100 text-green-800 text-xs font-medium rounded">
                <CheckCircle2 size={12} />
                当前学年
              </span>
            )}
          </div>
          <div className="flex items-center gap-4 text-sm text-gray-600">
            <span>{year.start_date} ~ {year.end_date}</span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={onEdit}
            className="px-3 py-1.5 text-sm text-blue-700 hover:bg-blue-50 rounded transition-colors"
          >
            编辑
          </button>
          <button
            onClick={onDelete}
            className="p-1.5 text-red-600 hover:bg-red-50 rounded transition-colors"
            title="删除学年"
          >
            <Trash2 size={16} />
          </button>
        </div>
      </div>
    </motion.div>
  )
}

function CreateYearModal({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const reduced = useReducedMotion()
  const [form, setForm] = useState({ name: '', start_date: '', end_date: '', is_current: false })
  const [isPending, setIsPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)

    // Validate name format: YYYY-YYYY
    const match = form.name.match(/^(\d{4})-(\d{4})$/)
    if (!match || !match[1] || !match[2]) {
      setError('学年名称格式错误，应为 YYYY-YYYY（如 2025-2026）')
      return
    }
    const startYear = match[1]
    const endYear = match[2]
    if (parseInt(endYear) !== parseInt(startYear) + 1) {
      setError('结束年份必须是开始年份 + 1')
      return
    }

    if (form.end_date <= form.start_date) {
      setError('结束日期必须晚于开始日期')
      return
    }

    setIsPending(true)
    try {
      await lmsApi.createAcademicYear(form)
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
        className="bg-white rounded-lg shadow-xl w-full max-w-md p-6"
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-xl font-semibold text-gray-900">创建学年</h2>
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
              学年名称 <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="2025-2026"
              pattern="\d{4}-\d{4}"
              required
              className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
            />
            <p className="text-xs text-gray-500 mt-1">格式：YYYY-YYYY，结束年份 = 开始年份 + 1</p>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                开始日期 <span className="text-red-500">*</span>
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
                结束日期 <span className="text-red-500">*</span>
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

          <div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={form.is_current}
                onChange={(e) => setForm((f) => ({ ...f, is_current: e.target.checked }))}
                className="w-4 h-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
              />
              设为当前学年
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

function EditYearModal({
  yearId,
  year,
  onClose,
  onUpdated,
}: {
  yearId: string
  year: AcademicYear
  onClose: () => void
  onUpdated: () => void
}) {
  const reduced = useReducedMotion()
  const [form, setForm] = useState({
    start_date: year.start_date,
    end_date: year.end_date,
    is_current: year.is_current,
  })
  const [isPending, setIsPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)

    if (form.end_date <= form.start_date) {
      setError('结束日期必须晚于开始日期')
      return
    }

    setIsPending(true)
    try {
      await lmsApi.updateAcademicYear(yearId, form)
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
        className="bg-white rounded-lg shadow-xl w-full max-w-md p-6"
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-xl font-semibold text-gray-900">编辑学年 {year.name}</h2>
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
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                开始日期 <span className="text-red-500">*</span>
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
                结束日期 <span className="text-red-500">*</span>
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

          <div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={form.is_current}
                onChange={(e) => setForm((f) => ({ ...f, is_current: e.target.checked }))}
                className="w-4 h-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
              />
              设为当前学年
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

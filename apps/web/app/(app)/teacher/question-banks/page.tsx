'use client'

/**
 * Teacher Question Banks — /teacher/question-banks
 * G-lms-foundation-patch.md Phase 1 & 3
 */

import { useEffect, useState, useCallback } from 'react'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import { Plus, BookOpen, X, AlertTriangle, Trash2 } from 'lucide-react'
import { lmsApi } from '@/lib/api/lms'
import { useRouter } from 'next/navigation'
import type { Course } from '@/lib/types/lms'

const TWEEN = { type: 'tween', ease: [0, 0, 0.2, 1], duration: 0.22 } as const

interface QuestionBank {
  question_bank_id: string
  name: string
  description: string | null
  visibility: string
  question_count: number
  created_at: string
}

export default function QuestionBanksPage() {
  const reduced = useReducedMotion()
  const router = useRouter()
  const [banks, setBanks] = useState<QuestionBank[]>([])
  const [loading, setLoading] = useState(true)
  const [showCreate, setShowCreate] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/lms/question-banks', { credentials: 'include' })
      if (!res.ok) throw new Error('Failed to load')
      const data = await res.json()
      setBanks(data.data || [])
    } catch {
      setBanks([])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  const handleDelete = async (id: string, name: string) => {
    if (!confirm(`确认删除题库"${name}"？`)) return
    try {
      const res = await fetch(`/api/lms/question-banks/${id}`, { method: 'DELETE', credentials: 'include' })
      const data = await res.json()
      if (data.deleted === false) {
        alert(data.message || '题库中有题目已被引用')
      }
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
        <h1 className="text-2xl font-semibold text-gray-900">题库管理</h1>
        <button
          onClick={() => setShowCreate(true)}
          className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded-md hover:bg-blue-700 transition-colors"
        >
          <Plus size={16} />
          创建题库
        </button>
      </div>

      {banks.length === 0 ? (
        <div className="text-center py-12 bg-gray-50 rounded-lg border border-gray-200">
          <BookOpen size={48} className="mx-auto text-gray-400 mb-4" />
          <h3 className="text-lg font-medium text-gray-900 mb-2">尚未创建题库</h3>
          <p className="text-sm text-gray-600 mb-4">
            题库用于组织和管理题目，可用于智能组卷和练习推送。
          </p>
          <button
            onClick={() => setShowCreate(true)}
            className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded-md hover:bg-blue-700"
          >
            <Plus size={16} />
            创建第一个题库
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {banks.map((bank) => (
            <motion.div
              key={bank.question_bank_id}
              layout
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={TWEEN}
              className="bg-white border border-gray-200 rounded-lg p-4 hover:border-gray-300 transition-colors cursor-pointer"
              onClick={() => router.push(`/teacher/question-banks/${bank.question_bank_id}`)}
            >
              <div className="flex items-start justify-between">
                <div className="flex-1">
                  <h3 className="text-lg font-semibold text-gray-900 mb-1">{bank.name}</h3>
                  {bank.description && (
                    <p className="text-sm text-gray-600 mb-2">{bank.description}</p>
                  )}
                  <div className="flex items-center gap-4 text-sm text-gray-500">
                    <span>{bank.question_count} 道题目</span>
                    <span className="capitalize">{bank.visibility === 'private' ? '个人' : bank.visibility === 'course' ? '课程' : '公开'}</span>
                    <span>{new Date(bank.created_at).toLocaleDateString()}</span>
                  </div>
                </div>
                <button
                  onClick={(e) => {
                    e.stopPropagation()
                    handleDelete(bank.question_bank_id, bank.name)
                  }}
                  className="p-1.5 text-red-600 hover:bg-red-50 rounded transition-colors"
                  title="删除题库"
                >
                  <Trash2 size={16} />
                </button>
              </div>
            </motion.div>
          ))}
        </div>
      )}

      <AnimatePresence>
        {showCreate && (
          <CreateBankModal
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

function CreateBankModal({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const reduced = useReducedMotion()
  const [form, setForm] = useState({
    name: '',
    description: '',
    visibility: 'private',
    course_id: '',
  })
  const [courses, setCourses] = useState<Course[]>([])
  const [isPending, setIsPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    async function loadCourses() {
      try {
        const res = await lmsApi.getCourses()
        setCourses(res)
      } catch {
        setCourses([])
      }
    }
    loadCourses()
  }, [])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)

    if (form.visibility === 'course' && !form.course_id) {
      setError('课程共享模式下必须选择课程')
      return
    }

    setIsPending(true)
    try {
      const payload: any = {
        name: form.name,
        description: form.description || null,
        visibility: form.visibility,
      }
      if (form.visibility === 'course') {
        payload.course_id = form.course_id
      }

      await fetch('/api/lms/question-banks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(payload),
      })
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
          <h2 className="text-xl font-semibold text-gray-900">创建题库</h2>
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
              题库名称 <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="Python基础题库"
              required
              className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">描述</label>
            <textarea
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              placeholder="可选"
              rows={3}
              className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">可见范围</label>
            <div className="space-y-2">
              {[
                { value: 'private', label: '个人', desc: '仅自己可见' },
                { value: 'course', label: '课程共享', desc: '课程内教师可见' },
                { value: 'shared', label: '公开', desc: '所有教师可见' },
              ].map((opt) => (
                <label
                  key={opt.value}
                  className={`flex items-start gap-3 p-3 border rounded-md cursor-pointer transition-colors ${
                    form.visibility === opt.value
                      ? 'border-blue-500 bg-blue-50'
                      : 'border-gray-200 hover:border-gray-300'
                  }`}
                >
                  <input
                    type="radio"
                    name="visibility"
                    value={opt.value}
                    checked={form.visibility === opt.value}
                    onChange={(e) => setForm((f) => ({ ...f, visibility: e.target.value }))}
                    className="mt-0.5"
                  />
                  <div className="flex-1">
                    <div className="font-medium text-sm text-gray-900">{opt.label}</div>
                    <div className="text-xs text-gray-600">{opt.desc}</div>
                  </div>
                </label>
              ))}
            </div>
          </div>

          {form.visibility === 'course' && (
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                关联课程 <span className="text-red-500">*</span>
              </label>
              <select
                value={form.course_id}
                onChange={(e) => setForm((f) => ({ ...f, course_id: e.target.value }))}
                required
                className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
              >
                <option value="">请选择课程</option>
                {courses.map((course) => (
                  <option key={course.id} value={course.id}>
                    {course.name}
                  </option>
                ))}
              </select>
            </div>
          )}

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

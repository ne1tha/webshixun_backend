'use client'

/**
 * Teacher Question Bank Detail — /teacher/question-banks/[id]
 * G-lms-foundation-patch.md Phase 3 GET /question-banks/{id}/questions
 */

import { useEffect, useState, useCallback } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import { Plus, ChevronLeft, Filter, Search } from 'lucide-react'
import { QuestionEditor } from '@/components/teacher/QuestionEditor'

const TWEEN = { type: 'tween', ease: [0, 0, 0.2, 1], duration: 0.22 } as const

type QuestionType = 'single_choice' | 'multiple_choice' | 'true_false' | 'fill_blank' | 'short_answer' | 'code' | 'essay' | 'matching' | 'ordering' | 'file_upload'

interface Question {
  question_id: string
  question_type: QuestionType
  title: string
  content_json?: any
  difficulty_score: number | null
  knowledge_concept_ids?: string[]
  status: string
  source: 'manual' | 'ai_generated' | 'ai_assisted'
  is_in_use: boolean
  created_at: string
  explanation_md?: string
}

interface QuestionBank {
  question_bank_id: string
  name: string
  description: string | null
  question_count: number
}

const QUESTION_TYPE_LABELS: Record<string, string> = {
  single_choice: '单选',
  multiple_choice: '多选',
  true_false: '判断',
  fill_blank: '填空',
  short_answer: '简答',
  code: '编程',
  essay: '论述',
  matching: '匹配',
  ordering: '排序',
  file_upload: '文件提交',
}

const STATUS_LABELS: Record<string, string> = {
  draft: '草稿',
  active: '启用',
  deprecated: '废弃',
}

export default function QuestionBankDetailPage() {
  const params = useParams()
  const router = useRouter()
  const reduced = useReducedMotion()
  const bankId = params.id as string

  const [bank, setBank] = useState<QuestionBank | null>(null)
  const [questions, setQuestions] = useState<Question[]>([])
  const [loading, setLoading] = useState(true)
  const [typeFilter, setTypeFilter] = useState<string>('')
  const [statusFilter, setStatusFilter] = useState<string>('')
  const [showEditor, setShowEditor] = useState(false)
  const [editingQuestion, setEditingQuestion] = useState<Question | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const bankRes = await fetch(`/api/lms/question-banks/${bankId}`, { credentials: 'include' })
      if (!bankRes.ok) throw new Error('Failed to load bank')
      const bankData = await bankRes.json()
      setBank(bankData)

      const params = new URLSearchParams()
      if (typeFilter) params.set('question_type', typeFilter)
      if (statusFilter) params.set('status', statusFilter)
      const questionsRes = await fetch(
        `/api/lms/question-banks/${bankId}/questions?${params}`,
        { credentials: 'include' }
      )
      if (!questionsRes.ok) throw new Error('Failed to load questions')
      const questionsData = await questionsRes.json()
      setQuestions(questionsData.data || [])
    } catch (err) {
      console.error(err)
      setQuestions([])
    } finally {
      setLoading(false)
    }
  }, [bankId, typeFilter, statusFilter])

  useEffect(() => {
    load()
  }, [load])

  const handleCreate = () => {
    setEditingQuestion(null)
    setShowEditor(true)
  }

  const handleEdit = (question: Question) => {
    setEditingQuestion(question)
    setShowEditor(true)
  }

  const handleDelete = async (id: string) => {
    if (!confirm('确认删除该题目？')) return
    try {
      const res = await fetch(`/api/lms/questions/${id}`, {
        method: 'DELETE',
        credentials: 'include',
      })
      const data = await res.json()
      if (data.is_in_use) {
        alert(data.message)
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
        <div className="h-8 w-64 bg-gray-100 animate-pulse rounded" />
        <div className="h-12 bg-gray-100 animate-pulse rounded" />
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-20 bg-gray-100 animate-pulse rounded" />
        ))}
      </div>
    )
  }

  if (!bank) {
    return (
      <div className="p-6">
        <p className="text-red-600">题库不存在或无权访问</p>
      </div>
    )
  }

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <button
            onClick={() => router.push('/teacher/question-banks')}
            className="p-2 hover:bg-gray-100 rounded-md transition-colors"
          >
            <ChevronLeft size={20} className="text-gray-600" />
          </button>
          <div>
            <h1 className="text-2xl font-semibold text-gray-900">{bank.name}</h1>
            {bank.description && (
              <p className="text-sm text-gray-600 mt-1">{bank.description}</p>
            )}
          </div>
        </div>
        <button
          onClick={handleCreate}
          className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded-md hover:bg-blue-700 transition-colors"
        >
          <Plus size={16} />
          新增题目
        </button>
      </div>

      <div className="flex items-center gap-4">
        <div className="flex items-center gap-2">
          <Filter size={16} className="text-gray-500" />
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="border border-gray-300 rounded-md px-3 py-1.5 text-sm focus:outline-none focus:border-blue-500"
          >
            <option value="">全部题型</option>
            {Object.entries(QUESTION_TYPE_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="border border-gray-300 rounded-md px-3 py-1.5 text-sm focus:outline-none focus:border-blue-500"
        >
          <option value="">全部状态</option>
          {Object.entries(STATUS_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>

      {questions.length === 0 ? (
        <div className="text-center py-12 bg-gray-50 rounded-lg border border-gray-200">
          <Search size={48} className="mx-auto text-gray-400 mb-4" />
          <h3 className="text-lg font-medium text-gray-900 mb-2">暂无题目</h3>
          <p className="text-sm text-gray-600 mb-4">点击"新增题目"开始创建</p>
        </div>
      ) : (
        <div className="bg-white border border-gray-200 rounded-lg overflow-hidden">
          <table className="w-full">
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-700 uppercase">
                  序号
                </th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-700 uppercase">
                  题型
                </th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-700 uppercase">
                  题干
                </th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-700 uppercase">
                  难度
                </th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-700 uppercase">
                  状态
                </th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-700 uppercase">
                  操作
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {questions.map((q, idx) => (
                <motion.tr
                  key={q.question_id}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={reduced ? { duration: 0 } : TWEEN}
                  className="hover:bg-gray-50 transition-colors"
                >
                  <td className="px-4 py-3 text-sm text-gray-900">{idx + 1}</td>
                  <td className="px-4 py-3 text-sm text-gray-700">
                    <span className="inline-flex items-center px-2 py-1 rounded-md bg-blue-50 text-blue-700 text-xs font-medium">
                      {QUESTION_TYPE_LABELS[q.question_type] || q.question_type}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-sm text-gray-900">
                    {q.title.slice(0, 30)}
                    {q.title.length > 30 && '...'}
                  </td>
                  <td className="px-4 py-3 text-sm text-gray-700">
                    {q.difficulty_score !== null
                      ? (q.difficulty_score * 100).toFixed(0) + '%'
                      : '未评估'}
                  </td>
                  <td className="px-4 py-3 text-sm">
                    <span
                      className={`inline-flex items-center px-2 py-1 rounded-md text-xs font-medium ${
                        q.status === 'active'
                          ? 'bg-green-50 text-green-700'
                          : q.status === 'draft'
                          ? 'bg-gray-100 text-gray-700'
                          : 'bg-yellow-50 text-yellow-700'
                      }`}
                    >
                      {STATUS_LABELS[q.status] || q.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-sm">
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => handleEdit(q)}
                        className="text-blue-600 hover:text-blue-700 font-medium"
                      >
                        编辑
                      </button>
                      <button
                        onClick={() => handleDelete(q.question_id)}
                        className="text-red-600 hover:text-red-700 font-medium"
                      >
                        删除
                      </button>
                    </div>
                  </td>
                </motion.tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <AnimatePresence>
        {showEditor && (
          <QuestionEditor
            bankId={bankId}
            question={editingQuestion}
            onClose={() => {
              setShowEditor(false)
              setEditingQuestion(null)
            }}
            onSave={() => {
              load()
            }}
          />
        )}
      </AnimatePresence>
    </div>
  )
}

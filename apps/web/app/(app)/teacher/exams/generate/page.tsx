'use client'

/**
 * /teacher/exams/generate — 智能组卷入口页
 *
 * Calls POST /exam/generate (lms-api.yaml §590)
 * Supports mode: manual | random | intelligent, KC filter, difficulty range, question types.
 *
 * Design constraints (design/goals/E2-teacher-flow.md §场景5):
 *  - Teacher selects KC set + difficulty range → system proposes question list
 *  - Framer Motion: tween for system-initiated reveals, spring for user interactions
 *  - No励志 empty states; zero padding with specific next action
 */

import { useEffect, useState, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import { BarChart3 } from 'lucide-react'
import { useUserStore } from '@/lib/store'
import { lmsApi } from '@/lib/api/lms'
import type { Course } from '@/lib/types/lms'

type ExamMode = 'manual' | 'random' | 'intelligent'
type QuestionType = 'mcq' | 'fill' | 'code' | 'short_answer'
type BloomLevel = 'remember' | 'understand' | 'apply' | 'analyze' | 'evaluate' | 'create'

const MODE_LABELS: Record<ExamMode, string> = {
  manual: '手动选题',
  random: '随机抽题',
  intelligent: '智能组卷（推荐）',
}
const MODE_DESCRIPTIONS: Record<ExamMode, string> = {
  manual: '从题库中手动选择每道题目。适合精确控制题目内容。',
  random: '按条件随机抽取。适合快速生成练习测验。',
  intelligent: 'AI 依据班级知识点掌握情况自动权重抽题，优先补齐薄弱知识点。',
}

const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  mcq: '选择题',
  fill: '填空题',
  code: '编程题',
  short_answer: '简答题',
}

const BLOOM_LABEL: Record<BloomLevel, string> = {
  remember: '记忆',
  understand: '理解',
  apply: '应用',
  analyze: '分析',
  evaluate: '评估',
  create: '创造',
}

/** Map IRT b-parameter (difficulty) to a human-readable label for teachers */
function irtDifficultyLabel(b: number): string {
  if (b < -1) return '极易'
  if (b < 0) return '容易'
  if (b < 0.5) return '中等'
  if (b < 1.5) return '较难'
  return '极难'
}

interface GeneratedQuestion {
  question_id: string
  type: string
  content: string
  kc_id: string
  difficulty_b: number
  bloom_level: BloomLevel
  /** Full question text — same as content, exposed separately for edit UX clarity */
  options?: string[]
  answer?: string
}

interface GenerateResult {
  exam_id: string
  questions: GeneratedQuestion[]
}

// ── Question Bank (manual mode) ────────────────────────────────────────────
// Fetches available questions from the question bank for manual selection.
// API: GET /exam/question-bank?course_id=&type=&bloom_level= (lms-api.yaml)
interface BankQuestion {
  question_id: string
  type: string
  content: string
  difficulty_b: number
  bloom_level: BloomLevel
  kc_id: string
}

interface QuestionBankBrowserProps {
  courseId: string
  selectedTypes: Set<QuestionType>
  selectedIds: Set<string>
  onToggle: (q: BankQuestion) => void
}

function QuestionBankBrowser({ courseId, selectedTypes, selectedIds, onToggle }: QuestionBankBrowserProps) {
  const [questions, setQuestions] = useState<BankQuestion[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')

  useEffect(() => {
    if (!courseId) return
    setLoading(true)
    setError(null)
    const params = new URLSearchParams({ course_id: courseId })
    if (selectedTypes.size > 0) {
      Array.from(selectedTypes).forEach((t) => params.append('type', t))
    }
    fetch(`/api/lms/exam/question-bank?${params.toString()}`, { credentials: 'include' })
      .then((r) => r.ok ? r.json() as Promise<{ questions: BankQuestion[] }> : Promise.reject(r.status))
      .then((data) => setQuestions(data.questions ?? []))
      .catch(() => setError('题库加载失败，请稍后重试'))
      .finally(() => setLoading(false))
  }, [courseId, selectedTypes])

  const filtered = questions.filter((q) =>
    !search || q.content.toLowerCase().includes(search.toLowerCase())
  )

  if (loading) {
    return (
      <div className="animate-pulse space-y-2">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-10 rounded bg-gray-100" />
        ))}
      </div>
    )
  }
  if (error) {
    return <p className="text-xs text-red-600">{error}</p>
  }
  if (filtered.length === 0) {
    return (
      <div className="rounded border border-dashed border-gray-200 p-4 text-center">
        <p className="text-xs text-gray-500">
          {questions.length === 0 ? '题库暂无符合条件的题目' : '没有匹配搜索的题目'}
        </p>
      </div>
    )
  }

  return (
    <div className="space-y-2">
      <input
        type="search"
        placeholder="搜索题目内容…"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        className="w-full rounded border border-gray-200 px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-orange-500"
        aria-label="搜索题目"
      />
      <p className="text-xs text-gray-400">
        已选 {selectedIds.size} 题 · 共 {filtered.length} 题可选
      </p>
      <ul className="max-h-64 overflow-y-auto divide-y rounded border border-gray-200">
        {filtered.map((q) => {
          const selected = selectedIds.has(q.question_id)
          return (
            <li key={q.question_id}>
              <button
                type="button"
                onClick={() => onToggle(q)}
                aria-pressed={selected}
                className={`flex w-full items-start gap-3 px-3 py-2.5 text-left transition-colors text-xs ${
                  selected ? 'bg-orange-50' : 'hover:bg-gray-50'
                }`}
              >
                <span className={`mt-0.5 h-4 w-4 shrink-0 rounded border-2 flex items-center justify-center transition-colors ${
                  selected ? 'border-orange-500 bg-orange-500' : 'border-gray-300'
                }`} aria-hidden="true">
                  {selected && (
                    <svg className="h-2.5 w-2.5 text-white" viewBox="0 0 20 20" fill="currentColor">
                      <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                    </svg>
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 mb-0.5">
                    <span className="rounded bg-gray-100 px-1 py-0.5 text-[10px]">
                      {QUESTION_TYPE_LABELS[q.type as QuestionType] ?? '未知题型'}
                    </span>
                    <span className="rounded bg-blue-50 text-blue-700 px-1 py-0.5 text-[10px]">
                      {BLOOM_LABEL[q.bloom_level] ?? '未知'}
                    </span>
                    <span className="text-[10px] text-gray-400">难度：{irtDifficultyLabel(q.difficulty_b)}</span>
                  </div>
                  <p className="text-gray-800 leading-snug line-clamp-2">{q.content}</p>
                </div>
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

// ── Motion tokens ─────────────────────────────────────────────────────────
const tweenReveal = { type: 'tween' as const, ease: 'easeOut' as const, duration: 0.18 }

interface CompletedExam {
  exam_id: string
  exam_title: string
  course_id: string
  course_name: string
  total_students: number
  graded_count: number
  total_count: number
  created_at: string
}

export default function ExamGeneratePage() {
  const router = useRouter()
  const user = useUserStore((s) => s.user)
  const prefersReduced = useReducedMotion()

  const [courses, setCourses] = useState<Course[]>([])
  const [courseId, setCourseId] = useState<string>('')
  const [mode, setMode] = useState<ExamMode>('intelligent')
  const [totalQuestions, setTotalQuestions] = useState<number>(10)
  const [diffMin, setDiffMin] = useState<number>(0.0)
  const [diffMax, setDiffMax] = useState<number>(1.0)
  const [selectedTypes, setSelectedTypes] = useState<Set<QuestionType>>(new Set(['mcq', 'code']))

  const [result, setResult] = useState<GenerateResult | null>(null)
  const [generating, setGenerating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Per-question editing: maps question_id → edited content string
  const [editedContent, setEditedContent] = useState<Record<string, string>>({})
  // Manual mode: selected question ids from the bank
  const [manualSelectedIds, setManualSelectedIds] = useState<Set<string>>(new Set())
  const [manualSelectedQuestions, setManualSelectedQuestions] = useState<GeneratedQuestion[]>([])
  // Completed exams for quick access
  const [completedExams, setCompletedExams] = useState<CompletedExam[]>([])
  const [loadingExams, setLoadingExams] = useState(false)

  // Guard: teacher/admin only
  useEffect(() => {
    if (!user) return
    if (user.role !== 'teacher' && user.role !== 'admin') {
      router.replace('/dashboard')
    }
  }, [user, router])

  useEffect(() => {
    if (!user) return
    lmsApi.getCourses()
      .then((cs) => {
        setCourses(cs)
        if (cs[0]) setCourseId(cs[0].id)
      })
      .catch(() => setError('加载课程失败'))

    // Load completed exams
    setLoadingExams(true)
    lmsApi.getExamList(user.id)
      .then((exams) => setCompletedExams(exams))
      .catch(() => setCompletedExams([]))
      .finally(() => setLoadingExams(false))
  }, [user])

  const toggleType = useCallback((qt: QuestionType) => {
    setSelectedTypes((prev) => {
      const next = new Set(prev)
      if (next.has(qt)) {
        if (next.size <= 1) return prev // keep at least one type selected
        next.delete(qt)
      } else {
        next.add(qt)
      }
      return next
    })
  }, [])

  const toggleManualQuestion = useCallback((q: { question_id: string; type: string; content: string; difficulty_b: number; bloom_level: BloomLevel; kc_id: string }) => {
    setManualSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(q.question_id)) {
        next.delete(q.question_id)
        setManualSelectedQuestions((qs) => qs.filter((x) => x.question_id !== q.question_id))
      } else {
        next.add(q.question_id)
        setManualSelectedQuestions((qs) => [...qs, { ...q }])
      }
      return next
    })
  }, [])

  const handleGenerate = useCallback(async (e: React.FormEvent) => {
    e.preventDefault()
    if (!courseId) return

    // Manual mode: call generateExam to persist the exam and receive a real server UUID.
    // A fake client-side exam_id would cause startExamSession to 404 when students open the exam.
    if (mode === 'manual') {
      if (manualSelectedQuestions.length === 0) {
        setError('手动模式：请从题库中选择至少一道题目')
        return
      }
      setGenerating(true)
      setError(null)
      setResult(null)
      setEditedContent({})
      try {
        const data = await lmsApi.generateExam({
          course_id: courseId,
          mode: 'manual',
          question_types: Array.from(selectedTypes),
          total_questions: manualSelectedQuestions.length,
        })
        // Preserve the teacher's selection order and question content in the preview,
        // using the server-issued exam_id so downstream session creation works.
        setResult({
          exam_id: data.exam_id,
          questions: manualSelectedQuestions,
        })
      } catch (err) {
        const e = err as { status?: number }
        if (e?.status === 403) {
          setError('无权限：仅教师可生成考卷')
        } else {
          setError('组卷失败，请稍后重试')
        }
      } finally {
        setGenerating(false)
      }
      return
    }

    if (totalQuestions < 1 || totalQuestions > 100) {
      setError('题目数量需在 1–100 之间')
      return
    }
    if (diffMin > diffMax) {
      setError('难度下限不能大于上限')
      return
    }
    setGenerating(true)
    setError(null)
    setResult(null)
    setEditedContent({})
    try {
      const data = await lmsApi.generateExam({
        course_id: courseId,
        mode,
        difficulty_range: { min: diffMin, max: diffMax },
        question_types: Array.from(selectedTypes),
        total_questions: totalQuestions,
      })
      setResult(data)
    } catch (err) {
      const e = err as { status?: number }
      if (e?.status === 422) {
        setError('题库中符合条件的题目数量不足，请放宽筛选条件后重试')
      } else if (e?.status === 403) {
        setError('无权限：仅教师可生成考卷')
      } else {
        setError('组卷失败，请稍后重试')
      }
    } finally {
      setGenerating(false)
    }
  }, [courseId, mode, totalQuestions, diffMin, diffMax, selectedTypes, manualSelectedQuestions])

  return (
    <section className="mx-auto max-w-6xl px-4 py-8">
      {/* Breadcrumb */}
      <nav aria-label="面包屑" className="mb-4 flex items-center gap-1.5 text-sm text-gray-400">
        <Link href="/teacher/dashboard" className="hover:text-gray-700">教师首页</Link>
        <span aria-hidden="true">/</span>
        <span className="text-gray-700">智能组卷</span>
      </nav>

      <div className="mb-8 flex items-start justify-between gap-6">
        <div>
          <h1 className="mb-2 text-2xl font-bold text-gray-900">智能组卷</h1>
          <p className="text-sm text-gray-500">
            选择组卷模式、知识点范围和题目类型，系统将从题库中按条件生成考卷预览。
          </p>
        </div>
        {completedExams.length > 0 && (
          <Link
            href="#completed-exams"
            className="shrink-0 text-sm text-orange-600 hover:text-orange-700 flex items-center gap-1"
          >
            <BarChart3 className="h-4 w-4" />
            查看已创建的考试
          </Link>
        )}
      </div>

      <form onSubmit={handleGenerate} className="flex flex-col gap-6">
        {/* Course selector */}
        <fieldset className="rounded-lg border bg-white p-4 shadow-sm">
          <legend className="mb-2 text-sm font-semibold text-gray-700">目标课程</legend>
          {courses.length === 0 && (
            <p className="text-sm text-gray-400">暂无可用课程。</p>
          )}
          <select
            value={courseId}
            onChange={(e) => setCourseId(e.target.value)}
            required
            disabled={courses.length === 0}
            className="w-full rounded-md border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500 disabled:bg-gray-50 disabled:text-gray-400"
          >
            <option value="" disabled>选择课程</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </fieldset>

        {/* Mode selector */}
        <fieldset className="rounded-lg border bg-white p-4 shadow-sm">
          <legend className="mb-3 text-sm font-semibold text-gray-700">组卷模式</legend>
          <div className="flex flex-col gap-2">
            {(Object.keys(MODE_LABELS) as ExamMode[]).map((m) => (
              <label
                key={m}
                className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors ${
                  mode === m ? 'border-orange-400 bg-orange-50' : 'border-gray-200 hover:bg-gray-50'
                }`}
              >
                <input
                  type="radio"
                  name="mode"
                  value={m}
                  checked={mode === m}
                  onChange={() => setMode(m)}
                  className="mt-0.5 accent-orange-500"
                />
                <div>
                  <p className="text-sm font-medium text-gray-800">{MODE_LABELS[m]}</p>
                  <p className="mt-0.5 text-xs text-gray-500">{MODE_DESCRIPTIONS[m]}</p>
                </div>
              </label>
            ))}
          </div>
        </fieldset>

        {/* Manual mode: question bank picker */}
        {mode === 'manual' && courseId && (
          <fieldset className="rounded-lg border bg-white p-4 shadow-sm">
            <legend className="mb-3 text-sm font-semibold text-gray-700">从题库选题</legend>
            <QuestionBankBrowser
              courseId={courseId}
              selectedTypes={selectedTypes}
              selectedIds={manualSelectedIds}
              onToggle={toggleManualQuestion}
            />
          </fieldset>
        )}

        {/* Question count + difficulty — hidden in manual mode */}
        {mode !== 'manual' && (
          <fieldset className="rounded-lg border bg-white p-4 shadow-sm">
            <legend className="mb-3 text-sm font-semibold text-gray-700">题目数量与难度</legend>
            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="total-q" className="mb-1 block text-xs text-gray-600">题目总数（1–100）</label>
                <input
                  id="total-q"
                  type="number"
                  min={1}
                  max={100}
                  value={totalQuestions}
                  onChange={(e) => setTotalQuestions(Number(e.target.value))}
                  className="w-full rounded-md border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
                />
              </div>
              <div>
                <label htmlFor="diff-min" className="mb-1 block text-xs text-gray-600">难度下限（0–1）</label>
                <input
                  id="diff-min"
                  type="number"
                  min={0}
                  max={1}
                  step={0.1}
                  value={diffMin}
                  onChange={(e) => setDiffMin(Number(e.target.value))}
                  className="w-full rounded-md border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
                />
              </div>
              <div>
                <label htmlFor="diff-max" className="mb-1 block text-xs text-gray-600">难度上限（0–1）</label>
                <input
                  id="diff-max"
                  type="number"
                  min={0}
                  max={1}
                  step={0.1}
                  value={diffMax}
                  onChange={(e) => setDiffMax(Number(e.target.value))}
                  className="w-full rounded-md border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
                />
              </div>
            </div>
          </fieldset>
        )}

        {/* Question types */}
        <fieldset className="rounded-lg border bg-white p-4 shadow-sm">
          <legend className="mb-3 text-sm font-semibold text-gray-700">题目类型（至少选一种）</legend>
          <div className="flex flex-wrap gap-2">
            {(Object.keys(QUESTION_TYPE_LABELS) as QuestionType[]).map((qt) => (
              <button
                key={qt}
                type="button"
                onClick={() => toggleType(qt)}
                aria-pressed={selectedTypes.has(qt)}
                className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                  selectedTypes.has(qt)
                    ? 'border-orange-400 bg-orange-50 text-orange-700'
                    : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50'
                }`}
              >
                {QUESTION_TYPE_LABELS[qt]}
              </button>
            ))}
          </div>
        </fieldset>

        {error && (
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={generating || !courseId || (mode === 'manual' && manualSelectedIds.size === 0)}
          className="flex items-center justify-center gap-2 rounded-lg bg-orange-500 px-6 py-3 text-sm font-semibold text-white hover:bg-orange-600 disabled:cursor-not-allowed disabled:opacity-60 transition-colors"
        >
          {generating && (
            <span className="h-4 w-4 rounded-full border-2 border-white border-t-transparent animate-spin" aria-hidden="true" />
          )}
          {mode === 'manual'
            ? `确认选题（已选 ${manualSelectedIds.size} 题）`
            : generating ? '组卷中…' : '生成考卷预览'
          }
        </button>
      </form>

      {/* Generated result */}
      <AnimatePresence>
        {result && (
          <motion.div
            key="result"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            transition={prefersReduced ? { duration: 0 } : tweenReveal}
            className="mt-8 rounded-lg border bg-white shadow-sm overflow-hidden"
          >
            <div className="border-b px-4 py-3 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-gray-800">组卷预览</h2>
                <p className="text-xs text-gray-500 mt-0.5">
                  共 {result.questions.length} 题 · 考卷 ID：
                  <code className="font-mono text-gray-700">{result.exam_id.slice(0, 8)}…</code>
                </p>
              </div>
              <p className="text-xs text-gray-400">
                确认后在课程任务管理中发布此考卷
              </p>
            </div>
            <div className="divide-y">
              {result.questions.map((q, idx) => {
                const currentContent = editedContent[q.question_id] ?? q.content
                const isEditing = q.question_id in editedContent && editedContent[q.question_id] !== q.content
                return (
                  <div key={q.question_id} className="px-4 py-4">
                    <div className="flex items-start justify-between gap-3 mb-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-medium text-gray-700">Q{idx + 1}</span>
                        <span className="rounded bg-gray-100 px-1.5 py-0.5 text-xs">
                          {QUESTION_TYPE_LABELS[q.type as QuestionType] ?? '未知题型'}
                        </span>
                        <span className="rounded bg-blue-50 text-blue-700 px-1.5 py-0.5 text-xs">
                          {BLOOM_LABEL[q.bloom_level] ?? '未知'}
                        </span>
                        <span className="text-xs text-gray-400">难度：{irtDifficultyLabel(q.difficulty_b)}</span>
                        {isEditing && (
                          <span className="text-xs text-orange-600 font-medium">已编辑</span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          if (isEditing) {
                            // Reset to original
                            setEditedContent((prev) => {
                              const next = { ...prev }
                              delete next[q.question_id]
                              return next
                            })
                          } else {
                            setEditedContent((prev) => ({ ...prev, [q.question_id]: q.content }))
                          }
                        }}
                        className="shrink-0 text-xs text-orange-600 hover:underline"
                        aria-label={isEditing ? `重置题目 Q${idx + 1}` : `编辑题目 Q${idx + 1}`}
                      >
                        {isEditing ? '重置' : '编辑题目'}
                      </button>
                    </div>
                    {/* Full question text: editable textarea when editing, pre-wrap when not */}
                    {isEditing ? (
                      <textarea
                        value={currentContent}
                        onChange={(e) =>
                          setEditedContent((prev) => ({ ...prev, [q.question_id]: e.target.value }))
                        }
                        rows={4}
                        aria-label={`题目 Q${idx + 1} 内容`}
                        className="w-full rounded border border-orange-200 px-3 py-2 text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-orange-500 resize-y"
                      />
                    ) : (
                      <p className="text-sm text-gray-800 leading-relaxed whitespace-pre-wrap">
                        {currentContent}
                      </p>
                    )}
                  </div>
                )
              })}
            </div>
            <div className="border-t px-4 py-3 bg-gray-50 flex items-center justify-between gap-3 flex-wrap">
              <p className="text-xs text-gray-500">
                此为预览，尚未发布。创建任务时选择"考试"类型，并关联此考卷 ID：
                <code className="font-mono ml-1">{result.exam_id}</code>
              </p>
              <div className="flex items-center gap-2">
                <Link
                  href={`/teacher/exams/${result.exam_id}/monitor`}
                  className="shrink-0 rounded-md border border-orange-600 bg-white px-4 py-2 text-xs font-semibold text-orange-600 hover:bg-orange-50 transition-colors"
                >
                  开始监考
                </Link>
                <Link
                  href="/teacher/tasks"
                  className="shrink-0 rounded-md bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 transition-colors"
                >
                  查看考试任务 →
                </Link>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Completed Exams Quick Access */}
      <div id="completed-exams" className="mt-12">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-gray-900">已创建的考试</h2>
          {loadingExams && (
            <div className="h-4 w-4 animate-spin rounded-full border-2 border-orange-500 border-t-transparent" />
          )}
        </div>

        {!loadingExams && completedExams.length === 0 && (
          <div className="rounded-lg border border-dashed border-gray-300 bg-gray-50 px-6 py-8 text-center">
            <p className="text-sm text-gray-600 mb-2">暂无已创建的考试</p>
            <p className="text-xs text-gray-500">
              生成考卷后，可在此快速访问批改和数据分析页面
            </p>
          </div>
        )}

        {completedExams.length > 0 && (
          <div className="grid gap-4 md:grid-cols-2">
            {completedExams.map((exam) => {
              const allGraded = exam.graded_count === exam.total_count && exam.total_count > 0
              const gradingProgress = exam.total_count > 0
                ? Math.round((exam.graded_count / exam.total_count) * 100)
                : 0

              return (
                <div
                  key={exam.exam_id}
                  className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm hover:shadow-md transition-shadow"
                >
                  <div className="mb-3">
                    <div className="flex items-start justify-between gap-2 mb-1">
                      <h3 className="text-sm font-semibold text-gray-900 line-clamp-1">
                        {exam.exam_title}
                      </h3>
                      {allGraded && (
                        <Link
                          href={`/teacher/exams/${exam.exam_id}/analytics`}
                          className="shrink-0 rounded-md p-1.5 text-orange-600 hover:bg-orange-50 transition-colors"
                          aria-label={`查看 ${exam.exam_title} 数据分析`}
                          title="查看数据分析"
                        >
                          <BarChart3 className="h-4 w-4" />
                        </Link>
                      )}
                    </div>
                    <p className="text-xs text-gray-500">
                      {exam.course_name} · {exam.total_students} 名学生
                    </p>
                  </div>

                  {/* Progress bar */}
                  <div className="mb-3">
                    <div className="flex items-center justify-between text-xs text-gray-600 mb-1">
                      <span>批改进度</span>
                      <span>{gradingProgress}%</span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-gray-100 overflow-hidden">
                      <div
                        className={`h-full transition-all duration-300 ${
                          allGraded ? 'bg-green-500' : 'bg-orange-500'
                        }`}
                        style={{ width: `${gradingProgress}%` }}
                      />
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex items-center gap-2">
                    <Link
                      href={`/teacher/exams/${exam.exam_id}/grade`}
                      className="flex-1 rounded-md border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 text-center transition-colors"
                    >
                      批改
                    </Link>
                    <Link
                      href={`/teacher/exams/${exam.exam_id}/analytics`}
                      className={`flex-1 rounded-md px-3 py-1.5 text-xs font-medium text-center transition-colors ${
                        allGraded
                          ? 'bg-orange-600 text-white hover:bg-orange-700'
                          : 'bg-gray-100 text-gray-500 cursor-not-allowed'
                      }`}
                      aria-disabled={!allGraded}
                      title={allGraded ? '查看数据分析' : '批改完成后可查看'}
                    >
                      数据分析
                    </Link>
                  </div>

                  <p className="mt-2 text-xs text-gray-400">
                    创建于 {new Date(exam.created_at).toLocaleDateString('zh-CN')}
                  </p>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </section>
  )
}

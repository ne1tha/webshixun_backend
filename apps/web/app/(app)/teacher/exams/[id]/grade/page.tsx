'use client'

import { use, useEffect, useState, useCallback } from 'react'
import { useUserStore } from '@/lib/store'
import { lmsApi } from '@/lib/api/lms'
import { notFound } from 'next/navigation'
import type { ExamGradingOverview, QuestionGradingProgress, AnonymizedSubmission, QuestionType } from '@/lib/types/lms'

// ── QuestionCard with delegation controls ──────────────────────────────────
function QuestionCard({
  question,
  graders,
  onAssign,
  onRevoke,
  onExpand,
}: {
  question: QuestionGradingProgress
  graders: Array<{ id: string; name: string }>
  onAssign: (questionId: string, graderId: string) => void
  onRevoke: (questionId: string) => void
  onExpand: (questionId: string) => void
}) {
  const [selectedGrader, setSelectedGrader] = useState(question.grader_id ?? '')

  const progress = question.total_count > 0 ? (question.graded_count / question.total_count) * 100 : 0
  const isComplete = question.graded_count === question.total_count && question.total_count > 0

  return (
    <div className="rounded-lg border border-gray-200 bg-white p-4">
      <div className="mb-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex-1 min-w-0">
            <h3 className="text-sm font-medium text-gray-900 mb-1">
              {question.question_type.toUpperCase()} 题目 #{question.question_id.slice(0, 8)}
            </h3>
            <p className="text-xs text-gray-500 line-clamp-2">{question.question_content}</p>
          </div>
          {isComplete && (
            <span className="shrink-0 rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-700">
              完成
            </span>
          )}
        </div>
      </div>

      {/* Progress bar */}
      <div className="mb-3">
        <div className="flex items-center justify-between text-xs text-gray-600 mb-1">
          <span>已批改 {question.graded_count} / 待批改 {question.total_count - question.graded_count}</span>
          <span>{progress.toFixed(0)}%</span>
        </div>
        <div className="h-1.5 w-full rounded-full bg-gray-100 overflow-hidden">
          <div
            className="h-full bg-orange-600 transition-all duration-300"
            style={{ width: `${progress}%` }}
          />
        </div>
      </div>

      {/* Delegation controls */}
      <div className="flex items-end gap-2 flex-wrap">
        <div className="flex-1 min-w-[200px]">
          <label htmlFor={`grader-${question.question_id}`} className="block text-xs font-medium text-gray-700 mb-1">
            分配给
          </label>
          <select
            id={`grader-${question.question_id}`}
            value={selectedGrader}
            onChange={(e) => setSelectedGrader(e.target.value)}
            className="w-full rounded-md border border-gray-300 px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
          >
            <option value="">（未分配）</option>
            {graders.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          disabled={!selectedGrader || selectedGrader === question.grader_id}
          onClick={() => onAssign(question.question_id, selectedGrader)}
          className="rounded-md border border-orange-300 bg-orange-50 px-3 py-1.5 text-sm font-medium text-orange-700 hover:bg-orange-100 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        >
          分配
        </button>

        {question.grader_id && (
          <button
            type="button"
            onClick={() => onRevoke(question.question_id)}
            className="rounded-md border border-gray-300 px-3 py-1.5 text-sm text-gray-600 hover:bg-gray-50 transition-colors"
          >
            退回
          </button>
        )}

        <button
          type="button"
          onClick={() => onExpand(question.question_id)}
          className="rounded-md bg-orange-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-orange-700 transition-colors"
        >
          批改
        </button>
      </div>

      {question.grader_name && (
        <p className="mt-2 text-xs text-gray-500">
          当前批改人：<span className="font-medium text-gray-700">{question.grader_name}</span>
        </p>
      )}
    </div>
  )
}

// ── GradingPanel for a single question (TA/Teacher view with anonymization) ──
function GradingPanel({
  examId,
  questionId,
  questionType,
  onClose,
  isTA,
}: {
  examId: string
  questionId: string
  questionType: QuestionType
  onClose: () => void
  isTA: boolean
}) {
  const [submissions, setSubmissions] = useState<AnonymizedSubmission[]>([])
  const [selectedIdx, setSelectedIdx] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [gradingState, setGradingState] = useState<{
    score: string
    feedback: string
    submitting: boolean
    saved: boolean
  }>({ score: '', feedback: '', submitting: false, saved: false })

  useEffect(() => {
    lmsApi
      .getQuestionSubmissions(examId, questionId)
      .then((data) => {
        setSubmissions(data.submissions)
        if (data.submissions[0]) {
          setGradingState({
            score: data.submissions[0].score != null ? String(data.submissions[0].score) : '',
            feedback: data.submissions[0].feedback_md ?? '',
            submitting: false,
            saved: false,
          })
        }
      })
      .catch((e) => setError(e instanceof Error ? e.message : '加载失败'))
      .finally(() => setLoading(false))
  }, [examId, questionId])

  const selectedSub = submissions[selectedIdx] ?? null

  useEffect(() => {
    if (selectedSub) {
      setGradingState({
        score: selectedSub.score != null ? String(selectedSub.score) : '',
        feedback: selectedSub.feedback_md ?? '',
        submitting: false,
        saved: false,
      })
    }
  }, [selectedIdx, selectedSub])

  async function handleSubmitGrade(e: React.FormEvent) {
    e.preventDefault()
    if (!selectedSub) return
    setGradingState((s) => ({ ...s, submitting: true }))
    try {
      await lmsApi.submitQuestionGrade(
        examId,
        questionId,
        selectedSub.submission_id,
        parseFloat(gradingState.score),
        gradingState.feedback
      )
      setGradingState((s) => ({ ...s, submitting: false, saved: true }))
      // Update local state
      setSubmissions((prev) =>
        prev.map((sub, idx) =>
          idx === selectedIdx
            ? { ...sub, score: parseFloat(gradingState.score), feedback_md: gradingState.feedback }
            : sub
        )
      )
      // Auto-advance to next ungraded submission
      const nextIdx = submissions.findIndex((s, i) => i > selectedIdx && s.score == null)
      if (nextIdx !== -1) {
        setTimeout(() => setSelectedIdx(nextIdx), 500)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败')
      setGradingState((s) => ({ ...s, submitting: false }))
    }
  }

  if (loading) return <div className="p-4 text-sm text-gray-400">加载中…</div>
  if (error) return <div className="p-4 text-sm text-red-600">{error}</div>

  return (
    <div className="rounded-lg border border-gray-200 bg-white p-5">
      <div className="mb-4 flex items-center justify-between">
        <h3 className="text-lg font-semibold text-gray-900">
          批改 {questionType.toUpperCase()} 题目
          {isTA && <span className="ml-2 text-xs text-gray-500">（学生已匿名）</span>}
        </h3>
        <button
          type="button"
          onClick={onClose}
          className="rounded-md border border-gray-200 px-3 py-1 text-sm text-gray-600 hover:bg-gray-50 transition-colors"
        >
          关闭
        </button>
      </div>

      {submissions.length === 0 ? (
        <p className="text-sm text-gray-500">该题目暂无提交。</p>
      ) : (
        <div className="flex gap-4">
          {/* Left: submission list */}
          <div className="w-48 shrink-0 flex flex-col gap-2">
            <p className="text-xs font-medium text-gray-500 mb-1">
              提交列表 ({submissions.length})
            </p>
            {submissions.map((sub, idx) => (
              <button
                key={sub.submission_id}
                type="button"
                onClick={() => setSelectedIdx(idx)}
                className={`rounded-lg border p-2 text-left transition-colors ${
                  selectedIdx === idx
                    ? 'border-orange-400 bg-orange-50'
                    : 'border-gray-200 bg-white hover:border-orange-200'
                }`}
              >
                <div className="text-xs font-medium text-gray-900">{sub.anonymous_id}</div>
                {sub.score != null && (
                  <div className="mt-1 text-xs text-green-600">已评分：{sub.score}</div>
                )}
              </button>
            ))}
          </div>

          {/* Right: grading form */}
          <div className="flex-1 min-w-0">
            {selectedSub && (
              <>
                <div className="mb-4 rounded border border-gray-200 bg-gray-50 p-3">
                  <p className="text-xs font-medium text-gray-700 mb-2">学生答案：</p>
                  <pre className="text-xs text-gray-900 whitespace-pre-wrap font-mono">
                    {selectedSub.answer}
                  </pre>
                </div>

                <form onSubmit={(e) => void handleSubmitGrade(e)} className="flex flex-col gap-3">
                  <div>
                    <label htmlFor="score" className="mb-1 block text-xs font-medium text-gray-700">
                      得分（0–100）
                      <span className="ml-0.5 text-red-500" aria-hidden="true">*</span>
                    </label>
                    <input
                      id="score"
                      type="number"
                      min={0}
                      max={100}
                      required
                      value={gradingState.score}
                      onChange={(e) =>
                        setGradingState((s) => ({ ...s, score: e.target.value, saved: false }))
                      }
                      className="w-28 rounded-md border px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
                    />
                  </div>

                  <div>
                    <label htmlFor="feedback" className="mb-1 block text-xs font-medium text-gray-700">
                      批改意见（Markdown）
                    </label>
                    <textarea
                      id="feedback"
                      rows={4}
                      value={gradingState.feedback}
                      onChange={(e) =>
                        setGradingState((s) => ({ ...s, feedback: e.target.value, saved: false }))
                      }
                      placeholder="指出答题中的问题和改进方向…"
                      className="w-full rounded-md border px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
                    />
                  </div>

                  <div className="flex items-center gap-3">
                    <button
                      type="submit"
                      disabled={gradingState.submitting}
                      className="rounded-md bg-orange-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-orange-700 disabled:opacity-50 transition-colors"
                    >
                      {gradingState.submitting ? '保存中…' : '提交评分'}
                    </button>
                    {gradingState.saved && (
                      <span className="text-xs text-green-600">已保存</span>
                    )}
                  </div>
                </form>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

// ── Main page ─────────────────────────────────────────────────────────────
export default function ExamGradePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const user = useUserStore((s) => s.user)
  const [overview, setOverview] = useState<ExamGradingOverview | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notFoundFlag, setNotFoundFlag] = useState(false)
  const [expandedQuestion, setExpandedQuestion] = useState<string | null>(null)
  const [publishing, setPublishing] = useState(false)

  // Mock grader list (in real app: fetch from backend)
  const graders = [
    { id: user?.id ?? 'teacher-1', name: '主讲教师' },
    { id: 'ta-1', name: '助教 A' },
    { id: 'ta-2', name: '助教 B' },
  ]

  const isTeacher = user?.role === 'teacher'
  const isTA = (user?.role as string) === 'ta'

  useEffect(() => {
    if (!user) return
    lmsApi
      .getExamGradingOverview(id)
      .then(setOverview)
      .catch((e: unknown) => {
        const err = e as { status?: number }
        if (err?.status === 404) {
          setNotFoundFlag(true)
          return
        }
        setError(e instanceof Error ? e.message : '加载失败')
      })
      .finally(() => setLoading(false))

    // Auto-refresh every 10s
    const interval = setInterval(() => {
      lmsApi.getExamGradingOverview(id).then(setOverview).catch(() => {})
    }, 10000)
    return () => clearInterval(interval)
  }, [id, user])

  const handleAssign = useCallback(
    (questionId: string, graderId: string) => {
      lmsApi
        .assignGradingDelegation(id, questionId, graderId)
        .then(() => lmsApi.getExamGradingOverview(id))
        .then(setOverview)
        .catch((e) => setError(e instanceof Error ? e.message : '分配失败'))
    },
    [id]
  )

  const handleRevoke = useCallback(
    (questionId: string) => {
      lmsApi
        .revokeDelegation(id, questionId)
        .then(() => lmsApi.getExamGradingOverview(id))
        .then(setOverview)
        .catch((e) => setError(e instanceof Error ? e.message : '退回失败'))
    },
    [id]
  )

  const handlePublish = useCallback(async () => {
    setPublishing(true)
    try {
      await lmsApi.publishExamGrades(id)
      await lmsApi.getExamGradingOverview(id).then(setOverview)
      alert('成绩已发布')
    } catch (e) {
      setError(e instanceof Error ? e.message : '发布失败')
    } finally {
      setPublishing(false)
    }
  }, [id])

  if (notFoundFlag) notFound()

  // TA view: only show assigned questions
  const visibleQuestions = isTA
    ? overview?.questions.filter((q) => q.grader_id === user?.id) ?? []
    : overview?.questions ?? []

  const allGraded =
    visibleQuestions.length > 0 &&
    visibleQuestions.every((q) => q.graded_count === q.total_count)

  return (
    <section>
      <div className="mb-6 flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">
            {overview?.exam_title ?? '考试批改'}
          </h1>
          <p className="mt-1 text-sm text-gray-500">
            {isTA ? '助教批改视角（学生已匿名）' : `共 ${overview?.total_students ?? 0} 名学生提交`}
          </p>
        </div>

        {isTeacher && allGraded && (
          <button
            type="button"
            disabled={publishing}
            onClick={() => void handlePublish()}
            className="rounded-md bg-green-600 px-4 py-2 text-sm font-medium text-white hover:bg-green-700 disabled:opacity-50 transition-colors"
          >
            {publishing ? '发布中…' : '汇总发布成绩'}
          </button>
        )}
      </div>

      {error && <p role="alert" className="mb-4 text-sm text-red-600">{error}</p>}
      {loading && <div className="animate-pulse text-sm text-gray-400">加载批改任务…</div>}

      {!loading && visibleQuestions.length === 0 && (
        <div className="rounded border border-gray-200 bg-white p-8 text-center text-sm text-gray-500">
          {isTA ? '暂无分配给您的批改任务。' : '该考试暂无题目。'}
        </div>
      )}

      {expandedQuestion && (
        <div className="mb-6">
          <GradingPanel
            examId={id}
            questionId={expandedQuestion}
            questionType={
              visibleQuestions.find((q) => q.question_id === expandedQuestion)?.question_type ?? 'short_answer'
            }
            onClose={() => setExpandedQuestion(null)}
            isTA={isTA}
          />
        </div>
      )}

      {visibleQuestions.length > 0 && (
        <div className="grid gap-4 md:grid-cols-2">
          {visibleQuestions.map((q) => (
            <QuestionCard
              key={q.question_id}
              question={q}
              graders={graders}
              onAssign={handleAssign}
              onRevoke={handleRevoke}
              onExpand={setExpandedQuestion}
            />
          ))}
        </div>
      )}

      {allGraded && (
        <div
          role="status"
          className="mt-6 rounded-lg bg-green-50 border border-green-200 px-4 py-3 text-sm text-green-800"
        >
          所有题目批改完成——{isTeacher ? '可汇总发布成绩。' : '等待教师汇总发布。'}
        </div>
      )}
    </section>
  )
}

'use client'

import dynamic from 'next/dynamic'
import Link from 'next/link'
import { useEffect, useState, use, useCallback, useRef, useId } from 'react'
import { useUserStore } from '@/lib/store'
import { lmsApi } from '@/lib/api/lms'
import { notFound } from 'next/navigation'
import type { Submission, RubricDimension, TeacherRubricOverride } from '@/lib/types/lms'
import { formatSubmissionTime } from '@/lib/utils/date'
import { CopyButton } from '@/components/ui/CopyButton'
import { generateCSV, downloadCSV } from '@/lib/utils/csv'

const MonacoEditor = dynamic(
  () => import('@monaco-editor/react').then((m) => m.default),
  { ssr: false, loading: () => <div className="animate-pulse bg-gray-100 h-48 rounded" /> }
)

// ── StudentLink ──────────────────────────────────────────────────────────────
// Renders a Link to the student detail page with inline copy button.
// Tooltip shows the full UUID and an optional submission time on hover.
// Uses CSS-only group-hover so there is no JS dependency for show/hide.
//
// F2: Student ID one-click copy — clicking the copy icon copies full UUID,
// shows a tooltip "已复制学生 ID" for 1.5s.
//
// aria-describedby points to a visually-hidden <span> that screen-readers can
// announce when the link receives focus (satisfies WCAG 1.3.1 / 4.1.3).
function StudentLink({
  studentId,
  studentName,
  submittedAt,
}: {
  studentId: string
  studentName?: string | null
  submittedAt?: string
}) {
  const tooltipId = useId()
  const label = studentName ?? `${studentId.slice(0, 8)}…`
  const tooltip = submittedAt
    ? `${studentId}\n${formatSubmissionTime(submittedAt)}`
    : studentId

  return (
    <span className="relative inline-flex items-center gap-1 group/tooltip">
      {/* Visually-hidden description consumed by aria-describedby */}
      <span id={tooltipId} className="sr-only">{tooltip}</span>

      <Link
        href={`/teacher/students/${studentId}`}
        aria-describedby={tooltipId}
        className="font-mono text-xs text-orange-700 underline decoration-dotted hover:text-orange-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded-sm"
      >
        {label}
      </Link>

      {/* F2: Copy button for full student ID */}
      <CopyButton text={studentId} label="复制学生 ID" iconSize={12} className="p-0.5" />

      {/* CSS-only tooltip — shown on group hover */}
      <span
        aria-hidden="true"
        className={[
          'pointer-events-none absolute bottom-full left-1/2 z-30 mb-1.5',
          '-translate-x-1/2 whitespace-pre rounded bg-gray-900 px-2 py-1',
          'text-[11px] leading-tight text-white shadow-md',
          'opacity-0 group-hover/tooltip:opacity-100',
          'transition-opacity duration-150',
          /* small arrow pointing down */
          "after:absolute after:left-1/2 after:top-full after:-translate-x-1/2",
          "after:border-4 after:border-transparent after:border-t-gray-900 after:content-['']",
        ].join(' ')}
      >
        {tooltip}
      </span>
    </span>
  )
}

// ── Comment template library (design/goals/E2-teacher-flow.md §场景2) ──────
// Common feedback patterns in a Python data-analysis course.
// Teacher clicks a template to append it to the feedback textarea.
const COMMENT_TEMPLATES: Array<{ label: string; text: string }> = [
  { label: '逻辑错误', text: '存在逻辑错误：请检查条件判断的边界情况，尤其是空列表和 None 值。' },
  { label: '未初始化变量', text: '变量在使用前未初始化，请确保在循环或函数调用前赋予初始值。' },
  { label: '缩进问题', text: 'Python 缩进错误：代码块缩进不一致，请检查 if/for/def 内的缩进层级。' },
  { label: '良好的代码风格', text: '代码结构清晰，命名规范。建议继续保持注释习惯，并为函数补充 docstring。' },
  { label: 'pandas 误用', text: '当前实现可以用 pandas 向量化操作替代 Python 循环，性能会大幅提升。' },
  { label: '错误处理缺失', text: '未对可能抛出异常的操作（如文件读取、类型转换）做 try/except 保护。' },
  { label: '输出格式不符', text: '输出格式与题目要求不一致，请对照期望输出重新核对数据类型和精度。' },
  { label: '超时/性能问题', text: '解法复杂度过高，在大数据集上会超时。请考虑将嵌套循环改为哈希查找或向量化。' },
]

interface GradeForm {
  score: string
  feedback: string
  submitting: boolean
  saved: boolean
  error: string | null
  /** Whether teacher has reviewed AI score suggestion */
  aiScoreAcknowledged: boolean
}

// ── Bulk publish result per submission ─────────────────────────────────────
interface BulkPublishResult {
  submission_id: string
  ok: boolean
  error?: string
}

// ── SubmissionPanel with checkbox for bulk selection ──────────────────────
function SubmissionPanel({
  submission,
  selected,
  onSelect,
  checked,
  onCheck,
}: {
  submission: Submission
  selected: boolean
  onSelect: () => void
  checked: boolean
  onCheck: (checked: boolean) => void
}) {
  return (
    <div
      className={`rounded-lg border transition-colors ${
        selected
          ? 'border-orange-400 bg-orange-50'
          : 'border-gray-200 bg-white hover:border-orange-200'
      }`}
    >
      <div className="flex items-start gap-2 p-3">
        {/* Bulk select checkbox */}
        <input
          type="checkbox"
          aria-label={`选择提交 ${submission.student_id}`}
          checked={checked}
          onChange={(e) => onCheck(e.target.checked)}
          className="mt-0.5 h-4 w-4 rounded border-gray-300 text-orange-600 focus:ring-orange-500 cursor-pointer shrink-0"
          onClick={(e) => e.stopPropagation()}
        />
        <button
          type="button"
          onClick={onSelect}
          className="flex-1 min-w-0 text-left"
        >
          <div className="flex items-center justify-between text-xs text-gray-500">
            <StudentLink
              studentId={submission.student_id}
              submittedAt={submission.submitted_at}
            />
            <span
              className={`rounded-full px-2 py-0.5 font-medium ${
                submission.status === 'returned'
                  ? 'bg-green-100 text-green-700'
                  : submission.status === 'grading'
                  ? 'bg-yellow-100 text-yellow-700'
                  : 'bg-gray-100 text-gray-600'
              }`}
            >
              {submission.status === 'returned' ? '已批改' : submission.status === 'grading' ? '批改中' : '待批改'}
            </span>
          </div>
          <div className="mt-1 text-xs text-gray-400">
            {formatSubmissionTime(submission.submitted_at)}
          </div>
          {submission.ai_score != null && (
            <div className="mt-1 text-xs text-gray-400">AI 预评分：{submission.ai_score}</div>
          )}
        </button>
      </div>
    </div>
  )
}

// ── AI Rubric Breakdown Component ──────────────────────────────────────────
// Displays AI grading rubric with 4 dimensions (correctness/logic/completeness/innovation),
// confidence score visualization, and teacher override controls per dimension.
function AiRubricBreakdown({
  submission,
  onOverride,
}: {
  submission: Submission
  onOverride?: (overrides: TeacherRubricOverride[]) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const [overrides, setOverrides] = useState<Record<RubricDimension, TeacherRubricOverride>>({
    correctness: { dimension: 'correctness', agree: true },
    logic: { dimension: 'logic', agree: true },
    completeness: { dimension: 'completeness', agree: true },
    innovation: { dimension: 'innovation', agree: true },
  })

  const rubricScores = submission.rubric_scores
  const confidence = submission.ai_confidence ?? 0

  if (!rubricScores) return null

  const dimensions: Array<{ key: RubricDimension; label: string }> = [
    { key: 'correctness', label: '正确性' },
    { key: 'logic', label: '逻辑性' },
    { key: 'completeness', label: '完整性' },
    { key: 'innovation', label: '创新性' },
  ]

  const confidenceLevel = confidence >= 0.8 ? 'high' : confidence >= 0.5 ? 'medium' : 'low'
  const confidenceColor = confidenceLevel === 'high' ? 'text-green-700 bg-green-50 border-green-200' :
                          confidenceLevel === 'medium' ? 'text-yellow-700 bg-yellow-50 border-yellow-200' :
                          'text-red-700 bg-red-50 border-red-200'
  const confidenceLabel = confidenceLevel === 'high' ? '高' : confidenceLevel === 'medium' ? '中' : '低'

  const handleToggleAgree = (dim: RubricDimension, agree: boolean) => {
    setOverrides((prev) => ({
      ...prev,
      [dim]: { ...prev[dim], agree, reason: agree ? undefined : prev[dim].reason },
    }))
  }

  const handleReasonChange = (dim: RubricDimension, reason: string) => {
    setOverrides((prev) => ({
      ...prev,
      [dim]: { ...prev[dim], reason },
    }))
  }

  const handleSaveOverrides = () => {
    const overrideList = Object.values(overrides).filter((o) => !o.agree || o.reason)
    onOverride?.(overrideList)
  }

  return (
    <div className="rounded-lg border border-blue-200 bg-blue-50 overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="w-full flex items-center justify-between px-4 py-3 text-left hover:bg-blue-100 transition-colors"
      >
        <div className="flex items-center gap-2">
          <svg className="h-4 w-4 text-blue-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          <span className="text-sm font-medium text-blue-900">AI 批改详情</span>
          <span className={`ml-2 inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${confidenceColor}`}>
            置信度：{confidenceLabel}
          </span>
        </div>
        <svg
          className={`h-4 w-4 text-blue-600 transition-transform ${expanded ? 'rotate-180' : ''}`}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
          aria-hidden="true"
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {expanded && (
        <div className="border-t border-blue-200 bg-white p-4">
          <div className="space-y-4">
            {dimensions.map(({ key, label }) => {
              const dimScore = rubricScores[key]
              if (!dimScore) return null
              const percentage = (dimScore.score / dimScore.max_score) * 100
              const override = overrides[key]

              return (
                <div key={key} className="rounded border border-gray-200 p-3">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-sm font-medium text-gray-900">{label}</span>
                    <span className="text-sm text-gray-600">
                      {dimScore.score} / {dimScore.max_score}
                    </span>
                  </div>

                  {/* Progress bar */}
                  <div className="mb-2 h-2 w-full rounded-full bg-gray-100 overflow-hidden">
                    <div
                      className="h-full bg-orange-500 transition-all"
                      style={{ width: `${percentage}%` }}
                      role="progressbar"
                      aria-valuenow={dimScore.score}
                      aria-valuemin={0}
                      aria-valuemax={dimScore.max_score}
                      aria-label={`${label}得分`}
                    />
                  </div>

                  {/* AI feedback */}
                  <p className="text-xs text-gray-600 mb-2">{dimScore.feedback_zh}</p>

                  {/* Teacher override controls */}
                  <div className="mt-3 pt-3 border-t border-gray-100">
                    <div className="flex items-center gap-4 mb-2">
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="radio"
                          name={`override-${key}`}
                          checked={override.agree}
                          onChange={() => handleToggleAgree(key, true)}
                          className="h-3 w-3 text-green-600 focus:ring-green-500"
                        />
                        <span className="text-xs text-gray-700">同意</span>
                      </label>
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="radio"
                          name={`override-${key}`}
                          checked={!override.agree}
                          onChange={() => handleToggleAgree(key, false)}
                          className="h-3 w-3 text-red-600 focus:ring-red-500"
                        />
                        <span className="text-xs text-gray-700">不同意</span>
                      </label>
                    </div>

                    {/* Reason input (required when disagree) */}
                    {!override.agree && (
                      <div>
                        <label className="mb-0.5 block text-xs text-gray-600">
                          不同意原因
                          <span className="ml-0.5 text-red-500" aria-hidden="true">*</span>
                        </label>
                        <input
                          type="text"
                          placeholder="例如：此维度得分偏低，学生逻辑完整"
                          value={override.reason ?? ''}
                          onChange={(e) => handleReasonChange(key, e.target.value)}
                          aria-required="true"
                          className="w-full rounded border border-gray-300 px-2 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-orange-500"
                        />
                      </div>
                    )}
                  </div>
                </div>
              )
            })}
          </div>

          {/* Save overrides button */}
          <div className="mt-4 flex justify-end">
            <button
              type="button"
              onClick={handleSaveOverrides}
              className="rounded border border-orange-300 bg-orange-50 px-3 py-1.5 text-xs font-medium text-orange-700 hover:bg-orange-100 transition-colors"
            >
              保存评审意见
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

function GradeForm({
  submission,
  onGraded,
  onVersionUpdate,
}: {
  submission: Submission
  onGraded: (id: string, gradeId: string) => void
  /** Called whenever a new version_token is received — allows parent to track latest token for bulk ops */
  onVersionUpdate?: (submissionId: string, versionToken: string) => void
}) {
  const user = useUserStore((s) => s.user)
  const [form, setForm] = useState<GradeForm>({
    score: '',
    feedback: '',
    submitting: false,
    saved: false,
    error: null,
    aiScoreAcknowledged: false,
  })
  const [gradeId, setGradeId] = useState<string | null>(null)
  const [versionToken, setVersionToken] = useState<string | null>(null)
  const [showTemplates, setShowTemplates] = useState(false)

  useEffect(() => {
    if (!user) return
    // When the submission has an AI score, pre-fill the score field for teacher confirmation
    const initialScore = submission.ai_score != null ? String(submission.ai_score) : ''
    setForm({
      score: initialScore,
      feedback: '',
      submitting: false,
      saved: false,
      error: null,
      aiScoreAcknowledged: submission.ai_score == null,
    })
    lmsApi
      .gradeSubmission(submission.submission_id, { grader_id: user.id })
      .then((r) => {
        setGradeId(r.grade_id)
        setVersionToken(r.version_token)
        // Notify parent so bulk publish can track the draft grade_id + version_token
        onVersionUpdate?.(submission.submission_id, r.version_token)
      })
      .catch(() => {})
  }, [submission.submission_id, submission.ai_score, user])

  const appendTemplate = useCallback((text: string) => {
    setForm((s) => ({
      ...s,
      feedback: s.feedback ? `${s.feedback}\n\n${text}` : text,
      saved: false,
    }))
    setShowTemplates(false)
  }, [])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!gradeId || !versionToken) return
    setForm((s) => ({ ...s, submitting: true, error: null }))
    try {
      const res = await fetch(
        `/api/lms/submissions/${submission.submission_id}/grade/${gradeId}`,
        {
          method: 'PATCH',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            score: parseFloat(form.score),
            feedback_md: form.feedback,
            version_token: versionToken,
          }),
        }
      )
      if (!res.ok) throw new Error(res.statusText)
      const data = (await res.json()) as { version_token: string }
      setVersionToken(data.version_token)
      onVersionUpdate?.(submission.submission_id, data.version_token)
      setForm((s) => ({ ...s, submitting: false, saved: true }))
      onGraded(submission.submission_id, gradeId)
    } catch (err) {
      setForm((s) => ({
        ...s,
        submitting: false,
        error: err instanceof Error ? err.message : '保存失败',
      }))
    }
  }

  const aiScore = submission.ai_score
  const teacherScore = parseFloat(form.score)
  const scoreDiff = aiScore != null && !isNaN(teacherScore) ? Math.abs(teacherScore - aiScore) : null

  return (
    <div className="flex flex-col gap-4">
      {/* Code viewer */}
      <div className="h-56 overflow-hidden rounded border">
        <MonacoEditor
          height="100%"
          language="python"
          value={`# 学生提交 ${submission.submission_id}`}
          options={{ readOnly: true, minimap: { enabled: false }, fontSize: 13, scrollBeyondLastLine: false }}
        />
      </div>

      {/* AI rubric breakdown (only when rubric_scores exists) */}
      {submission.rubric_scores && (
        <AiRubricBreakdown
          submission={submission}
          onOverride={(overrides) => {
            // Send teacher rubric overrides to ai-tutor for reinforcement learning signal
            fetch('/api/ai-tutor/rubric/override', {
              method: 'POST',
              credentials: 'include',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                submission_id: submission.submission_id,
                overrides,
              }),
            }).catch((err) => {
              console.error('[rubric/override] failed to send overrides:', err)
            })
          }}
        />
      )}

      {/* AI score confirmation banner */}
      {aiScore != null && !form.aiScoreAcknowledged && (
        <div className="rounded-md border border-blue-200 bg-blue-50 px-4 py-3 flex items-start gap-3">
          <svg className="h-4 w-4 mt-0.5 shrink-0 text-blue-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          <div className="flex-1 min-w-0">
            <p className="text-xs font-medium text-blue-800">AI 预评分：{aiScore} 分</p>
            <p className="text-xs text-blue-600 mt-0.5">
              已预填入得分栏。请确认或修改后提交——AI 评分仅供参考，教师判断为准。
            </p>
          </div>
          <button
            type="button"
            onClick={() => setForm((s) => ({ ...s, aiScoreAcknowledged: true }))}
            className="shrink-0 rounded border border-blue-300 px-2 py-0.5 text-xs text-blue-700 hover:bg-blue-100 transition-colors"
          >
            已知晓
          </button>
        </div>
      )}

      {/* Grade form */}
      <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-3">
        <div className="flex items-end gap-4 flex-wrap">
          <div>
            <label htmlFor={`score-${submission.submission_id}`} className="mb-1 block text-xs font-medium text-gray-700">
              得分（0–100）
              <span className="ml-0.5 text-red-500" aria-hidden="true">*</span>
            </label>
            <input
              id={`score-${submission.submission_id}`}
              type="number"
              min={0}
              max={100}
              required
              value={form.score}
              onChange={(e) => setForm((s) => ({ ...s, score: e.target.value, saved: false }))}
              className="w-28 rounded-md border px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
            />
          </div>
          {scoreDiff !== null && scoreDiff > 10 && (
            <p className="text-xs text-amber-700 bg-amber-50 rounded px-2 py-1 border border-amber-200">
              与 AI 评分差异 {scoreDiff.toFixed(0)} 分——建议在评语中说明调整原因。
            </p>
          )}
        </div>

        <div>
          <div className="mb-1 flex items-center justify-between gap-2">
            <label htmlFor={`fb-${submission.submission_id}`} className="text-xs font-medium text-gray-700">
              批改意见（支持 Markdown）
            </label>
            <button
              type="button"
              onClick={() => setShowTemplates((v) => !v)}
              aria-expanded={showTemplates}
              className="flex items-center gap-1 rounded border border-gray-200 px-2 py-0.5 text-xs text-gray-600 hover:bg-gray-50 transition-colors"
            >
              <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h7" />
              </svg>
              评语模板
            </button>
          </div>

          {/* Template library dropdown */}
          {showTemplates && (
            <div className="mb-2 rounded-md border border-gray-200 bg-white shadow-sm overflow-hidden">
              <p className="px-3 py-2 text-xs text-gray-400 border-b border-gray-100">点击模板追加到评语末尾</p>
              <ul>
                {COMMENT_TEMPLATES.map((t) => (
                  <li key={t.label}>
                    <button
                      type="button"
                      onClick={() => appendTemplate(t.text)}
                      className="w-full px-3 py-2 text-left hover:bg-orange-50 transition-colors"
                    >
                      <span className="block text-xs font-medium text-gray-800">{t.label}</span>
                      <span className="block text-xs text-gray-500 truncate">{t.text.slice(0, 60)}…</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <textarea
            id={`fb-${submission.submission_id}`}
            rows={4}
            value={form.feedback}
            onChange={(e) => setForm((s) => ({ ...s, feedback: e.target.value, saved: false }))}
            placeholder="指出具体问题和改进方向，例如：第12行逻辑错误，变量未初始化…"
            className="w-full rounded-md border px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
          />
        </div>
        {form.error && <p role="alert" className="text-xs text-red-600">{form.error}</p>}
        <div className="flex items-center gap-3">
          <button
            type="submit"
            disabled={form.submitting || !gradeId}
            className="rounded-md bg-orange-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-orange-700 disabled:opacity-50 transition-colors"
          >
            {form.submitting ? '保存中…' : '提交批改'}
          </button>
          {form.saved && <span className="text-xs text-green-600">已保存</span>}
        </div>
      </form>
    </div>
  )
}

// ── BulkActionBar ─────────────────────────────────────────────────────────────
// Floats at the bottom of the submission list when ≥1 submissions are selected.
// Actions (design/goals/E2-teacher-flow.md §场景2):
//   1. 批量追加评语：append a chosen comment template to every selected submission
//      that already has a gradeId — uses the same PATCH endpoint per item.
//   2. 批量发布：call /publish on every selected submission that has a draft grade.
function BulkActionBar({
  selectedIds,
  gradeMap,         // submission_id → grade_id (only submissions with a grade draft)
  versionMap,       // submission_id → version_token
  onBulkFeedback,
  onBulkPublish,
  onClearSelection,
}: {
  selectedIds: Set<string>
  gradeMap: Map<string, string>
  versionMap: Map<string, string>
  onBulkFeedback: (template: string) => Promise<void>
  onBulkPublish: () => Promise<void>
  onClearSelection: () => void
}) {
  const [showTemplates, setShowTemplates] = useState(false)
  const [publishState, setPublishState] = useState<'idle' | 'loading' | 'done' | 'error'>('idle')
  const [feedbackState, setFeedbackState] = useState<'idle' | 'loading' | 'done' | 'error'>('idle')

  const count = selectedIds.size
  // How many selected items have a draft grade ready for publish
  const publishableCount = [...selectedIds].filter((id) => gradeMap.has(id) && versionMap.has(id)).length

  async function handlePublish() {
    if (publishState !== 'idle') return
    setPublishState('loading')
    try {
      await onBulkPublish()
      setPublishState('done')
      setTimeout(() => setPublishState('idle'), 2000)
    } catch {
      setPublishState('error')
      setTimeout(() => setPublishState('idle'), 3000)
    }
  }

  async function handleFeedback(text: string) {
    if (feedbackState !== 'idle') return
    setFeedbackState('loading')
    setShowTemplates(false)
    try {
      await onBulkFeedback(text)
      setFeedbackState('done')
      setTimeout(() => setFeedbackState('idle'), 2000)
    } catch {
      setFeedbackState('error')
      setTimeout(() => setFeedbackState('idle'), 3000)
    }
  }

  return (
    <div
      role="toolbar"
      aria-label="批量操作工具栏"
      className="sticky bottom-0 mt-2 rounded-lg border border-orange-200 bg-orange-50 p-3 shadow-md"
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="text-xs font-medium text-orange-800">
          已选 {count} 份
        </span>
        <div className="flex items-center gap-2 flex-wrap">
          {/* Batch feedback: append template to all selected submissions */}
          <div className="relative">
            <button
              type="button"
              disabled={feedbackState === 'loading'}
              onClick={() => setShowTemplates((v) => !v)}
              className={`flex items-center gap-1 rounded border px-2 py-1 text-xs font-medium transition-colors ${
                feedbackState === 'done'
                  ? 'border-green-300 bg-green-50 text-green-700'
                  : feedbackState === 'error'
                  ? 'border-red-300 bg-red-50 text-red-700'
                  : 'border-orange-300 bg-white text-orange-700 hover:bg-orange-100'
              } disabled:opacity-60`}
            >
              {feedbackState === 'loading' && (
                <span className="h-3 w-3 rounded-full border-2 border-current border-t-transparent animate-spin" aria-hidden="true" />
              )}
              {feedbackState === 'done' ? '评语已追加' :
               feedbackState === 'error' ? '追加失败' :
               '批量追加评语'}
            </button>
            {showTemplates && (
              <div className="absolute bottom-full left-0 mb-1 z-20 w-64 rounded-md border border-gray-200 bg-white shadow-lg overflow-hidden">
                <p className="px-3 py-2 text-xs text-gray-400 border-b border-gray-100">
                  选择模板，追加到所选 {count} 份提交的评语末尾
                </p>
                <ul>
                  {COMMENT_TEMPLATES.map((t) => (
                    <li key={t.label}>
                      <button
                        type="button"
                        onClick={() => void handleFeedback(t.text)}
                        className="w-full px-3 py-2 text-left hover:bg-orange-50 transition-colors"
                      >
                        <span className="block text-xs font-medium text-gray-800">{t.label}</span>
                        <span className="block text-xs text-gray-500 truncate">{t.text.slice(0, 55)}…</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Batch publish: publish all selected submissions that have a draft grade */}
          <button
            type="button"
            disabled={publishState === 'loading' || publishableCount === 0}
            onClick={() => void handlePublish()}
            className={`flex items-center gap-1 rounded border px-2 py-1 text-xs font-medium transition-colors ${
              publishState === 'done'
                ? 'border-green-300 bg-green-50 text-green-700'
                : publishState === 'error'
                ? 'border-red-300 bg-red-50 text-red-700'
                : 'border-orange-300 bg-orange-600 text-white hover:bg-orange-700'
            } disabled:opacity-60`}
            title={publishableCount === 0 ? '所选提交中无已评分草稿可发布' : undefined}
          >
            {publishState === 'loading' && (
              <span className="h-3 w-3 rounded-full border-2 border-current border-t-transparent animate-spin" aria-hidden="true" />
            )}
            {publishState === 'done' ? '已批量发布' :
             publishState === 'error' ? '发布失败' :
             `批量发布（${publishableCount}）`}
          </button>

          <button
            type="button"
            onClick={onClearSelection}
            className="rounded border border-gray-200 px-2 py-1 text-xs text-gray-500 hover:bg-gray-100 transition-colors"
          >
            取消选择
          </button>
        </div>
      </div>
    </div>
  )
}

export default function GradePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const user = useUserStore((s) => s.user)
  const [submissions, setSubmissions] = useState<Submission[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [gradedSet, setGradedSet] = useState<Set<string>>(new Set())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notFoundFlag, setNotFoundFlag] = useState(false)

  // Search filter for the submission list panel
  const [submissionSearch, setSubmissionSearch] = useState('')
  // Visible window: render at most GRADE_PAGE_SIZE at a time
  const GRADE_PAGE_SIZE = 30
  const [submissionVisibleCount, setSubmissionVisibleCount] = useState(GRADE_PAGE_SIZE)

  // Bulk selection state
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set())

  // grade_id map: submission_id → grade_id (populated when GradeForm mounts)
  const gradeMapRef = useRef<Map<string, string>>(new Map())
  // version_token map: submission_id → current version_token
  const versionMapRef = useRef<Map<string, string>>(new Map())

  useEffect(() => {
    if (!user) return
    Promise.all([lmsApi.getSubmissions(id), lmsApi.getTask(id)])
      .then(([sub]) => {
        setSubmissions(sub.submissions)
        if (sub.submissions[0]) setSelected(sub.submissions[0].submission_id)
      })
      .catch((e: unknown) => {
        const err = e as { status?: number }
        if (err?.status === 404) { setNotFoundFlag(true); return }
        setError(e instanceof Error ? (e as Error).message : '加载失败')
      })
      .finally(() => setLoading(false))
  }, [id, user])

  if (notFoundFlag) notFound()

  const handleGraded = useCallback((submissionId: string, gradeId: string) => {
    setGradedSet((prev) => new Set(prev).add(submissionId))
    gradeMapRef.current.set(submissionId, gradeId)
  }, [])

  const handleCheck = useCallback((submissionId: string, checked: boolean) => {
    setCheckedIds((prev) => {
      const next = new Set(prev)
      if (checked) next.add(submissionId)
      else next.delete(submissionId)
      return next
    })
  }, [])

  const handleSelectAll = useCallback(() => {
    if (checkedIds.size === submissions.length) {
      setCheckedIds(new Set())
    } else {
      setCheckedIds(new Set(submissions.map((s) => s.submission_id)))
    }
  }, [checkedIds.size, submissions])

  // Bulk feedback: append template text to every selected submission that has a grade draft.
  const handleBulkFeedback = useCallback(async (template: string) => {
    if (!user) return
    const targets = [...checkedIds].filter((sid) => gradeMapRef.current.has(sid))
    if (targets.length === 0) return

    await Promise.all(
      targets.map(async (sid) => {
        const gradeId = gradeMapRef.current.get(sid)
        const versionToken = versionMapRef.current.get(sid)
        if (!gradeId) return
        const body: Record<string, unknown> = { feedback_md: template }
        if (versionToken) body.version_token = versionToken
        const res = await fetch(
          `/api/lms/submissions/${sid}/grade/${gradeId}`,
          {
            method: 'PATCH',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          }
        )
        if (res.ok) {
          const data = await res.json() as { version_token?: string }
          if (data.version_token) versionMapRef.current.set(sid, data.version_token)
        }
      })
    )
  }, [checkedIds, user])

  // Bulk publish: POST /submissions/{id}/grade/{gradeId}/publish for all selected drafts.
  const handleBulkPublish = useCallback(async () => {
    const results: BulkPublishResult[] = []
    const targets = [...checkedIds].filter(
      (sid) => gradeMapRef.current.has(sid) && versionMapRef.current.has(sid)
    )
    await Promise.all(
      targets.map(async (sid) => {
        const gradeId = gradeMapRef.current.get(sid)!
        try {
          const res = await fetch(
            `/api/lms/submissions/${sid}/grade/${gradeId}/publish`,
            { method: 'POST', credentials: 'include' }
          )
          if (!res.ok) throw new Error(res.statusText)
          results.push({ submission_id: sid, ok: true })
          setGradedSet((prev) => new Set(prev).add(sid))
        } catch (err) {
          results.push({ submission_id: sid, ok: false, error: err instanceof Error ? err.message : '未知错误' })
        }
      })
    )
    const failed = results.filter((r) => !r.ok)
    if (failed.length > 0) throw new Error(`${failed.length} 份发布失败`)
  }, [checkedIds])

  const allEvaluated =
    submissions.length > 0 &&
    submissions.every(
      (s) => s.status === 'returned' || gradedSet.has(s.submission_id)
    )

  // Filter submissions by student_id prefix search
  const searchLower = submissionSearch.trim().toLowerCase()
  const filteredSubmissions = searchLower
    ? submissions.filter((s) => s.student_id.toLowerCase().includes(searchLower))
    : submissions
  // Windowed slice for rendering — prevents DOM explosion with large classes
  const visibleSubmissions = filteredSubmissions.slice(0, submissionVisibleCount)

  const selectedSub = submissions.find((s) => s.submission_id === selected) ?? null
  const allChecked = submissions.length > 0 && checkedIds.size === submissions.length
  const someChecked = checkedIds.size > 0 && checkedIds.size < submissions.length

  // F4: Export submissions to CSV
  const handleExportSubmissions = useCallback(() => {
    if (submissions.length === 0) return

    const headers = ['学生ID', '学生姓名', '提交时间', '得分', '批改状态', '是否有批注']
    const rows = submissions.map((s) => [
      s.student_id,
      '', // student name — not available in Submission type, would need to fetch separately
      formatSubmissionTime(s.submitted_at),
      s.ai_score ?? '',
      s.status === 'returned' ? '已批改' : s.status === 'grading' ? '批改中' : '待批改',
      (s.status === 'returned' && gradedSet.has(s.submission_id)) ? '是' : '否',
    ])

    const csv = generateCSV(headers, rows)
    const timestamp = new Date().toISOString().slice(0, 10).replace(/-/g, '')
    downloadCSV(csv, `submissions_${id}_${timestamp}.csv`)
  }, [submissions, gradedSet, id])

  return (
    <section>
      <div className="mb-6 flex items-center justify-between gap-4">
        <h1 className="text-2xl font-bold text-gray-900">批改任务</h1>
        {submissions.length > 0 && (
          <button
            type="button"
            onClick={handleExportSubmissions}
            className="flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
            </svg>
            导出提交
          </button>
        )}
      </div>

      {error && <p role="alert" className="mb-4 text-sm text-red-600">{error}</p>}
      {loading && <div className="animate-pulse text-sm text-gray-400">加载提交列表…</div>}

      {!loading && submissions.length === 0 && !error && (
        <div className="rounded border border-gray-200 bg-white p-8 text-center text-sm text-gray-500">
          该任务暂无提交。学生提交后将在此显示。
        </div>
      )}

      {allEvaluated && (
        <div role="status" className="mb-4 rounded-lg bg-green-50 border border-green-200 px-4 py-3 text-sm text-green-800">
          本次批改完成——共 {submissions.length} 份提交，全部已批改。
        </div>
      )}

      {submissions.length > 0 && (
        <div className="flex gap-4">
          {/* Left: submission list with bulk controls */}
          <div className="w-60 shrink-0 flex flex-col gap-2">
            {/* Search input — quick filter by student ID */}
            {submissions.length > 10 && (
              <input
                type="search"
                value={submissionSearch}
                onChange={(e) => {
                  setSubmissionSearch(e.target.value)
                  setSubmissionVisibleCount(GRADE_PAGE_SIZE) // reset window on new search
                }}
                placeholder="搜索学生 ID…"
                aria-label="搜索学生 ID"
                className="rounded border border-gray-300 px-2 py-1 text-xs focus:border-orange-500 focus:outline-none focus:ring-1 focus:ring-orange-500"
              />
            )}

            {/* Select all / header */}
            <div className="flex items-center gap-2 mb-1">
              <input
                type="checkbox"
                aria-label="全选/取消全选"
                checked={allChecked}
                ref={(el) => { if (el) el.indeterminate = someChecked }}
                onChange={handleSelectAll}
                className="h-4 w-4 rounded border-gray-300 text-orange-600 focus:ring-orange-500 cursor-pointer"
              />
              <p className="text-xs font-medium text-gray-500 flex-1">
                提交列表 ({filteredSubmissions.length}{filteredSubmissions.length !== submissions.length ? `/${submissions.length}` : ''})
              </p>
            </div>

            {filteredSubmissions.length === 0 && submissionSearch && (
              <p className="text-xs text-gray-400 px-1">未找到匹配的提交</p>
            )}

            {visibleSubmissions.map((s) => (
              <SubmissionPanel
                key={s.submission_id}
                submission={s}
                selected={selected === s.submission_id}
                onSelect={() => setSelected(s.submission_id)}
                checked={checkedIds.has(s.submission_id)}
                onCheck={(c) => handleCheck(s.submission_id, c)}
              />
            ))}

            {/* Load more — shows when visible window < filtered total */}
            {visibleSubmissions.length < filteredSubmissions.length && (
              <button
                type="button"
                onClick={() => setSubmissionVisibleCount((n) => n + GRADE_PAGE_SIZE)}
                aria-label="加载更多提交"
                className="mt-1 w-full rounded border border-gray-200 py-1 text-xs text-gray-500 hover:border-orange-300 hover:text-orange-600 transition-colors"
              >
                更多（{filteredSubmissions.length - visibleSubmissions.length} 条）
              </button>
            )}

            {/* Bulk action bar — visible when at least one submission is selected */}
            {checkedIds.size > 0 && (
              <BulkActionBar
                selectedIds={checkedIds}
                gradeMap={gradeMapRef.current}
                versionMap={versionMapRef.current}
                onBulkFeedback={handleBulkFeedback}
                onBulkPublish={handleBulkPublish}
                onClearSelection={() => setCheckedIds(new Set())}
              />
            )}
          </div>

          {/* Right: grading panel */}
          <div className="flex-1 min-w-0 rounded-lg border border-gray-200 bg-white p-5">
            {selectedSub ? (
              <>
                <div className="mb-4 flex items-center gap-3 text-sm text-gray-600">
                  <span>
                    学生{' '}
                    <StudentLink
                      studentId={selectedSub.student_id}
                      submittedAt={selectedSub.submitted_at}
                    />
                  </span>
                  <span>{formatSubmissionTime(selectedSub.submitted_at)}</span>
                </div>
                <GradeForm
                  submission={selectedSub}
                  onGraded={handleGraded}
                  onVersionUpdate={(sid, vt) => { versionMapRef.current.set(sid, vt) }}
                />
              </>
            ) : (
              <p className="text-sm text-gray-400">从左侧选择一份提交开始批改。</p>
            )}
          </div>
        </div>
      )}
    </section>
  )
}
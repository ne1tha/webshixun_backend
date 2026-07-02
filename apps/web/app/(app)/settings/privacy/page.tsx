'use client'

import { useState, useEffect, useCallback } from 'react'
import Link from 'next/link'
import { motion, AnimatePresence } from 'framer-motion'
import { formatAbsolute } from '@/lib/utils/date'

// System-initiated transition: tween
const TWEEN = { type: 'tween', duration: 0.22, ease: 'easeOut' } as const
// User-gesture transition: spring
const SPRING = { type: 'spring', stiffness: 380, damping: 32 } as const

// ─── Types ────────────────────────────────────────────────────────────────────

type ExportScope = {
  key: string
  label: string
  fields: Array<{ key: string; label: string }>
}

type ExportFormat = 'json' | 'csv' | 'pdf'
type TimeRange = 'all' | 'year' | 'custom'

type ExportHistoryItem = {
  task_id: string
  filename: string
  format: ExportFormat
  created_at: string
  status: 'processing' | 'completed' | 'expired'
  download_url?: string
}

type StepState = {
  scopes: Record<string, boolean>
  format: ExportFormat
  fields: Record<string, Record<string, boolean>>
  timeRange: TimeRange
  dateFrom: string
  dateTo: string
  filename: string
  showTechnicalFields: boolean
}

// ─── Constants ────────────────────────────────────────────────────────────────

const SCOPES: ExportScope[] = [
  {
    key: 'learning_records',
    label: '学习记录',
    fields: [
      { key: 'course_name', label: '课程名称' },
      { key: 'task_name', label: '任务名称' },
      { key: 'started_at', label: '开始时间' },
      { key: 'duration_sec', label: '学习时长' },
    ],
  },
  {
    key: 'submissions',
    label: '提交历史',
    fields: [
      { key: 'task_title', label: '任务名称' },
      { key: 'submitted_at', label: '提交时间' },
      { key: 'code_content', label: '代码内容' },
      { key: 'status', label: '状态' },
    ],
  },
  {
    key: 'grades',
    label: '成绩',
    fields: [
      { key: 'task_title', label: '任务名称' },
      { key: 'ai_score', label: 'AI评分' },
      { key: 'feedback', label: '反馈内容' },
      { key: 'graded_at', label: '批改时间' },
    ],
  },
  {
    key: 'notifications',
    label: '通知',
    fields: [
      { key: 'title', label: '标题' },
      { key: 'body', label: '内容' },
      { key: 'created_at', label: '创建时间' },
      { key: 'read_at', label: '阅读时间' },
    ],
  },
  {
    key: 'community',
    label: '社区贡献',
    fields: [
      { key: 'resource_title', label: '资源标题' },
      { key: 'resource_type', label: '资源类型' },
      { key: 'created_at', label: '上传时间' },
      { key: 'status', label: '审核状态' },
    ],
  },
  {
    key: 'profile',
    label: '个人资料',
    fields: [
      { key: 'name', label: '姓名' },
      { key: 'email', label: '邮箱' },
      { key: 'role', label: '角色' },
      { key: 'created_at', label: '注册时间' },
    ],
  },
]

// Technical fields for advanced users (data analysis / system integration)
// These are hidden by default and only shown when user toggles "显示技术字段"
const TECHNICAL_FIELDS: Record<string, Array<{ key: string; label: string }>> = {
  learning_records: [
    { key: 'course_id', label: '课程ID' },
    { key: 'task_id', label: '任务ID' },
  ],
  submissions: [
    { key: 'submission_id', label: '提交ID' },
  ],
  grades: [],
  notifications: [],
  community: [],
  profile: [],
}

const FORMAT_OPTIONS: Array<{ value: ExportFormat; label: string; desc: string }> = [
  { value: 'json', label: 'JSON', desc: '结构化数据，适合技术分析' },
  { value: 'csv', label: 'CSV', desc: '电子表格兼容，适合数据查看' },
  { value: 'pdf', label: 'PDF 报告', desc: '可读格式，适合存档分享' },
]

const STEP_LABELS = ['选择范围', '选择格式', '字段配置', '时间范围', '文件名', '确认']

function todayStr() {
  return new Date().toISOString().slice(0, 10)
}

function defaultFilename() {
  return `我的学习数据_${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`
}

function initFields(): Record<string, Record<string, boolean>> {
  const r: Record<string, Record<string, boolean>> = {}
  for (const scope of SCOPES) {
    const scopeFields: Record<string, boolean> = {}
    // Default fields: all enabled
    for (const f of scope.fields) {
      scopeFields[f.key] = true
    }
    // Technical fields: disabled by default
    const techFields = TECHNICAL_FIELDS[scope.key] ?? []
    for (const tf of techFields) {
      scopeFields[tf.key] = false
    }
    r[scope.key] = scopeFields
  }
  return r
}

function initScopes(): Record<string, boolean> {
  const r: Record<string, boolean> = {}
  for (const s of SCOPES) r[s.key] = true
  return r
}

// ─── Sample data preview ─────────────────────────────────────────────────────

function SamplePreview({ scopeKey }: { scopeKey: string }) {
  const SAMPLES: Record<string, object[]> = {
    learning_records: [
      { course_id: 'c-001', task_id: 't-101', started_at: '2026-06-20T09:00:00Z', duration_sec: 1800 },
      { course_id: 'c-001', task_id: 't-102', started_at: '2026-06-21T10:30:00Z', duration_sec: 2400 },
    ],
    submissions: [
      { submission_id: 'sub-aaa', task_title: 'Python 变量练习', submitted_at: '2026-06-20T10:00:00Z', status: 'graded' },
      { submission_id: 'sub-bbb', task_title: '列表推导', submitted_at: '2026-06-21T11:00:00Z', status: 'returned' },
    ],
    grades: [
      { task_title: 'Python 变量练习', ai_score: 88, graded_at: '2026-06-20T10:05:00Z' },
      { task_title: '列表推导', ai_score: 92, graded_at: '2026-06-21T11:10:00Z' },
    ],
    notifications: [
      { title: '作业已批改', body: '您的作业已完成批改', created_at: '2026-06-20T10:05:00Z', read_at: '2026-06-20T12:00:00Z' },
      { title: '新课程可用', body: '数据分析基础课程已上线', created_at: '2026-06-21T09:00:00Z', read_at: null },
    ],
    community: [
      { resource_title: 'Python 基础笔记', resource_type: 'document', created_at: '2026-06-15T08:00:00Z', status: 'approved' },
    ],
    profile: [
      { name: '（当前用户）', email: '***@example.com', role: 'student', created_at: '2026-01-10T00:00:00Z' },
    ],
  }
  const rows = (SAMPLES[scopeKey] ?? []).slice(0, 5)
  return (
    <pre className="mt-2 rounded bg-gray-900 p-3 text-xs text-green-300 overflow-x-auto max-h-40 leading-relaxed">
      {JSON.stringify(rows, null, 2)}
    </pre>
  )
}

// ─── Step indicator ───────────────────────────────────────────────────────────

function StepIndicator({ current, total }: { current: number; total: number }) {
  return (
    <nav aria-label="导出向导步骤" className="w-full mb-8">
      <ol className="flex items-center gap-0">
        {STEP_LABELS.map((label, i) => {
          const step = i + 1
          const done = step < current
          const active = step === current
          return (
            <li key={step} className="flex items-center flex-1 min-w-0">
              <div className="flex flex-col items-center gap-1 flex-shrink-0">
                <div
                  className={`flex h-8 w-8 items-center justify-center rounded-full text-sm font-semibold transition-colors
                    ${done ? 'bg-[#D97000] text-white' : active ? 'ring-2 ring-[#D97000] bg-white text-[#D97000]' : 'bg-gray-100 text-gray-400'}`}
                  aria-current={active ? 'step' : undefined}
                >
                  {done ? (
                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                    </svg>
                  ) : (
                    step
                  )}
                </div>
                <span className={`text-[10px] font-medium text-center leading-tight max-w-[60px] truncate ${active ? 'text-[#D97000]' : done ? 'text-gray-600' : 'text-gray-400'}`}>
                  {label}
                </span>
              </div>
              {i < total - 1 && (
                <div className={`flex-1 h-0.5 mt-[-1rem] mx-1 transition-colors ${done ? 'bg-[#D97000]' : 'bg-gray-200'}`} aria-hidden="true" />
              )}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

// ─── Step 1: Choose scopes ────────────────────────────────────────────────────

function Step1Scopes({
  scopes,
  onChange,
}: {
  scopes: Record<string, boolean>
  onChange: (key: string, checked: boolean) => void
}) {
  const allChecked = SCOPES.every((s) => scopes[s.key])
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between mb-2">
        <p className="text-sm text-gray-600">选择需要导出的数据类型（默认全选）</p>
        <button
          type="button"
          className="text-xs text-[#D97000] hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#D97000] rounded"
          onClick={() => SCOPES.forEach((s) => onChange(s.key, !allChecked))}
        >
          {allChecked ? '全部取消' : '全部选择'}
        </button>
      </div>
      {SCOPES.map((scope) => (
        <label
          key={scope.key}
          className="flex items-center gap-3 rounded-lg border p-3 cursor-pointer hover:bg-orange-50 transition-colors"
          style={{ borderColor: scopes[scope.key] ? '#D97000' : undefined, background: scopes[scope.key] ? '#fff7ed' : undefined }}
        >
          <input
            type="checkbox"
            checked={scopes[scope.key] ?? false}
            onChange={(e) => onChange(scope.key, e.target.checked)}
            className="h-4 w-4 accent-[#D97000]"
            aria-label={scope.label}
          />
          <span className="text-sm font-medium text-gray-800">{scope.label}</span>
        </label>
      ))}
    </div>
  )
}

// ─── Step 2: Choose format ────────────────────────────────────────────────────

function Step2Format({
  format,
  onChange,
}: {
  format: ExportFormat
  onChange: (f: ExportFormat) => void
}) {
  return (
    <div className="space-y-3">
      <p className="text-sm text-gray-600 mb-2">选择导出文件格式</p>
      {FORMAT_OPTIONS.map((opt) => (
        <label
          key={opt.value}
          className="flex items-start gap-3 rounded-lg border p-4 cursor-pointer hover:bg-orange-50 transition-colors"
          style={{ borderColor: format === opt.value ? '#D97000' : undefined, background: format === opt.value ? '#fff7ed' : undefined }}
        >
          <input
            type="radio"
            name="export-format"
            value={opt.value}
            checked={format === opt.value}
            onChange={() => onChange(opt.value)}
            className="mt-0.5 h-4 w-4 accent-[#D97000]"
          />
          <div>
            <p className="text-sm font-semibold text-gray-800">{opt.label}</p>
            <p className="text-xs text-gray-500 mt-0.5">{opt.desc}</p>
          </div>
        </label>
      ))}
    </div>
  )
}

// ─── Step 3: Field config ─────────────────────────────────────────────────────

function Step3Fields({
  scopes,
  format,
  fields,
  showTechnicalFields,
  onChange,
  onToggleTechnical,
}: {
  scopes: Record<string, boolean>
  format: ExportFormat
  fields: Record<string, Record<string, boolean>>
  showTechnicalFields: boolean
  onChange: (scopeKey: string, fieldKey: string, checked: boolean) => void
  onToggleTechnical: (show: boolean) => void
}) {
  const [preview, setPreview] = useState<string | null>(null)
  const activeScopes = SCOPES.filter((s) => scopes[s.key])

  if (format === 'pdf') {
    return (
      <div className="rounded-lg bg-amber-50 border border-amber-200 p-4 text-sm text-amber-800">
        PDF 报告格式将自动包含所有已选范围的概要信息，无需配置字段。
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-gray-600">为每个数据类型选择需要导出的字段</p>

      {/* Advanced options: technical fields toggle */}
      <details className="rounded-lg border border-gray-200 bg-gray-50">
        <summary className="cursor-pointer px-4 py-3 text-sm font-medium text-gray-700 hover:bg-gray-100 transition-colors">
          高级选项
        </summary>
        <div className="border-t border-gray-200 px-4 py-3 space-y-2">
          <label className="flex items-start gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={showTechnicalFields}
              onChange={(e) => onToggleTechnical(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-gray-300 text-[#D97000] focus:ring-[#D97000]"
            />
            <div>
              <span className="text-sm font-medium text-gray-800">显示技术字段（用于数据分析和系统对接）</span>
              <p className="text-xs text-gray-500 mt-0.5">
                技术字段包含系统内部标识符（如课程ID、任务ID、提交ID），通常用于数据分析或与其他系统对接。
              </p>
            </div>
          </label>
        </div>
      </details>

      {activeScopes.map((scope) => {
        const defaultFields = scope.fields
        const techFields = TECHNICAL_FIELDS[scope.key] ?? []
        const allFields = showTechnicalFields ? [...defaultFields, ...techFields] : defaultFields

        return (
          <div key={scope.key} className="rounded-lg border p-4 space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-gray-800">{scope.label}</h3>
              <button
                type="button"
                className="text-xs text-[#D97000] hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#D97000] rounded"
                onClick={() => setPreview(preview === scope.key ? null : scope.key)}
                aria-expanded={preview === scope.key}
                aria-controls={`preview-${scope.key}`}
              >
                {preview === scope.key ? '隐藏预览' : '预览前5条'}
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {allFields.map((field) => (
                <label key={field.key} className="flex items-center gap-2 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={fields[scope.key]?.[field.key] ?? true}
                    onChange={(e) => onChange(scope.key, field.key, e.target.checked)}
                    className="h-3.5 w-3.5 accent-[#D97000]"
                  />
                  <span className="text-gray-700">{field.label}</span>
                </label>
              ))}
            </div>
            <AnimatePresence>
              {preview === scope.key && (
                <motion.div
                  id={`preview-${scope.key}`}
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={TWEEN}
                  className="overflow-hidden"
                >
                  <SamplePreview scopeKey={scope.key} />
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )
      })}
    </div>
  )
}

// ─── Step 4: Time range ───────────────────────────────────────────────────────

function Step4TimeRange({
  timeRange,
  dateFrom,
  dateTo,
  onChange,
  onDateChange,
}: {
  timeRange: TimeRange
  dateFrom: string
  dateTo: string
  onChange: (r: TimeRange) => void
  onDateChange: (field: 'dateFrom' | 'dateTo', v: string) => void
}) {
  const options: Array<{ value: TimeRange; label: string }> = [
    { value: 'all', label: '全部时间' },
    { value: 'year', label: '最近 1 年' },
    { value: 'custom', label: '自定义范围' },
  ]
  return (
    <div className="space-y-3">
      <p className="text-sm text-gray-600 mb-2">选择要导出的数据时间范围</p>
      {options.map((opt) => (
        <label
          key={opt.value}
          className="flex items-center gap-3 rounded-lg border p-3 cursor-pointer hover:bg-orange-50 transition-colors"
          style={{ borderColor: timeRange === opt.value ? '#D97000' : undefined, background: timeRange === opt.value ? '#fff7ed' : undefined }}
        >
          <input
            type="radio"
            name="time-range"
            value={opt.value}
            checked={timeRange === opt.value}
            onChange={() => onChange(opt.value)}
            className="h-4 w-4 accent-[#D97000]"
          />
          <span className="text-sm font-medium text-gray-800">{opt.label}</span>
        </label>
      ))}
      <AnimatePresence>
        {timeRange === 'custom' && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={TWEEN}
            className="overflow-hidden"
          >
            <div className="flex flex-col sm:flex-row gap-3 pt-2">
              <div className="flex-1">
                <label htmlFor="date-from" className="block text-xs font-medium text-gray-600 mb-1">开始日期</label>
                <input
                  id="date-from"
                  type="date"
                  value={dateFrom}
                  max={dateTo || todayStr()}
                  onChange={(e) => onDateChange('dateFrom', e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#D97000] focus:border-transparent"
                />
              </div>
              <div className="flex-1">
                <label htmlFor="date-to" className="block text-xs font-medium text-gray-600 mb-1">结束日期</label>
                <input
                  id="date-to"
                  type="date"
                  value={dateTo}
                  min={dateFrom || undefined}
                  max={todayStr()}
                  onChange={(e) => onDateChange('dateTo', e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#D97000] focus:border-transparent"
                />
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

// ─── Step 5: Filename ─────────────────────────────────────────────────────────

function Step5Filename({
  filename,
  format,
  scopes,
  onChange,
}: {
  filename: string
  format: ExportFormat
  scopes: Record<string, boolean>
  onChange: (v: string) => void
}) {
  const activeCount = Object.values(scopes).filter(Boolean).length
  const extMap: Record<ExportFormat, string> = { json: '.json', csv: '.zip', pdf: '.pdf' }
  const ext = extMap[format]
  const estimatedKb = activeCount * 8

  return (
    <div className="space-y-4">
      <div>
        <label htmlFor="export-filename" className="block text-sm font-medium text-gray-700 mb-1">
          文件名
        </label>
        <div className="flex items-center gap-2">
          <input
            id="export-filename"
            type="text"
            value={filename}
            onChange={(e) => onChange(e.target.value)}
            maxLength={80}
            className="flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#D97000] focus:border-transparent"
            placeholder="输入文件名"
            aria-describedby="filename-hint"
          />
          <span className="text-sm text-gray-400 shrink-0">{ext}</span>
        </div>
        <p id="filename-hint" className="mt-1.5 text-xs text-gray-400">
          最终文件名: <span className="font-mono">{filename || '(未填)'}{ext}</span>
        </p>
      </div>
      <div className="rounded-lg bg-gray-50 border px-4 py-3">
        <p className="text-xs text-gray-500">
          预估文件大小: <span className="font-semibold text-gray-700">~{estimatedKb} KB</span>
          <span className="ml-2 text-gray-400">（{activeCount} 个数据类型）</span>
        </p>
        <p className="text-xs text-gray-400 mt-1">实际大小取决于您的数据量，可能与预估有较大差异。</p>
      </div>
    </div>
  )
}

// ─── Step 6: Confirm + submit ─────────────────────────────────────────────────

type TaskStatus = {
  status: 'processing' | 'completed' | 'failed'
  progress?: number
  download_url?: string
}

function Step6Confirm({
  state,
  onSubmit,
}: {
  state: StepState
  onSubmit: () => void
}) {
  const [submitting, setSubmitting] = useState(false)
  const [taskId, setTaskId] = useState<string | null>(null)
  const [taskStatus, setTaskStatus] = useState<TaskStatus | null>(null)
  const [error, setError] = useState<string | null>(null)

  const extMap: Record<ExportFormat, string> = { json: '.json', csv: '.zip', pdf: '.pdf' }
  const activeScopes = SCOPES.filter((s) => state.scopes[s.key]).map((s) => s.label)
  const formatLabel = FORMAT_OPTIONS.find((f) => f.value === state.format)?.label ?? state.format

  const timeRangeLabel =
    state.timeRange === 'all'
      ? '全部时间'
      : state.timeRange === 'year'
      ? '最近 1 年'
      : `${state.dateFrom} 至 ${state.dateTo}`

  useEffect(() => {
    if (!taskId || taskStatus?.status === 'completed' || taskStatus?.status === 'failed') return
    const interval = setInterval(async () => {
      try {
        const res = await fetch(`/api/auth/profile/export-status/${taskId}`)
        if (!res.ok) return
        const data: TaskStatus = await res.json()
        setTaskStatus(data)
      } catch {
        // non-fatal polling error
      }
    }, 3000)
    return () => clearInterval(interval)
  }, [taskId, taskStatus?.status])

  async function handleSubmit() {
    setSubmitting(true)
    setError(null)
    try {
      const payload = {
        scopes: Object.entries(state.scopes)
          .filter(([, v]) => v)
          .map(([k]) => k),
        format: state.format,
        fields: state.fields,
        time_range: state.timeRange,
        date_from: state.dateFrom || null,
        date_to: state.dateTo || null,
        filename: state.filename,
      }
      const res = await fetch('/api/auth/profile/export-data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error((err as { detail?: string }).detail ?? '请求失败')
      }
      const data = await res.json() as { task_id: string }
      setTaskId(data.task_id)
      setTaskStatus({ status: 'processing', progress: 0 })
    } catch (e) {
      setError(e instanceof Error ? e.message : '未知错误')
    } finally {
      setSubmitting(false)
    }
  }

  async function handleDownload() {
    if (!taskId) return
    const res = await fetch(`/api/auth/profile/download-export/${taskId}`)
    if (!res.ok) return
    const blob = await res.blob()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${state.filename}${extMap[state.format]}`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="space-y-5">
      <div className="rounded-lg border bg-gray-50 divide-y">
        <SummaryRow label="数据范围" value={activeScopes.join('、') || '（未选）'} />
        <SummaryRow label="导出格式" value={formatLabel} />
        <SummaryRow label="时间范围" value={timeRangeLabel} />
        <SummaryRow label="文件名" value={`${state.filename}${extMap[state.format]}`} mono />
      </div>

      {error && (
        <p className="rounded-lg bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700" role="alert">
          {error}
        </p>
      )}

      {!taskId ? (
        <button
          type="button"
          onClick={() => { void handleSubmit() }}
          disabled={submitting || activeScopes.length === 0}
          className="w-full rounded-lg bg-[#D97000] px-4 py-2.5 text-sm font-semibold text-white hover:bg-orange-600 disabled:opacity-50 disabled:cursor-not-allowed transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97000] focus-visible:ring-offset-2"
          aria-busy={submitting}
        >
          {submitting ? (
            <span className="flex items-center justify-center gap-2">
              <span className="inline-block h-3.5 w-3.5 rounded-full border-2 border-white border-t-transparent animate-spin" aria-hidden="true" />
              正在提交…
            </span>
          ) : (
            '生成'
          )}
        </button>
      ) : (
        <div className="space-y-3">
          <div>
            <div className="flex items-center justify-between text-xs text-gray-600 mb-1">
              <span>
                {taskStatus?.status === 'completed'
                  ? '处理完成'
                  : taskStatus?.status === 'failed'
                  ? '处理失败'
                  : '正在生成…'}
              </span>
              <span>{taskStatus?.progress ?? 0}%</span>
            </div>
            <div
              className="h-2 w-full rounded-full bg-gray-200 overflow-hidden"
              role="progressbar"
              aria-valuenow={taskStatus?.progress ?? 0}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <motion.div
                className={`h-full rounded-full ${taskStatus?.status === 'failed' ? 'bg-red-500' : 'bg-[#D97000]'}`}
                animate={{ width: `${taskStatus?.progress ?? 0}%` }}
                transition={TWEEN}
              />
            </div>
          </div>

          {taskStatus?.status === 'completed' && (
            <button
              type="button"
              onClick={() => { void handleDownload() }}
              className="w-full rounded-lg bg-green-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-green-700 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-600 focus-visible:ring-offset-2"
            >
              下载
            </button>
          )}
          {taskStatus?.status === 'failed' && (
            <p className="text-sm text-red-600 text-center">生成失败，请返回重试。</p>
          )}
        </div>
      )}
    </div>
  )
}

function SummaryRow({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-start gap-4 px-4 py-3">
      <span className="text-xs font-medium text-gray-500 w-20 shrink-0 pt-0.5">{label}</span>
      <span className={`text-sm text-gray-800 ${mono ? 'font-mono text-xs' : ''}`}>{value}</span>
    </div>
  )
}

// ─── Export history ───────────────────────────────────────────────────────────

const STATUS_BADGE: Record<ExportHistoryItem['status'], { label: string; classes: string }> = {
  processing: { label: '处理中', classes: 'bg-amber-100 text-amber-700' },
  completed: { label: '已完成', classes: 'bg-green-100 text-green-700' },
  expired: { label: '已过期', classes: 'bg-gray-100 text-gray-500' },
}

const FORMAT_LABEL: Record<ExportFormat, string> = { json: 'JSON', csv: 'CSV', pdf: 'PDF' }

function ExportHistory() {
  const [history, setHistory] = useState<ExportHistoryItem[]>([])
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/auth/profile/export-history')
      if (!res.ok) return
      const data: ExportHistoryItem[] = await res.json()
      setHistory(data)
    } catch {
      // non-fatal
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void load() }, [load])

  async function handleDownload(item: ExportHistoryItem) {
    const res = await fetch(`/api/auth/profile/download-export/${item.task_id}`)
    if (!res.ok) return
    const blob = await res.blob()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = item.filename
    a.click()
    URL.revokeObjectURL(url)
  }

  if (loading) {
    return (
      <div className="animate-pulse space-y-2">
        <div className="h-4 w-1/4 rounded bg-gray-200" />
        <div className="h-24 rounded bg-gray-100" />
      </div>
    )
  }

  return (
    <div className="rounded-lg border bg-white shadow-sm overflow-hidden">
      <div className="px-4 py-3 border-b bg-gray-50 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-gray-700">导出历史</h2>
        <button
          type="button"
          onClick={() => { void load() }}
          className="text-xs text-[#D97000] hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#D97000] rounded"
        >
          刷新
        </button>
      </div>

      {history.length === 0 ? (
        <div className="px-4 py-6 text-center">
          <p className="text-sm text-gray-500">暂无导出记录。</p>
          <p className="text-xs text-gray-400 mt-1">完成上面的向导后，导出记录会出现在这里。</p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-gray-500 border-b bg-gray-50">
              <tr>
                <th className="px-4 py-2 text-left font-medium">文件名</th>
                <th className="px-4 py-2 text-center font-medium">格式</th>
                <th className="px-4 py-2 text-center font-medium">生成时间</th>
                <th className="px-4 py-2 text-center font-medium">状态</th>
                <th className="px-4 py-2 text-right font-medium">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {history.map((item) => {
                const badge = STATUS_BADGE[item.status]
                return (
                  <tr key={item.task_id} className="hover:bg-gray-50">
                    <td className="px-4 py-3 text-gray-800 font-mono text-xs max-w-[180px] truncate" title={item.filename}>
                      {item.filename}
                    </td>
                    <td className="px-4 py-3 text-center text-xs font-medium text-gray-600">
                      {FORMAT_LABEL[item.format]}
                    </td>
                    <td className="px-4 py-3 text-center text-xs text-gray-400">
                      {formatAbsolute(item.created_at, true)}
                    </td>
                    <td className="px-4 py-3 text-center">
                      <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${badge.classes}`}>
                        {badge.label}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {item.status === 'completed' && (
                        <button
                          type="button"
                          onClick={() => { void handleDownload(item) }}
                          className="text-xs text-[#D97000] hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#D97000] rounded"
                        >
                          下载
                        </button>
                      )}
                      {item.status === 'expired' && (
                        <span className="text-xs text-gray-400">已过期</span>
                      )}
                      {item.status === 'processing' && (
                        <span className="text-xs text-amber-600">处理中…</span>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

// ─── Main page ────────────────────────────────────────────────────────────────

export default function DataExportPage() {
  const [step, setStep] = useState(1)
  const TOTAL_STEPS = STEP_LABELS.length

  const [state, setState] = useState<StepState>(() => ({
    scopes: initScopes(),
    format: 'json',
    fields: initFields(),
    timeRange: 'all',
    dateFrom: '',
    dateTo: '',
    filename: defaultFilename(),
    showTechnicalFields: false,
  }))

  function updateScopes(key: string, checked: boolean) {
    setState((s) => ({ ...s, scopes: { ...s.scopes, [key]: checked } }))
  }

  function updateFormat(format: ExportFormat) {
    setState((s) => ({ ...s, format }))
  }

  function updateField(scopeKey: string, fieldKey: string, checked: boolean) {
    setState((s) => ({
      ...s,
      fields: {
        ...s.fields,
        [scopeKey]: { ...s.fields[scopeKey], [fieldKey]: checked },
      },
    }))
  }

  function updateTimeRange(timeRange: TimeRange) {
    setState((s) => ({ ...s, timeRange }))
  }

  function updateDateField(field: 'dateFrom' | 'dateTo', value: string) {
    setState((s) => ({ ...s, [field]: value }))
  }

  function updateFilename(filename: string) {
    setState((s) => ({ ...s, filename }))
  }

  function updateShowTechnicalFields(show: boolean) {
    setState((s) => {
      // When toggling technical fields, update field selections accordingly
      const newFields = { ...s.fields }
      for (const scope of SCOPES) {
        const techFields = TECHNICAL_FIELDS[scope.key] ?? []
        for (const tf of techFields) {
          if (newFields[scope.key]) {
            newFields[scope.key] = { ...newFields[scope.key], [tf.key]: show }
          }
        }
      }
      return { ...s, showTechnicalFields: show, fields: newFields }
    })
  }

  function canProceed(): boolean {
    if (step === 1) return Object.values(state.scopes).some(Boolean)
    if (step === 4 && state.timeRange === 'custom') {
      return Boolean(state.dateFrom && state.dateTo && state.dateFrom <= state.dateTo)
    }
    if (step === 5) return state.filename.trim().length > 0
    return true
  }

  const stepTitles: Record<number, string> = {
    1: '选择数据范围',
    2: '选择导出格式',
    3: '配置导出字段',
    4: '设置时间范围',
    5: '设置文件名',
    6: '确认并生成',
  }

  return (
    <section className="mx-auto max-w-2xl px-4 py-8 space-y-8">
      {/* Breadcrumb */}
      <nav aria-label="面包屑导航" className="flex items-center gap-1.5 text-xs text-gray-400">
        <Link href="/dashboard" className="hover:text-[#D97000] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#D97000] rounded">
          首页
        </Link>
        <span aria-hidden="true">/</span>
        <Link href="/profile" className="hover:text-[#D97000] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#D97000] rounded">
          个人主页
        </Link>
        <span aria-hidden="true">/</span>
        <span className="text-gray-700" aria-current="page">数据导出</span>
      </nav>

      {/* Header */}
      <div>
        <h1 className="text-xl font-bold text-gray-900">数据导出</h1>
        <p className="mt-1 text-sm text-gray-500">
          根据 GDPR 数据可携带权，您可以将个人学习数据导出为标准格式。导出文件有效期 24 小时。
        </p>
        <div className="mt-3 rounded-md border border-blue-200 bg-blue-50 p-3">
          <p className="text-sm text-blue-800">
            💡 如果只需要学习报告（成绩、知识点掌握度、提交历史），可以访问
            {' '}
            <Link href="/profile/export" className="font-medium underline hover:text-blue-900">
              个人主页的数据导出
            </Link>
            ，操作更简单快捷。
          </p>
        </div>
      </div>

      {/* Wizard card */}
      <div className="rounded-xl border bg-white shadow-sm p-6">
        <StepIndicator current={step} total={TOTAL_STEPS} />

        <div className="mb-6">
          <h2 className="text-base font-semibold text-gray-800 mb-4">{stepTitles[step]}</h2>

          <AnimatePresence mode="wait">
            <motion.div
              key={step}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={TWEEN}
            >
              {step === 1 && (
                <Step1Scopes scopes={state.scopes} onChange={updateScopes} />
              )}
              {step === 2 && (
                <Step2Format format={state.format} onChange={updateFormat} />
              )}
              {step === 3 && (
                <Step3Fields
                  scopes={state.scopes}
                  format={state.format}
                  fields={state.fields}
                  showTechnicalFields={state.showTechnicalFields}
                  onChange={updateField}
                  onToggleTechnical={updateShowTechnicalFields}
                />
              )}
              {step === 4 && (
                <Step4TimeRange
                  timeRange={state.timeRange}
                  dateFrom={state.dateFrom}
                  dateTo={state.dateTo}
                  onChange={updateTimeRange}
                  onDateChange={updateDateField}
                />
              )}
              {step === 5 && (
                <Step5Filename
                  filename={state.filename}
                  format={state.format}
                  scopes={state.scopes}
                  onChange={updateFilename}
                />
              )}
              {step === 6 && (
                <Step6Confirm state={state} onSubmit={() => { /* handled internally */ }} />
              )}
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Step navigation */}
        <div className="flex items-center justify-between pt-4 border-t">
          <button
            type="button"
            onClick={() => setStep((s) => Math.max(1, s - 1))}
            disabled={step === 1}
            className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-400"
          >
            上一步
          </button>
          <span className="text-xs text-gray-400">{step} / {TOTAL_STEPS}</span>
          {step < TOTAL_STEPS ? (
            <button
              type="button"
              onClick={() => setStep((s) => Math.min(TOTAL_STEPS, s + 1))}
              disabled={!canProceed()}
              className="rounded-lg bg-[#D97000] px-4 py-2 text-sm font-medium text-white hover:bg-orange-600 disabled:opacity-40 disabled:cursor-not-allowed transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97000] focus-visible:ring-offset-2"
            >
              下一步
            </button>
          ) : (
            <div /> /* Step 6 has its own action button */
          )}
        </div>
      </div>

      {/* Export history */}
      <ExportHistory />
    </section>
  )
}

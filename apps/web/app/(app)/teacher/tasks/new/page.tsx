'use client'

/**
 * Teacher: Create New Task — /teacher/tasks/new
 *
 * Design source: design/platforms/ux/teacher-flow.md §场景5
 * API: POST /tasks (lms-api.yaml — teacher-only endpoint)
 * educational-ux: teacher sees distribution, task creation is a teacher-facing action,
 *   no student-facing patterns (no mastery grids, no励志话语, no forced sharing).
 *
 * Supports: assignment / quiz / video / document / report
 * Course dropdown from lmsApi.getCourses()
 * Card-style task type selector with orange border highlight + tween transition
 * Type-specific fields shown dynamically
 * Redirect to /teacher/dashboard on success, toast "任务已创建"
 */

import { useState, useCallback, useEffect, Suspense, useRef } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { motion, useReducedMotion, AnimatePresence } from 'framer-motion'
import dynamic from 'next/dynamic'
import {
  ChartColumn,
  CheckSquare,
  ClipboardList,
  Code2,
  FileText,
  Video,
  X,
  type LucideIcon,
} from 'lucide-react'
import { lmsApi } from '@/lib/api/lms'
import { useUserStore } from '@/lib/store'
import type { Course, TaskType, Section, SectionStudent } from '@/lib/types/lms'
import { VideoUploader } from '@/components/teacher/VideoUploader'

// Monaco loaded lazily — never enters the main bundle
const MonacoEditor = dynamic(
  () => import('@monaco-editor/react').then((m) => m.default),
  { ssr: false, loading: () => <div className="animate-pulse bg-neutral-100 h-64 rounded" /> }
)

// ── Task type card config ──────────────────────────────────────────────────

interface TaskTypeConfig {
  label: string
  Icon: LucideIcon
  description: string
  hasRubric: boolean
  hasStarterCode: boolean
  descLabel: string
}

const TASK_TYPE_CONFIG: Record<TaskType, TaskTypeConfig> = {
  assignment: {
    label: '作业',
    Icon: Code2,
    description: '代码/文本提交，支持 AI 自动批改',
    hasRubric: true,
    hasStarterCode: true,
    descLabel: '题目内容',
  },
  quiz: {
    label: '测验',
    Icon: CheckSquare,
    description: '计时代码测验，AI 自动评分',
    hasRubric: true,
    hasStarterCode: true,
    descLabel: '测验题目',
  },
  video: {
    label: '视频',
    Icon: Video,
    description: '学生观看视频，系统追踪观看进度',
    hasRubric: false,
    hasStarterCode: false,
    descLabel: '视频说明',
  },
  document: {
    label: '文档',
    Icon: FileText,
    description: '学生上传文档，教师手动批改',
    hasRubric: false,
    hasStarterCode: false,
    descLabel: '作业说明',
  },
  report: {
    label: '报告',
    Icon: ChartColumn,
    description: '项目报告提交，支持 AI 语义分析',
    hasRubric: true,
    hasStarterCode: false,
    descLabel: '报告要求',
  },
  exam: {
    label: '考试',
    Icon: ClipboardList,
    description: '正式考试，限时作答，AI 辅助批改。推荐使用智能组卷生成试题。',
    hasRubric: true,
    hasStarterCode: false,
    descLabel: '考试说明',
  },
}

const TASK_TYPES = Object.keys(TASK_TYPE_CONFIG) as TaskType[]

const DEFAULT_RUBRIC_TEMPLATE = `## 评分维度

- 正确性（40分）：输出与预期一致，边界情况处理正确
- 代码质量（30分）：变量命名规范，无冗余代码，有适当注释
- 算法效率（20分）：时间复杂度合理，无不必要的嵌套循环
- 错误处理（10分）：对异常输入有防护措施
`

// ── Toast component ────────────────────────────────────────────────────────

interface ToastProps {
  message: string
  type: 'success' | 'error'
  onDismiss: () => void
}

function Toast({ message, type, onDismiss }: ToastProps) {
  return (
    <motion.div
      role="status"
      aria-live="polite"
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 16 }}
      transition={{ type: 'tween', duration: 0.22, ease: 'easeOut' }}
      className={[
        'fixed bottom-6 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 rounded-lg px-5 py-3 shadow-lg text-sm font-medium',
        type === 'success' ? 'bg-green-700 text-white' : 'bg-red-700 text-white',
      ].join(' ')}
    >
      {message}
      <button
        type="button"
        onClick={onDismiss}
        aria-label="关闭提示"
        className="ml-2 opacity-80 hover:opacity-100"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </motion.div>
  )
}

// ── Submission-config sub-form: assignment ─────────────────────────────────

interface AssignmentConfigProps {
  language: string
  expectedOutput: string
  onLanguageChange: (v: string) => void
  onExpectedOutputChange: (v: string) => void
  disabled: boolean
}

function AssignmentConfigFields({
  language,
  expectedOutput,
  onLanguageChange,
  onExpectedOutputChange,
  disabled,
}: AssignmentConfigProps) {
  return (
    <div className="space-y-3">
      <div>
        <label htmlFor="code-language" className="block text-xs font-medium text-neutral-600 mb-1">
          编程语言
        </label>
        <select
          id="code-language"
          value={language}
          onChange={(e) => onLanguageChange(e.target.value)}
          disabled={disabled}
          className="rounded border border-neutral-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500 disabled:bg-neutral-50"
        >
          <option value="python">Python</option>
          <option value="javascript">JavaScript</option>
          <option value="java">Java</option>
          <option value="cpp">C++</option>
        </select>
      </div>
      <div>
        <label htmlFor="expected-output" className="block text-xs font-medium text-neutral-600 mb-1">
          预期输出（可选，供学生对照）
        </label>
        <textarea
          id="expected-output"
          rows={3}
          value={expectedOutput}
          onChange={(e) => onExpectedOutputChange(e.target.value)}
          disabled={disabled}
          placeholder="例：[1, 2, 3, 4, 5]"
          className="w-full rounded border border-neutral-300 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-orange-500 disabled:bg-neutral-50 resize-y"
        />
      </div>
    </div>
  )
}

// ── Submission-config sub-form: video ──────────────────────────────────────

interface VideoConfigProps {
  videoUrl: string
  onVideoUrlChange: (v: string) => void
  disabled: boolean
  courseId: string
}

function VideoConfigFields({ videoUrl, onVideoUrlChange, disabled, courseId }: VideoConfigProps) {
  const [uploaderOpen, setUploaderOpen] = useState(false)
  const prefersReduced = useReducedMotion()

  const handleUploaderComplete = (url: string) => {
    onVideoUrlChange(url)
    setUploaderOpen(false)
  }

  return (
    <div className="space-y-3">
      <div>
        <label htmlFor="video-url" className="block text-xs font-medium text-neutral-600 mb-1">
          视频 URL <span className="text-red-500" aria-hidden="true">*</span>
        </label>
        <div className="flex gap-2">
          <input
            id="video-url"
            type="url"
            value={videoUrl}
            onChange={(e) => onVideoUrlChange(e.target.value)}
            disabled={disabled}
            placeholder="https://example.com/video.mp4 或 OBS 路径"
            className="flex-1 rounded border border-neutral-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500 disabled:bg-neutral-50"
          />
          <button
            type="button"
            onClick={() => setUploaderOpen(true)}
            disabled={disabled}
            className="shrink-0 rounded border border-orange-400 px-3 py-2 text-xs font-medium text-orange-600 hover:bg-orange-50 disabled:opacity-50 whitespace-nowrap"
          >
            上传视频文件
          </button>
        </div>
        <p className="mt-0.5 text-xs text-neutral-400">支持 MP4、HLS 和华为云 OBS 路径，或点击右侧直接上传</p>
      </div>

      {/* Video upload slide-over panel */}
      <AnimatePresence>
        {uploaderOpen && (
          <>
            {/* Backdrop */}
            <motion.div
              key="video-uploader-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={prefersReduced ? { duration: 0 } : { duration: 0.2 }}
              className="fixed inset-0 z-40 bg-black/40"
              onClick={() => setUploaderOpen(false)}
              aria-hidden="true"
            />
            {/* Panel */}
            <motion.div
              key="video-uploader-panel"
              role="dialog"
              aria-modal="true"
              aria-label="上传视频文件"
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={prefersReduced ? { duration: 0 } : { type: 'tween', duration: 0.28, ease: 'easeOut' }}
              className="fixed right-0 top-0 bottom-0 z-50 flex w-full max-w-md flex-col bg-white shadow-2xl"
            >
              {/* Panel header */}
              <div className="flex items-center justify-between border-b px-5 py-4">
                <h2 className="text-sm font-semibold text-neutral-900">上传视频文件</h2>
                <button
                  type="button"
                  onClick={() => setUploaderOpen(false)}
                  className="rounded p-1 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-800"
                  aria-label="关闭上传面板"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              {/* Panel body */}
              <div className="flex-1 overflow-y-auto px-5 py-5">
                <VideoUploader
                  courseId={courseId}
                  onComplete={handleUploaderComplete}
                  onClose={() => setUploaderOpen(false)}
                />
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  )
}

// ── Submission-config sub-form: quiz ──────────────────────────────────────

interface QuizConfigProps {
  questionCount: number
  totalScore: number
  onQuestionCountChange: (v: number) => void
  onTotalScoreChange: (v: number) => void
  disabled: boolean
}

function QuizConfigFields({
  questionCount,
  totalScore,
  onQuestionCountChange,
  onTotalScoreChange,
  disabled,
}: QuizConfigProps) {
  return (
    <div className="flex gap-4 flex-wrap">
      <div>
        <label htmlFor="quiz-question-count" className="block text-xs font-medium text-neutral-600 mb-1">
          题目数量
        </label>
        <input
          id="quiz-question-count"
          type="number"
          min={1}
          max={100}
          value={questionCount}
          onChange={(e) => onQuestionCountChange(Math.max(1, parseInt(e.target.value, 10) || 1))}
          disabled={disabled}
          className="w-24 rounded border border-neutral-300 px-3 py-2 text-sm text-center focus:outline-none focus:ring-2 focus:ring-orange-500 disabled:bg-neutral-50"
        />
      </div>
      <div>
        <label htmlFor="quiz-total-score" className="block text-xs font-medium text-neutral-600 mb-1">
          总分
        </label>
        <input
          id="quiz-total-score"
          type="number"
          min={1}
          max={1000}
          value={totalScore}
          onChange={(e) => onTotalScoreChange(Math.max(1, parseInt(e.target.value, 10) || 100))}
          disabled={disabled}
          className="w-24 rounded border border-neutral-300 px-3 py-2 text-sm text-center focus:outline-none focus:ring-2 focus:ring-orange-500 disabled:bg-neutral-50"
        />
      </div>
    </div>
  )
}

// ── Submission-config sub-form: exam ──────────────────────────────────────

interface ExamConfigProps {
  timeLimitMinutes: number
  passingScore: number
  onTimeLimitChange: (v: number) => void
  onPassingScoreChange: (v: number) => void
  disabled: boolean
}

function ExamConfigFields({
  timeLimitMinutes,
  passingScore,
  onTimeLimitChange,
  onPassingScoreChange,
  disabled,
}: ExamConfigProps) {
  return (
    <div className="flex gap-4 flex-wrap">
      <div>
        <label htmlFor="exam-time-limit" className="block text-xs font-medium text-neutral-600 mb-1">
          考试时长（分钟）
        </label>
        <input
          id="exam-time-limit"
          type="number"
          min={5}
          max={480}
          value={timeLimitMinutes}
          onChange={(e) => onTimeLimitChange(Math.max(5, parseInt(e.target.value, 10) || 90))}
          disabled={disabled}
          className="w-28 rounded border border-neutral-300 px-3 py-2 text-sm text-center focus:outline-none focus:ring-2 focus:ring-orange-500 disabled:bg-neutral-50"
        />
        <p className="mt-0.5 text-xs text-neutral-400">5–480 分钟</p>
      </div>
      <div>
        <label htmlFor="exam-passing-score" className="block text-xs font-medium text-neutral-600 mb-1">
          及格分数线
        </label>
        <input
          id="exam-passing-score"
          type="number"
          min={1}
          max={100}
          value={passingScore}
          onChange={(e) => onPassingScoreChange(Math.max(1, Math.min(100, parseInt(e.target.value, 10) || 60)))}
          disabled={disabled}
          className="w-24 rounded border border-neutral-300 px-3 py-2 text-sm text-center focus:outline-none focus:ring-2 focus:ring-orange-500 disabled:bg-neutral-50"
        />
        <p className="mt-0.5 text-xs text-neutral-400">满分 100 分</p>
      </div>
    </div>
  )
}

// ── Submission-config sub-form: document ──────────────────────────────────

interface DocumentConfigProps {
  documentUrl: string
  onDocumentUrlChange: (v: string) => void
  disabled: boolean
}

function DocumentConfigFields({ documentUrl, onDocumentUrlChange, disabled }: DocumentConfigProps) {
  return (
    <div>
      <label htmlFor="document-url" className="block text-xs font-medium text-neutral-600 mb-1">
        参考文档 URL（可选）
      </label>
      <input
        id="document-url"
        type="url"
        value={documentUrl}
        onChange={(e) => onDocumentUrlChange(e.target.value)}
        disabled={disabled}
        placeholder="https://example.com/template.pdf"
        className="w-full rounded border border-neutral-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500 disabled:bg-neutral-50"
      />
      <p className="mt-0.5 text-xs text-neutral-400">上传供学生参考的模板或说明文档（非必填）</p>
    </div>
  )
}

// ── Form state ─────────────────────────────────────────────────────────────

interface FormState {
  courseId: string
  type: TaskType
  title: string
  description: string
  deadline: string
  rubricMd: string
  starterCode: string
  // assignment-specific
  codeLanguage: string
  expectedOutput: string
  // video-specific
  videoUrl: string
  // quiz-specific
  quizQuestionCount: number
  quizTotalScore: number
  // document-specific
  documentUrl: string
  // exam-specific
  examTimeLimitMinutes: number
  examPassingScore: number
  submitting: boolean
  error: string | null
  /** null = all sections, sectionId = specific section, 'custom' = custom student list */
  targetMode: 'all' | string | 'custom'
  targetExpanded: boolean
  customStudentIds: Set<string>
}

// ── Bulk CSV/JSON import ────────────────────────────────────────────────────
// Parses a CSV or JSON file into task records and calls lmsApi.createTask for each.
// CSV expected columns (header row required): title,type,description,deadline
// JSON expected: array of { title, type, description, deadline? }
// Renders inline status row per task (success / error).

interface ImportRow {
  title: string
  type: string
  description: string
  deadline?: string
}

interface ImportResult {
  row: ImportRow
  status: 'pending' | 'creating' | 'done' | 'error'
  error?: string
}

interface BulkImportPanelProps {
  courseId: string
  onImportComplete: () => void
}

function BulkImportPanel({ courseId, onImportComplete }: BulkImportPanelProps) {
  const [open, setOpen] = useState(false)
  const [rows, setRows] = useState<ImportResult[]>([])
  const [importing, setImporting] = useState(false)
  const [parseError, setParseError] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  function parseFile(text: string, filename: string): ImportRow[] | null {
    try {
      if (filename.endsWith('.json')) {
        const parsed = JSON.parse(text) as unknown
        if (!Array.isArray(parsed)) { setParseError('JSON 文件应为数组格式'); return null }
        return (parsed as ImportRow[])
      }
      // CSV parsing
      const lines = text.split('\n').map((l) => l.trim()).filter(Boolean)
      if (lines.length < 2) { setParseError('CSV 文件至少需要标题行和一行数据'); return null }
      const headers = lines[0]!.split(',').map((h) => h.trim().toLowerCase())
      const titleIdx = headers.indexOf('title')
      const typeIdx = headers.indexOf('type')
      const descIdx = headers.indexOf('description')
      const deadlineIdx = headers.indexOf('deadline')
      if (titleIdx === -1 || typeIdx === -1 || descIdx === -1) {
        setParseError('CSV 缺少必要列：title, type, description')
        return null
      }
      return lines.slice(1).map((line) => {
        const cols = line.split(',').map((c) => c.trim().replace(/^"|"$/g, ''))
        const row: ImportRow = {
          title: cols[titleIdx] ?? '',
          type: cols[typeIdx] ?? 'assignment',
          description: cols[descIdx] ?? '',
        }
        if (deadlineIdx >= 0 && cols[deadlineIdx]) {
          row.deadline = cols[deadlineIdx]
        }
        return row
      }).filter((r) => r.title)
    } catch (e) {
      setParseError(e instanceof Error ? e.message : '文件解析失败')
      return null
    }
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    setParseError(null)
    setRows([])
    const reader = new FileReader()
    reader.onload = (ev) => {
      const text = ev.target?.result as string
      const parsed = parseFile(text, file.name)
      if (parsed) {
        setRows(parsed.map((row) => ({ row, status: 'pending' as const })))
      }
    }
    reader.readAsText(file, 'utf-8')
  }

  async function handleImport() {
    if (!courseId.trim()) { setParseError('请先选择所属课程'); return }
    if (rows.length === 0) return
    setImporting(true)
    for (let i = 0; i < rows.length; i++) {
      const item = rows[i]!
      setRows((prev) => prev.map((r, j) => j === i ? { ...r, status: 'creating' } : r))
      try {
        await lmsApi.createTask({
          course_id: courseId,
          type: (item.row.type || 'assignment') as TaskType,
          title: item.row.title,
          description: item.row.description,
          deadline: item.row.deadline ? new Date(item.row.deadline).toISOString() : null,
          rubric_md: null,
          submission_config: {},
        })
        setRows((prev) => prev.map((r, j) => j === i ? { ...r, status: 'done' } : r))
      } catch (err) {
        const msg = err instanceof Error ? err.message : '创建失败'
        setRows((prev) => prev.map((r, j) => j === i ? { ...r, status: 'error', error: msg } : r))
      }
    }
    setImporting(false)
    onImportComplete()
  }

  const doneCount = rows.filter((r) => r.status === 'done').length
  const errorCount = rows.filter((r) => r.status === 'error').length

  return (
    <section className="rounded-lg border bg-white p-5 space-y-3">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-sm font-semibold text-neutral-700">批量导入任务</h2>
          <p className="text-xs text-neutral-400 mt-0.5">
            上传 CSV 或 JSON 文件，一次创建多个任务。
            CSV 列：title, type, description, deadline（可选）
          </p>
        </div>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="text-xs text-orange-600 hover:underline"
        >
          {open ? '收起' : '展开'}
        </button>
      </div>

      {open && (
        <div className="space-y-3">
          <div className="flex items-center gap-3 flex-wrap">
            <input
              ref={fileRef}
              type="file"
              accept=".csv,.json"
              onChange={handleFileChange}
              className="sr-only"
              id="bulk-import-file"
            />
            <label
              htmlFor="bulk-import-file"
              className="cursor-pointer rounded border border-neutral-300 px-3 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50 transition-colors"
            >
              选择文件（CSV / JSON）
            </label>
            {rows.length > 0 && (
              <span className="text-xs text-neutral-500">{rows.length} 条任务待导入</span>
            )}
          </div>

          {parseError && (
            <p role="alert" className="text-xs text-red-600">{parseError}</p>
          )}

          {rows.length > 0 && (
            <>
              <div className="max-h-48 overflow-y-auto rounded border border-neutral-200 divide-y text-xs">
                {rows.map((item, idx) => (
                  <div key={idx} className="flex items-center gap-2 px-3 py-2">
                    <span className={`shrink-0 w-12 rounded px-1.5 py-0.5 text-center font-medium ${
                      item.status === 'done' ? 'bg-green-50 text-green-700' :
                      item.status === 'error' ? 'bg-red-50 text-red-700' :
                      item.status === 'creating' ? 'bg-amber-50 text-amber-700' :
                      'bg-gray-50 text-gray-500'
                    }`}>
                      {item.status === 'done' ? '完成' : item.status === 'error' ? '失败' : item.status === 'creating' ? '创建中' : '待导入'}
                    </span>
                    <span className="flex-1 truncate text-neutral-800">{item.row.title}</span>
                    <span className="shrink-0 text-neutral-400">{item.row.type}</span>
                    {item.error && (
                      <span className="shrink-0 text-red-600 truncate max-w-[8rem]" title={item.error}>{item.error}</span>
                    )}
                  </div>
                ))}
              </div>

              {(doneCount > 0 || errorCount > 0) && (
                <p className="text-xs text-neutral-500">
                  {doneCount} 条成功{errorCount > 0 ? `，${errorCount} 条失败` : ''}
                </p>
              )}

              <button
                type="button"
                onClick={() => void handleImport()}
                disabled={importing || rows.every((r) => r.status === 'done')}
                className="flex items-center gap-1.5 rounded-md bg-[#D97000] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#b85f00] disabled:opacity-50 transition-colors"
              >
                {importing && (
                  <span className="h-3.5 w-3.5 rounded-full border-2 border-white border-t-transparent animate-spin" aria-hidden="true" />
                )}
                {importing ? '导入中…' : '开始批量导入'}
              </button>
            </>
          )}
        </div>
      )}
    </section>
  )
}

// ── Target Radio Card — G-web-ux.md §2.4 ──────────────────────────────────

function TargetRadioCard({
  id,
  label,
  description,
  selected,
  onSelect,
  disabled,
}: {
  id: string
  label: string
  description: string
  selected: boolean
  onSelect: () => void
  disabled: boolean
}) {
  return (
    <button
      type="button"
      id={id}
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      disabled={disabled}
      className={[
        'w-full flex items-center gap-3 rounded-lg border-2 px-4 py-3 text-left transition-colors',
        selected
          ? 'border-blue-500 bg-blue-50'
          : 'border-neutral-200 bg-white hover:border-neutral-300',
        disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer',
      ].join(' ')}
    >
      <span
        className={[
          'h-4 w-4 shrink-0 rounded-full border-2 transition-colors',
          selected ? 'border-blue-600 bg-blue-600' : 'border-neutral-300 bg-white',
        ].join(' ')}
        aria-hidden="true"
      />
      <span className="flex-1 min-w-0">
        <span className="block text-sm font-medium text-neutral-800">{label}</span>
      </span>
      <span className="shrink-0 text-xs text-neutral-400">{description}</span>
    </button>
  )
}

// ── Main page ──────────────────────────────────────────────────────────────

function NewTaskPageInner() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const prefersReduced = useReducedMotion()
  const user = useUserStore((s) => s.user)

  const initialCourseId = searchParams.get('course_id') ?? ''

  const [courses, setCourses] = useState<Course[]>([])
  const [coursesLoading, setCoursesLoading] = useState(true)
  const [sections, setSections] = useState<Section[]>([])
  const [sectionStudents, setSectionStudents] = useState<SectionStudent[]>([])
  const [studentSearch, setStudentSearch] = useState('')
  const [studentSectionFilter, setStudentSectionFilter] = useState<string | null>(null)

  const [form, setForm] = useState<FormState>({
    courseId: initialCourseId,
    type: 'assignment',
    title: '',
    description: '',
    deadline: '',
    rubricMd: DEFAULT_RUBRIC_TEMPLATE,
    starterCode: '# 在这里编写你的代码\n',
    codeLanguage: 'python',
    expectedOutput: '',
    videoUrl: '',
    quizQuestionCount: 10,
    quizTotalScore: 100,
    documentUrl: '',
    examTimeLimitMinutes: 90,
    examPassingScore: 60,
    submitting: false,
    error: null,
    targetMode: 'all',
    targetExpanded: false,
    customStudentIds: new Set<string>(),
  })

  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null)
  const [rubricPreview, setRubricPreview] = useState(false)

  // Load teacher courses for the dropdown
  useEffect(() => {
    if (!user) return
    setCoursesLoading(true)
    lmsApi.getCourses()
      .then((cs) => {
        setCourses(cs)
        // If no course pre-selected from query params, pick the first one
        const first = cs[0]
        if (!initialCourseId && first) {
          setForm((prev) => ({ ...prev, courseId: first.id }))
        }
      })
      .catch(() => {
        // Non-fatal — teacher can still manually enter a course ID
      })
      .finally(() => setCoursesLoading(false))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user])

  // Load sections when courseId changes (for "发布给" selector)
  useEffect(() => {
    if (!form.courseId) { setSections([]); setSectionStudents([]); return }
    let cancelled = false
    void (async () => {
      try {
        const res = await lmsApi.getSections(form.courseId, { page_size: 20 })
        if (cancelled) return
        const secs = res.data ?? []
        setSections(secs)
        // Load all students across sections for custom picker
        if (secs.length > 0) {
          const all = await Promise.allSettled(
            secs.map((s) => lmsApi.getSectionStudents(s.section_id, { page_size: 200 }))
          )
          if (cancelled) return
          const merged: SectionStudent[] = []
          for (const r of all) {
            if (r.status === 'fulfilled') merged.push(...r.value.data)
          }
          setSectionStudents(merged)
        }
      } catch {
        // Non-fatal
      }
    })()
    return () => { cancelled = true }
  }, [form.courseId])

  const cfg = TASK_TYPE_CONFIG[form.type]
  const tweenTransition = prefersReduced ? { duration: 0 } : { type: 'tween' as const, duration: 0.2, ease: 'easeOut' as const }

  const update = useCallback(<K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }))
  }, [])

  // Validate before submit
  function validate(): string | null {
    if (!form.courseId.trim()) return '请选择所属课程'
    if (!form.title.trim()) return '请填写任务标题'
    if (!form.description.trim()) return '请填写任务内容'
    if (form.type === 'video' && !form.videoUrl.trim()) return '请填写视频 URL'
    return null
  }

  async function handlePublish() {
    const err = validate()
    if (err) { setForm((p) => ({ ...p, error: err })); return }
    setForm((p) => ({ ...p, submitting: true, error: null }))
    try {
      // Build submission_config based on task type
      const submissionConfig: Record<string, unknown> = {}
      if (cfg.hasStarterCode && form.starterCode) {
        submissionConfig.starter_code = form.starterCode
      }
      if (form.type === 'assignment' || form.type === 'quiz') {
        if (form.codeLanguage) submissionConfig.language = form.codeLanguage
        if (form.expectedOutput.trim()) submissionConfig.expected_output = form.expectedOutput.trim()
      }
      if (form.type === 'quiz') {
        submissionConfig.question_count = form.quizQuestionCount
        submissionConfig.total_score = form.quizTotalScore
      }
      if (form.type === 'video' && form.videoUrl.trim()) {
        submissionConfig.video_url = form.videoUrl.trim()
      }
      if (form.type === 'document' && form.documentUrl.trim()) {
        submissionConfig.document_url = form.documentUrl.trim()
      }
      if (form.type === 'exam') {
        submissionConfig.time_limit_minutes = form.examTimeLimitMinutes
        submissionConfig.passing_score = form.examPassingScore
      }

      const body = {
        course_id: form.courseId,
        type: form.type,
        title: form.title,
        description: form.description,
        deadline: form.deadline ? new Date(form.deadline).toISOString() : null,
        rubric_md: cfg.hasRubric && form.rubricMd ? form.rubricMd : null,
        submission_config: submissionConfig,
        // Differentiated publishing
        ...(form.targetMode !== 'all' && form.targetMode !== 'custom'
          ? { section_ids: [form.targetMode] }
          : form.targetMode === 'custom' && form.customStudentIds.size > 0
          ? { student_ids: Array.from(form.customStudentIds) }
          : {}),
      }
      await lmsApi.createTask(body)
      setToast({ message: '任务已创建', type: 'success' })
      setTimeout(() => {
        router.push('/teacher/dashboard')
      }, 900)
    } catch (e) {
      const msg = e instanceof Error ? e.message : '创建失败，请重试'
      setForm((p) => ({ ...p, submitting: false, error: msg }))
    }
  }

  return (
    <div className="min-h-screen bg-neutral-50">
      {/* ── Sticky top bar ── */}
      <div className="sticky top-0 z-10 border-b bg-white shadow-sm">
        <div className="mx-auto flex max-w-4xl items-center gap-3 px-6 py-3">
          <button
            type="button"
            onClick={() => router.back()}
            className="text-sm text-neutral-500 hover:text-neutral-800"
            aria-label="返回上一页"
          >
            ← 返回
          </button>
          <h1 className="text-base font-semibold text-neutral-900">新建任务</h1>
          <motion.button
            type="button"
            onClick={() => void handlePublish()}
            disabled={form.submitting}
            {...(!form.submitting && !prefersReduced ? { whileTap: { scale: 0.97 } } : {})}
            transition={{ type: 'spring', stiffness: 400, damping: 28 }}
            className="ml-auto rounded bg-[#D97000] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#b85f00] disabled:opacity-50"
          >
            {form.submitting ? (
              <span className="flex items-center gap-1.5">
                <span className="h-3.5 w-3.5 rounded-full border-2 border-white border-t-transparent animate-spin" aria-hidden="true" />
                创建中…
              </span>
            ) : '发布任务'}
          </motion.button>
        </div>
      </div>

      {/* ── Body ── */}
      <div className="mx-auto max-w-4xl px-6 py-6 space-y-6">

        {/* Error */}
        <AnimatePresence>
          {form.error && (
            <motion.p
              role="alert"
              aria-live="assertive"
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={tweenTransition}
              className="rounded bg-red-50 border border-red-200 px-4 py-2 text-sm text-red-700"
            >
              {form.error}
            </motion.p>
          )}
        </AnimatePresence>

        {/* ── Section 1: Course selector ── */}
        <section className="rounded-lg border bg-white p-5 space-y-3">
          <h2 className="text-sm font-semibold text-neutral-700">所属课程</h2>
          {coursesLoading ? (
            <div className="animate-pulse h-9 rounded bg-neutral-100 w-64" />
          ) : courses.length > 0 ? (
            <div>
              <label htmlFor="course-select" className="sr-only">选择课程</label>
              <select
                id="course-select"
                value={form.courseId}
                onChange={(e) => update('courseId', e.target.value)}
                disabled={form.submitting}
                className="rounded border border-neutral-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500 disabled:bg-neutral-50 min-w-[16rem]"
              >
                <option value="">请选择课程…</option>
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
          ) : (
            <div className="rounded-md border border-dashed border-neutral-200 p-4">
              <p className="text-xs text-neutral-500">未找到课程。请联系管理员分配课程，或直接填写课程 ID：</p>
              <input
                id="course-id-fallback"
                type="text"
                value={form.courseId}
                onChange={(e) => update('courseId', e.target.value)}
                placeholder="粘贴课程 UUID"
                disabled={form.submitting}
                className="mt-2 w-full rounded border border-neutral-300 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-orange-500"
              />
            </div>
          )}
        </section>

        {/* ── Bulk import ── */}
        <BulkImportPanel
          courseId={form.courseId}
          onImportComplete={() => {
            setToast({ message: '批量导入完成', type: 'success' })
          }}
        />

        {/* ── Section 2: Task type card selector ── */}
        <section className="rounded-lg border bg-white p-5 space-y-3">
          <h2 className="text-sm font-semibold text-neutral-700">任务类型</h2>
          <div
            role="radiogroup"
            aria-label="任务类型"
            className="flex gap-3 flex-wrap"
          >
            {TASK_TYPES.map((t) => {
              const tcfg = TASK_TYPE_CONFIG[t]
              const selected = form.type === t
              return (
                <motion.button
                  key={t}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => {
                    update('type', t)
                    setRubricPreview(false)
                  }}
                  disabled={form.submitting}
                  animate={selected
                    ? { borderColor: '#D97000', backgroundColor: '#fffbf5' }
                    : { borderColor: '#e5e7eb', backgroundColor: '#ffffff' }
                  }
                  transition={prefersReduced ? { duration: 0 } : { type: 'tween', duration: 0.18, ease: 'easeOut' }}
                  className={[
                    'flex flex-col items-start gap-1 rounded-lg border-2 px-4 py-3 text-left min-w-[7rem] cursor-pointer transition-shadow',
                    selected
                      ? 'shadow-sm ring-1 ring-orange-200'
                      : 'hover:border-neutral-300 hover:shadow-sm',
                    form.submitting ? 'opacity-50 cursor-not-allowed' : '',
                  ].join(' ')}
                >
                  <tcfg.Icon className="h-5 w-5" aria-hidden="true" />
                  <span className={`text-sm font-semibold ${selected ? 'text-orange-700' : 'text-neutral-800'}`}>
                    {tcfg.label}
                  </span>
                  <span className="text-xs text-neutral-400 leading-snug">{tcfg.description}</span>
                </motion.button>
              )
            })}
          </div>
          {/* When exam is selected, surface the dedicated intelligent exam generation page */}
          {form.type === 'exam' && (
            <div className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
              <p className="font-medium mb-1">推荐：使用智能组卷生成考卷</p>
              <p className="mb-2">
                手动填写考试说明适合简单测验。对于正式考试，推荐使用智能组卷根据班级掌握度自动生成试题列表，然后关联到此考试任务。
              </p>
              <Link
                href="/teacher/exams/generate"
                className="inline-flex items-center gap-1 rounded-md bg-amber-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-700 transition-colors"
              >
                前往智能组卷
                <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                </svg>
              </Link>
            </div>
          )}
        </section>

        {/* ── Section 3: Basic info ── */}
        <section className="rounded-lg border bg-white p-5 space-y-4">
          <h2 className="text-sm font-semibold text-neutral-700">基本信息</h2>

          {/* Title */}
          <div>
            <label htmlFor="task-title" className="block text-xs font-medium text-neutral-600 mb-1">
              任务标题 <span className="text-red-500" aria-hidden="true">*</span>
            </label>
            <input
              id="task-title"
              type="text"
              value={form.title}
              onChange={(e) => update('title', e.target.value)}
              placeholder={`例：${cfg.label} 1：列表去重排序`}
              disabled={form.submitting}
              maxLength={200}
              className="w-full rounded border border-neutral-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500 disabled:bg-neutral-50"
            />
            <p className="mt-0.5 text-right text-xs text-neutral-400">{form.title.length}/200</p>
          </div>

          {/* Deadline */}
          <div>
            <label htmlFor="deadline" className="block text-xs font-medium text-neutral-600 mb-1">
              截止时间（可选）
            </label>
            <input
              id="deadline"
              type="datetime-local"
              value={form.deadline}
              onChange={(e) => update('deadline', e.target.value)}
              disabled={form.submitting}
              className="rounded border border-neutral-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500 disabled:bg-neutral-50"
            />
            <p className="mt-0.5 text-xs text-neutral-400">不设截止时间则学生可随时提交</p>
          </div>
        </section>

        {/* ── Section 3.5: 发布给 — G-web-ux.md §2.4 Radio card + custom student picker ── */}
        {sections.length > 0 && (
          <section className="rounded-lg border bg-white p-5 space-y-3">
            <h2 className="text-sm font-semibold text-neutral-700">发布给</h2>

            {/* Radio card group */}
            <div role="radiogroup" aria-label="发布目标" className="space-y-2">
              {/* 所有班级 */}
              <TargetRadioCard
                id="target-all"
                label="所有班级（默认）"
                description={`共 ${sectionStudents.length} 名学生`}
                selected={form.targetMode === 'all'}
                onSelect={() => { update('targetMode', 'all'); update('targetExpanded', false) }}
                disabled={form.submitting}
              />

              {/* Per-section options */}
              {sections.map((sec) => (
                <TargetRadioCard
                  key={sec.section_id}
                  id={`target-${sec.section_id}`}
                  label={`仅 ${sec.section_code}`}
                  description={`${sec.current_enrollment} 名学生`}
                  selected={form.targetMode === sec.section_id}
                  onSelect={() => { update('targetMode', sec.section_id); update('targetExpanded', false) }}
                  disabled={form.submitting}
                />
              ))}

              {/* 自定义 */}
              <TargetRadioCard
                id="target-custom"
                label="自定义"
                description={form.targetMode === 'custom' && form.customStudentIds.size > 0
                  ? `已选 ${form.customStudentIds.size} 名学生`
                  : '手动选择特定学生'}
                selected={form.targetMode === 'custom'}
                onSelect={() => { update('targetMode', 'custom'); update('targetExpanded', true) }}
                disabled={form.submitting}
              />
            </div>

            {/* Custom student picker — expands when 自定义 selected */}
            <AnimatePresence>
              {form.targetMode === 'custom' && (
                <motion.div
                  key="custom-picker"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ type: 'tween', duration: 0.2, ease: 'easeOut' }}
                  className="overflow-hidden"
                >
                  <div className="rounded-lg border border-neutral-200 p-3 space-y-2 mt-1">
                    {/* Search + section filter */}
                    <div className="flex gap-2 flex-wrap">
                      <input
                        type="search"
                        value={studentSearch}
                        onChange={(e) => setStudentSearch(e.target.value)}
                        placeholder="搜索学生姓名或学号"
                        className="flex-1 min-w-[180px] rounded border border-neutral-300 px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-orange-500"
                      />
                      <div className="flex gap-1">
                        <button
                          type="button"
                          onClick={() => setStudentSectionFilter(null)}
                          className={`rounded px-2.5 py-1 text-xs font-medium transition-colors ${studentSectionFilter === null ? 'bg-orange-100 text-orange-700' : 'text-neutral-500 hover:bg-neutral-100'}`}
                        >
                          全部 {sectionStudents.length}人
                        </button>
                        {sections.map((sec) => {
                          const cnt = sectionStudents.filter((s) => s.section_id === sec.section_id).length
                          return (
                            <button
                              key={sec.section_id}
                              type="button"
                              onClick={() => setStudentSectionFilter(sec.section_id)}
                              className={`rounded px-2.5 py-1 text-xs font-medium transition-colors ${studentSectionFilter === sec.section_id ? 'bg-orange-100 text-orange-700' : 'text-neutral-500 hover:bg-neutral-100'}`}
                            >
                              {sec.section_code} {cnt}人
                            </button>
                          )
                        })}
                      </div>
                    </div>

                    {/* Student list */}
                    <div className="max-h-48 overflow-y-auto divide-y divide-neutral-100">
                      {sectionStudents
                        .filter((s) => {
                          const nameMatch = !studentSearch || (s.real_name ?? '').includes(studentSearch) || (s.student_number ?? '').includes(studentSearch)
                          const secMatch = !studentSectionFilter || s.section_id === studentSectionFilter
                          return nameMatch && secMatch
                        })
                        .map((s) => {
                          const checked = form.customStudentIds.has(s.student_id)
                          const sectionCode = sections.find((sec) => sec.section_id === s.section_id)?.section_code
                          return (
                            <label
                              key={s.student_id}
                              className="flex items-center gap-2.5 py-1.5 px-1 cursor-pointer hover:bg-neutral-50"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => {
                                  const next = new Set(form.customStudentIds)
                                  if (e.target.checked) next.add(s.student_id)
                                  else next.delete(s.student_id)
                                  update('customStudentIds', next)
                                }}
                                className="rounded border-neutral-300 text-orange-500 focus:ring-orange-500"
                              />
                              <span className="flex-1 text-xs text-neutral-800 truncate">
                                {s.real_name ?? s.student_id}
                              </span>
                              {sectionCode && (
                                <span className="shrink-0 rounded px-1.5 py-0.5 text-[10px] bg-neutral-100 text-neutral-500">{sectionCode}</span>
                              )}
                              {s.student_number && (
                                <span className="shrink-0 text-[10px] text-neutral-400 tabular-nums">{s.student_number}</span>
                              )}
                            </label>
                          )
                        })}
                    </div>

                    {/* Bottom preview + controls */}
                    <div className="flex items-center justify-between pt-1 border-t border-neutral-100">
                      <span className="text-xs text-neutral-500">
                        {form.customStudentIds.size > 0
                          ? `将发给：${form.customStudentIds.size} 名学生`
                          : '尚未选择学生'}
                      </span>
                      <div className="flex items-center gap-3">
                        {studentSectionFilter && (
                          <button
                            type="button"
                            onClick={() => {
                              const next = new Set(form.customStudentIds)
                              sectionStudents
                                .filter((s) => s.section_id === studentSectionFilter)
                                .forEach((s) => next.add(s.student_id))
                              update('customStudentIds', next)
                            }}
                            className="text-xs text-orange-600 hover:underline"
                          >
                            全选当前班级
                          </button>
                        )}
                        {form.customStudentIds.size > 0 && (
                          <button
                            type="button"
                            onClick={() => update('customStudentIds', new Set<string>())}
                            className="text-xs text-neutral-400 hover:text-neutral-600"
                          >
                            清除选择
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </section>
        )}

        {/* ── Section 4: Task description ── */}
        <section className="rounded-lg border bg-white p-5 space-y-3">
          <h2 className="text-sm font-semibold text-neutral-700">
            {cfg.descLabel} <span className="text-red-500 font-normal" aria-hidden="true">*</span>
          </h2>
          <p className="text-xs text-neutral-400">
            支持 Markdown — 用 ``` 包裹代码块，# 为标题，- 为列表
          </p>
          <textarea
            value={form.description}
            onChange={(e) => update('description', e.target.value)}
            disabled={form.submitting}
            rows={10}
            placeholder={
              cfg.hasStarterCode
                ? '描述题目要求，例：\n\n实现函数 `deduplicate(lst: list) -> list`，去重并按升序排列…\n\n## 要求\n- 不允许使用 set()\n- 时间复杂度 O(n log n)'
                : '填写说明内容…'
            }
            aria-label={cfg.descLabel}
            className="w-full rounded border border-neutral-300 px-3 py-2 text-sm font-mono leading-relaxed focus:outline-none focus:ring-2 focus:ring-orange-500 disabled:bg-neutral-50 resize-y"
          />
        </section>

        {/* ── Section 5: Type-specific config ── */}
        <AnimatePresence mode="wait">
          {(form.type === 'assignment' || form.type === 'quiz') && (
            <motion.section
              key="code-config"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={tweenTransition}
              className="rounded-lg border bg-white p-5 space-y-4 overflow-hidden"
            >
              <h2 className="text-sm font-semibold text-neutral-700">代码作业配置</h2>
              <AssignmentConfigFields
                language={form.codeLanguage}
                expectedOutput={form.expectedOutput}
                onLanguageChange={(v) => update('codeLanguage', v)}
                onExpectedOutputChange={(v) => update('expectedOutput', v)}
                disabled={form.submitting}
              />
              {form.type === 'quiz' && (
                <div className="pt-1">
                  <h3 className="text-xs font-medium text-neutral-600 mb-2">测验设置</h3>
                  <QuizConfigFields
                    questionCount={form.quizQuestionCount}
                    totalScore={form.quizTotalScore}
                    onQuestionCountChange={(v) => update('quizQuestionCount', v)}
                    onTotalScoreChange={(v) => update('quizTotalScore', v)}
                    disabled={form.submitting}
                  />
                </div>
              )}
            </motion.section>
          )}
          {form.type === 'video' && (
            <motion.section
              key="video-config"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={tweenTransition}
              className="rounded-lg border bg-white p-5 overflow-hidden"
            >
              <h2 className="text-sm font-semibold text-neutral-700 mb-3">视频配置</h2>
              <VideoConfigFields
                videoUrl={form.videoUrl}
                onVideoUrlChange={(v) => update('videoUrl', v)}
                disabled={form.submitting}
                courseId={form.courseId}
              />
            </motion.section>
          )}
          {form.type === 'exam' && (
            <motion.section
              key="exam-config"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={tweenTransition}
              className="rounded-lg border bg-white p-5 overflow-hidden space-y-3"
            >
              <h2 className="text-sm font-semibold text-neutral-700">考试配置</h2>
              <ExamConfigFields
                timeLimitMinutes={form.examTimeLimitMinutes}
                passingScore={form.examPassingScore}
                onTimeLimitChange={(v) => update('examTimeLimitMinutes', v)}
                onPassingScoreChange={(v) => update('examPassingScore', v)}
                disabled={form.submitting}
              />
            </motion.section>
          )}
          {form.type === 'document' && (
            <motion.section
              key="doc-config"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={tweenTransition}
              className="rounded-lg border bg-white p-5 overflow-hidden"
            >
              <h2 className="text-sm font-semibold text-neutral-700 mb-3">文档配置</h2>
              <DocumentConfigFields
                documentUrl={form.documentUrl}
                onDocumentUrlChange={(v) => update('documentUrl', v)}
                disabled={form.submitting}
              />
            </motion.section>
          )}
        </AnimatePresence>

        {/* ── Section 6: Starter code (assignment/quiz only) ── */}
        <AnimatePresence>
          {cfg.hasStarterCode && (
            <motion.section
              key="starter-code"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={tweenTransition}
              className="rounded-lg border bg-white p-5 space-y-3 overflow-hidden"
            >
              <h2 className="text-sm font-semibold text-neutral-700">起始代码（可选）</h2>
              <p className="text-xs text-neutral-400">学生打开任务时编辑器会预填此代码，留空则显示注释占位符</p>
              <div className="rounded border border-neutral-200 overflow-hidden" style={{ height: 200 }}>
                <Suspense fallback={<div className="animate-pulse bg-neutral-100 h-full" />}>
                  <MonacoEditor
                    height={200}
                    language={form.codeLanguage === 'cpp' ? 'cpp' : form.codeLanguage === 'java' ? 'java' : form.codeLanguage === 'javascript' ? 'javascript' : 'python'}
                    value={form.starterCode}
                    onChange={(v) => update('starterCode', v ?? '')}
                    options={{
                      fontSize: 13,
                      minimap: { enabled: false },
                      lineNumbers: 'on',
                      scrollBeyondLastLine: false,
                      padding: { top: 8, bottom: 8 },
                      accessibilitySupport: 'on',
                    }}
                    theme="vs"
                  />
                </Suspense>
              </div>
            </motion.section>
          )}
        </AnimatePresence>

        {/* ── Section 7: Rubric (assignment/quiz/report only) ── */}
        <AnimatePresence>
          {cfg.hasRubric && (
            <motion.section
              key="rubric"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={tweenTransition}
              className="rounded-lg border bg-white p-5 space-y-3 overflow-hidden"
            >
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-neutral-700">AI 批改 Rubric</h2>
                  <p className="text-xs text-neutral-400 mt-0.5">
                    Markdown 格式。AI 批改时按此维度给出分项评分和反馈。
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setRubricPreview((v) => !v)}
                  className="text-xs text-orange-600 hover:underline"
                  aria-pressed={rubricPreview}
                >
                  {rubricPreview ? '编辑' : '预览'}
                </button>
              </div>

              {rubricPreview ? (
                <div className="rounded border border-neutral-200 bg-neutral-50 px-4 py-3 min-h-[8rem] text-sm text-neutral-700 space-y-1 overflow-y-auto">
                  {form.rubricMd
                    ? form.rubricMd.split('\n').map((line, i) => {
                        if (line.startsWith('## ')) return <h3 key={i} className="mt-2 font-semibold">{line.slice(3)}</h3>
                        if (line.startsWith('- ')) return <p key={i} className="ml-3">• {line.slice(2)}</p>
                        if (line.trim() === '') return <div key={i} className="h-1" />
                        return <p key={i}>{line}</p>
                      })
                    : <p className="text-neutral-400">Rubric 为空</p>}
                </div>
              ) : (
                <textarea
                  value={form.rubricMd}
                  onChange={(e) => update('rubricMd', e.target.value)}
                  disabled={form.submitting}
                  rows={8}
                  placeholder="## 评分维度\n- 正确性（40分）…"
                  aria-label="AI 批改 Rubric（Markdown）"
                  className="w-full rounded border border-neutral-300 px-3 py-2 text-sm font-mono leading-relaxed focus:outline-none focus:ring-2 focus:ring-orange-500 disabled:bg-neutral-50 resize-y"
                />
              )}

              <button
                type="button"
                onClick={() => update('rubricMd', DEFAULT_RUBRIC_TEMPLATE)}
                className="text-xs text-neutral-500 hover:text-neutral-800 underline"
              >
                从模板导入
              </button>
            </motion.section>
          )}
        </AnimatePresence>

        {/* Bottom publish bar */}
        <div className="flex justify-end gap-3 pb-8">
          <button
            type="button"
            onClick={() => router.back()}
            disabled={form.submitting}
            className="rounded border border-neutral-300 px-4 py-2 text-sm text-neutral-700 hover:bg-neutral-50 disabled:opacity-50"
          >
            取消
          </button>
          <motion.button
            type="button"
            onClick={() => void handlePublish()}
            disabled={form.submitting}
            {...(!form.submitting && !prefersReduced ? { whileTap: { scale: 0.97 } } : {})}
            transition={{ type: 'spring', stiffness: 400, damping: 28 }}
            className="rounded bg-[#D97000] px-5 py-2 text-sm font-medium text-white hover:bg-[#b85f00] disabled:opacity-50"
          >
            {form.submitting ? '创建中…' : '发布任务'}
          </motion.button>
        </div>
      </div>

      {/* Toast */}
      <AnimatePresence>
        {toast && (
          <Toast
            message={toast.message}
            type={toast.type}
            onDismiss={() => setToast(null)}
          />
        )}
      </AnimatePresence>
    </div>
  )
}

export default function NewTaskPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-neutral-400 animate-pulse">加载中…</div>}>
      <NewTaskPageInner />
    </Suspense>
  )
}

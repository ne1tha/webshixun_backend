'use client'

/**
 * Teacher: Edit Task — /teacher/tasks/[id]/edit
 *
 * Design source: design/platforms/ux/teacher-flow.md §场景5
 * API: GET /tasks/:id (pre-fill) + PATCH /tasks/:id (update)
 *
 * Reuses the same form structure as tasks/new/page.tsx.
 * On mount: fetches task data, pre-fills all form fields.
 * On submit: PATCHes /tasks/:id via lmsApi.updateTask.
 * On success: redirects to /teacher/tasks, shows toast "任务已更新".
 * Breadcrumbs: 任务管理 → 编辑任务
 */

import { useState, useCallback, useEffect, Suspense } from 'react'
import { useRouter, useParams } from 'next/navigation'
import { motion, useReducedMotion, AnimatePresence } from 'framer-motion'
import dynamic from 'next/dynamic'
import Link from 'next/link'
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
import type { TaskType } from '@/lib/types/lms'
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
    description: '正式考试，限时作答，AI 辅助批改',
    hasRubric: true,
    hasStarterCode: false,
    descLabel: '考试说明',
  },
}

const DEFAULT_RUBRIC_TEMPLATE = `## 评分维度

- 正确性（40分）：输出与预期一致，边界情况处理正确
- 代码质量（30分）：变量命名规范，无冗余代码，有适当注释
- 算法效率（20分）：时间复杂度合理，无不必要的嵌套循环
- 错误处理（10分）：对异常输入有防护措施
`

// ── Assignment config fields ───────────────────────────────────────────────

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
        <label htmlFor="edit-code-language" className="block text-xs font-medium text-neutral-600 mb-1">
          编程语言
        </label>
        <select
          id="edit-code-language"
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
        <label htmlFor="edit-expected-output" className="block text-xs font-medium text-neutral-600 mb-1">
          预期输出（可选）
        </label>
        <textarea
          id="edit-expected-output"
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

// ── Video config fields ────────────────────────────────────────────────────

interface VideoConfigProps {
  videoUrl: string
  onVideoUrlChange: (v: string) => void
  disabled: boolean
  courseId: string
}

function VideoConfigFields({ videoUrl, onVideoUrlChange, disabled, courseId }: VideoConfigProps) {
  const [uploaderOpen, setUploaderOpen] = useState(false)
  const prefersReduced = useReducedMotion()

  return (
    <div className="space-y-3">
      <div>
        <label htmlFor="edit-video-url" className="block text-xs font-medium text-neutral-600 mb-1">
          视频 URL <span className="text-red-500" aria-hidden="true">*</span>
        </label>
        <div className="flex gap-2">
          <input
            id="edit-video-url"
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
      </div>
      <AnimatePresence>
        {uploaderOpen && (
          <>
            <motion.div
              key="edit-video-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={prefersReduced ? { duration: 0 } : { duration: 0.2 }}
              className="fixed inset-0 z-40 bg-black/40"
              onClick={() => setUploaderOpen(false)}
              aria-hidden="true"
            />
            <motion.div
              key="edit-video-panel"
              role="dialog"
              aria-modal="true"
              aria-label="上传视频文件"
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={prefersReduced ? { duration: 0 } : { type: 'tween', duration: 0.28, ease: 'easeOut' }}
              className="fixed right-0 top-0 bottom-0 z-50 flex w-full max-w-md flex-col bg-white shadow-2xl"
            >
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
              <div className="flex-1 overflow-y-auto px-5 py-5">
                <VideoUploader
                  courseId={courseId}
                  onComplete={(url) => { onVideoUrlChange(url); setUploaderOpen(false) }}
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

// ── Quiz config fields ─────────────────────────────────────────────────────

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
        <label htmlFor="edit-quiz-question-count" className="block text-xs font-medium text-neutral-600 mb-1">
          题目数量
        </label>
        <input
          id="edit-quiz-question-count"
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
        <label htmlFor="edit-quiz-total-score" className="block text-xs font-medium text-neutral-600 mb-1">
          总分
        </label>
        <input
          id="edit-quiz-total-score"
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

// ── Document config fields ─────────────────────────────────────────────────

interface DocumentConfigProps {
  documentUrl: string
  onDocumentUrlChange: (v: string) => void
  disabled: boolean
}

function DocumentConfigFields({ documentUrl, onDocumentUrlChange, disabled }: DocumentConfigProps) {
  return (
    <div>
      <label htmlFor="edit-document-url" className="block text-xs font-medium text-neutral-600 mb-1">
        参考文档 URL（可选）
      </label>
      <input
        id="edit-document-url"
        type="url"
        value={documentUrl}
        onChange={(e) => onDocumentUrlChange(e.target.value)}
        disabled={disabled}
        placeholder="https://example.com/template.pdf"
        className="w-full rounded border border-neutral-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500 disabled:bg-neutral-50"
      />
    </div>
  )
}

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

// ── Form state ─────────────────────────────────────────────────────────────

interface FormState {
  courseId: string
  type: TaskType
  title: string
  description: string
  deadline: string
  rubricMd: string
  starterCode: string
  codeLanguage: string
  expectedOutput: string
  videoUrl: string
  quizQuestionCount: number
  quizTotalScore: number
  documentUrl: string
  submitting: boolean
  error: string | null
}

// Convert ISO deadline to datetime-local format
function isoToDatetimeLocal(iso: string | null | undefined): string {
  if (!iso) return ''
  // datetime-local requires YYYY-MM-DDTHH:MM (no seconds/Z)
  return iso.slice(0, 16)
}

// ── Main page ──────────────────────────────────────────────────────────────

export default function EditTaskPage() {
  const router = useRouter()
  const params = useParams()
  const taskId = (typeof params.id === 'string' ? params.id : (Array.isArray(params.id) ? params.id[0] : '')) ?? ''
  const prefersReduced = useReducedMotion()
  const user = useUserStore((s) => s.user)

  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [form, setForm] = useState<FormState>({
    courseId: '',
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
    submitting: false,
    error: null,
  })

  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null)
  const [rubricPreview, setRubricPreview] = useState(false)

  // Load existing task data on mount
  useEffect(() => {
    if (!user || !taskId) return
    setLoading(true)
    lmsApi.getTask(taskId)
      .then((task) => {
        const sc = task.submission_config as Record<string, unknown> | null | undefined
        setForm((prev) => ({
          ...prev,
          courseId: task.course_id ?? '',
          type: task.type,
          title: task.title,
          description: task.description ?? '',
          deadline: isoToDatetimeLocal(task.deadline),
          rubricMd: (task.rubric_md as string | null | undefined) ?? DEFAULT_RUBRIC_TEMPLATE,
          starterCode: (sc?.starter_code as string | undefined) ?? '# 在这里编写你的代码\n',
          codeLanguage: (sc?.language as string | undefined) ?? 'python',
          expectedOutput: (sc?.expected_output as string | undefined) ?? '',
          videoUrl: (sc?.video_url as string | undefined) ?? '',
          quizQuestionCount: (sc?.question_count as number | undefined) ?? 10,
          quizTotalScore: (sc?.total_score as number | undefined) ?? 100,
          documentUrl: (sc?.document_url as string | undefined) ?? '',
        }))
        setLoadError(null)
      })
      .catch((e: unknown) => {
        setLoadError(e instanceof Error ? e.message : '任务数据加载失败')
      })
      .finally(() => setLoading(false))
  }, [user, taskId])

  const cfg = TASK_TYPE_CONFIG[form.type]
  const tweenTransition = prefersReduced
    ? { duration: 0 }
    : { type: 'tween' as const, duration: 0.2, ease: 'easeOut' as const }

  const update = useCallback(<K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }))
  }, [])

  function validate(): string | null {
    if (!form.title.trim()) return '请填写任务标题'
    if (!form.description.trim()) return '请填写任务内容'
    if (form.type === 'video' && !form.videoUrl.trim()) return '请填写视频 URL'
    return null
  }

  async function handleSave() {
    const err = validate()
    if (err) { setForm((p) => ({ ...p, error: err })); return }
    setForm((p) => ({ ...p, submitting: true, error: null }))
    try {
      const submissionConfig: Record<string, unknown> = {}
      if (cfg.hasStarterCode && form.starterCode) submissionConfig.starter_code = form.starterCode
      if (form.type === 'assignment' || form.type === 'quiz') {
        if (form.codeLanguage) submissionConfig.language = form.codeLanguage
        if (form.expectedOutput.trim()) submissionConfig.expected_output = form.expectedOutput.trim()
      }
      if (form.type === 'quiz') {
        submissionConfig.question_count = form.quizQuestionCount
        submissionConfig.total_score = form.quizTotalScore
      }
      if (form.type === 'video' && form.videoUrl.trim()) submissionConfig.video_url = form.videoUrl.trim()
      if (form.type === 'document' && form.documentUrl.trim()) submissionConfig.document_url = form.documentUrl.trim()

      await lmsApi.updateTask(taskId, {
        title: form.title,
        description: form.description,
        deadline: form.deadline ? new Date(form.deadline).toISOString() : null,
        rubric_md: cfg.hasRubric && form.rubricMd ? form.rubricMd : null,
        submission_config: submissionConfig as import('@/lib/types/lms').TaskSubmissionConfig,
      })
      setToast({ message: '任务已更新', type: 'success' })
      setTimeout(() => {
        router.push('/teacher/tasks')
      }, 900)
    } catch (e) {
      const msg = e instanceof Error ? e.message : '保存失败，请重试'
      setForm((p) => ({ ...p, submitting: false, error: msg }))
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-neutral-50">
        <div className="sticky top-0 z-10 border-b bg-white shadow-sm">
          <div className="mx-auto flex max-w-4xl items-center gap-3 px-6 py-3">
            <div className="h-4 w-20 animate-pulse rounded bg-neutral-200" />
            <div className="h-4 w-32 animate-pulse rounded bg-neutral-200" />
          </div>
        </div>
        <div className="mx-auto max-w-4xl px-6 py-6 space-y-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-28 animate-pulse rounded-lg bg-neutral-100" />
          ))}
        </div>
      </div>
    )
  }

  if (loadError) {
    return (
      <div className="min-h-screen bg-neutral-50 flex items-center justify-center">
        <div className="text-center space-y-3">
          <p role="alert" className="text-sm text-red-600">{loadError}</p>
          <Link href="/teacher/tasks" className="text-xs text-orange-600 hover:underline">
            ← 返回任务管理
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-neutral-50">
      {/* ── Sticky top bar ── */}
      <div className="sticky top-0 z-10 border-b bg-white shadow-sm">
        <div className="mx-auto flex max-w-4xl items-center gap-3 px-6 py-3">
          {/* Breadcrumbs */}
          <nav aria-label="面包屑导航" className="flex items-center gap-1.5 text-sm text-neutral-500">
            <Link href="/teacher/tasks" className="hover:text-neutral-800">任务管理</Link>
            <span aria-hidden="true">›</span>
            <span className="text-neutral-800 font-medium">编辑任务</span>
          </nav>
          <motion.button
            type="button"
            onClick={() => void handleSave()}
            disabled={form.submitting}
            {...(!form.submitting && !prefersReduced ? { whileTap: { scale: 0.97 } } : {})}
            transition={{ type: 'spring', stiffness: 400, damping: 28 }}
            className="ml-auto rounded bg-[#D97000] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#b85f00] disabled:opacity-50"
          >
            {form.submitting ? (
              <span className="flex items-center gap-1.5">
                <span className="h-3.5 w-3.5 rounded-full border-2 border-white border-t-transparent animate-spin" aria-hidden="true" />
                保存中…
              </span>
            ) : '保存更改'}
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

        {/* ── Section 1: Task type (read-only indicator — type cannot change after creation) ── */}
        <section className="rounded-lg border bg-white p-5 space-y-2">
          <h2 className="text-sm font-semibold text-neutral-700">任务类型</h2>
          <div className="flex items-center gap-2">
            <cfg.Icon className="h-5 w-5" aria-hidden="true" />
            <span className="text-sm font-medium text-neutral-800">{cfg.label}</span>
            <span className="text-xs text-neutral-400">— {cfg.description}</span>
          </div>
          <p className="text-xs text-neutral-400">任务类型创建后不可修改</p>
        </section>

        {/* ── Section 2: Basic info ── */}
        <section className="rounded-lg border bg-white p-5 space-y-4">
          <h2 className="text-sm font-semibold text-neutral-700">基本信息</h2>

          <div>
            <label htmlFor="edit-task-title" className="block text-xs font-medium text-neutral-600 mb-1">
              任务标题 <span className="text-red-500" aria-hidden="true">*</span>
            </label>
            <input
              id="edit-task-title"
              type="text"
              value={form.title}
              onChange={(e) => update('title', e.target.value)}
              disabled={form.submitting}
              maxLength={200}
              className="w-full rounded border border-neutral-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500 disabled:bg-neutral-50"
            />
            <p className="mt-0.5 text-right text-xs text-neutral-400">{form.title.length}/200</p>
          </div>

          <div>
            <label htmlFor="edit-deadline" className="block text-xs font-medium text-neutral-600 mb-1">
              截止时间（可选）
            </label>
            <input
              id="edit-deadline"
              type="datetime-local"
              value={form.deadline}
              onChange={(e) => update('deadline', e.target.value)}
              disabled={form.submitting}
              className="rounded border border-neutral-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500 disabled:bg-neutral-50"
            />
          </div>
        </section>

        {/* ── Section 3: Task description ── */}
        <section className="rounded-lg border bg-white p-5 space-y-3">
          <h2 className="text-sm font-semibold text-neutral-700">
            {cfg.descLabel} <span className="text-red-500 font-normal" aria-hidden="true">*</span>
          </h2>
          <p className="text-xs text-neutral-400">支持 Markdown</p>
          <textarea
            value={form.description}
            onChange={(e) => update('description', e.target.value)}
            disabled={form.submitting}
            rows={10}
            aria-label={cfg.descLabel}
            className="w-full rounded border border-neutral-300 px-3 py-2 text-sm font-mono leading-relaxed focus:outline-none focus:ring-2 focus:ring-orange-500 disabled:bg-neutral-50 resize-y"
          />
        </section>

        {/* ── Section 4: Type-specific config ── */}
        <AnimatePresence mode="wait">
          {(form.type === 'assignment' || form.type === 'quiz') && (
            <motion.section
              key="edit-code-config"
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
              key="edit-video-config"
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
          {form.type === 'document' && (
            <motion.section
              key="edit-doc-config"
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

        {/* ── Section 5: Starter code ── */}
        <AnimatePresence>
          {cfg.hasStarterCode && (
            <motion.section
              key="edit-starter-code"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={tweenTransition}
              className="rounded-lg border bg-white p-5 space-y-3 overflow-hidden"
            >
              <h2 className="text-sm font-semibold text-neutral-700">起始代码（可选）</h2>
              <div className="rounded border border-neutral-200 overflow-hidden" style={{ height: 200 }}>
                <Suspense fallback={<div className="animate-pulse bg-neutral-100 h-full" />}>
                  <MonacoEditor
                    height={200}
                    language={
                      form.codeLanguage === 'cpp' ? 'cpp' :
                      form.codeLanguage === 'java' ? 'java' :
                      form.codeLanguage === 'javascript' ? 'javascript' : 'python'
                    }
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

        {/* ── Section 6: Rubric ── */}
        <AnimatePresence>
          {cfg.hasRubric && (
            <motion.section
              key="edit-rubric"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={tweenTransition}
              className="rounded-lg border bg-white p-5 space-y-3 overflow-hidden"
            >
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-neutral-700">AI 批改 Rubric</h2>
                  <p className="text-xs text-neutral-400 mt-0.5">Markdown 格式。AI 批改时按此维度给出分项评分和反馈。</p>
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

        {/* Bottom save bar */}
        <div className="flex justify-end gap-3 pb-8">
          <Link
            href="/teacher/tasks"
            className="rounded border border-neutral-300 px-4 py-2 text-sm text-neutral-700 hover:bg-neutral-50"
          >
            取消
          </Link>
          <motion.button
            type="button"
            onClick={() => void handleSave()}
            disabled={form.submitting}
            {...(!form.submitting && !prefersReduced ? { whileTap: { scale: 0.97 } } : {})}
            transition={{ type: 'spring', stiffness: 400, damping: 28 }}
            className="rounded bg-[#D97000] px-5 py-2 text-sm font-medium text-white hover:bg-[#b85f00] disabled:opacity-50"
          >
            {form.submitting ? '保存中…' : '保存更改'}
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

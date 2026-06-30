'use client'

/**
 * Course Progress Page — /courses/[id]/progress
 *
 * Requires auth (lives in (app)/ group).
 * Shows overall completion ring, tasks grouped by status,
 * announcements, and knowledge-graph entry point.
 *
 * Motion rules:
 *   system-initiated → tween { type:'tween', ease:[0,0,.2,1], duration:0.2 }
 *   user-gesture     → spring { type:'spring', stiffness:400, damping:28 }
 *
 * All lists have skeleton loading states.
 * Empty states: 3-part (why + next step + example).
 * No raw percentage as primary metric — shows completion count and status label.
 * No 励志 copy anywhere.
 */

import { useEffect, useState, useCallback } from 'react'
import Link from 'next/link'
import { motion, useReducedMotion } from 'framer-motion'
import { useUserStore } from '@/lib/store/userStore'
import { lmsApi } from '@/lib/api/lms'
import type { Course, Task, Submission, Announcement } from '@/lib/types/lms'
import { formatDateShort, formatDueDate } from '@/lib/utils/date'

// ── Motion presets ────────────────────────────────────────────────────────────

const TWEEN = { type: 'tween', ease: [0, 0, 0.2, 1], duration: 0.2 } as const

// ── Task status helpers ───────────────────────────────────────────────────────

type TaskStatus = 'not_started' | 'in_progress' | 'completed'

const STATUS_LABEL: Record<TaskStatus, string> = {
  not_started: '未开始',
  in_progress: '进行中',
  completed: '已完成',
}

const STATUS_COLOR: Record<TaskStatus, string> = {
  not_started: 'bg-neutral-100 text-neutral-600',
  in_progress: 'bg-amber-50 text-amber-700 border border-amber-200',
  completed: 'bg-green-50 text-green-700 border border-green-200',
}

const STATUS_DOT: Record<TaskStatus, string> = {
  not_started: 'bg-neutral-300',
  in_progress: 'bg-amber-400',
  completed: 'bg-green-500',
}

const TASK_TYPE_LABEL: Record<string, string> = {
  assignment: '作业',
  quiz: '测验',
  video: '视频',
  document: '文档',
  report: '报告',
}

function getTaskStatus(task: Task, subs: Submission[]): TaskStatus {
  if (subs.length === 0) return 'not_started'
  const hasGraded = subs.some((s) => s.status === 'graded' || s.status === 'returned')
  if (hasGraded) return 'completed'
  return 'in_progress'
}

// ── SVG progress ring ─────────────────────────────────────────────────────────

interface ProgressRingProps {
  completed: number
  total: number
  prefersReduced: boolean | null
}

function ProgressRing({ completed, total, prefersReduced }: ProgressRingProps) {
  const R = 44
  const CIRC = 2 * Math.PI * R
  const pct = total === 0 ? 0 : completed / total
  const dash = pct * CIRC

  return (
    <svg
      width={112}
      height={112}
      viewBox="0 0 112 112"
      aria-hidden="true"
      role="img"
    >
      {/* Track */}
      <circle cx={56} cy={56} r={R} fill="none" stroke="#e5e7eb" strokeWidth={10} />
      {/* Progress arc */}
      <motion.circle
        cx={56}
        cy={56}
        r={R}
        fill="none"
        stroke="#D97000"
        strokeWidth={10}
        strokeLinecap="round"
        strokeDasharray={CIRC}
        strokeDashoffset={CIRC - (prefersReduced ? dash : 0)}
        transform="rotate(-90 56 56)"
        initial={prefersReduced ? false : { strokeDashoffset: CIRC }}
        animate={{ strokeDashoffset: CIRC - dash }}
        transition={TWEEN}
      />
      {/* Centre label */}
      <text
        x={56}
        y={51}
        textAnchor="middle"
        dominantBaseline="middle"
        className="text-lg font-semibold"
        style={{ fontSize: 22, fontWeight: 700, fill: '#111827' }}
      >
        {completed}
      </text>
      <text
        x={56}
        y={70}
        textAnchor="middle"
        dominantBaseline="middle"
        style={{ fontSize: 11, fill: '#6b7280' }}
      >
        / {total}
      </text>
    </svg>
  )
}

// ── Skeleton ─────────────────────────────────────────────────────────────────

function SkeletonBlock({ rows = 3 }: { rows?: number }) {
  return (
    <div className="animate-pulse space-y-2" aria-busy="true" aria-label="加载中">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="h-10 rounded-lg bg-neutral-100"
          style={{ opacity: 1 - i * 0.2 }}
        />
      ))}
    </div>
  )
}

// ── Empty state (3-part) ──────────────────────────────────────────────────────

interface EmptyStateProps {
  why: string
  next: string
  example: string
}

function EmptyState({ why, next, example }: EmptyStateProps) {
  return (
    <div className="rounded-lg border border-dashed border-neutral-200 bg-neutral-50 p-6 text-sm text-neutral-500">
      <p className="font-medium text-neutral-700">{why}</p>
      <p className="mt-1">{next}</p>
      <p className="mt-1 text-neutral-400 italic">{example}</p>
    </div>
  )
}

// ── Breadcrumb ────────────────────────────────────────────────────────────────

interface BreadcrumbProps {
  courseName: string
  courseId: string
}

function Breadcrumb({ courseName, courseId }: BreadcrumbProps) {
  return (
    <nav aria-label="面包屑导航" className="mb-6">
      <ol className="flex items-center gap-1.5 text-sm text-neutral-500">
        <li>
          <Link href="/dashboard" className="hover:text-neutral-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97000] rounded">
            我的课程
          </Link>
        </li>
        <li aria-hidden="true" className="select-none">/</li>
        <li>
          <Link
            href={`/courses/${courseId}`}
            className="hover:text-neutral-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97000] rounded max-w-[180px] truncate inline-block"
          >
            {courseName}
          </Link>
        </li>
        <li aria-hidden="true" className="select-none">/</li>
        <li className="text-neutral-800 font-medium" aria-current="page">
          学习进度
        </li>
      </ol>
    </nav>
  )
}

// ── Announcement card ─────────────────────────────────────────────────────────

function AnnouncementCard({ ann }: { ann: Announcement }) {
  const date = formatDateShort(ann.created_at)
  return (
    <div
      className={[
        'rounded-lg border p-4 text-sm',
        ann.pinned
          ? 'border-[#D97000]/30 bg-amber-50'
          : 'border-neutral-200 bg-white',
      ].join(' ')}
    >
      <div className="flex items-start justify-between gap-2">
        <p className="font-medium text-neutral-800">{ann.title}</p>
        <span className="shrink-0 text-xs text-neutral-400">{date}</span>
      </div>
      {ann.body_md && (
        <p className="mt-1 text-neutral-600 line-clamp-2">{ann.body_md}</p>
      )}
      {ann.pinned && (
        <span className="mt-2 inline-block rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-700">
          置顶
        </span>
      )}
    </div>
  )
}

// ── Task row ──────────────────────────────────────────────────────────────────

interface TaskRowProps {
  task: Task
  status: TaskStatus
}

function TaskRow({ task, status }: TaskRowProps) {
  const deadline = task.deadline
    ? formatDueDate(task.deadline).text
    : null

  return (
    <Link
      href={`/tasks/${task.id}`}
      className="flex items-center gap-3 rounded-lg border border-transparent px-3 py-2.5 text-sm hover:border-neutral-200 hover:bg-neutral-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97000]"
    >
      <span
        className={`h-2 w-2 shrink-0 rounded-full ${STATUS_DOT[status]}`}
        aria-hidden="true"
      />
      <span className="flex-1 truncate font-medium text-neutral-800" title={task.title}>{task.title}</span>
      <span className="shrink-0 rounded bg-neutral-100 px-1.5 py-0.5 text-xs text-neutral-500">
        {TASK_TYPE_LABEL[task.type] ?? '未知'}
      </span>
      {deadline && (
        <span className="shrink-0 text-xs text-neutral-400">{deadline}</span>
      )}
      <span
        className={`shrink-0 rounded px-2 py-0.5 text-xs font-medium ${STATUS_COLOR[status]}`}
      >
        {STATUS_LABEL[status]}
      </span>
    </Link>
  )
}

// ── Task group ────────────────────────────────────────────────────────────────

interface TaskGroupProps {
  label: string
  tasks: Array<{ task: Task; status: TaskStatus }>
  defaultOpen?: boolean
}

function TaskGroup({ label, tasks, defaultOpen = true }: TaskGroupProps) {
  const [open, setOpen] = useState(defaultOpen)

  if (tasks.length === 0) return null

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2 py-1 text-xs font-semibold uppercase tracking-wide text-neutral-500 hover:text-neutral-700 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97000] rounded"
        aria-expanded={open}
      >
        <span
          className={`transition-transform duration-150 ${open ? 'rotate-90' : ''}`}
          aria-hidden="true"
        >
          ▶
        </span>
        {label}
        <span className="ml-auto rounded-full bg-neutral-100 px-2 py-0.5 text-neutral-500">
          {tasks.length}
        </span>
      </button>
      {open && (
        <div className="mt-1 space-y-0.5">
          {tasks.map(({ task, status }) => (
            <TaskRow key={task.id} task={task} status={status} />
          ))}
        </div>
      )}
    </div>
  )
}

// ── Page ──────────────────────────────────────────────────────────────────────

interface PageData {
  course: Course
  tasks: Task[]
  submissionsByTask: Map<string, Submission[]>
  announcements: Announcement[]
}

type LoadState = 'loading' | 'ready' | 'error'

export default function CourseProgressPage({
  params,
}: {
  params: { id: string }
}) {
  const courseId = params.id
  const prefersReduced = useReducedMotion()
  const { user } = useUserStore()

  const [loadState, setLoadState] = useState<LoadState>('loading')
  const [data, setData] = useState<PageData | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoadState('loading')
    setErrorMsg(null)
    try {
      const [course, tasks, announcementsResp] = await Promise.all([
        lmsApi.getCourse(courseId),
        lmsApi.getTasks(courseId),
        lmsApi.listAnnouncements(courseId, { limit: 5 }).catch(() => ({ announcements: [], total_unread: 0 })),
      ])

      // Fetch submissions for each task in parallel
      const subEntries = await Promise.all(
        tasks.map(async (t) => {
          try {
            const res = await lmsApi.getSubmissions(t.id)
            return [t.id, res.submissions] as const
          } catch {
            return [t.id, [] as Submission[]] as const
          }
        })
      )

      const submissionsByTask = new Map<string, Submission[]>(subEntries)

      setData({
        course,
        tasks,
        submissionsByTask,
        announcements: announcementsResp.announcements,
      })
      setLoadState('ready')
    } catch (e) {
      const status = (e as { status?: number }).status
      if (status === 401) {
        setErrorMsg('请重新登录')
      } else if (status === 403) {
        setErrorMsg('你尚未报名此课程')
      } else if (status === 404) {
        setErrorMsg('课程不存在')
      } else {
        setErrorMsg('加载失败，请稍后重试')
      }
      setLoadState('error')
    }
  }, [courseId])

  useEffect(() => {
    void load()
  }, [load])

  // ── Computed values ─────────────────────────────────────────────────────────

  if (loadState === 'loading') {
    return (
      <div className="mx-auto max-w-3xl px-4 py-8">
        <div className="mb-6 h-4 w-48 animate-pulse rounded bg-neutral-200" />
        <div className="mb-8 flex items-center gap-6">
          <div className="h-28 w-28 animate-pulse rounded-full bg-neutral-200" />
          <div className="flex-1 space-y-2">
            <div className="h-6 w-2/3 animate-pulse rounded bg-neutral-200" />
            <div className="h-4 w-1/3 animate-pulse rounded bg-neutral-100" />
          </div>
        </div>
        <SkeletonBlock rows={5} />
      </div>
    )
  }

  if (loadState === 'error' || !data) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-8">
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {errorMsg ?? '发生未知错误'}
        </p>
        <button
          type="button"
          onClick={() => void load()}
          className="mt-4 rounded border border-neutral-300 px-4 py-2 text-sm hover:bg-neutral-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97000]"
        >
          重试
        </button>
      </div>
    )
  }

  const { course, tasks, submissionsByTask, announcements } = data

  // Build task groups
  const tasksWithStatus = tasks.map((t) => ({
    task: t,
    status: getTaskStatus(t, submissionsByTask.get(t.id) ?? []),
  }))

  const grouped: Record<TaskStatus, Array<{ task: Task; status: TaskStatus }>> = {
    not_started: [],
    in_progress: [],
    completed: [],
  }
  for (const item of tasksWithStatus) {
    grouped[item.status].push(item)
  }

  const completedCount = grouped.completed.length
  const totalCount = tasks.length

  // Next incomplete task: prefer in_progress, then not_started
  const nextTaskItem =
    grouped.in_progress[0] ?? grouped.not_started[0] ?? null

  return (
    <motion.div
      className="mx-auto max-w-3xl px-4 py-8"
      initial={prefersReduced ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={TWEEN}
    >
      <Breadcrumb courseName={course.name} courseId={courseId} />

      {/* ── Header: ring + course info ── */}
      <div className="mb-8 flex flex-col gap-6 sm:flex-row sm:items-center">
        <div className="shrink-0" aria-label={`已完成 ${completedCount} 个任务，共 ${totalCount} 个`}>
          <ProgressRing
            completed={completedCount}
            total={totalCount}
            prefersReduced={prefersReduced}
          />
        </div>
        <div className="flex-1 min-w-0">
          <h1 className="text-xl font-semibold text-neutral-900 truncate" title={course.name}>{course.name}</h1>
          <p className="mt-1 text-sm text-neutral-500">
            {completedCount === totalCount && totalCount > 0
              ? '所有任务已完成'
              : completedCount === 0
              ? '尚未开始任何任务'
              : `已完成 ${completedCount} / ${totalCount} 个任务`}
          </p>
          {course.difficulty_level && (
            <p className="mt-1 text-xs text-neutral-400">
              难度：{
                course.difficulty_level === 'beginner' ? '入门'
                : course.difficulty_level === 'intermediate' ? '进阶'
                : '高阶'
              }
            </p>
          )}
        </div>
      </div>

      {/* ── CTA: Continue + Knowledge Graph ── */}
      <div className="mb-8 flex flex-wrap gap-3">
        {nextTaskItem ? (
          <Link
            href={`/tasks/${nextTaskItem.task.id}`}
            className="inline-flex items-center gap-2 rounded border border-[#D97000] bg-[#D97000] px-4 py-2 text-sm font-medium text-white hover:bg-[#b85f00] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97000] focus-visible:ring-offset-2"
            aria-label={`继续学习：${nextTaskItem.task.title}`}
          >
            继续学习
            <span className="max-w-[160px] truncate opacity-80 text-xs">
              {nextTaskItem.task.title}
            </span>
          </Link>
        ) : completedCount === totalCount && totalCount > 0 ? (
          <span className="inline-flex items-center gap-2 rounded border border-green-200 bg-green-50 px-4 py-2 text-sm text-green-700">
            课程任务已全部完成
          </span>
        ) : null}
        <Link
          href={`/knowledge-graph/${courseId}`}
          className="inline-flex items-center gap-2 rounded border border-neutral-200 bg-white px-4 py-2 text-sm font-medium text-neutral-700 hover:border-neutral-300 hover:bg-neutral-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97000] focus-visible:ring-offset-2"
        >
          知识图谱
        </Link>
      </div>

      {/* ── Task list ── */}
      <section aria-labelledby="tasks-heading" className="mb-8">
        <h2 id="tasks-heading" className="mb-3 text-base font-semibold text-neutral-800">
          学习任务
        </h2>
        {tasks.length === 0 ? (
          <EmptyState
            why="本课程暂无学习任务"
            next="等待教师发布任务后，此处会自动显示"
            example="例：Python 基础练习、数据分析作业、期末报告"
          />
        ) : (
          <div className="space-y-4">
            <TaskGroup
              label={STATUS_LABEL.in_progress}
              tasks={grouped.in_progress}
              defaultOpen={true}
            />
            <TaskGroup
              label={STATUS_LABEL.not_started}
              tasks={grouped.not_started}
              defaultOpen={true}
            />
            <TaskGroup
              label={STATUS_LABEL.completed}
              tasks={grouped.completed}
              defaultOpen={completedCount < 6}
            />
          </div>
        )}
      </section>

      {/* ── Announcements ── */}
      <section aria-labelledby="announcements-heading" className="mb-8">
        <div className="mb-3 flex items-center justify-between">
          <h2 id="announcements-heading" className="text-base font-semibold text-neutral-800">
            课程公告
          </h2>
          {announcements.length > 0 && (
            <span className="text-xs text-neutral-400">{announcements.length} 条</span>
          )}
        </div>
        {announcements.length === 0 ? (
          <EmptyState
            why="暂无课程公告"
            next="教师发布公告后，你会在此处和通知中心看到"
            example="例：考试时间变更、作业延期说明、学习资料更新"
          />
        ) : (
          <div className="space-y-2">
            {announcements.map((ann) => (
              <AnnouncementCard key={ann.announcement_id} ann={ann} />
            ))}
          </div>
        )}
      </section>
    </motion.div>
  )
}

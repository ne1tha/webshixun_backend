'use client'

import { useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { motion } from 'framer-motion'
import { useUserStore } from '@/lib/store'
import { lmsApi } from '@/lib/api/lms'
import type { Course, Task, Submission, TaskType, GradeDetail } from '@/lib/types/lms'
import { EmptyState } from '@/lib/components/EmptyState'
import { PersonalizedPracticeRow, type PracticeRecommendation } from '@/components/ai/PersonalizedPracticeRow'

// Spring for user-gesture hover, tween for system-initiated entry
const SPRING = { type: 'spring', stiffness: 340, damping: 28 } as const
const TWEEN = { type: 'tween', duration: 0.2, ease: 'easeOut' } as const

type TaskStatus = 'not_started' | 'submitted' | 'grading' | 'graded' | 'overdue' | 'due_review'

function getTaskStatus(task: Task, subs: Submission[]): TaskStatus {
  if (subs.length === 0) {
    if (task.deadline && new Date(task.deadline) < new Date()) return 'overdue'
    return 'not_started'
  }
  const latest = subs.reduce((a, b) => new Date(a.submitted_at) > new Date(b.submitted_at) ? a : b)
  if (latest.status === 'graded' || latest.status === 'returned') return 'graded'
  if (latest.status === 'grading') return 'grading'
  return 'submitted'
}

const STATUS_LABEL: Record<TaskStatus, string> = {
  not_started: '未开始',
  submitted: '已提交',
  grading: '批改中',
  graded: '已批改',
  overdue: '已逾期',
  // Labelled "可复习" (eligible for review) rather than "待复习" (due for review)
  // to avoid implying FSRS-precise retrievability data that isn't available at list level.
  due_review: '可复习',
}

const STATUS_COLOR: Record<TaskStatus, string> = {
  not_started: 'bg-neutral-100 text-neutral-600',
  submitted: 'bg-blue-100 text-blue-700',
  grading: 'bg-amber-100 text-amber-700',
  graded: 'bg-green-100 text-green-700',
  overdue: 'bg-red-100 text-red-700',
  due_review: 'bg-purple-100 text-purple-700',
}

const TASK_TYPE_COLOR: Partial<Record<TaskType, string>> = {
  exam: 'bg-indigo-100 text-indigo-700',
  quiz: 'bg-purple-100 text-purple-700',
  video: 'bg-teal-100 text-teal-700',
  document: 'bg-amber-100 text-amber-700',
  report: 'bg-rose-100 text-rose-700',
}

function formatDeadline(deadline: string | null): string | null {
  if (!deadline) return null
  const d = new Date(deadline)
  const now = new Date()
  const diffMs = d.getTime() - now.getTime()
  const diffH = Math.round(diffMs / 3_600_000)
  if (diffMs < 0) return `已逾期 ${Math.abs(Math.round(diffMs / 86_400_000))} 天`
  if (diffH < 24) return `${diffH} 小时后截止`
  return `${Math.round(diffH / 24)} 天后截止`
}

interface CourseGroup {
  course: Course
  tasks: Task[]
  submissionsByTask: Map<string, Submission[]>
  gradesBySubmission: Map<string, GradeDetail>
}

export default function TasksPage() {
  const user = useUserStore((s) => s.user)
  const searchParams = useSearchParams()
  const [groups, setGroups] = useState<CourseGroup[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  // Initialise filter from ?filter=due_review query param (set by FsrsDueReviewSection CTA)
  const initialFilter = (() => {
    const p = searchParams.get('filter')
    if (p === 'due_review') return 'due_review' as const
    return 'all' as const
  })()
  const [filterStatus, setFilterStatus] = useState<TaskStatus | 'all'>(initialFilter)

  // Section filter — populated from task.section_assignments across all groups
  const [sectionFilter, setSectionFilter] = useState<string | null>(null)

  // §4.5 个性化练习推荐
  const [practiceRecs, setPracticeRecs] = useState<PracticeRecommendation[]>([])
  const [allTasksDone, setAllTasksDone] = useState(false)

  // kc_id: filter tasks by knowledge concept id (set when arriving from KG node drawer "开始练习")
  const kcIdFilter = searchParams.get('kc_id') ?? null

  useEffect(() => {
    if (!user) return
    let cancelled = false

    async function load() {
      try {
        const courses = await lmsApi.getCourses()
        const result: CourseGroup[] = []
        await Promise.all(
          courses.map(async (course) => {
            const tasks = await lmsApi.getTasks(course.id).catch(() => [] as Task[])
            const subMap = new Map<string, Submission[]>()
            const gradeMap = new Map<string, GradeDetail>()
            await Promise.all(
              tasks.map(async (task) => {
                const res = await lmsApi.getSubmissions(task.id).catch(() => ({ submissions: [] as Submission[] }))
                subMap.set(task.id, res.submissions)
                // Fetch grade details for graded submissions to check for feedback
                await Promise.all(
                  res.submissions
                    .filter((s) => s.status === 'graded' || s.status === 'returned')
                    .map(async (sub) => {
                      try {
                        const grade = await lmsApi.getGrade(sub.submission_id)
                        gradeMap.set(sub.submission_id, grade)
                      } catch {
                        // Grade not available yet, skip
                      }
                    })
                )
              })
            )
            result.push({ course, tasks, submissionsByTask: subMap, gradesBySubmission: gradeMap })
          })
        )
        if (!cancelled) {
          // Sort groups by course name, tasks by deadline
          result.sort((a, b) => a.course.name.localeCompare(b.course.name))
          setGroups(result)

          // §4.5 derive practice recommendations from KC-tagged tasks not yet completed
          const gradedKcIds = new Set<string>()
          const ungradedKcMap = new Map<string, string>() // kcId → kcName
          for (const g of result) {
            for (const task of g.tasks) {
              const subs = g.submissionsByTask.get(task.id) ?? []
              const isGraded = subs.some((s) => s.status === 'graded' || s.status === 'returned')
              if (isGraded) {
                for (const kc of (task as { kc_ids?: string[] }).kc_ids ?? []) gradedKcIds.add(kc)
              } else {
                for (const kc of (task as { kc_ids?: string[] }).kc_ids ?? []) {
                  if (!ungradedKcMap.has(kc)) ungradedKcMap.set(kc, kc)
                }
              }
            }
          }
          const recs: PracticeRecommendation[] = [...ungradedKcMap.entries()]
            .filter(([kcId]) => !gradedKcIds.has(kcId))
            .slice(0, 3)
            .map(([kcId, kcName]) => ({ id: kcId, kcName, kcId, difficulty: 'basic' as const, questionCount: 5 }))
          setPracticeRecs(recs)

          const totalTasks = result.reduce((n, g) => n + g.tasks.length, 0)
          const submittedTasks = result.reduce(
            (n, g) => n + g.tasks.filter((t) => (g.submissionsByTask.get(t.id) ?? []).length > 0).length,
            0
          )
          setAllTasksDone(totalTasks > 0 && submittedTasks >= totalTasks)
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : '加载任务失败')
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    void load()
    return () => { cancelled = true }
  }, [user])

  const allTasks = groups.flatMap((g) =>
    g.tasks.map((t) => ({ task: t, course: g.course, subs: g.submissionsByTask.get(t.id) ?? [] }))
  )

  // kc_id filter: when the Task has a kc_ids array (returned by the API when KC tagging is enabled),
  // use exact membership for reliable matching. Fall back to substring match on title only when
  // kc_ids is absent — this covers legacy API responses and avoids false negatives for KC IDs
  // that happen to appear in task titles.
  const kcFilteredTasks = kcIdFilter
    ? allTasks.filter(({ task }) => {
        if (task.kc_ids !== undefined) {
          // Precise match: task has KC tags — check membership directly
          return task.kc_ids.includes(kcIdFilter)
        }
        // Fallback: no kc_ids field — substring match on title (best-effort)
        return task.title.toLowerCase().includes(kcIdFilter.toLowerCase())
      })
    : allTasks

  // Collect all distinct section codes from tasks that have section_assignments.
  // null/empty section_assignments = published to all sections (not shown as section badge).
  const allSectionCodes: { section_id: string; section_code: string }[] = []
  const seenSectionIds = new Set<string>()
  for (const { task } of kcFilteredTasks) {
    if (task.section_assignments?.length) {
      for (const sa of task.section_assignments) {
        if (!seenSectionIds.has(sa.section_id)) {
          seenSectionIds.add(sa.section_id)
          allSectionCodes.push(sa)
        }
      }
    }
  }
  const showSectionFilter = allSectionCodes.length > 0

  // Apply section filter — only show tasks that include the selected section (or all-section tasks)
  const sectionFilteredTasks = sectionFilter
    ? kcFilteredTasks.filter(({ task }) => {
        if (!task.section_assignments?.length) return true // all-section tasks always visible
        return task.section_assignments.some((sa) => sa.section_id === sectionFilter)
      })
    : kcFilteredTasks

  const counts: Record<TaskStatus | 'all', number> = {
    all: sectionFilteredTasks.length,
    not_started: 0,
    submitted: 0,
    grading: 0,
    graded: 0,
    overdue: 0,
    // due_review is a virtual filter showing all graded tasks as review candidates.
    // The frontend has no per-task FSRS retrievability data at list level, so this
    // count equals counts.graded. It is labelled "可复习" in the UI (not "到期"),
    // to avoid implying precision that isn't available here.
    due_review: 0,
  }
  for (const { task, subs } of sectionFilteredTasks) {
    const s = getTaskStatus(task, subs)
    counts[s]++
  }
  // due_review pool = all graded tasks (no FSRS data available at list level)
  counts.due_review = counts.graded

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-8 w-32 rounded bg-gray-200 animate-pulse" />
        {[0, 1, 2].map((i) => (
          <div key={i} className="rounded-lg border bg-white p-4 shadow-sm animate-pulse space-y-3">
            <div className="h-4 w-1/4 rounded bg-gray-200" />
            <div className="h-3 w-full rounded bg-gray-100" />
            <div className="h-3 w-3/4 rounded bg-gray-100" />
          </div>
        ))}
      </div>
    )
  }

  if (error) {
    return (
      <div className="rounded-lg border bg-white p-6 text-sm text-red-600">
        {error} — <button onClick={() => window.location.reload()} className="underline">重试</button>
      </div>
    )
  }

  if (allTasks.length === 0) {
    return (
      <EmptyState
        variant="no-tasks"
        action={{ label: '浏览课程', href: '/courses' }}
      />
    )
  }

  return (
    <section>
      <div className="mb-4 flex items-center justify-between gap-4 flex-wrap">
        <h1 className="text-2xl font-bold text-gray-900">我的任务</h1>
        <div className="flex items-center gap-2 flex-wrap">
          {(['all', 'not_started', 'graded', 'due_review', 'overdue'] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setFilterStatus(s)}
              aria-pressed={filterStatus === s}
              className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                filterStatus === s
                  ? 'bg-orange-600 text-white border-orange-600'
                  : 'text-gray-600 border-gray-200 hover:bg-gray-50'
              }`}
            >
              {s === 'all' ? '全部' : STATUS_LABEL[s]}{' '}
              <span className={filterStatus === s ? 'text-orange-100' : 'text-gray-400'}>
                {counts[s]}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Banner shown when arriving from FSRS due_review CTA */}
      {filterStatus === 'due_review' && (
        <div className="mb-4 rounded-lg border border-purple-200 bg-purple-50 px-4 py-3 text-sm text-purple-800">
          <span className="font-medium">间隔复习模式</span>
          <span className="ml-2 text-purple-600">
            显示已批改的任务——回顾知识点，强化长期记忆。
          </span>
          <span className="ml-1 text-purple-400 text-xs">
            （数量为已批改任务总数，精确到期计算需复习数据支持）
          </span>
        </div>
      )}

      {/* Section filter — only shown when tasks have section-specific assignments */}
      {showSectionFilter && (
        <div className="mb-4 flex items-center gap-2 flex-wrap" role="group" aria-label="按班级筛选">
          <span className="text-xs text-gray-500 shrink-0">班级：</span>
          <button
            type="button"
            onClick={() => setSectionFilter(null)}
            aria-pressed={sectionFilter === null}
            className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
              sectionFilter === null
                ? 'bg-blue-600 text-white border-blue-600'
                : 'text-gray-600 border-gray-200 hover:bg-gray-50'
            }`}
          >
            全部班级
          </button>
          {allSectionCodes.map((sa) => (
            <button
              key={sa.section_id}
              type="button"
              onClick={() => setSectionFilter(sa.section_id)}
              aria-pressed={sectionFilter === sa.section_id}
              className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                sectionFilter === sa.section_id
                  ? 'bg-blue-600 text-white border-blue-600'
                  : 'text-gray-600 border-gray-200 hover:bg-gray-50'
              }`}
            >
              {sa.section_code}
            </button>
          ))}
        </div>
      )}

      {/* Banner shown when arriving from knowledge graph "开始练习" (kc_id param) */}
      {kcIdFilter && (
        <div className="mb-4 rounded-lg border border-teal-200 bg-teal-50 px-4 py-3 text-sm text-teal-800 flex items-center justify-between gap-4">
          <div>
            <span className="font-medium">知识点练习</span>
            <span className="ml-2 text-teal-600">
              显示与所选知识点相关的任务。
            </span>
          </div>
          <Link
            href="/tasks"
            className="shrink-0 text-xs text-teal-500 hover:text-teal-700 hover:underline"
          >
            清除筛选
          </Link>
        </div>
      )}

      {/* Filtered-empty state: tasks exist but none match current filter */}
      {filterStatus !== 'all' && counts[filterStatus] === 0 && (
        <div className="rounded-lg border border-dashed border-gray-200 bg-white px-6 py-10 text-center">
          <p className="text-sm font-medium text-gray-600 mb-1">
            没有「{filterStatus === 'due_review' ? '可复习' : STATUS_LABEL[filterStatus]}」状态的任务
          </p>
          <p className="text-xs text-gray-400 mb-4">
            {filterStatus === 'due_review'
              ? '等任务批改完成后，可以在这里回顾知识点。'
              : filterStatus === 'overdue'
              ? '没有逾期任务，继续保持。'
              : '切换筛选条件查看其他状态的任务。'}
          </p>
          <button
            type="button"
            onClick={() => setFilterStatus('all')}
            className="rounded-md border border-gray-200 px-4 py-1.5 text-xs font-medium text-gray-600 hover:bg-gray-50 transition-colors"
          >
            查看全部任务
          </button>
        </div>
      )}

      <div className="space-y-6">
        {groups.map(({ course, tasks, submissionsByTask, gradesBySubmission }) => {
          // Apply kc_id + section filters (client-side best-effort match)
          const sectionFilteredTaskIds = new Set(sectionFilteredTasks.map(({ task }) => task.id))
          const visibleTasks = tasks.filter((t) => {
            if (!sectionFilteredTaskIds.has(t.id)) return false
            if (filterStatus === 'all') return true
            // due_review is a virtual filter: it shows graded tasks as review candidates
            if (filterStatus === 'due_review') return getTaskStatus(t, submissionsByTask.get(t.id) ?? []) === 'graded'
            return getTaskStatus(t, submissionsByTask.get(t.id) ?? []) === filterStatus
          })
          if (visibleTasks.length === 0) return null

          return (
            <div key={course.id} className="rounded-lg border bg-white shadow-sm overflow-hidden">
              <div className="px-4 py-3 border-b bg-gray-50 flex items-center gap-2">
                <h2 className="text-sm font-semibold text-gray-800">{course.name}</h2>
                <span className="text-xs text-gray-400">{visibleTasks.length} 个任务</span>
              </div>
              <ul className="divide-y">
                {visibleTasks.map((task) => {
                  const subs = submissionsByTask.get(task.id) ?? []
                  const status = getTaskStatus(task, subs)
                  const deadlineLabel = formatDeadline(task.deadline)
                  const latestScore = subs
                    .filter((s) => s.ai_score !== null)
                    .sort((a, b) => new Date(b.submitted_at).getTime() - new Date(a.submitted_at).getTime())[0]?.ai_score ?? null

                  // Check if latest graded submission has feedback
                  const latestGradedSub = subs
                    .filter((s) => s.status === 'graded' || s.status === 'returned')
                    .sort((a, b) => new Date(b.submitted_at).getTime() - new Date(a.submitted_at).getTime())[0]
                  const hasFeedback = latestGradedSub
                    ? (gradesBySubmission.get(latestGradedSub.submission_id)?.feedback_md?.trim().length ?? 0) > 0
                    : false

                  const submissionCount = subs.length

                  return (
                    <motion.li
                      key={task.id}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      transition={TWEEN}
                    >
                      {task.type === 'exam' ? (
                        /* Exam tasks: show distinct badge + dedicated "参加考试" CTA */
                        <div className="flex items-center gap-3 px-4 py-3">
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-sm font-medium text-gray-800 truncate" title={task.title}>
                                {task.title}
                              </span>
                              <span className="shrink-0 rounded-full px-2 py-0.5 text-xs font-medium bg-indigo-100 text-indigo-700">
                                考试
                              </span>
                              <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_COLOR[status]}`}>
                                {STATUS_LABEL[status]}
                              </span>
                              {/* Section badges — shown when task is assigned to specific sections */}
                              {task.section_assignments?.length && task.section_assignments.map((sa) => (
                                <span
                                  key={sa.section_id}
                                  className="shrink-0 rounded-full px-2 py-0.5 text-xs font-medium bg-sky-100 text-sky-700"
                                  aria-label={`班级 ${sa.section_code}`}
                                >
                                  {sa.section_code}
                                </span>
                              ))}
                              {/* C2: Feedback indicator for exams */}
                              {hasFeedback && (
                                <span
                                  className="shrink-0 inline-flex items-center gap-1 text-orange-600"
                                  title="教师已写批注，点击查看"
                                  aria-label="有教师批注"
                                >
                                  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M7 8h10M7 12h4m1 8l-4-4H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-3l-4 4z" />
                                  </svg>
                                </span>
                              )}
                            </div>
                            {deadlineLabel && (
                              <p className={`mt-0.5 text-xs ${status === 'overdue' ? 'text-red-600' : 'text-gray-400'}`}>
                                {deadlineLabel}
                              </p>
                            )}
                          </div>
                          {/* E1: Submission count badge for exams */}
                          {submissionCount > 1 && (
                            <span
                              className={`shrink-0 rounded-full px-2 py-1 text-xs font-medium ${
                                submissionCount >= 3 ? 'bg-red-100 text-red-700' : 'bg-orange-100 text-orange-700'
                              }`}
                              title={`你已提交 ${submissionCount} 次`}
                              aria-label={`已提交${submissionCount}次`}
                            >
                              ×{submissionCount} 次提交
                            </span>
                          )}
                          {latestScore !== null && (
                            <span className="shrink-0 text-sm font-semibold text-gray-700">
                              {latestScore}<span className="text-xs font-normal text-gray-400">/100</span>
                            </span>
                          )}
                          <Link
                            href={`/exams/${task.id}`}
                            className="shrink-0 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 transition-colors"
                          >
                            参加考试
                          </Link>
                        </div>
                      ) : (
                        <Link
                          href={`/tasks/${task.id}`}
                          className="flex items-center gap-3 px-4 py-3 hover:bg-orange-50 transition-colors group"
                        >
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-sm font-medium text-gray-800 truncate group-hover:text-orange-700" title={task.title}>
                                {task.title}
                              </span>
                              {TASK_TYPE_COLOR[task.type] && (
                                <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${TASK_TYPE_COLOR[task.type]}`}>
                                  {task.type === 'quiz' ? '测验' : task.type === 'video' ? '视频' : task.type === 'document' ? '文档' : task.type === 'report' ? '报告' : task.type}
                                </span>
                              )}
                              <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_COLOR[status]}`}>
                                {STATUS_LABEL[status]}
                              </span>
                              {/* Section badges — shown when task is assigned to specific sections */}
                              {task.section_assignments?.length && task.section_assignments.map((sa) => (
                                <span
                                  key={sa.section_id}
                                  className="shrink-0 rounded-full px-2 py-0.5 text-xs font-medium bg-sky-100 text-sky-700"
                                  aria-label={`班级 ${sa.section_code}`}
                                >
                                  {sa.section_code}
                                </span>
                              ))}
                              {/* C2: Feedback indicator - shows when teacher has written feedback */}
                              {hasFeedback && (
                                <span
                                  className="shrink-0 inline-flex items-center gap-1 text-orange-600"
                                  title="教师已写批注，点击查看"
                                  aria-label="有教师批注"
                                >
                                  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M7 8h10M7 12h4m1 8l-4-4H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-3l-4 4z" />
                                  </svg>
                                </span>
                              )}
                            </div>
                            {deadlineLabel && (
                              <p className={`mt-0.5 text-xs ${status === 'overdue' ? 'text-red-600' : 'text-gray-400'}`}>
                                {deadlineLabel}
                              </p>
                            )}
                          </div>

                          {/* E1: Submission count badge - shows when student has submitted multiple times */}
                          {submissionCount > 1 && (
                            <span
                              className={`shrink-0 rounded-full px-2 py-1 text-xs font-medium ${
                                submissionCount >= 3 ? 'bg-red-100 text-red-700' : 'bg-orange-100 text-orange-700'
                              }`}
                              title={`你已提交 ${submissionCount} 次`}
                              aria-label={`已提交${submissionCount}次`}
                            >
                              ×{submissionCount} 次提交
                            </span>
                          )}

                          {latestScore !== null && (
                            <span className="shrink-0 text-sm font-semibold text-gray-700">
                              {latestScore}<span className="text-xs font-normal text-gray-400">/100</span>
                            </span>
                          )}

                          <motion.span
                            whileHover={{ x: 3 }}
                            transition={SPRING}
                            className="shrink-0 text-gray-300 group-hover:text-orange-500"
                            aria-hidden
                          >
                            →
                          </motion.span>
                        </Link>
                      )}
                    </motion.li>
                  )
                })}
              </ul>
            </div>
          )
        })}
      </div>

      {/* §4.5 个性化练习推荐区 */}
      <PersonalizedPracticeRow recommendations={practiceRecs} allTasksDone={allTasksDone} />
    </section>
  )
}

'use client'

import Link from 'next/link'
import type { SubmissionStatus } from '@/lib/types/lms'

const STATUS_LABEL: Record<SubmissionStatus, string> = {
  submitted: '已提交',
  grading: '批改中',
  graded: '已批改',
  returned: '已返回',
  failed: '失败',
}

const STATUS_COLOR: Record<SubmissionStatus, string> = {
  submitted: 'bg-blue-100 text-blue-700',
  grading: 'bg-yellow-100 text-yellow-700',
  graded: 'bg-green-100 text-green-700',
  returned: 'bg-orange-100 text-orange-700',
  failed: 'bg-red-100 text-red-700',
}

/** Format next FSRS review due time into a human-readable hint */
function formatNextReview(isoDate: string): string {
  const diffMs = new Date(isoDate).getTime() - Date.now()
  if (diffMs <= 0) return '推荐今日复习'
  const hours = Math.floor(diffMs / 3_600_000)
  if (hours < 24) return `${hours} 小时后推荐复习`
  const days = Math.floor(hours / 24)
  return `${days} 天后推荐复习`
}

export interface CourseProgressItem {
  courseId: string
  name: string
  completedTasks: number
  totalTasks: number
  latestSubmissionStatus?: SubmissionStatus | undefined
  /** ISO date string of the next FSRS review due for this course, if any */
  nextReviewAt?: string | undefined
  /** G-web-ux.md §2.1 — section annotation "A班 · 周一/周三 08:00" */
  sectionCode?: string | undefined
  scheduleLabel?: string | undefined
  /** 0–1 float; <0.75 → orange, and is_exam_banned → red */
  attendanceRate?: number | undefined
  isExamBanned?: boolean | undefined
}

interface Props {
  courses: CourseProgressItem[]
}

export function CourseProgressList({ courses }: Props) {
  if (courses.length === 0) {
    return (
      <div className="rounded-lg border bg-white p-4 shadow-sm">
        <h2 className="text-base font-semibold text-gray-800 mb-2">我的课程</h2>
        {/* 3-part empty state: why empty + action + example */}
        <p className="text-sm text-gray-500 mb-1">你还没有注册任何课程。</p>
        <p className="text-sm text-gray-500 mb-3">
          注册后可以在这里查看课程进度、已完成任务数和最新提交状态。
        </p>
        <Link
          href="/courses"
          className="text-sm text-orange-600 hover:underline"
        >
          浏览可用课程
        </Link>
      </div>
    )
  }

  return (
    <div className="rounded-lg border bg-white p-4 shadow-sm">
      <h2 className="text-base font-semibold text-gray-800 mb-3">我的课程</h2>
      <ul className="flex flex-col gap-3">
        {courses.map(({ courseId, name, completedTasks, totalTasks, latestSubmissionStatus, nextReviewAt, sectionCode, scheduleLabel, attendanceRate, isExamBanned }) => {
          const pct = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : null
          const reviewLabel = nextReviewAt ? formatNextReview(nextReviewAt) : null
          // attendance color — G-web-ux.md §2.1: <75% orange, banned red
          const attPct = attendanceRate !== undefined ? Math.round(attendanceRate * 100) : null
          const attColor = isExamBanned
            ? 'text-red-600'
            : attPct !== null && attPct < 75
            ? 'text-orange-500'
            : 'text-gray-400'
          return (
            <li key={courseId}>
              <Link href={`/courses/${courseId}/progress`} className="block group">
                <div className="flex items-center justify-between mb-0.5">
                  <span className="text-sm font-medium text-gray-800 group-hover:text-orange-600">
                    {name ?? courseId}
                  </span>
                  <div className="flex items-center gap-2">
                    {latestSubmissionStatus && (
                      <span
                        className={`text-xs px-1.5 py-0.5 rounded font-medium ${STATUS_COLOR[latestSubmissionStatus]}`}
                      >
                        {STATUS_LABEL[latestSubmissionStatus]}
                      </span>
                    )}
                    <span className="text-xs text-gray-400 tabular-nums">
                      {pct === null ? '未开始' : `${completedTasks}/${totalTasks}`}
                    </span>
                    {pct !== null && (
                      <span className="text-xs font-medium text-orange-600 tabular-nums w-8 text-right">
                        {pct}%
                      </span>
                    )}
                  </div>
                </div>
                {/* Section annotation — G-web-ux.md §2.1 */}
                {(sectionCode || scheduleLabel || attPct !== null) && (
                  <div className="flex items-center gap-2 mb-1">
                    {(sectionCode || scheduleLabel) && (
                      <span className="text-xs text-gray-400">
                        {sectionCode}
                        {scheduleLabel ? ` · ${scheduleLabel}` : ''}
                      </span>
                    )}
                    {attPct !== null && (
                      <span
                        className={`text-xs tabular-nums transition-colors ${attColor}`}
                        aria-label={`出勤率 ${attPct}%${isExamBanned ? '，已禁考' : ''}`}
                      >
                        出勤 {attPct}%
                        {isExamBanned && (
                          <span className="ml-1 text-red-600 font-medium">禁考</span>
                        )}
                      </span>
                    )}
                  </div>
                )}
                <div
                  role="progressbar"
                  aria-valuenow={pct ?? 0}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={`${name ?? courseId} 完成进度 ${pct ?? 0}%`}
                  className="h-1.5 w-full rounded bg-gray-100"
                >
                  <div
                    className="h-full rounded bg-orange-500 transition-[width]"
                    style={{ width: `${pct ?? 0}%` }}
                  />
                </div>
                {reviewLabel && (
                  <p className="mt-1 text-xs text-orange-500">{reviewLabel}</p>
                )}
              </Link>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

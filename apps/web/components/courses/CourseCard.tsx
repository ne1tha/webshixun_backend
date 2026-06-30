import Image from "next/image"
import Link from "next/link"

export interface CourseCardData {
  id: string
  name: string
  status: string
  created_at: string
  // optional enriched fields (not yet in backend DTO)
  cover_image_url?: string | null
  description?: string | null
  task_count?: number | null
  enrolled_count?: number | null
}

/**
 * Per-user enrollment + progress data derived from student analytics.
 * Passed from the calling page when the current user is a student.
 */
export interface CourseProgressData {
  is_enrolled: boolean
  completed_tasks: number
  total_tasks: number
  /** Tasks past their deadline without a graded/returned submission */
  overdue_count?: number
}

export type CourseCardViewMode = "grid" | "list"

interface CourseCardProps {
  course: CourseCardData
  /** Role of the current user. Undefined means unauthenticated/public. */
  role?: "student" | "teacher" | undefined
  /** Progress data for the current student — only populated when role=student */
  progress?: CourseProgressData | undefined
  /** Display mode: grid (default) or list (compact row) */
  viewMode?: CourseCardViewMode | undefined
}

/** Inline progress bar used inside the card */
function ProgressBar({
  completed,
  total,
  className = "",
}: {
  completed: number
  total: number
  className?: string
}) {
  const pct = total > 0 ? Math.round((completed / total) * 100) : 0
  return (
    <div className={`flex flex-col gap-1 ${className}`}>
      <div
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={`课程完成进度 ${completed}/${total} 任务`}
        className="h-1.5 w-full rounded-full bg-gray-100 overflow-hidden"
      >
        <div
          className="h-full rounded-full bg-orange-500 transition-[width] duration-300"
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="text-xs text-gray-500 tabular-nums">
        {completed}/{total} 已完成
      </span>
    </div>
  )
}

export function CourseCard({
  course,
  role,
  progress,
  viewMode = "grid",
}: CourseCardProps) {
  const truncated = course.description
    ? course.description.slice(0, 50) + (course.description.length > 50 ? "…" : "")
    : null

  // ─── List mode (compact row) ───────────────────────────────────────────────
  if (viewMode === "list") {
    return (
      <Link
        href={`/courses/${course.id}`}
        className="group flex items-center gap-4 rounded border border-gray-200 bg-white px-4 py-3 transition-colors duration-150 hover:border-[var(--color-accent,#D97000)]"
      >
        {/* Thumbnail — small square */}
        {course.cover_image_url ? (
          <div className="relative h-10 w-16 shrink-0 overflow-hidden rounded bg-gray-100">
            <Image
              src={course.cover_image_url}
              alt=""
              fill
              sizes="64px"
              className="object-cover"
            />
          </div>
        ) : (
          <div className="h-10 w-16 shrink-0 rounded bg-orange-50" aria-hidden="true" />
        )}

        {/* Name + description */}
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold text-gray-900 group-hover:text-[var(--color-accent,#D97000)]">
            {course.name}
          </h2>
          {truncated && (
            <p className="truncate text-xs text-gray-400">{truncated}</p>
          )}
        </div>

        {/* Student: inline progress bar */}
        {role === "student" && progress && (
          <div className="hidden w-32 shrink-0 sm:block">
            {progress.is_enrolled ? (
              <ProgressBar
                completed={progress.completed_tasks}
                total={progress.total_tasks}
              />
            ) : (
              <span className="text-xs text-gray-400">未报名</span>
            )}
          </div>
        )}

        {/* Teacher: enrolled count */}
        {role === "teacher" && course.enrolled_count != null && (
          <span className="shrink-0 text-xs text-gray-400">
            {course.enrolled_count} 人已报名
          </span>
        )}

        {/* Overdue badge */}
        {role === "student" && progress?.is_enrolled && (progress.overdue_count ?? 0) > 0 && (
          <span
            className="shrink-0 rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-700"
            aria-label={`${progress.overdue_count} 个逾期任务`}
          >
            逾期 {progress.overdue_count}
          </span>
        )}

        <svg
          className="h-4 w-4 shrink-0 text-gray-300 group-hover:text-[var(--color-accent,#D97000)]"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
          aria-hidden="true"
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
        </svg>
      </Link>
    )
  }

  // ─── Grid mode (default card) ──────────────────────────────────────────────
  return (
    <Link
      href={`/courses/${course.id}`}
      className="group flex flex-col gap-3 rounded border border-gray-200 bg-white p-4 transition-colors duration-150 hover:border-[var(--color-accent,#D97000)]"
    >
      {/* Cover image */}
      {course.cover_image_url ? (
        <div className="relative aspect-video w-full overflow-hidden rounded-sm bg-gray-100">
          <Image
            src={course.cover_image_url}
            alt={course.name}
            fill
            sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
            className="object-cover"
          />
        </div>
      ) : (
        <div
          className="aspect-video w-full rounded-sm bg-orange-50"
          aria-hidden="true"
        />
      )}

      <div className="flex flex-col gap-1">
        <h2 className="text-sm font-semibold text-gray-900 group-hover:text-[var(--color-accent,#D97000)]">
          {course.name}
        </h2>
        {truncated && (
          <p className="text-xs text-gray-500">{truncated}</p>
        )}
      </div>

      {/* Bottom stats row */}
      <div className="mt-auto flex items-center gap-3 text-xs text-gray-400">
        {/* Teacher sees enrolled count and task count */}
        {(role === "teacher" || !role) && course.task_count != null && (
          <span className="rounded-sm bg-gray-100 px-1.5 py-0.5 text-gray-600">
            {course.task_count} 个任务
          </span>
        )}
        {role === "teacher" && course.enrolled_count != null && (
          <span>{course.enrolled_count} 人已报名</span>
        )}
        {/* Unauthenticated: show both */}
        {!role && course.enrolled_count != null && (
          <span>{course.enrolled_count} 人已报名</span>
        )}
      </div>

      {/* Student: progress section (enrollment-aware) */}
      {role === "student" && progress && (
        <div className="border-t border-gray-100 pt-3">
          {progress.is_enrolled ? (
            <div className="flex flex-col gap-2">
              <ProgressBar
                completed={progress.completed_tasks}
                total={progress.total_tasks}
              />
              {(progress.overdue_count ?? 0) > 0 && (
                <span
                  className="inline-flex w-fit rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-700"
                  aria-label={`${progress.overdue_count} 个逾期任务`}
                >
                  逾期 {progress.overdue_count}
                </span>
              )}
            </div>
          ) : (
            <span className="text-xs text-gray-400">未报名</span>
          )}
        </div>
      )}
    </Link>
  )
}

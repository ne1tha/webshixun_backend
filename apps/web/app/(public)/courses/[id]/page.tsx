import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { cookies } from "next/headers"
import { TaskListAccordion } from "@/components/courses/TaskListAccordion"
import { CourseProgressRing } from "@/components/courses/CourseProgressRing"
import CourseProgressHydration from "@/components/courses/CourseProgressHydration"
import EnrollButton from "@/components/courses/EnrollButton"
import { CourseResourcesSection } from "@/components/courses/CourseResourcesSection"
import { formatDateShort } from "@/lib/utils/date"

export const revalidate = 1800

interface CourseDetailData {
  id: string
  name: string
  teacher_id: string
  status: string
  created_at: string
  description?: string | null
}

interface TaskData {
  id: string
  course_id: string
  type: "assignment" | "quiz" | "video" | "document" | "report"
  title: string
  description: string
  deadline: string | null
  submission_config: Record<string, unknown>
}

interface SubmissionItem {
  submission_id: string
  status: string
}

const base = process.env.API_INTERNAL_URL ?? "http://localhost:8000"

async function fetchCourse(id: string): Promise<CourseDetailData | null> {
  try {
    const res = await fetch(`${base}/api/v1/courses/${id}`, {
      headers: { Authorization: `Bearer ${process.env.INTERNAL_SERVICE_TOKEN ?? ""}` },
      next: { revalidate: 1800 },
    })
    if (res.status === 404) return null
    if (!res.ok) return null
    return res.json() as Promise<CourseDetailData>
  } catch {
    return null
  }
}

async function fetchTasks(courseId: string): Promise<TaskData[]> {
  try {
    const res = await fetch(`${base}/api/v1/tasks?course_id=${courseId}`, {
      headers: { Authorization: `Bearer ${process.env.INTERNAL_SERVICE_TOKEN ?? ""}` },
      next: { revalidate: 1800 },
    })
    if (!res.ok) return []
    return res.json() as Promise<TaskData[]>
  } catch {
    return []
  }
}

async function fetchSubmissionsForTask(
  taskId: string,
  accessToken: string
): Promise<SubmissionItem[]> {
  try {
    const res = await fetch(`${base}/api/v1/tasks/${taskId}/submissions`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
    })
    if (!res.ok) return []
    const data = (await res.json()) as { submissions?: SubmissionItem[] }
    return data.submissions ?? []
  } catch {
    return []
  }
}

const COMPLETED_STATUSES = new Set(["graded", "returned"])

async function fetchCompletedTaskIds(
  tasks: TaskData[],
  accessToken: string
): Promise<string[]> {
  if (tasks.length === 0) return []
  const results = await Promise.all(
    tasks.map((t) => fetchSubmissionsForTask(t.id, accessToken))
  )
  return tasks
    .filter((_t, i) =>
      (results[i] ?? []).some((s) => COMPLETED_STATUSES.has(s.status))
    )
    .map((t) => t.id)
}

async function fetchEnrollmentStatus(courseId: string, accessToken: string): Promise<boolean> {
  if (!accessToken) return false
  try {
    const res = await fetch(`${base}/api/v1/courses`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
    })
    if (!res.ok) return false
    const data = await res.json() as Array<{ id: string }>
    return data.some((c) => c.id === courseId)
  } catch {
    return false
  }
}

export async function generateStaticParams(): Promise<{ id: string }[]> {
  try {
    const res = await fetch(`${base}/api/v1/courses`, {
      headers: { Authorization: `Bearer ${process.env.INTERNAL_SERVICE_TOKEN ?? ""}` },
    })
    if (!res.ok) return []
    const data = await res.json() as Array<{ id: string; status: string }>
    return data
      .filter((c) => c.status === "published")
      .slice(0, 50)
      .map((c) => ({ id: c.id }))
  } catch {
    return []
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>
}): Promise<Metadata> {
  const { id } = await params
  const course = await fetchCourse(id)
  return {
    title: course ? `${course.name} — Python Data Nexus` : "课程详情",
    description: course?.description ?? undefined,
  }
}

export default async function CourseDetailPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const [course, tasks] = await Promise.all([fetchCourse(id), fetchTasks(id)])

  if (!course) notFound()

  const jar = await cookies()
  const accessToken = jar.get("access_token")?.value ?? ""
  const isAuthed = Boolean(accessToken)

  // Check if the authenticated student is already enrolled (parallel with completedTaskIds)
  const [completedTaskIds, isEnrolled] = await Promise.all([
    isAuthed ? fetchCompletedTaskIds(tasks, accessToken) : Promise.resolve([] as string[]),
    isAuthed ? fetchEnrollmentStatus(id, accessToken) : Promise.resolve(false),
  ])

  const totalTasks = tasks.length
  const completedTasks = completedTaskIds.length

  return (
    <section className="mx-auto max-w-4xl px-4 py-8">
      <nav className="mb-4 text-sm text-gray-400">
        <Link href="/courses" className="hover:text-gray-700">全部课程</Link>
        {" / "}
        <span className="text-gray-700">{course.name}</span>
      </nav>

      <div className="mb-6 flex flex-wrap items-start gap-6">
        <div className="flex-1 min-w-0">
          <h1 className="mb-2 text-2xl font-bold text-gray-900">{course.name}</h1>

          {course.description && (
            <p className="mb-4 text-gray-600">{course.description}</p>
          )}

          <p className="text-xs text-gray-400">
            创建于 {formatDateShort(course.created_at)}
          </p>
        </div>

        {isAuthed && totalTasks > 0 && (
          <div className="shrink-0">
            <CourseProgressRing
              totalTasks={totalTasks}
              completedTasks={completedTasks}
            />
          </div>
        )}
      </div>

      {/* Client-side kcMastery hydration for authenticated students.
          Runs at runtime so the ISR cache never serves stale mastery data.
          design/platforms/web.md §3: "动态进度数据用Client Component水合" */}
      {isAuthed && <CourseProgressHydration courseId={id} />}

      {tasks.length > 0 && (
        <div className="mb-6">
          {/*
           * Task list preview — open by default for unauthenticated / unenrolled
           * users so they immediately see what's included before the enrollment CTA.
           * Enrolled students see it collapsed (they use /courses/[id]/progress instead).
           * design/goals/E1-student-flow.md §场景2 — conversion path requires task context.
           */}
          <TaskListAccordion
            tasks={tasks}
            completedTaskIds={completedTaskIds}
            initiallyOpen={!isEnrolled}
            isAuthed={isAuthed}
          />
        </div>
      )}

      {/*
       * Enrollment CTA block — placed directly after the task list so the user
       * sees the content they're signing up for before the call-to-action.
       * Three states:
       *   1. Unauthenticated → register link with redirect back to this page
       *   2. Authenticated, not enrolled → EnrollButton (POST /courses/{id}/enroll)
       *   3. Enrolled → "继续学习" progress link
       *
       * design/api/lms-api.yaml /courses/{course_id}/enroll
       * design/platforms/web.md §3 API interface consistency matrix
       */}
      <div className="mb-8">
        {isAuthed ? (
          isEnrolled ? (
            <div className="flex flex-wrap gap-3">
              <Link
                href={`/courses/${id}/progress`}
                className="rounded border border-[#D97000] bg-[#D97000] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#b85f00]"
              >
                继续学习
              </Link>
            </div>
          ) : (
            <div className="rounded-lg border border-orange-100 bg-orange-50 px-5 py-4">
              <p className="mb-3 text-sm text-gray-700">
                报名后可解锁全部任务，追踪学习进度，获取 AI 辅导。
              </p>
              <EnrollButton courseId={id} courseName={course.name} />
            </div>
          )
        ) : (
          <div className="rounded-lg border border-orange-100 bg-orange-50 px-5 py-4">
            <p className="mb-3 text-sm text-gray-700">
              注册后可免费加入课程，解锁全部任务和 AI 辅导功能。
            </p>
            <Link
              href={`/auth/register?next=/courses/${id}`}
              className="inline-block rounded border border-[#D97000] bg-[#D97000] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#b85f00]"
            >
              免费注册并报名
            </Link>
            <span className="ml-3 text-sm text-gray-500">
              已有账号？
              <Link
                href={`/auth/login?next=/courses/${id}`}
                className="ml-1 text-[#D97000] hover:underline"
              >
                登录
              </Link>
            </span>
          </div>
        )}
      </div>

      {/* Course resources — approved resources for this course, with bookmark controls */}
      <div className="mb-8">
        <h2 className="mb-3 text-sm font-semibold text-gray-700">课程资源</h2>
        <CourseResourcesSection courseId={id} isAuthed={isAuthed} />
      </div>

      <div className="flex flex-wrap gap-3">
        <Link
          href={`/knowledge-graph/${id}`}
          className="rounded border border-gray-300 px-4 py-2 text-sm text-gray-700 transition-colors hover:border-gray-400"
        >
          知识图谱
        </Link>
        <Link
          href="/courses"
          className="rounded border border-gray-200 px-4 py-2 text-sm text-gray-500 transition-colors hover:bg-gray-50"
        >
          返回列表
        </Link>
      </div>
    </section>
  )
}

/**
 * 课程列表页 — 静态渲染，1 小时 ISR 周期（`revalidate = 3600`）。
 *
 * 按需刷新：当教师上传课程资料、审核通过资源后，后端应立即调用
 *   POST /api/revalidate/courses
 *   Body: { "secret": "<REVALIDATE_SECRET>", "course_id": "<uuid 可选>" }
 * 触发 revalidatePath()，无需等待 1 小时周期到期。
 *
 * 参考：apps/web/app/api/revalidate/courses/route.ts
 *
 * Client-side augmentation: CoursesWithProgress hydrates per-course enrollment
 * progress for authenticated students after SSR, without blocking the static render.
 */
import type { Metadata } from "next"
import { CoursesWithProgress } from "@/components/courses/CoursesWithProgress"
import type { CourseCardData } from "@/components/courses/CourseCard"

export const revalidate = 3600

export const metadata: Metadata = {
  title: "课程列表 — Python Data Nexus",
  description: "浏览 Python 编程与数据分析全部课程",
}

async function fetchCourses(): Promise<CourseCardData[]> {
  const base = process.env.API_INTERNAL_URL ?? "http://localhost:8000"
  try {
    const res = await fetch(`${base}/api/v1/courses`, {
      headers: { Authorization: `Bearer ${process.env.INTERNAL_SERVICE_TOKEN ?? ""}` },
      next: { revalidate: 3600 },
    })
    if (!res.ok) return []
    const data = await res.json() as CourseCardData[]
    return data
  } catch {
    return []
  }
}

export default async function CoursesPage() {
  const courses = await fetchCourses()
  return (
    <section className="mx-auto max-w-7xl px-4 py-8">
      <h1 className="mb-6 text-2xl font-bold text-gray-900">全部课程</h1>
      <CoursesWithProgress courses={courses} />
    </section>
  )
}

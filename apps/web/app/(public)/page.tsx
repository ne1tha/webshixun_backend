import { redirect } from "next/navigation"
import { cookies } from "next/headers"
import Link from "next/link"
import { CourseCard, type CourseCardData } from "@/components/courses/CourseCard"

export const revalidate = 3600

async function fetchLatestCourses(): Promise<CourseCardData[]> {
  const base = process.env.API_INTERNAL_URL ?? "http://localhost:8000"
  try {
    const res = await fetch(`${base}/api/v1/courses?limit=6`, {
      headers: { Authorization: `Bearer ${process.env.INTERNAL_SERVICE_TOKEN ?? ""}` },
      next: { revalidate: 3600 },
    })
    if (!res.ok) return []
    return (await res.json()) as CourseCardData[]
  } catch {
    return []
  }
}

export default async function PublicHomePage() {
  const jar = await cookies()
  if (jar.get("access_token")) redirect("/dashboard")

  const courses = await fetchLatestCourses()

  return (
    <div className="mx-auto max-w-7xl px-4 py-12">
      {/* Hero */}
      <section className="mb-16 text-center">
        <h1 className="mb-4 text-4xl font-bold tracking-tight text-gray-900">
          Python 编程与数据分析学习平台
        </h1>
        <p className="mx-auto mb-6 max-w-2xl text-gray-600">
          系统学习 Python 基础语法、数据结构与 Pandas/NumPy 数据处理，
          结合实际项目巩固技能。每节课配有自动批改作业和 AI 即时答疑，
          学完即练，错误有反馈。
        </p>
        <p className="mx-auto mb-6 max-w-2xl text-gray-600">
          知识图谱实时追踪你的掌握度——哪个概念薄弱、下一步练什么，一目了然。
          间隔重复算法根据遗忘曲线自动安排复习，而不是让你漫无目的地刷题。
        </p>
        <p className="mx-auto mb-8 max-w-2xl text-gray-600">
          学生可上传笔记和参考资料，经教师审核后对全班开放。
          社区贡献越多，平台的知识库越丰富，所有人受益。
        </p>
        <div className="flex justify-center gap-4">
          <Link
            href="/courses"
            className="rounded-md border border-orange-600 px-6 py-2.5 text-sm font-medium text-orange-600 hover:bg-orange-50 transition-colors"
          >
            浏览课程
          </Link>
          <Link
            href="/auth/register"
            className="rounded-md bg-orange-600 px-6 py-2.5 text-sm font-medium text-white hover:bg-orange-700 transition-colors"
          >
            注册学习
          </Link>
        </div>
      </section>

      {/* Latest courses */}
      {courses.length > 0 && (
        <section>
          <h2 className="mb-6 text-xl font-semibold text-gray-900">最新课程</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {courses.map((c) => (
              <CourseCard key={c.id} course={c} />
            ))}
          </div>
          <div className="mt-8 text-center">
            <Link
              href="/courses"
              className="text-sm text-orange-600 hover:underline"
            >
              查看全部课程 →
            </Link>
          </div>
        </section>
      )}

      {/* Footer */}
      <footer className="mt-20 border-t border-gray-200 pt-8 pb-4">
        <div className="flex flex-col items-center gap-2 text-xs text-gray-500">
          <p>© 2026 python-data-nexus 智慧教育平台</p>
          <nav aria-label="法律文件" className="flex gap-4">
            <Link href="/legal/privacy" className="hover:text-orange-600 hover:underline">
              隐私政策
            </Link>
            <Link href="/legal/terms" className="hover:text-orange-600 hover:underline">
              服务条款
            </Link>
            <a
              href="mailto:privacy@python-data-nexus.edu"
              className="hover:text-orange-600 hover:underline"
            >
              联系我们
            </a>
          </nav>
        </div>
      </footer>
    </div>
  )
}

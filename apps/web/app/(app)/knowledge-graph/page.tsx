'use client'

/**
 * /knowledge-graph index page
 *
 * Fetches the student's first enrolled course and redirects to
 * /knowledge-graph/[courseId]. This makes the SideNav entry
 * (/knowledge-graph) land on a real page rather than a 404.
 *
 * Empty state: no enrolled courses → prompt to browse courses.
 */

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { lmsApi } from '@/lib/api/lms'

export default function KnowledgeGraphIndexPage() {
  const router = useRouter()
  const [state, setState] = useState<'loading' | 'no-courses' | 'error'>('loading')

  useEffect(() => {
    let cancelled = false

    lmsApi
      .getCourses()
      .then((courses) => {
        if (cancelled) return
        const first = courses[0]
        if (first) {
          // Replace so the back-button skips this redirect intermediary
          router.replace(`/knowledge-graph/${first.id}`)
        } else {
          setState('no-courses')
        }
      })
      .catch(() => {
        if (!cancelled) setState('error')
      })

    return () => {
      cancelled = true
    }
  }, [router])

  if (state === 'loading') {
    return (
      <section className="flex flex-col items-center justify-center h-full min-h-[320px] gap-3">
        {/* Pulse placeholder — skip skeleton for fast redirects (TTFT < 500ms heuristic) */}
        <div className="h-5 w-32 rounded bg-gray-200 animate-pulse" aria-hidden="true" />
        <p className="sr-only">正在跳转到知识图谱…</p>
      </section>
    )
  }

  if (state === 'error') {
    return (
      <section className="flex flex-col items-center justify-center h-full min-h-[320px] gap-4 px-4">
        <h1 className="text-xl font-semibold text-gray-800">无法加载课程信息</h1>
        <p className="text-sm text-gray-500 text-center max-w-xs">
          获取课程列表时出错，请刷新页面重试。如果问题持续，请联系教师。
        </p>
        <button
          onClick={() => { setState('loading'); window.location.reload() }}
          className="rounded-md bg-orange-600 px-5 py-2 text-sm font-medium text-white hover:bg-orange-700"
        >
          重试
        </button>
      </section>
    )
  }

  // state === 'no-courses'
  return (
    <section className="flex flex-col items-center justify-center h-full min-h-[320px] gap-4 px-4">
      <svg
        className="w-12 h-12 text-gray-300"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={1.5}
        aria-hidden="true"
      >
        <circle cx="9" cy="9" r="3" />
        <circle cx="18" cy="6" r="3" />
        <circle cx="6" cy="18" r="3" />
        <path strokeLinecap="round" d="M12 9l4.5-2M9 12l-1 5" />
      </svg>

      <div className="text-center max-w-xs">
        <h1 className="text-xl font-semibold text-gray-800 mb-1">暂无知识图谱</h1>
        <p className="text-sm text-gray-500 mb-1">你目前没有加入任何课程。</p>
        <p className="text-sm text-gray-500">加入课程后，这里会显示该课程的知识点关系网络与你的掌握进度。</p>
      </div>

      <Link
        href="/courses"
        className="rounded-md bg-orange-600 px-5 py-2 text-sm font-medium text-white hover:bg-orange-700"
      >
        浏览课程
      </Link>
    </section>
  )
}

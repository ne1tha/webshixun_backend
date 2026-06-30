'use client'

/**
 * CourseProgressHydration — Client Component that hydrates kcMastery data
 * on the ISR-cached public course detail page.
 *
 * Design basis: design/platforms/web.md §3
 *   "/courses/[id] ISR 1800s — 动态进度数据用Client Component水合"
 *
 * This component is mounted only when a student is authenticated (access_token
 * cookie is readable on the client). It fetches the learner state from the
 * platform API at runtime so the kcMastery display is never stale despite the
 * ISR cache.
 *
 * API: GET /api/platform/internal/learner-state/{userId}/{courseId}
 *      → LearnerState { kcMastery: Record<kc_name, mastery_prob> }
 */

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { KcMasteryCanvas } from '@/components/courses/KcMasteryCanvas'
import { platformApi } from '@/lib/api/platform'
import { useUserStore } from '@/lib/store'

const MASTERY_LABEL = (p: number): string => {
  if (p >= 0.8) return '已掌握'
  if (p >= 0.5) return '熟练'
  if (p > 0)   return '练习中'
  return '未评估'
}

interface CourseProgressHydrationProps {
  courseId: string
}

export default function CourseProgressHydration({ courseId }: CourseProgressHydrationProps) {
  const user = useUserStore((s) => s.user)
  const [kcMap, setKcMap] = useState<Record<string, number> | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!user) return
    let cancelled = false
    setLoading(true)
    platformApi
      .getLearnerState(user.id, courseId)
      .then((state) => {
        if (!cancelled) setKcMap(state.kcMastery)
      })
      .catch(() => {
        if (!cancelled) setKcMap({})
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => { cancelled = true }
  }, [user, courseId])

  // Not authenticated — render nothing (ISR page already shows public content)
  if (!user) return null

  // Loading skeleton (pulse — system-initiated, tween)
  // Also covers the initial render before useEffect fires (kcMap is null and loading
  // hasn't been set yet — avoid a brief null flash).
  if (loading || !kcMap) {
    return (
      <div
        className="mt-6 rounded-lg border border-gray-100 bg-gray-50 p-3 h-14 animate-pulse"
        aria-busy="true"
        aria-label="加载掌握度…"
      />
    )
  }

  const entries = Object.entries(kcMap)

  if (entries.length === 0) {
    return (
      <div className="mt-6 rounded-lg border border-gray-100 bg-orange-50/50 px-4 py-3 flex items-center justify-between gap-3">
        <p className="text-xs text-gray-500">完成课程任务后将显示知识点掌握度。</p>
        <Link
          href={`/courses/${courseId}/progress`}
          className="shrink-0 text-xs text-orange-600 hover:underline font-medium"
        >
          查看进度 →
        </Link>
      </div>
    )
  }

  const mastered   = entries.filter(([, p]) => p >= 0.8).length
  const proficient = entries.filter(([, p]) => p >= 0.5 && p < 0.8).length
  const practicing = entries.filter(([, p]) => p > 0 && p < 0.5).length
  const unassessed = entries.filter(([, p]) => p === 0).length

  const kcItems = entries.map(([name, mastery_prob]) => ({ name, mastery_prob }))

  return (
    <div className="mt-6 rounded-lg border border-orange-100 bg-orange-50/50 px-4 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-2">
          <p className="text-xs font-medium text-gray-700">
            知识点掌握度
            <span className="ml-1.5 text-gray-400 font-normal">({entries.length} 个知识点)</span>
          </p>
          {/* Khan Academy-style canvas grid */}
          <KcMasteryCanvas items={kcItems} columns={20} />
          {/* Aggregate legend */}
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-gray-500">
            {mastered > 0 && (
              <span className="flex items-center gap-1">
                <span className="inline-block h-2.5 w-2.5 rounded-sm bg-green-600" aria-hidden="true" />
                已掌握 {mastered}
              </span>
            )}
            {proficient > 0 && (
              <span className="flex items-center gap-1">
                <span className="inline-block h-2.5 w-2.5 rounded-sm bg-blue-300" aria-hidden="true" />
                熟练 {proficient}
              </span>
            )}
            {practicing > 0 && (
              <span className="flex items-center gap-1">
                <span className="inline-block h-2.5 w-2.5 rounded-sm bg-yellow-200" aria-hidden="true" />
                练习中 {practicing}
              </span>
            )}
            {unassessed > 0 && (
              <span className="flex items-center gap-1">
                <span className="inline-block h-2.5 w-2.5 rounded-sm bg-gray-200" aria-hidden="true" />
                未评估 {unassessed}
              </span>
            )}
          </div>
        </div>
        <Link
          href={`/courses/${courseId}/progress`}
          className="shrink-0 self-start rounded-md border border-orange-300 px-3 py-1.5 text-xs font-medium text-orange-700 hover:bg-orange-100 transition-colors"
          aria-label="查看完整知识点掌握度进度"
        >
          查看详情
        </Link>
      </div>
    </div>
  )
}

export { MASTERY_LABEL }

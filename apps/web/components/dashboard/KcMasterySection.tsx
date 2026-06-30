'use client'

import Link from 'next/link'
import { MasteryGrid } from '@/components/ui/MasteryGrid'
import type { KcMastery } from '@/lib/types/platform'

// masteryLevel maps mastery_prob to a 4-color tier per educational-ux spec.
// prob === null / undefined → 'unassessed' (gray tile) — not omitted.
// Thresholds: <0.4 = needs work, <0.6 = novice, <0.8 = developing, ≥0.8 = mastered.
// 'unattempted' is reserved for KCs that exist in the graph but have
// mastery_prob === 0 exactly (student encountered but hasn't demonstrated it yet).

function masteryLevel(prob: number | null | undefined): 'unassessed' | 'unattempted' | 'practicing' | 'proficient' | 'mastered' {
  if (prob === null || prob === undefined) return 'unassessed'
  if (prob >= 0.8) return 'mastered'
  if (prob >= 0.6) return 'proficient'
  if (prob > 0) return 'practicing'
  return 'unattempted'
}

interface Props {
  kcMastery: KcMastery
  /** All KC names in the course — used to include unassessed KCs as gray tiles.
   *  When omitted or empty, only assessed KCs from kcMastery are shown. */
  allKcNames?: string[]
  courseId: string
}

export function KcMasterySection({ kcMastery, allKcNames, courseId }: Props) {
  // Build the union of: assessed KCs (from kcMastery) + unassessed KCs (in allKcNames but not in kcMastery).
  // Per educational-ux: unassessed state must be displayed as gray, never silently omitted.
  const assessedNames = new Set(Object.keys(kcMastery))
  const unassessedNames = (allKcNames ?? []).filter((n) => !assessedNames.has(n))

  const kcItems = [
    ...Object.entries(kcMastery).map(([name, prob]) => ({
      name,
      mastery: masteryLevel(prob) as 'unassessed' | 'unattempted' | 'practicing' | 'proficient' | 'mastered',
      masteryProb: prob,
    })),
    ...unassessedNames.map((name) => ({
      name,
      mastery: 'unassessed' as const,
      masteryProb: null as unknown as number,
    })),
  ]

  const unassessedCount = kcItems.filter((k) => k.mastery === 'unassessed').length

  return (
    <div className="rounded-lg border bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-base font-semibold text-gray-800">知识点掌握度</h2>
        <Link
          href={`/knowledge-graph/${courseId}`}
          className="text-sm text-orange-600 hover:underline"
        >
          查看知识图谱
        </Link>
      </div>
      {kcItems.length === 0 ? (
        /* 3-part empty state: why empty + action + example */
        <div className="text-sm text-gray-500">
          <p className="mb-1">尚未有知识点掌握度数据。</p>
          <p className="mb-2">
            完成课程中的任务和测验后，系统会自动计算每个知识点的掌握度并在此显示。
          </p>
          <Link
            href={`/courses/${courseId}`}
            className="text-orange-600 hover:underline text-sm"
          >
            前往课程，开始第一个任务
          </Link>
        </div>
      ) : (
        <>
          <MasteryGrid kcItems={kcItems} courseId={courseId} />
          {unassessedCount > 0 && (
            <p className="mt-2 text-xs text-gray-400">
              灰色方块：{unassessedCount} 个知识点尚未评估
            </p>
          )}
        </>
      )}
    </div>
  )
}

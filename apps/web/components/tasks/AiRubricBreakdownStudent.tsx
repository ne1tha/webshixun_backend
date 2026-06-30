'use client'

import { useState } from 'react'
import type { AiRubricScores, RubricDimension } from '@/lib/types/lms'

interface AiRubricBreakdownStudentProps {
  rubricScores: AiRubricScores
  aiConfidence: number
}

/**
 * Student-facing AI rubric breakdown component.
 * Shows dimension scores (correctness/logic/completeness/innovation),
 * AI confidence badge, and per-dimension feedback.
 * No teacher override controls — student view is read-only.
 */
export function AiRubricBreakdownStudent({
  rubricScores,
  aiConfidence,
}: AiRubricBreakdownStudentProps) {
  const [expanded, setExpanded] = useState(false)

  const dimensions: Array<{ key: RubricDimension; label: string }> = [
    { key: 'correctness', label: '正确性' },
    { key: 'logic', label: '逻辑性' },
    { key: 'completeness', label: '完整性' },
    { key: 'innovation', label: '创新性' },
  ]

  const confidenceLevel = aiConfidence >= 0.8 ? 'high' : aiConfidence >= 0.5 ? 'medium' : 'low'
  const confidenceColor =
    confidenceLevel === 'high'
      ? 'text-green-700 bg-green-50 border-green-200'
      : confidenceLevel === 'medium'
      ? 'text-yellow-700 bg-yellow-50 border-yellow-200'
      : 'text-red-700 bg-red-50 border-red-200'
  const confidenceLabel = confidenceLevel === 'high' ? '高' : confidenceLevel === 'medium' ? '中' : '低'

  return (
    <div className="rounded border border-blue-200 bg-blue-50 overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="w-full flex items-center justify-between px-3 py-2 text-left hover:bg-blue-100 transition-colors"
      >
        <div className="flex items-center gap-2">
          <svg
            className="h-4 w-4 text-blue-600"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
            aria-hidden="true"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
            />
          </svg>
          <span className="text-xs font-medium text-blue-900">AI 批改说明</span>
          <span
            className={`ml-2 inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-medium ${confidenceColor}`}
          >
            置信度：{confidenceLabel}
          </span>
        </div>
        <svg
          className={`h-4 w-4 text-blue-600 transition-transform ${expanded ? 'rotate-180' : ''}`}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
          aria-hidden="true"
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {expanded && (
        <div className="border-t border-blue-200 bg-white px-3 py-3 space-y-3">
          {dimensions.map(({ key, label }) => {
            const dimScore = rubricScores[key]
            if (!dimScore) return null
            const percentage = (dimScore.score / dimScore.max_score) * 100

            return (
              <div key={key} className="rounded border border-gray-200 bg-gray-50 p-2.5">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-medium text-gray-900">{label}</span>
                  <span className="text-xs text-gray-600 tabular-nums">
                    {dimScore.score} / {dimScore.max_score}
                  </span>
                </div>

                {/* Progress bar */}
                <div className="mb-2 h-1.5 w-full rounded-full bg-gray-200 overflow-hidden">
                  <div
                    className="h-full bg-orange-500 transition-all"
                    style={{ width: `${percentage}%` }}
                    role="progressbar"
                    aria-valuenow={dimScore.score}
                    aria-valuemin={0}
                    aria-valuemax={dimScore.max_score}
                    aria-label={`${label}得分`}
                  />
                </div>

                {/* AI feedback */}
                <p className="text-xs text-gray-600 leading-relaxed">{dimScore.feedback_zh}</p>
              </div>
            )
          })}

          <p className="text-[10px] text-gray-500 pt-2 border-t border-gray-100">
            AI 批改仅供参考，最终成绩以教师评分为准。
          </p>
        </div>
      )}
    </div>
  )
}

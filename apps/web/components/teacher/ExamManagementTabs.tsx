'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { BarChart3, CheckSquare } from 'lucide-react'
import { motion } from 'framer-motion'

interface ExamManagementTabsProps {
  examId: string
  /**
   * Grading progress: { total, graded }
   * Used to show completion status and control analytics access
   */
  gradingProgress?: { total: number; graded: number }
}

/**
 * Tab navigation for exam management workflow: Grade → Analytics
 *
 * Design constraints (educational-ux):
 * - Analytics accessible during grading (partial data for objective questions)
 * - Tooltip explains partial data state when grading incomplete
 * - Tab state persisted in URL (shareable links)
 * - Spring animation for tab indicator (user-initiated interaction)
 */
export function ExamManagementTabs({ examId, gradingProgress }: ExamManagementTabsProps) {
  const pathname = usePathname()
  const isGrading = pathname.includes('/grade')
  const isAnalytics = pathname.includes('/analytics')

  const allGraded = gradingProgress
    ? gradingProgress.graded === gradingProgress.total && gradingProgress.total > 0
    : false

  const tabs = [
    {
      key: 'grade',
      label: '批改',
      href: `/teacher/exams/${examId}/grade`,
      icon: CheckSquare,
      active: isGrading,
    },
    {
      key: 'analytics',
      label: '数据分析',
      href: `/teacher/exams/${examId}/analytics`,
      icon: BarChart3,
      active: isAnalytics,
      tooltip: allGraded
        ? undefined
        : gradingProgress
        ? `当前可查看 ${gradingProgress.graded}/${gradingProgress.total} 题的统计数据，批改完成后可看完整分析`
        : '批改完成后可查看完整分析',
    },
  ]

  return (
    <nav
      role="tablist"
      aria-label="考试管理"
      className="mb-6 flex items-center gap-1 rounded-lg border border-gray-200 bg-white p-1 shadow-sm"
    >
      {tabs.map((tab) => {
        const Icon = tab.icon
        const TabElement = (
          <Link
            key={tab.key}
            href={tab.href}
            role="tab"
            aria-selected={tab.active}
            aria-label={tab.label}
            className={`relative flex items-center gap-2 rounded-md px-4 py-2.5 text-sm font-medium transition-colors ${
              tab.active
                ? 'text-orange-700'
                : 'text-gray-600 hover:text-gray-900 hover:bg-gray-50'
            }`}
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
            <span>{tab.label}</span>
            {tab.active && (
              <motion.div
                layoutId="exam-tab-indicator"
                className="absolute inset-0 -z-10 rounded-md bg-orange-50 border border-orange-200"
                transition={{ type: 'spring', stiffness: 380, damping: 30 }}
              />
            )}
          </Link>
        )

        // Wrap with tooltip if provided
        if (tab.tooltip) {
          return (
            <div key={tab.key} className="relative group">
              {TabElement}
              <div
                role="tooltip"
                className="absolute top-full left-1/2 -translate-x-1/2 mt-2 w-64 rounded-md bg-gray-900 px-3 py-2 text-xs text-white opacity-0 pointer-events-none group-hover:opacity-100 transition-opacity duration-200 z-10"
              >
                {tab.tooltip}
                <div className="absolute -top-1 left-1/2 -translate-x-1/2 w-2 h-2 rotate-45 bg-gray-900" />
              </div>
            </div>
          )
        }

        return TabElement
      })}
    </nav>
  )
}

'use client'

import { use, Suspense, useState, useEffect } from 'react'
import Link from 'next/link'
import { lmsApi } from '@/lib/api/lms'
import type { ExamAnalytics, QuestionType, ExamGradingOverview } from '@/lib/types/lms'
import dynamic from 'next/dynamic'
import { ExamManagementTabs } from '@/components/teacher/ExamManagementTabs'

const ECharts = dynamic(() => import('echarts-for-react'), { ssr: false })

interface PageProps {
  params: Promise<{ id: string }>
}

function getDifficultyLabel(pValue: number): { label: string; color: string } {
  if (pValue < 0.3) return { label: '困难', color: 'text-red-600 bg-red-50' }
  if (pValue > 0.7) return { label: '简单', color: 'text-yellow-600 bg-yellow-50' }
  return { label: '适中', color: 'text-green-600 bg-green-50' }
}

function getDiscriminationLabel(pointBiserial: number): { label: string; color: string; flagged: boolean } {
  if (pointBiserial < 0.2) {
    return { label: '差', color: 'text-red-600 bg-red-50', flagged: true }
  }
  if (pointBiserial < 0.3) {
    return { label: '一般', color: 'text-yellow-600 bg-yellow-50', flagged: false }
  }
  return { label: '良好', color: 'text-green-600 bg-green-50', flagged: false }
}

function getTypeLabel(type: QuestionType): string {
  const labels: Record<QuestionType, string> = {
    mcq: '选择题',
    fill: '填空题',
    code: '编程题',
    short_answer: '简答题',
  }
  return labels[type] || type
}

function ExamAnalyticsContent({ examId }: { examId: string }) {
  const analytics = use(lmsApi.getExamAnalytics(examId))
  const [gradingOverview, setGradingOverview] = useState<ExamGradingOverview | null>(null)

  // Fetch grading progress for tab state
  useEffect(() => {
    lmsApi.getExamGradingOverview(examId)
      .then(setGradingOverview)
      .catch(() => {}) // Ignore errors, tabs work without progress
  }, [examId])

  const totalGraded = gradingOverview?.questions.reduce((sum, q) => sum + q.graded_count, 0) ?? 0
  const totalToGrade = gradingOverview?.questions.reduce((sum, q) => sum + q.total_count, 0) ?? 0
  const allGraded = totalGraded === totalToGrade && totalToGrade > 0

  const chartOption = {
    title: {
      text: '班级成绩分布',
      left: 'center',
    },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
    },
    xAxis: {
      type: 'category',
      data: analytics.class_distribution.map((d) => d.bucket),
      name: '分数段',
    },
    yAxis: {
      type: 'value',
      name: '人数',
    },
    series: [
      {
        name: '学生人数',
        type: 'bar',
        data: analytics.class_distribution.map((d) => d.count),
        itemStyle: {
          color: '#fb923c',
        },
      },
    ],
  }

  return (
    <div className="min-h-screen bg-gray-50 p-6">
      <div className="mx-auto max-w-7xl">
        {/* Tab Navigation */}
        {gradingOverview ? (
          <ExamManagementTabs
            examId={examId}
            gradingProgress={{ total: totalToGrade, graded: totalGraded }}
          />
        ) : (
          <ExamManagementTabs examId={examId} />
        )}

        {/* Header */}
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-gray-900">{analytics.exam_title} - 试题分析</h1>
          <p className="mt-1 text-sm text-gray-600">
            参考学生: {analytics.total_students} 人
            {!allGraded && totalToGrade > 0 && (
              <span className="ml-2 text-orange-600">
                （批改中 {totalGraded}/{totalToGrade}，当前为部分数据）
              </span>
            )}
          </p>
        </div>

        {/* Score distribution histogram */}
        <div className="mb-6 rounded-lg bg-white p-6 shadow">
          <ECharts option={chartOption} style={{ height: '320px' }} />
        </div>

        {/* Item analysis table */}
        <div className="rounded-lg bg-white shadow">
          <div className="border-b border-gray-200 p-6">
            <h2 className="text-lg font-semibold text-gray-900">逐题分析（IRT）</h2>
            <p className="mt-1 text-sm text-gray-600">
              p值表示难度（正确率），点双列相关系数表示区分度（与总分的相关性）
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
                    题目
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
                    类型
                  </th>
                  <th className="px-6 py-3 text-center text-xs font-medium uppercase tracking-wider text-gray-500">
                    难度 (p值)
                  </th>
                  <th className="px-6 py-3 text-center text-xs font-medium uppercase tracking-wider text-gray-500">
                    区分度
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
                    质量评估
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 bg-white">
                {analytics.questions.map((q) => {
                  const difficulty = getDifficultyLabel(q.p_value)
                  const discrimination = getDiscriminationLabel(q.point_biserial)

                  return (
                    <tr key={q.question_id} className={discrimination.flagged ? 'bg-red-50' : ''}>
                      <td className="px-6 py-4">
                        <div className="text-sm font-medium text-gray-900">
                          {q.content.length > 60 ? `${q.content.slice(0, 60)}...` : q.content}
                        </div>
                        {q.bloom_level && (
                          <div className="mt-1 text-xs text-gray-500">
                            认知层次: {q.bloom_level}
                          </div>
                        )}
                      </td>
                      <td className="px-6 py-4 text-sm text-gray-600">{getTypeLabel(q.type)}</td>
                      <td className="px-6 py-4 text-center">
                        <span
                          className={`inline-flex rounded-full px-2 py-1 text-xs font-semibold ${difficulty.color}`}
                        >
                          {difficulty.label} ({(q.p_value * 100).toFixed(0)}%)
                        </span>
                      </td>
                      <td className="px-6 py-4 text-center">
                        <span
                          className={`inline-flex rounded-full px-2 py-1 text-xs font-semibold ${discrimination.color}`}
                        >
                          区分度：{discrimination.label}（r={q.point_biserial.toFixed(2)}）
                        </span>
                      </td>
                      <td className="px-6 py-4 text-sm">
                        {discrimination.flagged ? (
                          <div className="flex items-center text-red-600">
                            <svg
                              className="mr-1 h-4 w-4"
                              fill="currentColor"
                              viewBox="0 0 20 20"
                            >
                              <path
                                fillRule="evenodd"
                                d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z"
                                clipRule="evenodd"
                              />
                            </svg>
                            区分度低，建议修订
                          </div>
                        ) : (
                          <span className="text-gray-500">质量合格</span>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Interpretation guide */}
        <div className="mt-6 rounded-lg border border-gray-200 bg-white p-4 text-sm">
          <h3 className="font-semibold text-gray-900">指标说明</h3>
          <dl className="mt-2 space-y-2 text-gray-600">
            <div>
              <dt className="inline font-medium">p值（难度）：</dt>
              <dd className="inline ml-1">
                0.3-0.7为适中难度，&lt;0.2或&gt;0.8为极端难度，需要调整
              </dd>
            </div>
            <div>
              <dt className="inline font-medium">点双列相关系数（区分度）：</dt>
              <dd className="inline ml-1">
                &gt;0.3为良好，0.2-0.3为一般，&lt;0.2为差（无法有效区分高低分学生，建议修订或删除）
              </dd>
            </div>
          </dl>
        </div>

        {/* Grading incomplete notice */}
        {!allGraded && totalToGrade > 0 && (
          <div className="mt-6 rounded-lg border border-orange-200 bg-orange-50 p-4">
            <div className="flex items-start gap-3">
              <svg className="h-5 w-5 shrink-0 text-orange-600 mt-0.5" fill="currentColor" viewBox="0 0 20 20">
                <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z" clipRule="evenodd" />
              </svg>
              <div className="text-sm text-orange-800">
                <p className="font-medium mb-1">批改进行中</p>
                <p>
                  当前已批改 {totalGraded}/{totalToGrade} 题。客观题（选择/填空）已可统计，主观题（编程/简答）需批改完成后才能计入区分度和难度指标。
                </p>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

export default function ExamAnalyticsPage({ params }: PageProps) {
  const { id } = use(params)

  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center">
          <div className="text-center">
            <div className="mx-auto h-8 w-8 animate-spin rounded-full border-4 border-orange-500 border-t-transparent" />
            <p className="mt-2 text-sm text-gray-600">加载试题分析...</p>
          </div>
        </div>
      }
    >
      <ExamAnalyticsContent examId={id} />
    </Suspense>
  )
}

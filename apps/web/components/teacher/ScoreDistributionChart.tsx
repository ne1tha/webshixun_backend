'use client'

import { useEffect, useRef } from 'react'
import * as echarts from 'echarts/core'
import type { ECElementEvent } from 'echarts/core'
import { BarChart } from 'echarts/charts'
import { GridComponent, TooltipComponent, MarkLineComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'

echarts.use([BarChart, GridComponent, TooltipComponent, MarkLineComponent, CanvasRenderer])

interface Props {
  data: Array<{ bucket: string; count: number }>
  onBarClick?: (bucket: string) => void
  /** Class average score (0-100). When provided, a vertical dashed reference line is shown. */
  averageScore?: number | null
  /** Last week's distribution for overlay comparison (optional). */
  lastWeekData?: Array<{ bucket: string; count: number }> | null
}

export default function ScoreDistributionChart({ data, onBarClick, averageScore, lastWeekData }: Props) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!ref.current || data.length === 0) return
    const container = ref.current
    const chart = echarts.init(container)
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches

    // Build the markLine for the class average reference.
    // ECharts markLine on a bar chart uses xAxis value (category index) for type='category'.
    // We convert the average score to the nearest bucket index by finding the bucket whose
    // range contains the average. Buckets are strings like "60-70", "90-100", etc.
    let markLine: object | undefined
    if (averageScore != null && data.length > 0) {
      // Find bucket index where average falls in range
      const avgBucketIndex = (() => {
        for (let i = 0; i < data.length; i++) {
          const b = data[i]
          if (!b) continue
          // Bucket format: "A-B" (e.g. "60-70") or single value
          const parts = b.bucket.split('-')
          if (parts.length === 2) {
            const lo = parseFloat(parts[0] ?? '0')
            const hi = parseFloat(parts[1] ?? '100')
            if (averageScore >= lo && averageScore < hi) return i
          }
        }
        // Fallback: proportional position along categories
        return (averageScore / 100) * (data.length - 1)
      })()

      markLine = {
        silent: true,
        symbol: 'none',
        lineStyle: { type: 'dashed', color: '#6B7280', width: 1.5 },
        label: {
          show: true,
          position: 'end',
          formatter: `均分 ${averageScore.toFixed(1)}`,
          fontSize: 11,
          color: '#6B7280',
        },
        data: [{ xAxis: avgBucketIndex }],
      }
    }

    // Build a lookup map for last-week counts, aligned to current buckets
    const lastWeekMap = new Map((lastWeekData ?? []).map((d) => [d.bucket, d.count]))
    const hasLastWeek = lastWeekData != null && lastWeekData.length > 0

    const series: object[] = [
      {
        name: '本周',
        type: 'bar',
        data: data.map((d) => d.count),
        itemStyle: { color: '#D97706' },
        cursor: onBarClick ? 'pointer' : 'default',
        ...(markLine ? { markLine } : {}),
      },
    ]

    if (hasLastWeek) {
      series.push({
        name: '上周',
        type: 'bar',
        data: data.map((d) => lastWeekMap.get(d.bucket) ?? 0),
        itemStyle: { color: '#D97706', opacity: 0.35 },
        cursor: 'default',
        barGap: '-100%',
        z: 0,
      })
    }

    chart.setOption({
      animation: !prefersReduced,
      tooltip: { trigger: 'axis' },
      ...(hasLastWeek
        ? {
            legend: {
              data: ['本周', '上周'],
              bottom: 0,
              textStyle: { fontSize: 11, color: '#6B7280' },
            },
          }
        : {}),
      xAxis: { type: 'category', data: data.map((d) => d.bucket) },
      yAxis: { type: 'value', name: '人数' },
      series,
      grid: { bottom: hasLastWeek ? 36 : 16 },
    })
    if (onBarClick) {
      chart.on('click', (params: ECElementEvent) => {
        if (typeof params.name === 'string') {
          onBarClick(params.name)
        }
      })
    }
    const onResize = () => chart.resize()
    window.addEventListener('resize', onResize)
    return () => { window.removeEventListener('resize', onResize); chart.dispose() }
  }, [data, onBarClick, averageScore, lastWeekData])

  return (
    <div
      ref={ref}
      style={{ width: '100%', height: 240 }}
      role="img"
      aria-label="分数分布图"
    />
  )
}

'use client'

import { useEffect, useRef } from 'react'
import * as echarts from 'echarts/core'
import { LineChart } from 'echarts/charts'
import { GridComponent, TooltipComponent, LegendComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'

echarts.use([LineChart, GridComponent, TooltipComponent, LegendComponent, CanvasRenderer])

interface DailyPoint {
  date: string
  mastery: number
}

interface Props {
  /** Average mastery values from kc_heatmap, used to compute today's class average */
  kcMasteryValues: number[]
  /**
   * Optional historical daily snapshots (date ISO string + mastery 0–1).
   * When provided, renders a 30-day line chart. When absent, generates a
   * placeholder trend using today's value with visible "placeholder" label.
   */
  historicalData?: DailyPoint[] | null
}

function formatDateLabel(daysAgo: number): string {
  const d = new Date()
  d.setDate(d.getDate() - daysAgo)
  return `${d.getMonth() + 1}/${d.getDate()}`
}

/**
 * Build 30-day placeholder series from today's known average.
 * Uses a seeded pseudo-random walk anchored to todayAvg so the shape is
 * stable across re-renders. Clearly labelled as placeholder data.
 */
function buildPlaceholderSeries(todayAvg: number): { labels: string[]; values: (number | null)[] } {
  const labels: string[] = []
  const values: (number | null)[] = []
  // Generate 30 days with a simple bounded random walk
  let prev = Math.max(0.2, Math.min(0.95, todayAvg))
  for (let i = 29; i >= 0; i--) {
    labels.push(formatDateLabel(i))
    if (i === 0) {
      // Last point = real today value
      values.push(+todayAvg.toFixed(3))
    } else {
      // Deterministic walk: use day index as seed offset
      const delta = ((((i * 6271 + 1) % 100) / 100) - 0.5) * 0.06
      prev = Math.max(0.15, Math.min(0.98, prev + delta))
      values.push(+prev.toFixed(3))
    }
  }
  return { labels, values }
}

export default function ClassTrendChart({ kcMasteryValues, historicalData }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const hasData = kcMasteryValues.length > 0

  // Compute today's average only when we have data (avoids division by zero)
  const todayAvg = hasData
    ? kcMasteryValues.reduce((sum, v) => sum + v, 0) / kcMasteryValues.length
    : null

  // Determine whether to use real historical data or placeholder
  const hasHistorical = historicalData != null && historicalData.length > 1

  useEffect(() => {
    if (!ref.current || todayAvg == null) return
    const container = ref.current
    const chart = echarts.init(container)
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches

    let labels: string[]
    let values: (number | null)[]
    let isPlaceholder = false

    if (hasHistorical && historicalData) {
      // Real backend data: sort by date ascending
      const sorted = [...historicalData].sort((a, b) => a.date.localeCompare(b.date))
      labels = sorted.map((d) => {
        const dt = new Date(d.date)
        return `${dt.getMonth() + 1}/${dt.getDate()}`
      })
      values = sorted.map((d) => +d.mastery.toFixed(3))
    } else {
      // Placeholder: 30-day simulated walk anchored at today's average
      const placeholder = buildPlaceholderSeries(todayAvg)
      labels = placeholder.labels
      values = placeholder.values
      isPlaceholder = true
    }

    chart.setOption({
      animation: !prefersReduced,
      tooltip: {
        trigger: 'axis',
        formatter: (params: Array<{ value: number | null; axisValueLabel: string }>) => {
          const p = params[0]
          if (!p || p.value == null) return `${p?.axisValueLabel ?? ''}<br/>暂无数据`
          return `${p.axisValueLabel}<br/>平均掌握度：${(p.value * 100).toFixed(1)}%`
        },
      },
      xAxis: {
        type: 'category',
        data: labels,
        boundaryGap: false,
        axisLabel: {
          fontSize: 10,
          interval: Math.floor(labels.length / 6),
          rotate: 30,
        },
      },
      yAxis: {
        type: 'value',
        min: 0,
        max: 1,
        axisLabel: {
          fontSize: 11,
          formatter: (v: number) => `${(v * 100).toFixed(0)}%`,
        },
      },
      series: [
        {
          name: isPlaceholder ? '掌握度（示意）' : '班级平均掌握度',
          type: 'line',
          data: values,
          smooth: true,
          symbol: 'circle',
          symbolSize: isPlaceholder ? 4 : 6,
          lineStyle: {
            color: isPlaceholder ? '#D1D5DB' : '#D97000',
            width: isPlaceholder ? 1.5 : 2,
            type: isPlaceholder ? 'dashed' : 'solid',
          },
          itemStyle: { color: isPlaceholder ? '#D1D5DB' : '#D97000' },
          areaStyle: isPlaceholder
            ? undefined
            : { color: { type: 'linear', x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: 'rgba(217,112,0,0.18)' }, { offset: 1, color: 'rgba(217,112,0,0)' }] } },
          // Mark the real today point with a distinct symbol when placeholder
          markPoint: isPlaceholder
            ? {
                data: [{ name: '今日', coord: [labels[labels.length - 1], values[values.length - 1]], symbol: 'circle', symbolSize: 10, itemStyle: { color: '#D97000' }, label: { show: true, formatter: '今日', fontSize: 10, color: '#D97000', position: 'top' } }],
              }
            : undefined,
        },
      ],
      grid: { top: 24, right: 24, bottom: 48, left: 52 },
    })

    const onResize = () => chart.resize()
    window.addEventListener('resize', onResize)
    return () => { window.removeEventListener('resize', onResize); chart.dispose() }
  }, [kcMasteryValues, todayAvg, hasHistorical, historicalData])

  if (!hasData) {
    return (
      <div className="flex items-center justify-center h-[200px] rounded-lg bg-gray-50 border border-dashed border-gray-200">
        <p className="text-sm text-gray-400">暂无知识点掌握度数据，趋势图将在数据积累后显示</p>
      </div>
    )
  }

  return (
    <div>
      <div
        ref={ref}
        style={{ width: '100%', height: 220 }}
        role="img"
        aria-label="知识点平均掌握度趋势图（近30天）"
      />
      {!hasHistorical && (
        <p className="mt-1 text-xs text-gray-400 text-center">
          灰色虚线为占位示意（基于今日快照推算），实线趋势将在后端提供多日聚合数据后自动显示
        </p>
      )}
    </div>
  )
}

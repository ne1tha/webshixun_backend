'use client'

import { useEffect, useRef } from 'react'
import * as echarts from 'echarts/core'
import type { ECElementEvent } from 'echarts/core'
import { HeatmapChart } from 'echarts/charts'
import { GridComponent, TooltipComponent, VisualMapComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'

echarts.use([HeatmapChart, VisualMapComponent, GridComponent, TooltipComponent, CanvasRenderer])

interface KcRow {
  kc_name: string
  average_mastery: number
  student_count_below_threshold: number
}

interface Props {
  data: KcRow[]
  onCellClick?: (kcName: string) => void
}

export default function KcMasteryHeatmap({ data, onCellClick }: Props) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!ref.current || data.length === 0) return
    const container = ref.current
    const chart = echarts.init(container)
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches

    // For class-level heatmap: y=KC, single column = average mastery
    const kcNames = data.map((d) => d.kc_name)
    const seriesData = data.map((d, i) => [0, i, +(d.average_mastery * 100).toFixed(1)])

    chart.setOption({
      animation: !prefersReduced,
      tooltip: {
        formatter: (params: { data: number[] }) => {
          const idx = params.data[1]
          if (idx == null) return ''
          const row = data[idx]
          if (!row) return ''
          return `${row.kc_name}<br/>平均掌握度：${(row.average_mastery * 100).toFixed(1)}%<br/>未达阈值人数：${row.student_count_below_threshold}`
        },
      },
      xAxis: { type: 'category', data: ['平均掌握度'], splitArea: { show: true } },
      yAxis: { type: 'category', data: kcNames, splitArea: { show: true } },
      visualMap: {
        min: 0,
        max: 100,
        calculable: true,
        orient: 'horizontal',
        left: 'center',
        bottom: 0,
        inRange: { color: ['#D1D5DB', '#FDE68A', '#16A34A'] },
      },
      series: [{
        type: 'heatmap',
        data: seriesData,
        label: { show: true, formatter: (p: { data: number[] }) => `${p.data[2]}%` },
        cursor: onCellClick ? 'pointer' : 'default',
      }],
      grid: { bottom: 60 },
    })

    if (onCellClick) {
      chart.on('click', (params: ECElementEvent) => {
        const raw = params.data
        if (!Array.isArray(raw)) return
        const idx = raw[1] as number | undefined
        if (idx != null) {
          const row = data[idx]
          if (row) onCellClick(row.kc_name)
        }
      })
    }

    const onResize = () => chart.resize()
    window.addEventListener('resize', onResize)
    return () => { window.removeEventListener('resize', onResize); chart.dispose() }
  }, [data, onCellClick])

  if (data.length === 0) return <p className="text-sm text-gray-400">暂无知识点掌握度数据</p>

  return (
    <div
      ref={ref}
      style={{ width: '100%', height: Math.max(200, data.length * 36 + 80) }}
      role="img"
      aria-label="知识点掌握度热力图"
    />
  )
}

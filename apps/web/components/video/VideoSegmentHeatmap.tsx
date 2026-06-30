'use client'

/**
 * VideoSegmentHeatmap — ECharts bar-chart heatmap showing watch frequency per segment.
 *
 * Design: design/goals/E1-student-flow.md §场景4 "视频观看热力图"
 *   "按时间轴分段，显示每段被观看的次数（含重复观看）"
 *
 * Replaces the simple canvas green/gray bar in WatchedHeatmap with a richer ECharts
 * visualization that shows how many times each 5-second segment was watched.
 * This distinguishes "skimmed once" from "rewatched multiple times" — useful for
 * both the student (self-awareness) and the teacher (analytics).
 *
 * Implementation:
 *   1. Divide the video into N bins of ~SEGMENT_SEC seconds each.
 *   2. For each [start, end] watched segment, increment the count for every bin it covers.
 *   3. Render as a bar chart with VisualMap color-coding:
 *      gray   = 0 (unwatched)
 *      green  = 1 (watched once)
 *      blue   = 2+ (rewatched — indicates struggle or high interest)
 *   4. Skipped segments are overlaid as a separate amber series at count=0.
 *
 * Motion policy: ECharts animation disabled when prefers-reduced-motion is set.
 * Bundle: imported via dynamic() in VideoTaskPanel — not in the main bundle.
 */

import { useEffect, useRef } from 'react'
import * as echarts from 'echarts/core'
import { BarChart } from 'echarts/charts'
import { GridComponent, TooltipComponent, VisualMapComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'

echarts.use([BarChart, GridComponent, TooltipComponent, VisualMapComponent, CanvasRenderer])

// Bin width in seconds — trade-off between granularity and chart readability.
// 5s bins for videos ≤10min; auto-scales for longer videos.
const TARGET_BINS = 60

interface VideoSegmentHeatmapProps {
  /** Watched segments as [startSec, endSec] pairs — may overlap for re-watches */
  segments: [number, number][]
  /** Skipped segments as [fromSec, toSec] pairs — forward jumps above threshold */
  skippedSegments?: [number, number][]
  /** Total video duration in seconds */
  duration: number
  /** Chart height in px, defaults to 60 */
  height?: number
}

/**
 * Build per-bin watch counts from a list of [start, end] watched segments.
 * Overlapping segments (re-watches) accumulate — count reflects total watch passes.
 */
function buildBinCounts(
  segments: [number, number][],
  duration: number,
  binCount: number,
): number[] {
  if (duration <= 0 || binCount <= 0) return []
  const binSec = duration / binCount
  const counts = new Array<number>(binCount).fill(0)
  for (const [start, end] of segments) {
    const fromBin = Math.floor(start / binSec)
    const toBin = Math.min(binCount - 1, Math.ceil(end / binSec))
    for (let b = fromBin; b <= toBin; b++) {
      counts[b] = (counts[b] ?? 0) + 1
    }
  }
  return counts
}

/**
 * Return the set of bin indices covered by a list of [from, to] pairs.
 */
function buildSkipBinSet(
  skippedSegments: [number, number][],
  duration: number,
  binCount: number,
): Set<number> {
  const set = new Set<number>()
  if (duration <= 0 || binCount <= 0) return set
  const binSec = duration / binCount
  for (const [from, to] of skippedSegments) {
    const fromBin = Math.floor(from / binSec)
    const toBin = Math.min(binCount - 1, Math.ceil(to / binSec))
    for (let b = fromBin; b <= toBin; b++) set.add(b)
  }
  return set
}

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

export default function VideoSegmentHeatmap({
  segments,
  skippedSegments = [],
  duration,
  height = 60,
}: VideoSegmentHeatmapProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const chartRef = useRef<ReturnType<typeof echarts.init> | null>(null)

  useEffect(() => {
    const container = containerRef.current
    if (!container || duration <= 0) return

    const binCount = Math.min(TARGET_BINS, Math.max(10, Math.floor(duration / 5)))
    const binSec = duration / binCount
    const counts = buildBinCounts(segments, duration, binCount)
    const skipBins = buildSkipBinSet(skippedSegments, duration, binCount)

    // Encode color: 0=unwatched, 1=watched once, 2+=rewatched; skip bins → amber
    const barData = counts.map((count, i) => ({
      value: Math.max(count, 0),
      itemStyle: {
        color: skipBins.has(i)
          ? '#F59E0B' // amber — skipped
          : count === 0
          ? '#E5E7EB' // gray — unwatched
          : count === 1
          ? '#22C55E' // green — watched once
          : '#3B82F6', // blue — rewatched
      },
    }))

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches

    if (!chartRef.current) {
      chartRef.current = echarts.init(container)
    }
    const chart = chartRef.current

    chart.setOption({
      animation: !prefersReduced,
      animationDuration: prefersReduced ? 0 : 300,
      grid: { left: 0, right: 0, top: 4, bottom: 20, containLabel: false },
      xAxis: {
        type: 'category',
        data: counts.map((_, i) => formatTime(i * binSec)),
        axisLabel: {
          fontSize: 9,
          color: '#9CA3AF',
          interval: Math.floor(binCount / 6),
          rotate: 0,
        },
        axisTick: { show: false },
        axisLine: { show: false },
        splitLine: { show: false },
      },
      yAxis: {
        type: 'value',
        show: false,
        min: 0,
      },
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'none' },
        formatter: (params: unknown) => {
          const p = params as Array<{ dataIndex: number; value: number }>
          if (!p?.[0]) return ''
          const idx = p[0].dataIndex
          const timeStart = formatTime(idx * binSec)
          const timeEnd = formatTime(Math.min((idx + 1) * binSec, duration))
          const count = p[0].value
          const isSkip = skipBins.has(idx)
          if (isSkip) return `${timeStart}–${timeEnd}：已跳过`
          if (count === 0) return `${timeStart}–${timeEnd}：未观看`
          if (count === 1) return `${timeStart}–${timeEnd}：观看 1 次`
          return `${timeStart}–${timeEnd}：观看 ${count} 次（重复）`
        },
        textStyle: { fontSize: 11 },
        padding: [4, 8],
      },
      series: [
        {
          type: 'bar',
          data: barData,
          barMaxWidth: 12,
          barCategoryGap: '10%',
          itemStyle: { borderRadius: 2 },
          emphasis: { disabled: true },
        },
      ],
    })

    const onResize = () => chart.resize()
    const observer = new ResizeObserver(onResize)
    observer.observe(container)

    return () => {
      observer.disconnect()
    }
  }, [segments, skippedSegments, duration])

  useEffect(() => {
    return () => {
      if (chartRef.current) {
        chartRef.current.dispose()
        chartRef.current = null
      }
    }
  }, [])

  if (duration <= 0) return null

  return (
    <div
      ref={containerRef}
      style={{ width: '100%', height }}
      role="img"
      aria-label="视频观看热力图：绿色为观看一次，蓝色为重复观看，橙黄色为跳过的片段，灰色为未观看"
    />
  )
}

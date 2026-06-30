'use client'

import { useEffect, useRef } from 'react'

interface WatchedHeatmapProps {
  /** Watched segments as [startSec, endSec] pairs */
  segments: [number, number][]
  /** Total video duration in seconds */
  duration: number
  /**
   * Skipped segments as [fromSec, toSec] pairs — only forward skips above
   * the threshold are included (tracked by VideoTaskPanel's seeked handler).
   * Rendered in amber (#F59E0B) on top of the watched (green) segments.
   */
  skippedSegments?: [number, number][]
  /** Canvas height in px, defaults to 8 */
  height?: number
}

/**
 * Canvas-based video progress heatmap.
 *
 * Color legend:
 *   gray  (#E5E7EB) — unwatched
 *   green (#22C55E) — watched
 *   amber (#F59E0B) — skipped (forward jump above threshold)
 *
 * Renders skipped segments on top of watched, so a skip that lands inside a
 * previously-watched region still shows amber at the skipped portion.
 *
 * Design: design/goals/E1-student-flow.md §场景4 (video tracking heatmap)
 */
export default function WatchedHeatmap({
  segments,
  duration,
  skippedSegments = [],
  height = 8,
}: WatchedHeatmapProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || duration <= 0) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const w = canvas.offsetWidth || canvas.width
    canvas.width = w
    canvas.height = height

    // 1. Background — unwatched
    ctx.fillStyle = '#E5E7EB'
    ctx.fillRect(0, 0, w, height)

    // 2. Watched segments — green
    ctx.fillStyle = '#22C55E'
    for (const [from, to] of segments) {
      const x1 = Math.floor((from / duration) * w)
      const x2 = Math.ceil((to / duration) * w)
      ctx.fillRect(x1, 0, Math.max(x2 - x1, 1), height)
    }

    // 3. Skipped segments — amber overlay (drawn on top)
    if (skippedSegments.length > 0) {
      ctx.fillStyle = '#F59E0B'
      for (const [from, to] of skippedSegments) {
        const x1 = Math.floor((from / duration) * w)
        const x2 = Math.ceil((to / duration) * w)
        ctx.fillRect(x1, 0, Math.max(x2 - x1, 2), height)
      }
    }
  }, [segments, skippedSegments, duration, height])

  return (
    <canvas
      ref={canvasRef}
      aria-label="视频观看进度热力图：绿色为已观看，橙黄色为跳过的片段"
      role="img"
      style={{ width: '100%', height, display: 'block', borderRadius: 4 }}
    />
  )
}

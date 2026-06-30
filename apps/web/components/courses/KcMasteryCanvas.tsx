'use client'

/**
 * KcMasteryCanvas — Khan Academy-style 4-color knowledge-concept mastery grid.
 *
 * Renders each KC as a 14×14px square on an HTML Canvas element.
 * Canvas avoids injecting hundreds of DOM nodes for large KC lists (100+).
 *
 * 4-color scale (matches design/platforms/web.md §12 and globals.css tokens):
 *   grey   (#e5e7eb) — unattempted  / mastery_prob = 0
 *   yellow (#fde68a) — practicing   / 0 < prob < 0.5
 *   blue   (#93c5fd) — proficient   / 0.5 ≤ prob < 0.8
 *   green  (#16a34a) — mastered     / prob ≥ 0.8
 *
 * Accessibility: canvas is supplemented by a visually-hidden list so screen
 * readers get per-KC labels. The canvas itself gets role="img" + aria-label
 * with aggregate counts.
 */

import { useEffect, useRef } from 'react'

// ── Colors mirror globals.css mastery tokens ──────────────────────────────────
const MASTERY_HEX = (p: number): string => {
  if (p >= 0.8) return '#16a34a'   // mastered  — green-600
  if (p >= 0.5) return '#93c5fd'   // proficient — blue-300
  if (p > 0)   return '#fde68a'   // practicing — yellow-200
  return '#e5e7eb'                  // unattempted — gray-200
}

const MASTERY_LABEL = (p: number): string => {
  if (p >= 0.8) return '已掌握'
  if (p >= 0.5) return '熟练'
  if (p > 0)   return '练习中'
  return '未评估'
}

// Layout constants
const CELL = 14   // px per square
const GAP  = 2    // px gap between squares
const RADIUS = 2  // corner radius

export interface KcEntry {
  name: string
  mastery_prob: number
}

interface KcMasteryCanvasProps {
  /** Ordered list of KCs to render. */
  items: KcEntry[]
  /**
   * Maximum number of columns before wrapping.
   * Defaults to 20 — creates a compact grid for up to 200 KCs.
   */
  columns?: number
  /** Optional className for the wrapper div */
  className?: string
}

export function KcMasteryCanvas({ items, columns = 20, className }: KcMasteryCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  const cols = Math.min(items.length, columns)
  const rows = items.length > 0 ? Math.ceil(items.length / cols) : 0
  const canvasWidth  = cols  * (CELL + GAP) - GAP
  const canvasHeight = rows * (CELL + GAP) - GAP

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || items.length === 0) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    ctx.clearRect(0, 0, canvas.width, canvas.height)

    items.forEach((kc, i) => {
      const col = i % cols
      const row = Math.floor(i / cols)
      const x = col * (CELL + GAP)
      const y = row * (CELL + GAP)

      ctx.fillStyle = MASTERY_HEX(kc.mastery_prob)
      ctx.beginPath()
      // Rounded rectangle (all modern browsers + Safari 15.4+)
      ctx.roundRect(x, y, CELL, CELL, RADIUS)
      ctx.fill()
    })
  }, [items, cols])

  if (items.length === 0) {
    return (
      <div
        className={`flex items-center gap-2 rounded border border-dashed border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-400 ${className ?? ''}`}
        role="status"
        aria-label="暂无知识点数据"
      >
        <svg className="h-4 w-4 shrink-0 text-gray-300" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <rect x="2" y="2" width="5" height="5" rx="1" stroke="currentColor" strokeWidth="1.5" />
          <rect x="9" y="2" width="5" height="5" rx="1" stroke="currentColor" strokeWidth="1.5" strokeDasharray="2 1.5" opacity="0.5" />
          <rect x="2" y="9" width="5" height="5" rx="1" stroke="currentColor" strokeWidth="1.5" strokeDasharray="2 1.5" opacity="0.5" />
          <rect x="9" y="9" width="5" height="5" rx="1" stroke="currentColor" strokeWidth="1.5" strokeDasharray="2 1.5" opacity="0.3" />
        </svg>
        <span>知识点数据尚未评估，开始完成任务后这里会显示掌握度。</span>
      </div>
    )
  }

  // Aggregate counts for aria-label
  const mastered   = items.filter((k) => k.mastery_prob >= 0.8).length
  const proficient = items.filter((k) => k.mastery_prob >= 0.5 && k.mastery_prob < 0.8).length
  const practicing = items.filter((k) => k.mastery_prob > 0   && k.mastery_prob < 0.5).length
  const unassessed = items.filter((k) => k.mastery_prob === 0).length

  const ariaLabel = [
    `知识点掌握度方格图，共 ${items.length} 个知识点`,
    mastered   > 0 ? `已掌握 ${mastered}` : '',
    proficient > 0 ? `熟练 ${proficient}` : '',
    practicing > 0 ? `练习中 ${practicing}` : '',
    unassessed > 0 ? `未评估 ${unassessed}` : '',
  ].filter(Boolean).join('，')

  return (
    <div className={className}>
      <canvas
        ref={canvasRef}
        width={canvasWidth}
        height={canvasHeight}
        role="img"
        aria-label={ariaLabel}
        style={{ display: 'block' }}
      />
      {/* Visually-hidden list for screen readers */}
      <ul className="sr-only" aria-hidden="false">
        {items.map((kc) => (
          <li key={kc.name}>
            {kc.name}：{MASTERY_LABEL(kc.mastery_prob)}（{Math.round(kc.mastery_prob * 100)}%）
          </li>
        ))}
      </ul>
    </div>
  )
}

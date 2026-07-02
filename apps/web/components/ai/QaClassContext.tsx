'use client'

/**
 * §4.6 AI 问答页班级上下文指示
 *
 * 1. QaClassContextBadge — 问答页顶栏标题右侧的班级指示器
 *    圆点颜色：已连接=绿色 #D1FAE5，离线/无班级资源=黄色 #FDE68A
 *    tooltip（hover）：「暂时使用通用资料库」（仅离线/无资源时显示）
 *
 * 2. QaHistoryClassTag — 历史对话条目末尾班级标签（仅学生有 ≥2 班级时显示）
 *    不同班级颜色：A班=blue-200，B班=purple-200，其余=gray-200
 * 严禁 emoji，图标全用 lucide-react。
 */

import { useState } from 'react'

// ── 1. QaClassContextBadge ──────────────────────────────────────────────────────

interface QaClassContextBadgeProps {
  /** e.g. "Python数据分析 A班" */
  label: string
  /** true = connected to class resource library */
  connected: boolean
}

export function QaClassContextBadge({ label, connected }: QaClassContextBadgeProps) {
  const [showTooltip, setShowTooltip] = useState(false)

  const dotColor = connected ? '#D1FAE5' : '#FDE68A'
  const dotBorder = connected ? '#34D399' : '#FBBF24'
  const tooltipText = '暂时使用通用资料库'

  return (
    <div
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 4,
        marginLeft: 12,
        position: 'relative',
      }}
    >
      {/* Status dot */}
      <span
        aria-hidden
        onMouseEnter={() => !connected && setShowTooltip(true)}
        onMouseLeave={() => setShowTooltip(false)}
        style={{
          width: 6,
          height: 6,
          borderRadius: '50%',
          background: dotColor,
          border: `1.5px solid ${dotBorder}`,
          display: 'inline-block',
          flexShrink: 0,
          cursor: !connected ? 'help' : 'default',
        }}
      />

      {/* Label */}
      <span style={{ fontSize: 12, color: '#9CA3AF', lineHeight: 1 }}>
        {label}
      </span>

      {/* Tooltip — only for offline/disconnected state */}
      {showTooltip && !connected && (
        <div
          role="tooltip"
          style={{
            position: 'absolute',
            top: '100%',
            left: 0,
            marginTop: 6,
            background: '#111827',
            color: 'white',
            fontSize: 11,
            borderRadius: 4,
            padding: '3px 8px',
            whiteSpace: 'nowrap',
            zIndex: 50,
            pointerEvents: 'none',
          }}
        >
          {tooltipText}
        </div>
      )}
    </div>
  )
}

// ── 2. QaHistoryClassTag ────────────────────────────────────────────────────────

/** Max number of distinct color schemes we support before defaulting to gray */
const CLASS_BORDER_COLORS: Record<number, string> = {
  0: '#BFDBFE', // blue-200 (A班 = first enrolled)
  1: '#DDD6FE', // purple-200 (B班 = second enrolled)
  2: '#D1FAE5', // green-200 (third)
  3: '#FDE68A', // amber-200 (fourth)
}

interface QaHistoryClassTagProps {
  /** Section code e.g. "A班" */
  sectionCode: string
  /**
   * Index of this class among the student's enrolled classes (0-based).
   * Used to pick the border color.
   */
  classIndex: number
}

/**
 * Tiny class tag for QA history conversation items.
 * Only rendered when the student has ≥ 2 enrolled sections.
 */
export function QaHistoryClassTag({ sectionCode, classIndex }: QaHistoryClassTagProps) {
  const borderColor = CLASS_BORDER_COLORS[classIndex] ?? '#E5E7EB'

  return (
    <span
      style={{
        fontSize: 10,
        borderRadius: 6,
        border: `1px solid ${borderColor}`,
        padding: '1px 5px',
        background: 'white',
        color: '#9CA3AF',
        marginLeft: 6,
        flexShrink: 0,
        verticalAlign: 'middle',
        display: 'inline-block',
      }}
      aria-label={`来自 ${sectionCode}`}
    >
      {sectionCode}
    </span>
  )
}

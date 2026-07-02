'use client'

/**
 * §4.5 个性化练习推荐区（任务列表底部）
 *
 * - 位于教师任务列表末尾 margin-top:24px
 * - 虚线分隔线 + 左侧「智能推荐」标签覆盖虚线
 * - 最多 3 张横排卡片（桌面）/ 纵列（手机）
 * - 「不感兴趣」× 按钮：hover 显示，点击 → 卡片宽度折叠 + 后备卡淡入
 * - 教师任务全部完成前 opacity:0.65；完成后标签变「任务已全部完成，继续练习？」amber
 * - 无推荐数据（新用户）→ 整区域不渲染
 *
 * Motion 约定（framer-motion skill）：
 *   layout = Framer Motion 自动处理兄弟平移
 *   卡片消失 = tween opacity 0→0 + width 200ms
 * 严禁 emoji，图标全用 lucide-react。
 */

import { useState } from 'react'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import { X } from 'lucide-react'
import Link from 'next/link'

// ── Types ──────────────────────────────────────────────────────────────────────

export interface PracticeRecommendation {
  id: string
  kcName: string
  kcId: string
  difficulty: 'basic' | 'advanced'
  questionCount: number
}

interface PersonalizedPracticeRowProps {
  recommendations: PracticeRecommendation[]
  /** Whether ALL teacher-assigned tasks in the course are completed */
  allTasksDone: boolean
}

// ── Component ──────────────────────────────────────────────────────────────────

export function PersonalizedPracticeRow({
  recommendations,
  allTasksDone,
}: PersonalizedPracticeRowProps) {
  const reduced = useReducedMotion()
  const [dismissed, setDismissed] = useState<Set<string>>(new Set())

  // Visible cards — up to 3 from undismissed
  const visible = recommendations
    .filter((r) => !dismissed.has(r.id))
    .slice(0, 3)

  // Don't render if nothing to show
  if (recommendations.length === 0 || visible.length === 0) return null

  const tweenCollapse = (reduced ? { duration: 0 } : { duration: 0.2, ease: [0, 0, 0.2, 1] as [number,number,number,number] }) as import('framer-motion').Transition

  const labelText = allTasksDone
    ? '任务已全部完成，继续练习？'
    : '智能推荐'
  const labelColor = allTasksDone ? '#D97706' : '#9CA3AF'

  return (
    <div
      style={{
        marginTop: 24,
        opacity: allTasksDone ? 1 : 0.65,
        transition: 'opacity 300ms ease',
      }}
    >
      {/* Dashed divider with floating label */}
      <div style={{ position: 'relative', height: 0, borderTop: '1px dashed #E5E7EB', marginBottom: 12 }}>
        <span
          style={{
            position: 'absolute',
            top: '50%',
            left: 0,
            transform: 'translateY(-50%)',
            background: 'white',
            padding: '0 8px',
            fontSize: 12,
            color: labelColor,
            lineHeight: 1,
          }}
        >
          {labelText}
        </span>
      </div>

      {/* Cards grid */}
      <div
        style={{
          display: 'flex',
          gap: 12,
          flexWrap: 'wrap',
        }}
      >
        <AnimatePresence>
          {visible.map((rec) => (
            <PracticeCard
              key={rec.id}
              rec={rec}
              onDismiss={() => setDismissed((prev) => new Set([...prev, rec.id]))}
              tweenCollapse={tweenCollapse}
            />
          ))}
        </AnimatePresence>
      </div>
    </div>
  )
}

// ── Individual card ─────────────────────────────────────────────────────────────

interface PracticeCardProps {
  rec: PracticeRecommendation
  onDismiss: () => void
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  tweenCollapse: Record<string, any>
}

function PracticeCard({ rec, onDismiss, tweenCollapse }: PracticeCardProps) {
  const [hovered, setHovered] = useState(false)

  const difficultyStyle =
    rec.difficulty === 'basic'
      ? { background: '#F3F4F6', color: '#4B5563' }
      : { background: '#FFFBEB', color: '#B45309', border: '1px solid #FDE68A' }

  return (
    <motion.div
      layout
      exit={{ opacity: 0, width: 0, marginRight: 0 }}
      transition={tweenCollapse}
      style={{ position: 'relative', minWidth: 0 }}
      className="flex-1"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <div
        style={{
          background: '#FFFFFF',
          boxShadow: '0 1px 4px rgba(0,0,0,0.07)',
          border: '1px solid #F3F4F6',
          borderRadius: 8,
          padding: 14,
          minHeight: 88,
          position: 'relative',
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
        }}
      >
        {/* Dismiss button — only on hover */}
        <AnimatePresence>
          {hovered && (
            <motion.button
              key="dismiss"
              type="button"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.1 }}
              onClick={(e) => { e.preventDefault(); onDismiss() }}
              aria-label={`不感兴趣：${rec.kcName}`}
              style={{
                position: 'absolute',
                top: 8,
                right: 8,
                width: 24,
                height: 24,
                border: 'none',
                background: 'transparent',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#D1D5DB',
                zIndex: 2,
              }}
              className="hover:text-gray-400 transition-colors"
            >
              <X size={14} aria-hidden />
            </motion.button>
          )}
        </AnimatePresence>

        {/* Difficulty tag */}
        <div
          style={{
            display: 'inline-flex',
            alignSelf: 'flex-start',
            fontSize: 11,
            borderRadius: 4,
            padding: '1px 6px',
            ...difficultyStyle,
          }}
        >
          {rec.difficulty === 'basic' ? '基础' : '进阶'}
        </div>

        {/* KC name */}
        <p
          style={{
            fontSize: 14,
            fontWeight: 500,
            color: '#111827',
            lineHeight: 1.4,
            display: '-webkit-box',
            WebkitLineClamp: 2,
            WebkitBoxOrient: 'vertical',
            overflow: 'hidden',
          }}
        >
          {rec.kcName}
        </p>

        {/* Question count */}
        <p style={{ fontSize: 12, color: '#9CA3AF' }}>{rec.questionCount} 题</p>

        {/* Start button */}
        <Link
          href={`/tasks?kc_id=${encodeURIComponent(rec.kcId)}`}
          style={{
            marginTop: 4,
            alignSelf: 'flex-start',
            height: 30,
            padding: '0 12px',
            border: '1px solid #3B82F6',
            borderRadius: 6,
            fontSize: 13,
            color: '#2563EB',
            background: 'white',
            display: 'inline-flex',
            alignItems: 'center',
            textDecoration: 'none',
            transition: 'background 120ms, color 120ms',
          }}
          className="hover:bg-blue-600 hover:text-white"
          aria-label={`开始练习：${rec.kcName}`}
        >
          开始
        </Link>
      </div>
    </motion.div>
  )
}

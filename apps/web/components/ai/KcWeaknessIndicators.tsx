'use client'

/**
 * §4.3 知识点薄弱提醒 — 三个渗透点的共享组件
 *
 * 1. KcWeaknessBadge — 8px 橙色圆点，叠加在图谱节点右上角（父组件负责 position:relative）
 * 2. KcWeaknessGuideRow — 侧边栏底部引导区（低掌握度节点打开后追加在侧边栏内容底部）
 * 3. KcWeaknessFooter — 任务批改结果页底部可折叠区（折叠 ChevronDown + 2-3 条推荐练习）
 * 4. DashboardWeaknessRow — 仪表盘间隔复习卡片底部「本周建议加强」附加区（附在 FsrsReviewCard 下）
 *
 * Motion 约定：展开/折叠 = 系统触发 → tween(ease:[0,0,0.2,1], 0.2s)
 * 严禁 emoji，图标全用 lucide-react。
 */

import { useState } from 'react'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import { ChevronDown } from 'lucide-react'
import Link from 'next/link'

// ── 1. KcWeaknessBadge ──────────────────────────────────────────────────────────

/**
 * 8px 橙色菱形角标，叠加在知识图谱节点右上角。
 * 仅在 mastery_prob < 0.6 时由父组件条件渲染。
 * 父组件需确保最近祖先为 position:relative。
 */
export function KcWeaknessBadge() {
  return (
    <div
      aria-hidden
      style={{
        position: 'absolute',
        top: -3,
        right: -3,
        width: 8,
        height: 8,
        background: '#F97316',
        borderRadius: '50%',
        border: '1.5px solid white',
        zIndex: 5,
        pointerEvents: 'none',
      }}
    />
  )
}

// ── 2. KcWeaknessGuideRow ───────────────────────────────────────────────────────

interface KcWeaknessGuideRowProps {
  /** Knowledge concept name shown in the sidebar */
  kcName: string
  /** kc_id for the /tasks?kc_id= link */
  kcId: string
}

/**
 * Appended at the bottom of student NodeDrawer when mastery_prob < 0.6.
 * Shows an orange left bar, a plain description sentence, and a "开始 5 道专项练习 →" link.
 */
export function KcWeaknessGuideRow({ kcName: _kcName, kcId }: KcWeaknessGuideRowProps) {
  return (
    <div
      style={{
        borderTop: '1px solid #E5E7EB',
        padding: '12px 16px',
        background: '#FFFBEB',
        display: 'flex',
        alignItems: 'flex-start',
        gap: 10,
      }}
    >
      {/* Orange left bar */}
      <div
        aria-hidden
        style={{
          width: 4,
          borderRadius: 2,
          background: '#F97316',
          alignSelf: 'stretch',
          flexShrink: 0,
          minHeight: 32,
        }}
      />
      <div className="flex flex-col gap-1">
        <p style={{ fontSize: 13, color: '#6B7280', lineHeight: 1.5 }}>
          根据你最近的练习，这个知识点还需要加强。
        </p>
        <Link
          href={`/tasks?kc_id=${encodeURIComponent(kcId)}`}
          style={{ fontSize: 13, color: '#2563EB', fontWeight: 500 }}
          className="hover:underline"
        >
          开始 5 道专项练习 →
        </Link>
      </div>
    </div>
  )
}

// ── 3. KcWeaknessFooter ─────────────────────────────────────────────────────────

export interface KcWeaknessRecommendation {
  kcName: string
  kcId: string
  /** e.g. 5 */
  questionCount: number
  /** estimated minutes e.g. 10 */
  estimatedMinutes: number
}

interface KcWeaknessFooterProps {
  recommendations: KcWeaknessRecommendation[]
}

/**
 * Collapsible footer at the bottom of task grading result page.
 * Shows "基于这次作业，为你推荐" trigger row + 2-3 practice links.
 */
export function KcWeaknessFooter({ recommendations }: KcWeaknessFooterProps) {
  const [open, setOpen] = useState(false)
  const reduced = useReducedMotion()
  const tween = reduced ? { duration: 0 } : { type: 'tween' as const, ease: [0, 0, 0.2, 1] as [number,number,number,number], duration: 0.2 }

  if (!recommendations || recommendations.length === 0) return null

  const visible = recommendations.slice(0, 3)

  return (
    <div style={{ marginTop: 24, borderTop: '1px solid #F3F4F6' }}>
      {/* Toggle row */}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-2 w-full py-3 text-left hover:opacity-80 transition-opacity"
        style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: '12px 0' }}
        aria-expanded={open}
      >
        <motion.span
          animate={{ rotate: open ? 180 : 0 }}
          transition={tween}
          style={{ display: 'flex', alignItems: 'center', color: '#9CA3AF' }}
        >
          <ChevronDown size={16} aria-hidden />
        </motion.span>
        <span style={{ fontSize: 14, color: '#6B7280', fontWeight: 400 }}>
          基于这次作业，为你推荐
        </span>
      </button>

      {/* Expanded content */}
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            key="footer-content"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={tween}
            style={{ overflow: 'hidden' }}
          >
            <div className="flex flex-col">
              {visible.map((rec, idx) => (
                <div
                  key={rec.kcId}
                  className="flex items-center justify-between py-3"
                  style={{
                    height: 48,
                    borderBottom: idx < visible.length - 1 ? '1px solid #F9FAFB' : 'none',
                  }}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span style={{ fontSize: 14, fontWeight: 500, color: '#374151' }} className="truncate">
                      {rec.kcName}
                    </span>
                    <span style={{ fontSize: 13, color: '#9CA3AF', flexShrink: 0 }}>
                      {rec.questionCount} 题 · 约 {rec.estimatedMinutes} 分钟
                    </span>
                  </div>
                  <Link
                    href={`/tasks?kc_id=${encodeURIComponent(rec.kcId)}`}
                    style={{
                      flexShrink: 0,
                      height: 28,
                      padding: '0 12px',
                      border: '1px solid #D1D5DB',
                      borderRadius: 6,
                      fontSize: 13,
                      color: '#374151',
                      display: 'inline-flex',
                      alignItems: 'center',
                      background: 'white',
                      textDecoration: 'none',
                      transition: 'border-color 120ms, color 120ms',
                    }}
                    className="hover:border-blue-500 hover:text-blue-600"
                  >
                    开始
                  </Link>
                </div>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

// ── 4. DashboardWeaknessRow ─────────────────────────────────────────────────────

export interface WeakKcEntry {
  kcName: string
  kcId: string
  /** 'weak' = 较薄弱 (orange tag), 'practicing' = 练习中 (gray tag) */
  status: 'weak' | 'practicing'
}

interface DashboardWeaknessRowProps {
  items: WeakKcEntry[]
}

/**
 * Appended below FsrsReviewCard divider.
 * Shows "本周建议加强" heading + 1-2 KC names with qualitative tags.
 * No percentages, no scores.
 * Renders nothing when items is empty.
 */
export function DashboardWeaknessRow({ items }: DashboardWeaknessRowProps) {
  if (!items || items.length === 0) return null

  const visible = items.slice(0, 2)

  return (
    <div style={{ borderTop: '1px solid #F3F4F6', marginTop: 12, paddingTop: 12 }}>
      <p
        style={{
          fontSize: 12,
          color: '#9CA3AF',
          letterSpacing: '0.025em',
          textTransform: 'uppercase',
          marginBottom: 8,
        }}
      >
        本周建议加强
      </p>
      <div className="flex flex-col gap-2">
        {visible.map((item) => (
          <div key={item.kcId} className="flex items-center justify-between gap-2">
            <Link
              href={`/knowledge-graph?node=${encodeURIComponent(item.kcId)}&highlight=true`}
              style={{ fontSize: 14, color: '#374151', textDecoration: 'none' }}
              className="truncate hover:underline"
            >
              {item.kcName}
            </Link>
            <span
              style={{
                flexShrink: 0,
                fontSize: 11,
                borderRadius: 6,
                padding: '1px 6px',
                border: `1px solid ${item.status === 'weak' ? '#FDBA74' : '#E5E7EB'}`,
                color: item.status === 'weak' ? '#C2410C' : '#6B7280',
                background: 'white',
              }}
            >
              {item.status === 'weak' ? '较薄弱' : '练习中'}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

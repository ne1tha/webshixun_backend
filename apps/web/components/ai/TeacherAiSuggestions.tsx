'use client'

/**
 * §4.4 教师端智能教学建议 — 两个渗透点
 *
 * 1. TeachingReferencePanel — 班级知识图谱侧边栏下半部分
 *    仅在全班掌握度 < 65% 时显示，显示 1-2 条陈述性段落文字（不是列表），
 *    末尾 ThumbsUp/ThumbsDown 反馈按钮。
 *
 * 2. AtRiskInterventionInline — 高风险学生列表行下方 inline 展开区域
 *    点击行末「查看干预建议」链接后展开，200ms ease-out，
 *    显示 1-2 条建议 + 「[去私信]」按钮，右上角 × 收起。
 *
 * Motion 约定：展开 = 系统触发 → tween(ease:[0,0,0.2,1], 0.2s)
 * 严禁 emoji，图标全用 lucide-react。
 */

import { useState } from 'react'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import { ThumbsUp, ThumbsDown, X } from 'lucide-react'

// ── 1. TeachingReferencePanel ──────────────────────────────────────────────────

export interface TeachingRecommendation {
  /** Paragraph text — declarative tone, not "AI 建议你…" */
  text: string
}

interface TeachingReferencePanelProps {
  /** AI-generated recommendations (max 2) */
  recommendations: TeachingRecommendation[]
  /** Whether to render at all (caller passes only when average_mastery < 0.65) */
  show: boolean
}

/**
 * Rendered in the lower half of the teacher's knowledge graph sidebar (TeacherKcSidebar).
 * Place after the student mastery list, separated by a 1px divider.
 */
export function TeachingReferencePanel({ recommendations, show }: TeachingReferencePanelProps) {
  const [feedback, setFeedback] = useState<Record<number, 'up' | 'down'>>({})
  const visible = recommendations.slice(0, 2)

  if (!show || visible.length === 0) return null

  return (
    <div style={{ borderTop: '1px solid #F3F4F6', marginTop: 0, paddingTop: 0 }}>
      {/* Section header */}
      <div
        className="flex items-center gap-1.5 px-4 py-2"
        style={{ borderTop: '1px solid #F3F4F6' }}
      >
        <span style={{ fontSize: 13, color: '#374151', fontWeight: 500 }}>教学参考</span>
        <span style={{ color: '#D1D5DB', fontSize: 11 }}>|</span>
        <span style={{ fontSize: 11, color: '#9CA3AF' }}>AI 生成</span>
      </div>

      {/* Recommendation paragraphs */}
      <div className="flex flex-col gap-3 px-4 pb-4">
        {visible.map((rec, idx) => {
          const fb = feedback[idx]

          return (
            <div key={idx}>
              <p style={{ fontSize: 13, color: '#4B5563', lineHeight: 1.6, marginBottom: 6 }}>
                {rec.text}
              </p>

              {/* ThumbsUp / ThumbsDown feedback */}
              <div className="flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    if (fb) return
                    setFeedback((prev) => ({ ...prev, [idx]: 'up' }))
                  }}
                  disabled={!!fb}
                  aria-label="这条建议有帮助"
                  style={{
                    padding: 4,
                    border: 'none',
                    background: 'transparent',
                    cursor: fb ? 'default' : 'pointer',
                    color: fb === 'up' ? '#22C55E' : '#D1D5DB',
                    transition: 'color 120ms',
                    pointerEvents: fb ? 'none' : 'auto',
                  }}
                  className="hover:text-gray-500"
                >
                  <ThumbsUp size={16} aria-hidden />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (fb) return
                    setFeedback((prev) => ({ ...prev, [idx]: 'down' }))
                  }}
                  disabled={!!fb}
                  aria-label="这条建议没有帮助"
                  style={{
                    padding: 4,
                    border: 'none',
                    background: 'transparent',
                    cursor: fb ? 'default' : 'pointer',
                    color: fb === 'down' ? '#EF4444' : '#D1D5DB',
                    transition: 'color 120ms',
                    pointerEvents: fb ? 'none' : 'auto',
                  }}
                  className="hover:text-gray-500"
                >
                  <ThumbsDown size={16} aria-hidden />
                </button>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ── 2. AtRiskInterventionInline ─────────────────────────────────────────────────

export interface InterventionSuggestion {
  text: string
}

interface AtRiskInterventionInlineProps {
  /** Whether the inline panel is expanded */
  open: boolean
  /** Student display name for accessible messaging button label */
  studentName: string
  /** Student id used for compose / direct message link */
  studentId: string
  suggestions: InterventionSuggestion[]
  onClose: () => void
  onMessageClick: (studentId: string) => void
}

/**
 * Inline expansion below an at-risk student row in the teacher dashboard.
 * Animated height:0→auto on open.
 */
export function AtRiskInterventionInline({
  open,
  studentName,
  studentId,
  suggestions,
  onClose,
  onMessageClick,
}: AtRiskInterventionInlineProps) {
  const reduced = useReducedMotion()
  const tween = reduced ? { duration: 0 } : { type: 'tween' as const, ease: [0, 0, 0.2, 1] as [number,number,number,number], duration: 0.2 }

  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div
          key="intervention"
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={tween}
          style={{ overflow: 'hidden' }}
        >
          <div
            style={{
              padding: '8px 16px 12px 48px',
              background: '#FAFAFA',
              borderBottom: '1px solid #E5E7EB',
              position: 'relative',
            }}
          >
            {/* Close button */}
            <button
              type="button"
              onClick={onClose}
              aria-label="收起干预建议"
              className="absolute top-2 right-2 text-gray-400 hover:text-gray-600 transition-colors"
              style={{
                width: 28,
                height: 28,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                border: 'none',
                background: 'transparent',
                cursor: 'pointer',
              }}
            >
              <X size={14} aria-hidden />
            </button>

            {/* Suggestion texts */}
            {suggestions.slice(0, 2).map((s, idx) => (
              <p key={idx} style={{ fontSize: 13, color: '#4B5563', lineHeight: 1.5, marginBottom: 6 }}>
                {s.text}
              </p>
            ))}

            {/* Message button */}
            <button
              type="button"
              onClick={() => onMessageClick(studentId)}
              aria-label={`向 ${studentName} 发送私信`}
              style={{
                marginTop: 6,
                height: 26,
                padding: '0 10px',
                border: '1px solid #D1D5DB',
                borderRadius: 6,
                fontSize: 12,
                color: '#374151',
                background: 'white',
                cursor: 'pointer',
              }}
              className="hover:bg-gray-50 transition-colors"
            >
              去私信
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

// ── Trigger link helper ─────────────────────────────────────────────────────────

interface InterventionTriggerProps {
  onOpen: () => void
}

/**
 * "查看干预建议" text link shown at the end of an at-risk student row.
 * Low visual weight — color #9CA3AF, no underline, hover to #6B7280.
 */
export function InterventionTriggerLink({ onOpen }: InterventionTriggerProps) {
  return (
    <button
      type="button"
      onClick={onOpen}
      style={{
        fontSize: 12,
        color: '#9CA3AF',
        background: 'transparent',
        border: 'none',
        cursor: 'pointer',
        padding: 0,
        marginLeft: 8,
      }}
      className="hover:text-gray-500 transition-colors shrink-0"
    >
      查看干预建议
    </button>
  )
}

'use client'

/**
 * §4.2 视频智能提示气泡（VideoHotspotOverlay）
 *
 * 渲染在进度条轨道正上方的菱形标记，暂停时放大，悬停 300ms 后显示 tooltip。
 * 点击标记 → 视频暂停 → 进度条正下方展开单选测验 → 答题 → 5s 倒计时进度条 → 自动折叠。
 * 接口降级：GET /api/lms/tasks/{id}/video-hotspots 不存在时，前端用视频时长计算示例热点。
 *
 * Motion 约定（framer-motion skill）：
 *   - 展开/折叠 = 系统触发 → tween(ease:[0,0,0.2,1])
 *   - 标记放大 = 系统触发（暂停事件）→ tween 120ms
 * 严禁 emoji，图标全用 lucide-react。
 */

import { useEffect, useRef, useState, useCallback } from 'react'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import { CheckCircle2, XCircle, X } from 'lucide-react'

// ── Types ──────────────────────────────────────────────────────────────────────

export interface VideoHotspot {
  /** Seconds into the video */
  time_sec: number
  question: string
  options: string[]
  /** 0-based index of correct option */
  correct_index: number
  explanation: string
}

export interface VideoHotspotOverlayProps {
  taskId: string
  /** Total video duration in seconds (required for fallback hotspot calculation) */
  durationSec: number
  /** Whether the video is currently paused */
  paused: boolean
  /** Current playback position in seconds */
  currentTimeSec: number
  /** Called when a hotspot wants to pause the video */
  onPause: () => void
}

// ── Hotspot fetch (with frontend fallback) ─────────────────────────────────────

function buildFallbackHotspots(durationSec: number): VideoHotspot[] {
  if (durationSec <= 0) return []
  // 3 evenly-spaced example hotspots (at 25%, 50%, 75%)
  const pcts = [0.25, 0.5, 0.75]
  return pcts.map((p, i) => ({
    time_sec: Math.floor(durationSec * p),
    question: `关于这部分内容的理解，下面哪项描述最准确？（示例第 ${i + 1} 题）`,
    options: ['选项 A：正确说法', '选项 B：常见误解', '选项 C：无关内容', '选项 D：另一误解'],
    correct_index: 0,
    explanation: '选项 A 是正确的。这是前端示例题目，实际内容来自后台接口。',
  }))
}

async function fetchHotspots(taskId: string, durationSec: number): Promise<VideoHotspot[]> {
  try {
    const res = await fetch(`/api/lms/tasks/${encodeURIComponent(taskId)}/video-hotspots`, {
      credentials: 'include',
    })
    if (!res.ok) throw new Error(`${res.status}`)
    const data = await res.json() as { hotspots?: VideoHotspot[] }
    const raw = data.hotspots ?? []
    if (!Array.isArray(raw) || raw.length === 0) throw new Error('empty')
    // Cap at 5 hotspots, keep highest-value ones
    return raw.slice(0, 5)
  } catch {
    return buildFallbackHotspots(durationSec)
  }
}

// ── Per-hotspot answered state ─────────────────────────────────────────────────

interface AnswerState {
  selected: number | null
  correct: boolean
}

// ── Tooltip (300ms delay) ──────────────────────────────────────────────────────

function HotspotTooltip({ visible }: { visible: boolean }) {
  if (!visible) return null
  return (
    <div
      style={{
        position: 'absolute',
        bottom: '100%',
        left: '50%',
        transform: 'translateX(-50%)',
        marginBottom: 8,
        background: '#111827',
        color: '#fff',
        fontSize: 12,
        borderRadius: 4,
        padding: '4px 8px',
        whiteSpace: 'nowrap',
        pointerEvents: 'none',
        zIndex: 30,
      }}
      role="tooltip"
    >
      很多同学在这里暂停或重复观看
    </div>
  )
}

// ── Main component ─────────────────────────────────────────────────────────────

export function VideoHotspotOverlay({
  taskId,
  durationSec,
  paused,
  currentTimeSec: _currentTimeSec,
  onPause,
}: VideoHotspotOverlayProps) {
  const reduced = useReducedMotion()
  const [hotspots, setHotspots] = useState<VideoHotspot[]>([])
  const [answers, setAnswers] = useState<Record<number, AnswerState>>({})
  const [activeIdx, setActiveIdx] = useState<number | null>(null)
  const [tooltipIdx, setTooltipIdx] = useState<number | null>(null)
  const tooltipTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Countdown timers: index → remaining percentage (1 = full, 0 = done)
  const [countdowns, setCountdowns] = useState<Record<number, number>>({})

  const tweenFast = reduced ? { duration: 0 } : { type: 'tween' as const, ease: [0, 0, 0.2, 1] as [number,number,number,number], duration: 0.16 }

  useEffect(() => {
    if (durationSec <= 0) return
    fetchHotspots(taskId, durationSec).then(setHotspots)
  }, [taskId, durationSec])

  // Countdown effect: when a hotspot is answered, start 5s auto-close
  const startCountdown = useCallback((idx: number) => {
    let remaining = 1.0
    const STEP = 0.05 // 5% per 250ms = 5s total
    const id = setInterval(() => {
      remaining = Math.max(0, remaining - STEP)
      setCountdowns((prev) => ({ ...prev, [idx]: remaining }))
      if (remaining <= 0) {
        clearInterval(id)
        setActiveIdx((cur) => cur === idx ? null : cur)
      }
    }, 250)
  }, [])

  function handleMarkerClick(idx: number) {
    if (activeIdx === idx) {
      setActiveIdx(null)
      return
    }
    onPause()
    setActiveIdx(idx)
  }

  function handleAnswer(hotspotIdx: number, optionIdx: number) {
    const hotspot = hotspots[hotspotIdx]
    if (!hotspot) return
    const alreadyAnswered = answers[hotspotIdx]?.selected !== undefined && answers[hotspotIdx]?.selected !== null
    if (alreadyAnswered) return
    const correct = optionIdx === hotspot.correct_index
    setAnswers((prev) => ({ ...prev, [hotspotIdx]: { selected: optionIdx, correct } }))
    setCountdowns((prev) => ({ ...prev, [hotspotIdx]: 1.0 }))
    startCountdown(hotspotIdx)
  }

  function handleMarkerMouseEnter(idx: number) {
    tooltipTimerRef.current = setTimeout(() => setTooltipIdx(idx), 300)
  }

  function handleMarkerMouseLeave() {
    if (tooltipTimerRef.current) clearTimeout(tooltipTimerRef.current)
    setTooltipIdx(null)
  }

  if (hotspots.length === 0 || durationSec <= 0) return null

  return (
    <div className="relative w-full" aria-label="视频知识点标记">
      {/* Markers row — absolute over progress bar, offset -6px above track */}
      <div className="relative w-full" style={{ height: 18 }}>
        {hotspots.map((hs, idx) => {
          const pct = (hs.time_sec / durationSec) * 100
          const answered = answers[idx]?.selected !== null && answers[idx] !== undefined
          const isActive = activeIdx === idx
          const size = paused && !answered ? 12 : 8

          return (
            <div
              key={idx}
              style={{
                position: 'absolute',
                left: `calc(${pct}% - ${size / 2}px)`,
                top: '50%',
                transform: `translateY(-50%) rotate(45deg)`,
                width: size,
                height: size,
                background: answered ? '#D1D5DB' : '#F97316',
                transition: 'width 120ms ease, height 120ms ease, left 120ms ease',
                cursor: answered ? 'default' : 'pointer',
                zIndex: 10,
                borderRadius: 1,
              }}
              role="button"
              aria-label={`知识点标记 ${idx + 1}`}
              tabIndex={0}
              onClick={() => !answered && handleMarkerClick(idx)}
              onMouseEnter={() => !answered && handleMarkerMouseEnter(idx)}
              onMouseLeave={handleMarkerMouseLeave}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); !answered && handleMarkerClick(idx) } }}
            >
              {/* Tooltip */}
              <div style={{ transform: 'rotate(-45deg)', position: 'relative' }}>
                <HotspotTooltip visible={tooltipIdx === idx} />
              </div>

              {/* Active indicator ring */}
              {isActive && !answered && (
                <div
                  style={{
                    position: 'absolute',
                    inset: -3,
                    border: '2px solid #F97316',
                    borderRadius: 2,
                  }}
                  aria-hidden
                />
              )}
            </div>
          )
        })}
      </div>

      {/* Quiz expansion — below progress bar */}
      <AnimatePresence>
        {activeIdx !== null && hotspots[activeIdx] && (
          <motion.div
            key={`quiz-${activeIdx}`}
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={tweenFast}
            style={{ overflow: 'hidden' }}
          >
            <QuizCard
              hotspot={hotspots[activeIdx]!}
              idx={activeIdx}
              answer={answers[activeIdx] ?? null}
              countdown={countdowns[activeIdx] ?? null}
              onAnswer={(optIdx) => handleAnswer(activeIdx, optIdx)}
              onClose={() => setActiveIdx(null)}
            />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

// ── Quiz card ──────────────────────────────────────────────────────────────────

interface QuizCardProps {
  hotspot: VideoHotspot
  idx: number
  answer: AnswerState | null
  countdown: number | null
  onAnswer: (optIdx: number) => void
  onClose: () => void
}

function QuizCard({ hotspot, answer, countdown, onAnswer, onClose }: QuizCardProps) {
  const reduced = useReducedMotion()
  const tweenFade = reduced ? { duration: 0 } : { type: 'tween' as const, ease: [0, 0, 0.2, 1] as [number,number,number,number], duration: 0.2 }

  return (
    <div
      style={{
        marginTop: 8,
        padding: '12px 16px',
        background: '#FAFAFA',
        border: '1px solid #E5E7EB',
        borderRadius: 6,
        position: 'relative',
        maxHeight: 160,
        overflowY: 'auto',
      }}
    >
      {/* Close button */}
      <button
        type="button"
        onClick={onClose}
        className="absolute top-2 right-2 text-gray-400 hover:text-gray-600 transition-colors"
        style={{ width: 28, height: 28, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
        aria-label="关闭测验"
      >
        <X size={14} aria-hidden />
      </button>

      {/* Question */}
      <p style={{ fontSize: 14, color: '#374151', lineHeight: 1.6, marginBottom: 10, paddingRight: 24 }}>
        {hotspot.question}
      </p>

      {/* Options */}
      <div className="flex flex-col gap-2">
        {hotspot.options.map((opt, i) => {
          const isSelected = answer?.selected === i
          const isCorrect = i === hotspot.correct_index
          const hasAnswer = answer !== null

          let bg = 'transparent'
          let border = '1px solid #E5E7EB'
          let color = '#374151'

          if (hasAnswer) {
            if (isCorrect) {
              bg = '#F0FDF4'
              border = '1px solid #86EFAC'
              color = '#15803D'
            } else if (isSelected) {
              bg = '#FFF1F2'
              border = '1px solid #FCA5A5'
              color = '#EF4444'
            }
          }

          return (
            <div key={i} style={{ position: 'relative' }}>
              <button
                type="button"
                onClick={() => !hasAnswer && onAnswer(i)}
                disabled={hasAnswer}
                style={{
                  width: '100%',
                  textAlign: 'left',
                  padding: '6px 8px',
                  borderRadius: 4,
                  background: bg,
                  border,
                  color,
                  fontSize: 14,
                  cursor: hasAnswer ? 'default' : 'pointer',
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 8,
                }}
              >
                {/* Radio circle */}
                <span
                  style={{
                    width: 16,
                    height: 16,
                    border: `2px solid ${hasAnswer && isCorrect ? '#86EFAC' : hasAnswer && isSelected ? '#FCA5A5' : '#D1D5DB'}`,
                    borderRadius: '50%',
                    flexShrink: 0,
                    marginTop: 1,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                  aria-hidden
                >
                  {isSelected && !hasAnswer && (
                    <span style={{ width: 8, height: 8, background: '#F97316', borderRadius: '50%' }} />
                  )}
                </span>
                <span style={{ flex: 1 }}>{opt}</span>
                {/* Result icon */}
                {hasAnswer && isCorrect && <CheckCircle2 size={16} color="#16a34a" className="shrink-0 mt-0.5" aria-hidden />}
                {hasAnswer && isSelected && !isCorrect && <XCircle size={16} color="#ef4444" className="shrink-0 mt-0.5" aria-hidden />}
              </button>

              {/* Explanation — shown below correct or selected-wrong option */}
              <AnimatePresence>
                {hasAnswer && (isCorrect || isSelected) && (
                  <motion.p
                    key="exp"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={tweenFade}
                    style={{ fontSize: 13, color: '#374151', marginTop: 4, paddingLeft: 24 }}
                  >
                    {hotspot.explanation}
                  </motion.p>
                )}
              </AnimatePresence>
            </div>
          )
        })}
      </div>

      {/* Auto-close countdown bar */}
      {countdown !== null && countdown > 0 && (
        <div
          style={{
            position: 'absolute',
            bottom: 0,
            left: 0,
            right: 0,
            height: 2,
            background: '#D1D5DB',
            borderRadius: '0 0 6px 6px',
            overflow: 'hidden',
          }}
          aria-hidden
        >
          <div
            style={{
              height: '100%',
              background: '#22C55E',
              width: `${countdown * 100}%`,
              transition: 'width 0.25s linear',
            }}
          />
        </div>
      )}
    </div>
  )
}

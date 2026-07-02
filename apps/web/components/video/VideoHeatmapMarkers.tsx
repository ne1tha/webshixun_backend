'use client'

/**
 * VideoHeatmapMarkers — progress-bar hotspot marker overlay.
 *
 * Design source: design/goals/G-web-ux.md §4.2 视频学习中的智能提示气泡
 *
 * Renders up to 5 orange diamond (◆) markers at hotspot time positions
 * on the video progress bar.  On click → video pauses → inline quiz expands.
 * Answered markers turn gray.  5-second auto-collapse after answering.
 *
 * Parent responsibilities:
 *   - Pass `playing` so markers know when to enlarge (only when paused).
 *   - Pass `onSeek(seconds)` so clicking a marker seeks the video.
 *   - Pass `onPause()` so clicking a marker pauses the video.
 *
 * The quiz data (1-2 MCQ questions) is fetched from the grading-questions
 * endpoint keyed by the KC associated with the hotspot's time position.
 * If no KC is available, the marker shows only the tooltip (no quiz expands).
 */

import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { X, CheckCircle2, XCircle } from 'lucide-react'
import { getAccessTokenClient } from '@/lib/auth/cookies'

// ── Types ──────────────────────────────────────────────────────────────────────

export interface HeatmapHotspot {
  time_seconds: number
  event_count: number
  ratio: number
}

interface QuizChoice {
  id: string
  text: string
}

interface QuizQuestion {
  id: string
  question: string
  choices: QuizChoice[]
  correct_id: string
  explanation: string
}

// Maps kcId to fetched questions (null = no questions available for this KC)
type QuizCache = Record<string, QuizQuestion[] | null>

export interface VideoHeatmapMarkersProps {
  /** Hotspots from GET /api/v1/videos/{resource_id}/heatmap */
  hotspots: HeatmapHotspot[]
  /** Total video duration in seconds */
  duration: number
  /** Whether video is currently playing */
  playing: boolean
  /** Seek the video to a given time */
  onSeek: (t: number) => void
  /** Pause the video */
  onPause: () => void
  /**
   * Optional map of hotspot time_seconds → KC id.
   * When provided and a KC id is found, clicking the marker fetches quiz questions.
   * When absent or no KC found at that time, markers show tooltip only.
   */
  kcAtTime?: Record<number, string>
  /** CSS class for the outer wrapper (typically `relative w-full`) */
  className?: string
}

// ── Constants ─────────────────────────────────────────────────────────────────

const TOOLTIP_DELAY_MS = 300
const AUTO_COLLAPSE_MS = 5000

// ── Tween easing (system-initiated) ──────────────────────────────────────────
const TWEEN_OUT = { type: 'tween', ease: [0, 0, 0.2, 1], duration: 0.16 } as const
const TWEEN_IN  = { type: 'tween', ease: [0.4, 0, 1, 0], duration: 0.16 } as const

// ── Quiz fetcher ───────────────────────────────────────────────────────────────

async function fetchQuizForKc(kcId: string): Promise<QuizQuestion[] | null> {
  const token = getAccessTokenClient()
  try {
    const r = await fetch(`/api/v1/kcs/${kcId}/practice-questions?limit=2`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
    if (!r.ok) return null
    const data = await r.json() as { questions?: QuizQuestion[] }
    const qs = data.questions ?? []
    return qs.length > 0 ? qs : null
  } catch {
    return null
  }
}

// ── Inline quiz panel ─────────────────────────────────────────────────────────

interface QuizPanelProps {
  questions: QuizQuestion[]
  onClose: () => void
  onAnswered: () => void
}

function QuizPanel({ questions, onClose, onAnswered }: QuizPanelProps) {
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [revealed, setRevealed] = useState<Record<string, boolean>>({})
  // countdown progress ref drives the CSS transition (0→1 over 5s)
  const progressRef = useRef<HTMLDivElement>(null)
  const collapseTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const handleAnswer = useCallback((qid: string, choiceId: string) => {
    if (answers[qid]) return // already answered
    setAnswers(prev => ({ ...prev, [qid]: choiceId }))
    setRevealed(prev => ({ ...prev, [qid]: true }))

    // If all answered, start collapse countdown
    const remaining = questions.filter(q => !answers[q.id] && q.id !== qid)
    if (remaining.length === 0) {
      // Start CSS countdown bar
      requestAnimationFrame(() => {
        if (progressRef.current) {
          progressRef.current.style.transition = `width ${AUTO_COLLAPSE_MS}ms linear`
          progressRef.current.style.width = '100%'
        }
      })
      collapseTimer.current = setTimeout(onAnswered, AUTO_COLLAPSE_MS)
    }
  }, [answers, questions, onAnswered])

  useEffect(() => {
    return () => {
      if (collapseTimer.current) clearTimeout(collapseTimer.current)
    }
  }, [])

  return (
    <div
      className="relative mt-2 overflow-hidden rounded-md border border-gray-200 bg-[#FAFAFA] px-4 py-3"
      style={{ maxHeight: 160, overflowY: 'auto' }}
      role="region"
      aria-label="视频热点小测验"
    >
      {/* Close button */}
      <button
        type="button"
        onClick={onClose}
        aria-label="关闭测验"
        className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded text-gray-400 hover:text-gray-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D97000]"
      >
        <X size={14} aria-hidden="true" />
      </button>

      {questions.map(q => {
        const selected = answers[q.id]
        const isCorrect = selected === q.correct_id
        return (
          <div key={q.id} className="mb-3 last:mb-0">
            <p className="mb-2 pr-6 text-sm leading-relaxed text-gray-700">{q.question}</p>
            <div className="flex flex-col gap-2">
              {q.choices.map(choice => {
                const isSelected = selected === choice.id
                const isCorrectChoice = choice.id === q.correct_id
                let bg = ''
                let border = 'border-gray-200'
                if (revealed[q.id]) {
                  if (isSelected && isCorrect) { bg = 'bg-green-50'; border = 'border-green-300' }
                  else if (isSelected && !isCorrect) { bg = 'bg-red-50'; border = 'border-red-300' }
                  else if (isCorrectChoice) { bg = 'bg-green-50'; border = 'border-green-300' }
                }
                return (
                  <button
                    key={choice.id}
                    type="button"
                    disabled={!!selected}
                    onClick={() => handleAnswer(q.id, choice.id)}
                    className={`flex items-center gap-2 rounded border px-3 py-1.5 text-left text-sm ${bg} ${border} transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D97000] disabled:cursor-default`}
                  >
                    {revealed[q.id] && isSelected && isCorrect && (
                      <CheckCircle2 size={16} className="shrink-0 text-green-600" aria-hidden="true" />
                    )}
                    {revealed[q.id] && isSelected && !isCorrect && (
                      <XCircle size={16} className="shrink-0 text-red-500" aria-hidden="true" />
                    )}
                    {revealed[q.id] && !isSelected && isCorrectChoice && (
                      <CheckCircle2 size={16} className="shrink-0 text-green-600" aria-hidden="true" />
                    )}
                    <span>{choice.text}</span>
                  </button>
                )
              })}
            </div>
            {/* Explanation (appears after answering, opacity transition) */}
            {revealed[q.id] && (
              <motion.p
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.2, ease: 'easeOut' }}
                className="mt-1.5 text-xs text-gray-600"
              >
                {q.explanation}
              </motion.p>
            )}
          </div>
        )
      })}

      {/* 5-second countdown bar (appears once all answered) */}
      {Object.keys(answers).length === questions.length && (
        <div className="mt-2 h-0.5 w-full overflow-hidden rounded bg-gray-200">
          <div
            ref={progressRef}
            className="h-full bg-green-400"
            style={{ width: '0%' }}
            aria-hidden="true"
          />
        </div>
      )}
    </div>
  )
}

// ── Main component ─────────────────────────────────────────────────────────────

export default function VideoHeatmapMarkers({
  hotspots,
  duration,
  playing,
  onSeek,
  onPause,
  kcAtTime = {},
  className = '',
}: VideoHeatmapMarkersProps) {
  const prefersReduced = useReducedMotion()
  const [tooltipIndex, setTooltipIndex] = useState<number | null>(null)
  const [expandedIndex, setExpandedIndex] = useState<number | null>(null)
  const [answeredIndices, setAnsweredIndices] = useState<Set<number>>(new Set())
  const [quizCache, setQuizCache] = useState<QuizCache>({})
  const [loadingIndex, setLoadingIndex] = useState<number | null>(null)
  const tooltipTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  if (duration <= 0 || hotspots.length === 0) return null

  const handleMarkerClick = useCallback(async (idx: number, hotspot: HeatmapHotspot) => {
    const kcId = kcAtTime[hotspot.time_seconds]

    // Seek + pause on click
    onSeek(hotspot.time_seconds)
    onPause()
    setTooltipIndex(null)

    // If already expanded, collapse
    if (expandedIndex === idx) {
      setExpandedIndex(null)
      return
    }

    // If already answered, don't re-expand quiz
    if (answeredIndices.has(idx)) return

    if (!kcId) {
      // No KC — tooltip-only marker, no quiz
      return
    }

    // Fetch quiz if not cached
    if (!(kcId in quizCache)) {
      setLoadingIndex(idx)
      const questions = await fetchQuizForKc(kcId)
      setQuizCache(prev => ({ ...prev, [kcId]: questions }))
      setLoadingIndex(null)
      const fetchedQs = questions
      if (fetchedQs && fetchedQs.length > 0) {
        setExpandedIndex(idx)
      }
    } else if (quizCache[kcId] && quizCache[kcId]!.length > 0) {
      setExpandedIndex(idx)
    }
  }, [expandedIndex, answeredIndices, quizCache, kcAtTime, onSeek, onPause])

  const handleMouseEnter = useCallback((idx: number) => {
    if (tooltipTimer.current) clearTimeout(tooltipTimer.current)
    tooltipTimer.current = setTimeout(() => setTooltipIndex(idx), TOOLTIP_DELAY_MS)
  }, [])

  const handleMouseLeave = useCallback(() => {
    if (tooltipTimer.current) clearTimeout(tooltipTimer.current)
    setTooltipIndex(null)
  }, [])

  const handleAnswered = useCallback((idx: number) => {
    setAnsweredIndices(prev => new Set(prev).add(idx))
    setExpandedIndex(null)
  }, [])

  const handleClose = useCallback(() => {
    setExpandedIndex(null)
  }, [])

  useEffect(() => {
    return () => {
      if (tooltipTimer.current) clearTimeout(tooltipTimer.current)
    }
  }, [])

  const expandedHotspot = expandedIndex !== null ? hotspots[expandedIndex] : null
  const expandedKcId = expandedHotspot ? kcAtTime[expandedHotspot.time_seconds] : undefined
  const expandedQuestions = expandedKcId ? (quizCache[expandedKcId] ?? null) : null

  return (
    <div className={`flex flex-col ${className}`}>
      {/* Marker row — positioned relative to progress bar width */}
      <div className="relative h-5" role="list" aria-label="视频热点标记">
        {hotspots.map((hs, idx) => {
          const pct = Math.min(Math.max((hs.time_seconds / duration) * 100, 0.5), 99.5)
          const isAnswered = answeredIndices.has(idx)
          const isHovered = tooltipIndex === idx
          // Diamond size: 8px playing/answered, 12px paused
          const sizeClass = !playing && !isAnswered ? 'w-3 h-3' : 'w-2 h-2'
          const colorClass = isAnswered
            ? 'bg-gray-300'
            : 'bg-[#F97316]'
          const opacityClass = isAnswered ? 'opacity-30' : isHovered ? 'opacity-100' : 'opacity-60'

          return (
            <div
              key={idx}
              role="listitem"
              className="absolute top-0 -translate-x-1/2"
              style={{ left: `${pct}%` }}
            >
              <button
                type="button"
                aria-label={
                  isAnswered
                    ? `已作答热点 ${hs.time_seconds}秒`
                    : `视频热点 ${hs.time_seconds}秒，${hs.event_count}名同学在此暂停或重复观看`
                }
                aria-expanded={expandedIndex === idx}
                aria-haspopup={!isAnswered ? 'true' : undefined}
                onPointerEnter={() => !isAnswered && handleMouseEnter(idx)}
                onPointerLeave={handleMouseLeave}
                onFocus={() => !isAnswered && setTooltipIndex(idx)}
                onBlur={() => setTooltipIndex(null)}
                onClick={() => void handleMarkerClick(idx, hs)}
                className="flex items-center justify-center p-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D97000]"
              >
                {/* Diamond via rotate(45deg) */}
                <motion.span
                  className={`block ${sizeClass} ${colorClass} ${opacityClass}`}
                  style={{ transform: 'rotate(45deg)' }}
                  animate={{ width: !playing && !isAnswered ? 12 : 8, height: !playing && !isAnswered ? 12 : 8 }}
                  transition={prefersReduced ? { duration: 0 } : { duration: 0.12, ease: 'easeOut' }}
                  aria-hidden="true"
                />
              </button>

              {/* Tooltip — 300ms delay, immediate dismiss */}
              <AnimatePresence>
                {isHovered && (
                  <motion.div
                    role="tooltip"
                    id={`hm-tooltip-${idx}`}
                    initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 2 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 2 }}
                    transition={{ type: 'tween', ease: 'easeOut', duration: 0.12 }}
                    className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-2 w-max max-w-[200px] -translate-x-1/2 rounded bg-gray-900 px-2 py-1 text-xs text-white shadow"
                    style={{ fontSize: 12 }}
                  >
                    很多同学在这里暂停或重复观看
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )
        })}
      </div>

      {/* Inline quiz panel — expands below progress bar */}
      <AnimatePresence>
        {expandedIndex !== null && expandedQuestions && expandedQuestions.length > 0 && (
          <motion.div
            key={`quiz-${expandedIndex}`}
            initial={prefersReduced ? { opacity: 1 } : { height: 0, opacity: 1 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={prefersReduced ? { opacity: 0 } : { height: 0, opacity: 1 }}
            transition={prefersReduced ? { duration: 0 } : TWEEN_OUT}
            style={{ overflow: 'hidden' }}
          >
            <QuizPanel
              questions={expandedQuestions}
              onClose={handleClose}
              onAnswered={() => handleAnswered(expandedIndex)}
            />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

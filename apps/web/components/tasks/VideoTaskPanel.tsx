'use client'

/**
 * VideoTaskPanel — embedded video player for video-type tasks
 *
 * Replaces URL-only submission with:
 *  - Embedded Plyr player (MP4/HLS src from task's submission_config.video_url or student-provided URL)
 *  - WatchedHeatmap showing covered segments
 *  - Submit gate: button enabled only after MIN_WATCH_PCT of duration is reached
 *  - xAPI events routed via /api/xapi/statements (tracker.ts handles this)
 *  - Skip detection: seeked events with toTime - fromTime > 30s trigger
 *    POST /api/ai-tutor/misconception/diagnose and show an AI hint toast
 *    (design/goals/E1-student-flow.md §场景4 + ai-tutor-api.yaml §/misconception/diagnose)
 *
 * Design constraints (educational-ux):
 *  - Progress shown as segments heatmap, not raw %, per video tracking design
 *  - Submit disabled with clear reason until watch threshold met
 *  - No spinner-bounce; pulse-opacity loading indicator for player
 *  - Skip-toast: tween (system-initiated) 3s auto-dismiss, aria-live polite
 */

import { useEffect, useRef, useState, useCallback } from 'react'
import dynamic from 'next/dynamic'
import type { APITypes } from 'plyr-react'
import 'plyr/dist/plyr.css'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import { attachTracking } from '@/lib/video/tracker'
import { getAccessTokenClient } from '@/lib/auth/cookies'
import { kgApi } from '@/lib/api/kg'
import type { KgNode } from '@/lib/types/kg'
import type { SubmitState } from './VideoTaskPanel.types'

const PlyrComponent = dynamic(() => import('plyr-react'), {
  ssr: false,
  loading: () => (
    <div
      className="w-full bg-black rounded overflow-hidden"
      style={{ aspectRatio: '16/9' }}
      aria-label="视频播放器加载中"
    >
      <div className="w-full h-full animate-[pulse-opacity_1.5s_ease-in-out_infinite] bg-neutral-800 flex items-center justify-center">
        <span className="text-neutral-400 text-sm">加载播放器…</span>
      </div>
    </div>
  ),
})

const WatchedHeatmap = dynamic(() => import('@/components/video/WatchedHeatmap'), { ssr: false })

// ECharts-based segment heatmap — shows per-bin watch counts (including re-watches).
// Loaded dynamically to keep the main bundle small (echarts/core ~350KB gzip).
// Design: E1-student-flow.md §场景4 "按时间轴分段热力图，反映重复观看行为"
const VideoSegmentHeatmap = dynamic(() => import('@/components/video/VideoSegmentHeatmap'), { ssr: false })

const MIN_WATCH_PCT = 0.8 // must watch 80% of video to enable submit

// ─── Skip-detection constants ─────────────────────────────────────────────────
const SKIP_THRESHOLD_S = 30 // seeked jump > 30s triggers AI hint
const TOAST_DURATION_MS = 6000 // auto-dismiss after 6s

// ─── Tween easing (system-initiated — skip detection is a system event) ───────
const TWEEN_DECELERATE = { type: 'tween', ease: [0, 0, 0.2, 1], duration: 0.22 } as const

// ─── Skip hint toast types ────────────────────────────────────────────────────
interface SkipHint {
  id: number
  message: string
}

// ─── KC timeline marker ────────────────────────────────────────────────────────
// The lightrag-kg-api.yaml GraphNode schema does not carry per-KC video timestamps.
// We fetch course KCs and distribute them as informational markers across the
// video timeline, positioned proportionally by index order.
// Marker position (0–1) is a soft approximation — it signals to the student
// which topics the video covers, not pinpoint timestamps.
interface KcMarker {
  /** Position along timeline: 0 = start, 1 = end */
  position: number
  label: string
  mastery_prob: number | null
}

/** Derive KC markers from a list of KgNodes, distributing them evenly across the video. */
function buildKcMarkers(nodes: KgNode[]): KcMarker[] {
  if (nodes.length === 0) return []
  const kcs = nodes.filter((n) => n.entity_type === 'KnowledgeConcept').slice(0, 8)
  if (kcs.length === 0) return []
  // Distribute markers at 20%–80% range of the video to avoid crowding at edges
  return kcs.map((kc, i) => ({
    position: kcs.length === 1 ? 0.5 : 0.2 + (i / (kcs.length - 1)) * 0.6,
    label: kc.name ?? kc.description,
    mastery_prob: kc.mastery_prob ?? null,
  }))
}

// ─── API call to POST /api/ai-tutor/misconception/diagnose ────────────────────
async function fetchSkipHint(
  studentId: string,
  taskId: string,
  fromTime: number,
  toTime: number,
): Promise<string | null> {
  const token = getAccessTokenClient()
  try {
    const res = await fetch('/api/ai-tutor/misconception/diagnose', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      // The endpoint requires code + error_output as defined in ai-tutor-api.yaml.
      // For a video skip context, we pass synthetic fields to convey the skipped
      // segment so the AI can infer which topic was skipped.
      body: JSON.stringify({
        student_id: studentId,
        question_id: taskId,
        code: '',
        error_output: `[VIDEO_SKIP] fromTime=${fromTime.toFixed(1)}s toTime=${toTime.toFixed(1)}s skipped=${(toTime - fromTime).toFixed(1)}s`,
        prior_misconceptions: [],
      }),
    })
    if (!res.ok) return null
    const data = (await res.json()) as {
      suggested_remediation?: string
      misconception_labels?: Array<{ label: string; confidence: number; evidence: string; related_kc: string }>
    }
    // Prefer suggested_remediation; fall back to first misconception label evidence
    if (data.suggested_remediation) return data.suggested_remediation
    if (data.misconception_labels && data.misconception_labels.length > 0) {
      return data.misconception_labels[0]!.evidence
    }
    return null
  } catch {
    return null
  }
}

interface VideoTaskPanelProps {
  /** Video source URL from task config, or empty to show URL input first */
  videoSrc: string | null
  /** Used as the resourceId for xAPI events */
  taskId: string
  studentId: string
  /**
   * Course ID — used to fetch KC markers from the KG API.
   * Optional: if absent, the KC timeline annotation layer is skipped.
   */
  courseId?: string
  submissionState: SubmitState
  failReason?: string | undefined
  onSubmit: (videoUrl: string) => void
  onRetry: () => void
}

export default function VideoTaskPanel({
  videoSrc,
  taskId,
  studentId,
  courseId,
  submissionState,
  failReason,
  onSubmit,
  onRetry,
}: VideoTaskPanelProps) {
  const prefersReduced = useReducedMotion()
  const playerRef = useRef<APITypes>(null)
  const trackerRef = useRef<ReturnType<typeof attachTracking> | null>(null)
  const skipToastCounter = useRef(0)

  // Segments watched (accumulated from tracker)
  const [segments, setSegments] = useState<[number, number][]>([])
  // Final completed segments — set when the video 'ended' event fires (xAPI completed).
  // Persisted separately so the post-submission heatmap remains visible after the player unmounts.
  const [completedSegments, setCompletedSegments] = useState<[number, number][] | null>(null)
  // Skipped segments: forward seeks above SKIP_THRESHOLD_S, tracked as [from, to] pairs.
  // Rendered in amber on the heatmap so students see which parts they jumped over.
  const [skippedSegments, setSkippedSegments] = useState<[number, number][]>([])
  const [duration, setDuration] = useState(0)
  const [watchedPct, setWatchedPct] = useState(0)
  const [manualUrl, setManualUrl] = useState('')
  const [activeUrl, setActiveUrl] = useState<string | null>(videoSrc)
  const [urlError, setUrlError] = useState<string | null>(null)
  // Skip-detection AI hint toasts (system-initiated → tween)
  const [skipHints, setSkipHints] = useState<SkipHint[]>([])
  // KC timeline markers — fetched from KG API when courseId is available
  const [kcMarkers, setKcMarkers] = useState<KcMarker[]>([])
  // Which KC marker tooltip is currently hovered/focused (index, or null)
  const [hoveredKc, setHoveredKc] = useState<number | null>(null)

  const isSubmitting = submissionState === 'submitted' || submissionState === 'grading'
  const isDone = submissionState === 'graded'
  const isFailed = submissionState === 'failed'

  // Compute watched percentage from segments
  const computeWatchedPct = useCallback((segs: [number, number][], dur: number): number => {
    if (dur <= 0) return 0
    // Merge overlapping segments
    const sorted = [...segs].sort((a, b) => a[0] - b[0])
    let covered = 0
    let curEnd = -1
    for (const [s, e] of sorted) {
      const start = Math.max(s, curEnd)
      if (start < e) { covered += e - start; curEnd = e }
    }
    return Math.min(1, covered / dur)
  }, [])

  // Dismiss a skip hint by id
  const dismissHint = useCallback((id: number) => {
    setSkipHints((prev) => prev.filter((h) => h.id !== id))
  }, [])

  // Attach tracker after player mounts; also wire up skip detection on seeked
  useEffect(() => {
    if (!activeUrl) return
    const player = playerRef.current?.plyr
    if (!player) return

    const handle = attachTracking(player, taskId, studentId, {
      onCompleted: (finalSegs) => {
        setCompletedSegments(finalSegs)
      },
    })
    trackerRef.current = handle

    const onLoaded = () => {
      setDuration(player.duration ?? 0)
    }
    const onTimeUpdate = () => {
      const segs = handle.getSegments()
      setSegments([...segs])
      setWatchedPct(computeWatchedPct(segs, player.duration ?? 0))
    }
    const onEnded = () => {
      const segs = handle.getSegments()
      setSegments([...segs])
      setWatchedPct(computeWatchedPct(segs, player.duration ?? 1))
    }

    // Skip detection — seeked event: toTime - fromTime > 30s triggers AI hint
    // seekFrom is maintained inside tracker.ts (onSeeking stores seekFrom).
    // We track our own seekFrom here to compute the jump without relying on
    // tracker internals; tracker.ts still fires the xAPI seeked event.
    let localSeekFrom = 0
    const onSeeking = () => { localSeekFrom = player.currentTime }
    const onSeeked = () => {
      const from = localSeekFrom
      const to = player.currentTime
      const jump = to - from
      // Only flag forward skips of > SKIP_THRESHOLD_S
      if (jump > SKIP_THRESHOLD_S) {
        // Record the skip in the heatmap (amber overlay)
        setSkippedSegments((prev) => [...prev, [from, to]])
        const toastId = ++skipToastCounter.current
        // Fire & forget — do not await; never block playback
        void fetchSkipHint(studentId, taskId, from, to).then((msg) => {
          const text =
            msg ??
            `检测到你跳过了约 ${Math.round(jump)} 秒的内容，这段可能包含关键知识点。是否需要回头看看？`
          setSkipHints((prev) => [...prev, { id: toastId, message: text }])
          setTimeout(() => dismissHint(toastId), TOAST_DURATION_MS)
        })
      }
    }

    player.on('loadedmetadata', onLoaded)
    player.on('timeupdate', onTimeUpdate)
    player.on('ended', onEnded)
    player.on('seeking', onSeeking)
    player.on('seeked', onSeeked)

    return () => {
      player.off('loadedmetadata', onLoaded)
      player.off('timeupdate', onTimeUpdate)
      player.off('ended', onEnded)
      player.off('seeking', onSeeking)
      player.off('seeked', onSeeked)
      handle.cleanup()
    }
  }, [activeUrl, taskId, studentId, computeWatchedPct, dismissHint])

  // ── Fetch KC markers from KG API ────────────────────────────────────────────
  // Design: E1-student-flow.md §场景4 — "播放进度 + 知识点时间轴标注"
  // lightrag-kg-api.yaml GraphNode has no video timestamp field, so markers are
  // distributed evenly across the video duration as approximate coverage indicators.
  useEffect(() => {
    if (!courseId || !studentId) return
    let cancelled = false
    kgApi.getGraph({
      course_id: courseId,
      max_depth: 1,
      max_nodes: 30,
      student_id: studentId,
    }).then((graph) => {
      if (!cancelled) {
        setKcMarkers(buildKcMarkers(graph.nodes))
      }
    }).catch(() => {
      // Non-fatal: KC timeline annotation degrades gracefully to empty
    })
    return () => { cancelled = true }
  }, [courseId, studentId])

  const canSubmit = watchedPct >= MIN_WATCH_PCT && !isSubmitting && !isDone

  function handleUrlSubmit() {
    const trimmed = manualUrl.trim()
    if (!trimmed) { setUrlError('请输入视频链接'); return }
    try { new URL(trimmed) } catch { setUrlError('请输入有效的视频链接（以 https:// 开头）'); return }
    setUrlError(null)
    setActiveUrl(trimmed)
    setSegments([])
    setWatchedPct(0)
  }

  function handleSubmit() {
    const url = activeUrl ?? manualUrl.trim()
    if (!url) return
    onSubmit(url)
  }

  const watchedPctDisplay = Math.round(watchedPct * 100)
  const remainingPct = Math.max(0, Math.round(MIN_WATCH_PCT * 100) - watchedPctDisplay)

  return (
    <div className="flex flex-col gap-5 p-6 h-full overflow-y-auto">

      {/* URL input — shown when no embedded src and user hasn't set one yet */}
      {!activeUrl && (
        <div>
          <label htmlFor="video-url-input" className="block text-xs font-medium text-neutral-600 mb-1">
            视频链接
          </label>
          <p className="text-xs text-neutral-400 mb-2">
            粘贴可直接播放的视频链接（MP4 直链或 HLS .m3u8）
          </p>
          <div className="flex gap-2">
            <input
              id="video-url-input"
              type="url"
              value={manualUrl}
              onChange={(e) => { setManualUrl(e.target.value); setUrlError(null) }}
              placeholder="https://example.com/video.mp4"
              className="flex-1 rounded border border-neutral-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
              onKeyDown={(e) => { if (e.key === 'Enter') handleUrlSubmit() }}
            />
            <button
              type="button"
              onClick={handleUrlSubmit}
              className="rounded bg-[#D97000] px-3 py-2 text-sm font-medium text-white hover:bg-[#b85f00]"
            >
              加载
            </button>
          </div>
          {urlError && (
            <p role="alert" aria-live="assertive" className="mt-1 text-xs text-red-600">{urlError}</p>
          )}
        </div>
      )}

      {/* Embedded player */}
      {activeUrl && (
        <div>
          <div className="rounded overflow-hidden" style={{ aspectRatio: '16/9' }}>
            <PlyrComponent
              ref={playerRef}
              source={{
                type: 'video',
                sources: [{ src: activeUrl, type: activeUrl.endsWith('.m3u8') ? 'application/x-mpegURL' : 'video/mp4' }],
              }}
              options={{
                controls: ['play-large', 'play', 'progress', 'current-time', 'duration', 'mute', 'volume', 'fullscreen'],
              }}
            />
          </div>

          {/* Change URL link */}
          {!videoSrc && (
            <button
              type="button"
              onClick={() => { setActiveUrl(null); setManualUrl(''); setSegments([]); setWatchedPct(0) }}
              className="mt-1 text-xs text-neutral-400 hover:text-neutral-600"
            >
              更换视频链接
            </button>
          )}
        </div>
      )}

      {/* Watched heatmap + KC timeline annotation layer */}
      {activeUrl && duration > 0 && (
        <div>
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs text-neutral-500">观看进度</span>
            <span className="text-xs font-medium text-neutral-700 tabular-nums">
              {watchedPctDisplay}%
            </span>
          </div>
          {/* Simple segment bar — quick overview */}
          <WatchedHeatmap segments={segments} skippedSegments={skippedSegments} duration={duration} height={10} />

          {/* ECharts segment heatmap — shows per-bin watch frequency (including re-watches).
              Design: E1-student-flow.md §场景4 "watchedSegments热力图可视化（按时间轴分段）"
              Only rendered when the student has watched at least some content so the chart
              is not entirely gray on first load. */}
          {(segments.length > 0 || skippedSegments.length > 0) && (
            <div className="mt-2">
              <span className="text-xs text-neutral-400 block mb-1">分段观看频次</span>
              <VideoSegmentHeatmap
                segments={segments}
                skippedSegments={skippedSegments}
                duration={duration}
                height={60}
              />
            </div>
          )}

          {/* KC timeline annotation layer
              Design: E1-student-flow.md §场景4 — "知识点时间轴标注"
              Markers are approximate positions (evenly distributed) since the KG API
              does not carry per-KC video timestamps. Each marker is color-coded by
              the student's mastery state (4-color system per educational-ux).
              Tooltip appears on hover/focus (tween — system-initiated reveal). */}
          {kcMarkers.length > 0 && (
            <div
              className="relative h-5 mt-0.5"
              role="list"
              aria-label="知识点时间轴标注（近似位置）"
            >
              {kcMarkers.map((marker, i) => {
                const dotColor =
                  marker.mastery_prob === null
                    ? 'bg-neutral-300 border-neutral-400'
                    : marker.mastery_prob < 0
                    ? 'bg-neutral-300 border-neutral-400'
                    : marker.mastery_prob < 0.4
                    ? 'bg-red-400 border-red-500'
                    : marker.mastery_prob < 0.7
                    ? 'bg-amber-400 border-amber-500'
                    : 'bg-green-500 border-green-600'
                const isHovered = hoveredKc === i
                return (
                  <div
                    key={i}
                    role="listitem"
                    className="absolute top-0 -translate-x-1/2"
                    style={{ left: `${marker.position * 100}%` }}
                  >
                    <button
                      type="button"
                      className={`h-3.5 w-3.5 rounded-full border-2 transition-transform ${dotColor} ${
                        isHovered ? 'scale-150' : 'scale-100'
                      } focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D97000]`}
                      aria-label={`知识点：${marker.label}${isHovered ? '' : '，点击查看详情'}`}
                      aria-expanded={isHovered}
                      aria-haspopup="true"
                      aria-describedby={isHovered ? `kc-tooltip-${i}` : undefined}
                      onPointerEnter={() => setHoveredKc(i)}
                      onPointerLeave={() => setHoveredKc(null)}
                      onFocus={() => setHoveredKc(i)}
                      onBlur={() => setHoveredKc(null)}
                      onClick={() => setHoveredKc(hoveredKc === i ? null : i)}
                    />
                    <AnimatePresence>
                      {isHovered && (
                        <motion.div
                          initial={{ opacity: 0, y: 4 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: 4 }}
                          transition={{ type: 'tween', ease: 'easeOut', duration: 0.15 }}
                          className="absolute top-5 left-1/2 -translate-x-1/2 z-10 w-max max-w-[140px] rounded bg-neutral-800 px-2 py-1 text-xs text-white shadow-lg pointer-events-none"
                          role="tooltip"
                          id={`kc-tooltip-${i}`}
                        >
                          <p className="font-medium leading-snug truncate">{marker.label}</p>
                          <p className="text-neutral-300 mt-0.5">
                            {marker.mastery_prob === null || marker.mastery_prob < 0
                              ? '未评估'
                              : marker.mastery_prob < 0.4
                              ? '待加强'
                              : marker.mastery_prob < 0.7
                              ? '进行中'
                              : '已掌握'}
                          </p>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                )
              })}
            </div>
          )}

          {/* Color legend — only show amber label once there's a skipped segment */}
          <div className="mt-1 flex items-center gap-3 text-xs text-neutral-400">
            <span className="flex items-center gap-1">
              <span className="inline-block w-3 h-2 rounded-sm bg-green-500" aria-hidden="true" />
              已观看
            </span>
            {skippedSegments.length > 0 && (
              <span className="flex items-center gap-1">
                <span className="inline-block w-3 h-2 rounded-sm bg-amber-400" aria-hidden="true" />
                跳过
              </span>
            )}
          </div>
          {watchedPct < MIN_WATCH_PCT && (
            <p className="mt-1 text-xs text-neutral-400">
              还需再观看约 {remainingPct}% 才能提交
            </p>
          )}
          {watchedPct >= MIN_WATCH_PCT && !isDone && (
            <p className="mt-1 text-xs text-green-600">已满足最低观看要求，可以提交</p>
          )}
        </div>
      )}

      {/* Skip-detection AI hint toasts (system-initiated → tween, auto-dismiss) */}
      <AnimatePresence initial={false}>
        {skipHints.map((hint) => (
          <motion.div
            key={hint.id}
            role="status"
            aria-live="polite"
            aria-atomic="true"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={TWEEN_DECELERATE}
            className="flex items-start gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800"
          >
            {/* AI indicator icon */}
            <svg
              className="mt-0.5 h-4 w-4 shrink-0 text-amber-600"
              viewBox="0 0 20 20"
              fill="currentColor"
              aria-hidden="true"
            >
              <path
                fillRule="evenodd"
                d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a.75.75 0 000 1.5h.253a.25.25 0 01.244.304l-.459 2.066A1.75 1.75 0 0010.747 15H11a.75.75 0 000-1.5h-.253a.25.25 0 01-.244-.304l.459-2.066A1.75 1.75 0 009.253 9H9z"
                clipRule="evenodd"
              />
            </svg>
            <span className="flex-1">{hint.message}</span>
            <button
              type="button"
              onClick={() => dismissHint(hint.id)}
              className="ml-1 shrink-0 text-amber-500 hover:text-amber-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 rounded"
              aria-label="关闭提示"
            >
              <svg className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                <path d="M6.28 5.22a.75.75 0 00-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 101.06 1.06L10 11.06l3.72 3.72a.75.75 0 101.06-1.06L11.06 10l3.72-3.72a.75.75 0 00-1.06-1.06L10 8.94 6.28 5.22z" />
              </svg>
            </button>
          </motion.div>
        ))}
      </AnimatePresence>

      {/* Error messages */}
      {isFailed && failReason && (
        <p role="alert" className="text-xs text-red-600">{failReason}</p>
      )}

      {/* Submit / status */}
      <div className="flex items-center gap-3">
        {isDone ? (
          <span className="text-sm font-medium text-green-700">已提交，等待批改</span>
        ) : isFailed ? (
          <button
            type="button"
            onClick={onRetry}
            className="rounded border border-neutral-300 px-4 py-2 text-sm text-neutral-700 hover:bg-neutral-50"
          >
            重试
          </button>
        ) : (
          <motion.button
            type="button"
            onClick={handleSubmit}
            disabled={!canSubmit}
            aria-busy={isSubmitting}
            aria-disabled={!canSubmit}
            {...(!isSubmitting && canSubmit && !prefersReduced ? { whileTap: { scale: 0.97 } } : {})}
            transition={{ type: 'spring', stiffness: 400, damping: 28 }}
            className={[
              'rounded px-4 py-2 text-sm font-medium transition-colors',
              canSubmit
                ? 'bg-[#D97000] text-white hover:bg-[#b85f00]'
                : 'bg-neutral-100 text-neutral-400 cursor-not-allowed',
            ].join(' ')}
            title={!activeUrl ? '请先加载视频' : watchedPct < MIN_WATCH_PCT ? `继续观看，还需 ${remainingPct}%` : undefined}
          >
            {isSubmitting
              ? submissionState === 'grading' ? '批改中…' : '提交中…'
              : '提交视频任务'}
          </motion.button>
        )}
      </div>

      {/* Post-submission heatmap — shown after isDone using completedSegments from xAPI completed event.
          Design: design/goals/E1-student-flow.md §场景4 (video tracking heatmap post-completion).
          Tween transition — system-initiated display of completion summary. */}
      <AnimatePresence>
        {isDone && completedSegments && completedSegments.length > 0 && duration > 0 && (
          <motion.div
            key="completed-heatmap"
            role="region"
            aria-label="视频观看完成记录"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            transition={TWEEN_DECELERATE}
            className="rounded-lg border border-green-200 bg-green-50 p-4 space-y-2"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-green-800">观看记录（已提交）</h3>
              <span className="text-xs font-medium text-green-700 tabular-nums">
                {Math.round(
                  (() => {
                    const sorted = [...completedSegments].sort((a, b) => a[0] - b[0])
                    let covered = 0; let curEnd = -1
                    for (const [s, e] of sorted) {
                      const start = Math.max(s, curEnd)
                      if (start < e) { covered += e - start; curEnd = e }
                    }
                    return Math.min(1, covered / duration) * 100
                  })()
                )}% 已覆盖
              </span>
            </div>
            {/* Simple bar — quick coverage overview */}
            <WatchedHeatmap
              segments={completedSegments}
              skippedSegments={skippedSegments}
              duration={duration}
              height={12}
            />
            {/* ECharts segment heatmap — detailed per-bin watch frequency */}
            <div>
              <span className="text-xs text-green-600 block mb-1">分段观看频次</span>
              <VideoSegmentHeatmap
                segments={completedSegments}
                skippedSegments={skippedSegments}
                duration={duration}
                height={56}
              />
            </div>
            <div className="flex items-center gap-4 text-xs text-green-700">
              <span className="flex items-center gap-1">
                <span className="inline-block w-3 h-2 rounded-sm bg-green-500" aria-hidden="true" />
                已观看
              </span>
              <span className="flex items-center gap-1">
                <span className="inline-block w-3 h-2 rounded-sm bg-blue-500" aria-hidden="true" />
                重复观看
              </span>
              {skippedSegments.length > 0 && (
                <span className="flex items-center gap-1">
                  <span className="inline-block w-3 h-2 rounded-sm bg-amber-400" aria-hidden="true" />
                  跳过
                </span>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

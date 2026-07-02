'use client'

/**
 * UnifiedVideoPlayer — shared video player used across task pages and resource pages.
 *
 * Replaces VideoPlayer (simple Plyr wrapper) and the inline VideoPlayerSection in
 * resources/[id]/page.tsx with a richer implementation that includes:
 *  - HTML5 <video> with a lightweight custom controls overlay
 *  - WatchedHeatmap: canvas progress-bar style heatmap (orange for watched, amber for skipped)
 *  - KC timeline markers: vertical tick marks at kc timestamps with hover tooltips
 *  - Skip detection: forward seek >30 s → subtle banner "检测到跳过，AI 助手已记录"
 *  - xAPI tracking via /api/xapi/statements (never directly to Ralph LRS)
 *  - useReducedMotion() guard: disables heatmap animations and Framer Motion transitions
 *
 * Design sources:
 *   design/goals/E1-student-flow.md §场景4 (video tracking heatmap)
 *   design/platforms/ux/student-flow.md §视频任务
 *   educational-ux: heatmap not raw %, 4-color mastery dots, no spinner-bounce
 *   micro-interactions: pulse-opacity loading, no 3-dot bounce
 *
 * xAPI routing: POST /api/xapi/statements (Kong gateway → ralph-lrs)
 *   Token attached when available (public resource pages may be unauthenticated).
 */

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react'
import dynamic from 'next/dynamic'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { getAccessTokenClient } from '@/lib/auth/cookies'
import SkipRemediationModal from './SkipRemediationModal'
import type { HeatmapHotspot } from './VideoHeatmapMarkers'

// WatchedHeatmap — canvas-based segment bar. Dynamic to avoid SSR canvas issues.
const WatchedHeatmap = dynamic(() => import('@/components/video/WatchedHeatmap'), {
  ssr: false,
})

// VideoHeatmapMarkers — hotspot diamond markers overlay
const VideoHeatmapMarkers = dynamic(() => import('@/components/video/VideoHeatmapMarkers'), {
  ssr: false,
})

// ── Constants ─────────────────────────────────────────────────────────────────

/** Forward skip threshold that triggers the AI-recorded banner */
const SKIP_THRESHOLD_S = 30
/** xAPI progress throttle in ms */
const XAPI_THROTTLE_MS = 5_000
/** Auto-dismiss duration for skip banner in ms */
const SKIP_BANNER_DISMISS_MS = 5_000
/** Bucket width in seconds for watchedSegments tracking */
const BUCKET_S = 5

// ── Tween easing (system-initiated state changes) ─────────────────────────────
const TWEEN_DECEL = { type: 'tween', ease: [0, 0, 0.2, 1], duration: 0.2 } as const

// ── KC timeline prop type ─────────────────────────────────────────────────────

export interface KcTimelineItem {
  /** Time offset in seconds from video start */
  time: number
  /** Knowledge concept display name */
  kc_name: string
}

// ── Component props ───────────────────────────────────────────────────────────

export interface UnifiedVideoPlayerProps {
  /** Absolute or relative URL of the video (MP4 or HLS .m3u8) */
  src: string
  /**
   * Task ID — used as video_id in xAPI statements for task contexts.
   * Mutually exclusive with resourceId for intent, but both are optional.
   */
  taskId?: string
  /**
   * Resource ID — used as video_id in xAPI statements for resource contexts.
   * If neither taskId nor resourceId is provided, xAPI statements are skipped.
   */
  resourceId?: string
  /**
   * Course ID — required for skip remediation modal to fetch related KCs.
   */
  courseId?: string
  /** Optional KC timeline markers shown above the heatmap */
  kcTimeline?: KcTimelineItem[]
  /** Student ID for xAPI statements. If absent, statements are sent without student_id. */
  studentId?: string
  /** Optional CSS class for the outer wrapper */
  className?: string
  /** Optional callback when practice is recommended after skip detection */
  onPracticeRecommended?: (kcIds: string[]) => void
}

// ── xAPI helper ───────────────────────────────────────────────────────────────

type XapiVerb = 'played' | 'paused' | 'seeked' | 'completed' | 'progressed'

function sendXapi(
  verb: XapiVerb,
  videoId: string,
  timeFrom: number,
  timeTo: number,
  extra?: { watched_segments?: [number, number][]; student_id?: string },
): void {
  const token = getAccessTokenClient()
  fetch('/api/xapi/statements', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({
      video_id: videoId,
      verb,
      time_from: timeFrom,
      time_to: timeTo,
      timestamp: new Date().toISOString(),
      ...(extra ?? {}),
    }),
  }).catch(() => {
    // Silent — must never break playback
  })
}

// ── Bucket-based segment helpers ──────────────────────────────────────────────

/**
 * Convert the Set of 5-second bucket indices back into [start, end] pairs
 * so WatchedHeatmap can render them (it expects segment pairs, not bucket sets).
 */
function bucketsToSegments(buckets: Set<number>): [number, number][] {
  if (buckets.size === 0) return []
  const sorted = [...buckets].sort((a, b) => a - b)
  const out: [number, number][] = []
  let runStart = sorted[0]! * BUCKET_S
  let runEnd = runStart + BUCKET_S
  for (let i = 1; i < sorted.length; i++) {
    const bucket = sorted[i]!
    if (bucket === sorted[i - 1]! + 1) {
      runEnd = bucket * BUCKET_S + BUCKET_S
    } else {
      out.push([runStart, runEnd])
      runStart = bucket * BUCKET_S
      runEnd = runStart + BUCKET_S
    }
  }
  out.push([runStart, runEnd])
  return out
}

// ── Custom controls overlay ───────────────────────────────────────────────────

interface ControlsProps {
  playing: boolean
  currentTime: number
  duration: number
  muted: boolean
  volume: number
  onPlayPause: () => void
  onSeek: (t: number) => void
  onMuteToggle: () => void
  onVolumeChange: (v: number) => void
  onFullscreen: () => void
}

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

function CustomControls({
  playing,
  currentTime,
  duration,
  muted,
  volume,
  onPlayPause,
  onSeek,
  onMuteToggle,
  onVolumeChange,
  onFullscreen,
}: ControlsProps) {
  const progressPct = duration > 0 ? (currentTime / duration) * 100 : 0

  function handleProgressClick(e: React.MouseEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect()
    const pct = (e.clientX - rect.left) / rect.width
    onSeek(pct * duration)
  }

  function handleProgressKey(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'ArrowRight') onSeek(Math.min(duration, currentTime + 5))
    else if (e.key === 'ArrowLeft') onSeek(Math.max(0, currentTime - 5))
  }

  return (
    <div
      className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent px-3 pb-2 pt-6"
      aria-label="视频控制栏"
    >
      {/* Progress bar */}
      <div
        role="slider"
        aria-label="播放进度"
        aria-valuemin={0}
        aria-valuemax={Math.round(duration)}
        aria-valuenow={Math.round(currentTime)}
        aria-valuetext={`${formatTime(currentTime)} / ${formatTime(duration)}`}
        tabIndex={0}
        className="mb-2 h-1.5 w-full cursor-pointer rounded-full bg-white/30 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D97000]"
        onClick={handleProgressClick}
        onKeyDown={handleProgressKey}
      >
        <div
          className="h-full rounded-full bg-[#D97000] transition-none"
          style={{ width: `${progressPct}%` }}
          aria-hidden="true"
        />
      </div>

      {/* Bottom row */}
      <div className="flex items-center gap-3 text-white">
        {/* Play/pause */}
        <button
          type="button"
          onClick={onPlayPause}
          aria-label={playing ? '暂停' : '播放'}
          className="rounded p-1 hover:bg-white/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D97000]"
        >
          {playing ? (
            <svg width={16} height={16} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
              <rect x="3" y="2" width="4" height="12" rx="1" />
              <rect x="9" y="2" width="4" height="12" rx="1" />
            </svg>
          ) : (
            <svg width={16} height={16} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
              <path d="M4 2.5l10 5.5-10 5.5V2.5z" />
            </svg>
          )}
        </button>

        {/* Time */}
        <span className="text-xs tabular-nums text-white/80" aria-live="off">
          {formatTime(currentTime)} / {formatTime(duration)}
        </span>

        <div className="flex-1" />

        {/* Mute */}
        <button
          type="button"
          onClick={onMuteToggle}
          aria-label={muted ? '取消静音' : '静音'}
          className="rounded p-1 hover:bg-white/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D97000]"
        >
          {muted ? (
            <svg width={16} height={16} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
              <path d="M7 3L3 7H1v2h2l4 4V3zM12 6l-4 4M8 6l4 4" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" fill="none" />
            </svg>
          ) : (
            <svg width={16} height={16} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
              <path d="M7 3L3 7H1v2h2l4 4V3z" />
              <path d="M10 5.5a3 3 0 010 5M11.5 4a5 5 0 010 8" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" fill="none" />
            </svg>
          )}
        </button>

        {/* Volume */}
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={muted ? 0 : volume}
          onChange={(e) => onVolumeChange(parseFloat(e.target.value))}
          aria-label="音量"
          className="w-16 accent-[#D97000]"
        />

        {/* Fullscreen */}
        <button
          type="button"
          onClick={onFullscreen}
          aria-label="全屏"
          className="rounded p-1 hover:bg-white/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D97000]"
        >
          <svg width={16} height={16} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" aria-hidden="true">
            <path d="M2 5V2h3M11 2h3v3M14 11v3h-3M5 14H2v-3" />
          </svg>
        </button>
      </div>
    </div>
  )
}

// ── Main component ────────────────────────────────────────────────────────────

export default function UnifiedVideoPlayer({
  src,
  taskId,
  resourceId,
  courseId,
  kcTimeline = [],
  studentId,
  className = '',
  onPracticeRecommended,
}: UnifiedVideoPlayerProps) {
  const prefersReduced = useReducedMotion()
  const videoRef = useRef<HTMLVideoElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)

  // Detect touch/coarse pointer once on mount (SSR-safe)
  const [isTouchDevice, setIsTouchDevice] = useState(false)
  useEffect(() => {
    setIsTouchDevice(window.matchMedia('(pointer: coarse)').matches)
  }, [])

  // Playback state
  const [playing, setPlaying] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [muted, setMuted] = useState(false)
  const [volume, setVolume] = useState(1)
  const [controlsVisible, setControlsVisible] = useState(true)
  const controlsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Watched segments (bucket-based for efficient writes)
  const watchedBuckets = useRef<Set<number>>(new Set())
  const [segments, setSegments] = useState<[number, number][]>([])

  // Skip tracking
  const seekFromRef = useRef(0)
  const [skippedSegments, setSkippedSegments] = useState<[number, number][]>([])
  const [showSkipBanner, setShowSkipBanner] = useState(false)
  const skipBannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const skippedCountRef = useRef(0)

  // Skip remediation modal state
  const [skipModalOpen, setSkipModalOpen] = useState(false)
  const [lastSkipDelta, setLastSkipDelta] = useState(0)

  // Hotspot heatmap data (fetched once per resourceId)
  const [heatmapHotspots, setHeatmapHotspots] = useState<HeatmapHotspot[]>([])
  const [heatmapDuration, setHeatmapDuration] = useState(0)

  // xAPI throttle
  const lastXapiRef = useRef(0)

  // Fetch hotspot heatmap once per resourceId (only resource pages, not task pages)
  useEffect(() => {
    if (!resourceId) return
    const token = getAccessTokenClient()
    fetch(`/api/v1/videos/${resourceId}/heatmap`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
      .then(r => r.ok ? r.json() : null)
      .then((data: { hotspots?: HeatmapHotspot[]; duration_seconds?: number } | null) => {
        if (data?.hotspots && data.hotspots.length > 0) {
          setHeatmapHotspots(data.hotspots)
          setHeatmapDuration(data.duration_seconds ?? 0)
        }
      })
      .catch(() => {
        // Silent — heatmap is optional; must never break playback
      })
  }, [resourceId])

  // KC tooltip
  const [hoveredKcIndex, setHoveredKcIndex] = useState<number | null>(null)

  // Resolve the video_id for xAPI — taskId takes precedence over resourceId
  const videoId = taskId ?? resourceId ?? null

  // ── Auto-hide controls on inactivity ───────────────────────────────────────

  const showControls = useCallback(() => {
    setControlsVisible(true)
    if (controlsTimerRef.current) clearTimeout(controlsTimerRef.current)
    controlsTimerRef.current = setTimeout(() => {
      if (videoRef.current && !videoRef.current.paused) setControlsVisible(false)
    }, 2500)
  }, [])

  /** Touch tap handler: toggles controls then schedules auto-hide. */
  const handleContainerTap = useCallback(() => {
    setControlsVisible((prev) => {
      const next = !prev
      // When showing, schedule auto-hide only if the video is playing
      if (next) {
        if (controlsTimerRef.current) clearTimeout(controlsTimerRef.current)
        controlsTimerRef.current = setTimeout(() => {
          if (videoRef.current && !videoRef.current.paused) setControlsVisible(false)
        }, 3000)
      } else {
        if (controlsTimerRef.current) clearTimeout(controlsTimerRef.current)
      }
      return next
    })
  }, [])

  // ── Playback event handlers ────────────────────────────────────────────────

  useEffect(() => {
    const video = videoRef.current
    if (!video) return

    const onLoadedMetadata = () => setDuration(video.duration)
    const onPlay = () => {
      setPlaying(true)
      if (videoId && studentId) {
        sendXapi('played', videoId, video.currentTime, video.currentTime, { student_id: studentId })
      }
    }
    const onPause = () => {
      setPlaying(false)
      if (videoId && studentId) {
        sendXapi('paused', videoId, video.currentTime, video.currentTime, { student_id: studentId })
      }
    }
    const onSeeking = () => {
      seekFromRef.current = video.currentTime
    }
    const onSeeked = () => {
      const from = seekFromRef.current
      const to = video.currentTime
      const jump = to - from
      if (videoId && studentId) {
        sendXapi('seeked', videoId, from, to, { student_id: studentId })
      }
      // Forward skip detection
      if (jump > SKIP_THRESHOLD_S) {
        skippedCountRef.current += 1
        setSkippedSegments((prev) => [...prev, [from, to]])

        // Show banner for immediate feedback
        setShowSkipBanner(true)
        if (skipBannerTimerRef.current) clearTimeout(skipBannerTimerRef.current)
        skipBannerTimerRef.current = setTimeout(() => setShowSkipBanner(false), SKIP_BANNER_DISMISS_MS)

        // Show modal if courseId is available for remediation
        if (courseId && resourceId) {
          setLastSkipDelta(jump)
          setSkipModalOpen(true)
        }
      }
    }
    const onTimeUpdate = () => {
      const t = video.currentTime
      setCurrentTime(t)
      // Record current bucket
      const bucket = Math.floor(t / BUCKET_S)
      if (!watchedBuckets.current.has(bucket)) {
        watchedBuckets.current.add(bucket)
        setSegments(bucketsToSegments(watchedBuckets.current))
      }
      // xAPI progress throttle
      if (videoId && studentId) {
        const now = Date.now()
        if (now - lastXapiRef.current >= XAPI_THROTTLE_MS) {
          lastXapiRef.current = now
          sendXapi('progressed', videoId, t, t, { student_id: studentId })
        }
      }
    }
    const onEnded = () => {
      setPlaying(false)
      const finalSegments = bucketsToSegments(watchedBuckets.current)
      if (videoId && studentId) {
        sendXapi('completed', videoId, 0, video.duration, {
          student_id: studentId,
          watched_segments: finalSegments,
        })
      }
    }
    const onVolumeChange = () => {
      setMuted(video.muted)
      setVolume(video.volume)
    }

    video.addEventListener('loadedmetadata', onLoadedMetadata)
    video.addEventListener('play', onPlay)
    video.addEventListener('pause', onPause)
    video.addEventListener('seeking', onSeeking)
    video.addEventListener('seeked', onSeeked)
    video.addEventListener('timeupdate', onTimeUpdate)
    video.addEventListener('ended', onEnded)
    video.addEventListener('volumechange', onVolumeChange)

    return () => {
      video.removeEventListener('loadedmetadata', onLoadedMetadata)
      video.removeEventListener('play', onPlay)
      video.removeEventListener('pause', onPause)
      video.removeEventListener('seeking', onSeeking)
      video.removeEventListener('seeked', onSeeked)
      video.removeEventListener('timeupdate', onTimeUpdate)
      video.removeEventListener('ended', onEnded)
      video.removeEventListener('volumechange', onVolumeChange)
      if (controlsTimerRef.current) clearTimeout(controlsTimerRef.current)
      if (skipBannerTimerRef.current) clearTimeout(skipBannerTimerRef.current)
    }
  }, [videoId, studentId])

  // ── Control handlers ───────────────────────────────────────────────────────

  const handlePlayPause = useCallback(() => {
    const video = videoRef.current
    if (!video) return
    if (video.paused) void video.play()
    else video.pause()
    showControls()
  }, [showControls])

  const handleSeek = useCallback((t: number) => {
    const video = videoRef.current
    if (!video) return
    video.currentTime = t
    setCurrentTime(t)
    showControls()
  }, [showControls])

  const handleMuteToggle = useCallback(() => {
    const video = videoRef.current
    if (!video) return
    video.muted = !video.muted
  }, [])

  const handleVolumeChange = useCallback((v: number) => {
    const video = videoRef.current
    if (!video) return
    video.volume = v
    if (v > 0) video.muted = false
  }, [])

  const handleFullscreen = useCallback(() => {
    const container = containerRef.current
    if (!container) return
    if (document.fullscreenElement) {
      void document.exitFullscreen()
    } else {
      void container.requestFullscreen()
    }
  }, [])

  // Keyboard shortcut: Space = play/pause on the container
  const handleContainerKeyDown = useCallback(
    (e: KeyboardEvent<HTMLDivElement>) => {
      if (e.key === ' ' || e.key === 'k') {
        e.preventDefault()
        handlePlayPause()
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        handleSeek(Math.min(duration, currentTime + 5))
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault()
        handleSeek(Math.max(0, currentTime - 5))
      } else if (e.key === 'm') {
        e.preventDefault()
        handleMuteToggle()
      } else if (e.key === 'f') {
        e.preventDefault()
        handleFullscreen()
      }
    },
    [handlePlayPause, handleSeek, handleMuteToggle, handleFullscreen, duration, currentTime],
  )

  const watchedPct = duration > 0 ? Math.round((segments.reduce((acc, [s, e]) => acc + (e - s), 0) / duration) * 100) : 0

  const handleStartPractice = useCallback((kcIds: string[]) => {
    if (onPracticeRecommended) {
      onPracticeRecommended(kcIds)
    }
    setSkipModalOpen(false)
  }, [onPracticeRecommended])

  return (
    <div className={`flex flex-col gap-3 ${className}`}>
      {/* Video wrapper
          Mouse: pointer move/enter shows controls (auto-hides after 2.5s idle).
          Touch (coarse pointer): tap toggles controls; controls auto-hide after 3s.
          On touch, the tap does NOT immediately toggle playback — the user must
          tap the play/pause button inside the controls overlay (standard mobile UX). */}
      <div
        ref={containerRef}
        className="relative overflow-hidden rounded-lg bg-black focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D97000]"
        style={{ aspectRatio: '16/9' }}
        tabIndex={0}
        aria-label="视频播放器"
        onPointerMove={isTouchDevice ? undefined : showControls}
        onPointerEnter={isTouchDevice ? undefined : showControls}
        onKeyDown={handleContainerKeyDown}
        onClick={isTouchDevice ? handleContainerTap : handlePlayPause}
      >
        {/* HTML5 video element */}
        <video
          ref={videoRef}
          src={src}
          className="h-full w-full object-contain"
          preload="metadata"
          playsInline
          aria-label="视频内容"
          // Prevent the click from propagating to the container (handled above)
          onClick={(e) => e.stopPropagation()}
        />

        {/* Custom controls overlay */}
        <AnimatePresence>
          {controlsVisible && (
            <motion.div
              key="controls"
              initial={prefersReduced ? { opacity: 1 } : { opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={prefersReduced ? { opacity: 0 } : { opacity: 0 }}
              transition={TWEEN_DECEL}
              className="pointer-events-auto absolute inset-0"
              // Stop the overlay click from toggling play on the outer div
              onClick={(e) => e.stopPropagation()}
            >
              <CustomControls
                playing={playing}
                currentTime={currentTime}
                duration={duration}
                muted={muted}
                volume={volume}
                onPlayPause={handlePlayPause}
                onSeek={handleSeek}
                onMuteToggle={handleMuteToggle}
                onVolumeChange={handleVolumeChange}
                onFullscreen={handleFullscreen}
              />
            </motion.div>
          )}
        </AnimatePresence>

        {/* Big play button when paused and controls visible */}
        {!playing && controlsVisible && (
          <button
            type="button"
            aria-label="播放"
            onClick={(e) => { e.stopPropagation(); handlePlayPause() }}
            className="pointer-events-auto absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-black/50 p-4 text-white hover:bg-black/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D97000]"
          >
            <svg width={24} height={24} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M6 4l14 8-14 8V4z" />
            </svg>
          </button>
        )}
      </div>

      {/* Skip detection banner (system-initiated → tween) */}
      <AnimatePresence>
        {showSkipBanner && (
          <motion.div
            key="skip-banner"
            role="status"
            aria-live="polite"
            aria-atomic="true"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={TWEEN_DECEL}
            className="flex items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-800"
          >
            <span>检测到跳过，AI 助手已记录</span>
            <button
              type="button"
              onClick={() => setShowSkipBanner(false)}
              aria-label="关闭提示"
              className="shrink-0 rounded text-amber-500 hover:text-amber-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
            >
              <svg width={14} height={14} viewBox="0 0 14 14" fill="currentColor" aria-hidden="true">
                <path d="M3 3l8 8M11 3l-8 8" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" />
              </svg>
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Heatmap + KC timeline */}
      {duration > 0 && (
        <div>
          {/* Watched % label */}
          <div className="mb-1 flex items-center justify-between">
            <span className="text-xs text-neutral-500">观看进度</span>
            <span className="text-xs font-medium text-neutral-700 tabular-nums">{watchedPct}%</span>
          </div>

          {/* WatchedHeatmap — orange/green for watched, amber for skipped */}
          <WatchedHeatmap
            segments={segments}
            skippedSegments={skippedSegments}
            duration={duration}
            height={8}
          />

          {/* Hotspot markers — only rendered when heatmap data is available */}
          {heatmapHotspots.length > 0 && (
            <VideoHeatmapMarkers
              hotspots={heatmapHotspots}
              duration={heatmapDuration > 0 ? heatmapDuration : duration}
              playing={playing}
              onSeek={handleSeek}
              onPause={() => { videoRef.current?.pause() }}
            />
          )}

          {/* KC timeline markers */}
          {kcTimeline.length > 0 && (
            <div
              className="relative mt-1.5 h-6"
              role="list"
              aria-label="知识点时间轴标注"
            >
              {kcTimeline.map((item, i) => {
                const position = duration > 0 ? item.time / duration : 0
                const isHovered = hoveredKcIndex === i
                return (
                  <div
                    key={i}
                    role="listitem"
                    className="absolute top-0 -translate-x-1/2"
                    style={{ left: `${Math.min(Math.max(position * 100, 1), 99)}%` }}
                  >
                    {/* Tick mark — wider hit area (px-2 py-0.5) around the 1px visual spine.
                        Mouse: hover shows tooltip; click seeks to KC time.
                        Touch: first tap shows tooltip; second tap (or tap on tick when
                        tooltip already open) seeks to KC time. */}
                    <button
                      type="button"
                      aria-label={`知识点：${item.kc_name} (${formatTime(item.time)})${isHovered ? '' : '，点击查看详情'}`}
                      aria-expanded={isHovered}
                      aria-haspopup="true"
                      aria-describedby={isHovered ? `uvp-kc-tooltip-${i}` : undefined}
                      className="flex items-center justify-center px-2 py-0.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D97000]"
                      onPointerEnter={() => setHoveredKcIndex(i)}
                      onPointerLeave={() => setHoveredKcIndex(null)}
                      onFocus={() => setHoveredKcIndex(i)}
                      onBlur={() => setHoveredKcIndex(null)}
                      onClick={(e) => {
                        e.stopPropagation()
                        if (isTouchDevice && hoveredKcIndex !== i) {
                          // First touch tap: show tooltip, don't seek yet
                          setHoveredKcIndex(i)
                        } else {
                          // Mouse click or second touch tap: seek to KC time
                          setHoveredKcIndex(null)
                          handleSeek(item.time)
                        }
                      }}
                    >
                      <span
                        className={`block h-3 w-0.5 rounded-full transition-colors ${isHovered ? 'bg-[#D97000]' : 'bg-[#D97000]/70'}`}
                        aria-hidden="true"
                      />
                    </button>
                    {/* Tooltip */}
                    <AnimatePresence>
                      {isHovered && (
                        <motion.div
                          initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 4 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 4 }}
                          transition={{ type: 'tween', ease: 'easeOut', duration: 0.12 }}
                          role="tooltip"
                          id={`uvp-kc-tooltip-${i}`}
                          className="absolute top-5 left-1/2 z-20 w-max max-w-[150px] -translate-x-1/2 rounded bg-neutral-800 px-2 py-1 text-xs text-white shadow-lg pointer-events-none"
                        >
                          <p className="truncate font-medium">{item.kc_name}</p>
                          <p className="text-neutral-300">{formatTime(item.time)}</p>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                )
              })}
            </div>
          )}

          {/* Legend */}
          <div className="mt-1 flex items-center gap-3 text-xs text-neutral-400">
            <span className="flex items-center gap-1">
              <span className="inline-block h-2 w-3 rounded-sm bg-green-500" aria-hidden="true" />
              已观看
            </span>
            {skippedSegments.length > 0 && (
              <span className="flex items-center gap-1">
                <span className="inline-block h-2 w-3 rounded-sm bg-amber-400" aria-hidden="true" />
                跳过 ({skippedCountRef.current} 次)
              </span>
            )}
          </div>
        </div>
      )}

      {/* Skip Remediation Modal */}
      {courseId && resourceId && (
        <SkipRemediationModal
          isOpen={skipModalOpen}
          onClose={() => setSkipModalOpen(false)}
          resourceId={resourceId}
          courseId={courseId}
          skippedSeconds={lastSkipDelta}
          onStartPractice={handleStartPractice}
        />
      )}
    </div>
  )
}

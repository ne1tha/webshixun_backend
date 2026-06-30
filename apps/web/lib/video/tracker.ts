import type { PlyrInstance } from 'plyr-react'
import { getAccessTokenClient } from '@/lib/auth/cookies'

const THROTTLE_MS = 5000

export interface TrackerHandle {
  cleanup: () => void
  getSegments: () => [number, number][]
}

export interface SkipDetectionCallbacks {
  onCompleted?: (watchedSegments: [number, number][]) => void
  onSkipDetected?: (skippedSeconds: number, fromTime: number, toTime: number) => void
}

export function attachTracking(
  player: PlyrInstance,
  resourceId: string,
  studentId: string,
  /** Optional callbacks for video events */
  callbacks?: SkipDetectionCallbacks,
): TrackerHandle {
  let lastSent = 0
  let seekFrom = 0
  let segStart: number | null = null
  const segments: [number, number][] = []

  const SKIP_THRESHOLD_SECONDS = 30

  function send(
    verb: 'played' | 'paused' | 'seeked' | 'completed' | 'progressed',
    timeFrom: number,
    timeTo: number,
    /** Extra fields — only used for 'completed' to carry watchedSegments */
    extra?: { watched_segments?: [number, number][] },
  ): void {
    const token = getAccessTokenClient()
    fetch('/api/xapi/statements', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        student_id: studentId,
        video_id: resourceId,
        verb,
        time_from: timeFrom,
        time_to: timeTo,
        timestamp: new Date().toISOString(),
        ...(extra ?? {}),
      }),
    }).catch(() => { /* silent — must not break playback */ })
  }

  const onPlay = () => {
    segStart = player.currentTime
    send('played', player.currentTime, player.currentTime)
  }
  const onSeeking = () => { seekFrom = player.currentTime }
  const onSeeked = () => {
    const seekDelta = player.currentTime - seekFrom
    send('seeked', seekFrom, player.currentTime)

    // Detect forward seeks greater than threshold
    if (seekDelta > SKIP_THRESHOLD_SECONDS) {
      callbacks?.onSkipDetected?.(seekDelta, seekFrom, player.currentTime)
    }
  }
  const onPause = () => {
    if (segStart !== null) { segments.push([segStart, player.currentTime]); segStart = null }
    send('paused', player.currentTime, player.currentTime)
  }
  const onTimeUpdate = () => {
    const now = Date.now()
    if (now - lastSent < THROTTLE_MS) return
    lastSent = now
    send('progressed', player.currentTime, player.currentTime)
  }
  const onEnded = () => {
    if (segStart !== null) { segments.push([segStart, player.duration]); segStart = null }
    // Include watchedSegments in the completed event payload for the backend to persist
    // and for the frontend to render the final heatmap.
    const finalSegments: [number, number][] = [...segments]
    send('completed', 0, player.duration, { watched_segments: finalSegments })
    callbacks?.onCompleted?.(finalSegments)
  }

  player.on('play', onPlay)
  player.on('seeking', onSeeking)
  player.on('seeked', onSeeked)
  player.on('pause', onPause)
  player.on('timeupdate', onTimeUpdate)
  player.on('ended', onEnded)

  return {
    cleanup: () => {
      player.off('play', onPlay)
      player.off('seeking', onSeeking)
      player.off('seeked', onSeeked)
      player.off('pause', onPause)
      player.off('timeupdate', onTimeUpdate)
      player.off('ended', onEnded)
    },
    getSegments: () => [...segments],
  }
}


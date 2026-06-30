'use client'

import { useEffect, useState, useRef, useCallback } from 'react'

interface Props {
  durationMinutes: number
  sessionId: string
  studentId: string
  currentCode: string
  onPhaseEnd: () => void
  /** Called every second with the current remaining seconds. Used by parent to
   *  build a dynamic disabled reason on the submit button. */
  onTick?: (remainingSecs: number) => void
}

function pad(n: number) {
  return String(n).padStart(2, '0')
}

function fmt(secs: number) {
  const m = Math.floor(secs / 60)
  const s = secs % 60
  return `${pad(m)}:${pad(s)}`
}

export default function AntiCopilotTimer({ durationMinutes, sessionId, studentId, currentCode, onPhaseEnd, onTick }: Props) {
  const totalSecs = durationMinutes * 60
  const [remaining, setRemaining] = useState(totalSecs)
  const [toast, setToast] = useState(false)
  const firedRef = useRef(false)
  // aria-live announcement: only updated at key milestones, not every second.
  // Per student-flow.md §3.7: aria-atomic="true" prevents per-second word-by-word
  // screen reader announcement. This separate buffer fires only at phase change and
  // last-30-seconds threshold so assistive tech is not flooded.
  const [ariaAnnouncement, setAriaAnnouncement] = useState('')
  const last30FiredRef = useRef(false)

  useEffect(() => {
    if (remaining <= 0) return
    const id = setInterval(() => {
      setRemaining((r) => {
        const next = r - 1
        onTick?.(next)
        return next
      })
    }, 1000)
    return () => clearInterval(id)
  }, [remaining, onTick])

  // Announce last-30-seconds threshold once
  useEffect(() => {
    if (remaining === 30 && !last30FiredRef.current) {
      last30FiredRef.current = true
      setAriaAnnouncement('独立思考阶段还剩 30 秒')
    }
  }, [remaining])

  useEffect(() => {
    if (remaining <= 0 && !firedRef.current) {
      firedRef.current = true
      setToast(true)
      setAriaAnnouncement('独立思考阶段结束，进入引导阶段')
      onPhaseEnd()
      setTimeout(() => setToast(false), 3000)
    }
  }, [remaining, onPhaseEnd])

  const requestHint = useCallback(async () => {
    await fetch(`/api/lms/anti-copilot/${sessionId}/request-hint`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ student_id: studentId, current_code: currentCode, question: '请给我提示' }),
    })
  }, [sessionId, studentId, currentCode])

  const pct = remaining / totalSecs
  // green → yellow → orange via hue: 120 at full, 0 at empty
  const hue = Math.round(pct * 120)
  const strokeColor = `hsl(${hue}, 80%, 45%)`
  const r = 44
  const circ = 2 * Math.PI * r
  const dash = pct * circ

  const submitDisabled = remaining > totalSecs - 30
  const showHint = remaining <= totalSecs - 5 * 60 && remaining > 0

  return (
    <div className="flex flex-col items-center gap-3">
      {/* Visually-hidden aria-live region: announces only at key milestones (phase change, last 30s).
          aria-atomic="true" prevents screen readers from announcing partial text updates.
          The visible timer below is aria-hidden to avoid per-second word-by-word TTS.
          Design source: student-flow.md §3.7 */}
      <div
        aria-live="polite"
        aria-atomic="true"
        className="sr-only"
      >
        {ariaAnnouncement}
      </div>

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-4 right-4 z-50 rounded bg-orange-500 px-4 py-2 text-sm text-white shadow"
        >
          进入引导阶段
        </div>
      )}

      <div className="relative inline-flex items-center justify-center">
        {/* aria-hidden: visuals only — screen readers use the sr-only aria-live buffer above */}
        <svg width={100} height={100} className="-rotate-90" aria-hidden>
          <circle cx={50} cy={50} r={r} fill="none" stroke="#e5e7eb" strokeWidth={8} />
          <circle
            cx={50}
            cy={50}
            r={r}
            fill="none"
            stroke={strokeColor}
            strokeWidth={8}
            strokeDasharray={`${dash} ${circ}`}
            strokeLinecap="round"
            style={{ transition: 'stroke-dasharray 1s linear, stroke 1s linear' }}
          />
        </svg>
        {/* aria-hidden: time display is purely visual; assistive tech uses the polite buffer */}
        <span className="absolute text-sm font-mono font-semibold tabular-nums" aria-hidden="true">
          {fmt(remaining)}
        </span>
      </div>

      <p className="text-xs text-neutral-500">专注解题，计时中</p>

      {showHint && remaining > 0 && (
        <button
          type="button"
          onClick={requestHint}
          className="rounded border border-orange-500 px-3 py-1 text-xs text-orange-600 hover:bg-orange-50"
        >
          需要提示
        </button>
      )}

      {submitDisabled && remaining > 0 && (
        <p className="text-xs text-neutral-400">
          还需 {fmt(remaining - (totalSecs - 30))} 专注思考
        </p>
      )}
    </div>
  )
}

export { fmt as fmtTime }
export type { Props as AntiCopilotTimerProps }

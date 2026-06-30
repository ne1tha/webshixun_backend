'use client'

/**
 * EnrollButton — client component used in (public)/courses/[id]/page.tsx
 *
 * Shows a "立即报名" button. On click, calls POST /api/lms/courses/{id}/enroll.
 * On success, redirects to /courses/{id}/progress so the student lands in the app shell.
 * Handles already_enrolled gracefully (just redirects).
 *
 * API contract: lms-api.yaml  /courses/{course_id}/enroll  POST
 * Response: { enrolled: boolean, already_enrolled: boolean, enrolled_at: string }
 *
 * Motion: spring (user-gesture-driven).
 * WCAG: aria-busy, aria-disabled on loading state.
 */

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { motion, useReducedMotion } from 'framer-motion'
import { lmsApi } from '@/lib/api/lms'

const SPRING = { type: 'spring', stiffness: 400, damping: 28 } as const

type EnrollState = 'idle' | 'loading' | 'success' | 'error'

export default function EnrollButton({
  courseId,
  courseName,
}: {
  courseId: string
  courseName: string
}) {
  const router = useRouter()
  const prefersReduced = useReducedMotion()
  const [state, setState] = useState<EnrollState>('idle')
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  async function handleEnroll() {
    if (state === 'loading') return
    setState('loading')
    setErrorMsg(null)
    try {
      const result = await lmsApi.enrollCourse(courseId)
      if (result.enrolled || result.already_enrolled) {
        setState('success')
        // Brief success flash before redirect
        setTimeout(() => {
          router.push(`/courses/${courseId}/progress`)
        }, 600)
      } else {
        setState('error')
        setErrorMsg('报名失败，请稍后重试')
      }
    } catch (e) {
      setState('error')
      const status = (e as { status?: number }).status
      if (status === 409) {
        setErrorMsg('该课程暂不开放报名')
      } else if (status === 401) {
        // Token expired mid-session — redirect to login
        router.push(`/auth/login?next=/courses/${courseId}`)
      } else {
        setErrorMsg('报名失败，请稍后重试')
      }
    }
  }

  const isLoading = state === 'loading'
  const isSuccess = state === 'success'

  const btnLabel = isLoading
    ? '报名中…'
    : isSuccess
    ? '报名成功，跳转中…'
    : '立即报名'

  const btn = (
    <button
      type="button"
      onClick={() => void handleEnroll()}
      disabled={isLoading || isSuccess}
      aria-busy={isLoading}
      aria-disabled={isLoading || isSuccess}
      aria-label={`报名课程：${courseName}`}
      className={[
        'rounded border px-4 py-2 text-sm font-medium transition-colors',
        isSuccess
          ? 'border-green-600 bg-green-600 text-white'
          : 'border-[#D97000] bg-[#D97000] text-white hover:bg-[#b85f00]',
        (isLoading || isSuccess) ? 'cursor-not-allowed opacity-80' : '',
      ].join(' ')}
    >
      {isLoading ? (
        <span className="flex items-center gap-2">
          {/* Pulsing opacity — no spinner bounce per micro-interactions guideline */}
          <span
            className="inline-block h-3.5 w-3.5 rounded-full bg-white/70"
            style={{ animation: 'pulse 1.4s ease-in-out infinite' }}
            aria-hidden="true"
          />
          报名中…
        </span>
      ) : (
        btnLabel
      )}
    </button>
  )

  return (
    <div>
      {prefersReduced ? (
        btn
      ) : (
        <motion.div
          whileTap={{ scale: 0.96 }}
          transition={SPRING}
          style={{ display: 'inline-block' }}
        >
          {btn}
        </motion.div>
      )}
      {state === 'error' && errorMsg && (
        <p
          role="alert"
          aria-live="assertive"
          className="mt-2 text-xs text-red-600"
        >
          {errorMsg}
        </p>
      )}
    </div>
  )
}

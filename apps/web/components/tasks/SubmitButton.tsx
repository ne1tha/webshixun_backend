'use client'

import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { Check } from 'lucide-react'

type SubmitState = 'idle' | 'submitted' | 'grading' | 'graded' | 'returned' | 'failed'

interface Props {
  state: SubmitState
  disabled?: boolean
  disabledReason?: string | undefined
  failReason?: string | undefined
  returnedFeedback?: string | undefined
  onSubmit: () => void
  onRetry: () => void
  /** Optional: shown as a secondary CTA in the failed state to let the student
   *  navigate to the submission history panel. Useful for grading-timeout failures
   *  where the submission may still complete asynchronously. */
  onViewHistory?: () => void
}

const variants = {
  enter: { opacity: 0, y: 6 },
  center: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -6 },
}

export default function SubmitButton({ state, disabled, disabledReason, failReason, returnedFeedback, onSubmit, onRetry, onViewHistory }: Props) {
  const prefersReduced = useReducedMotion()
  // State change transitions are system-initiated → tween
  const tweenTransition = prefersReduced ? { duration: 0 } : { duration: 0.15 }
  // User-gesture tap → spring (per project constraint)
  const springTap = prefersReduced ? {} : { whileTap: { scale: 0.95 }, transition: { type: 'spring' as const, stiffness: 420, damping: 20 } }

  return (
    <div className="relative flex items-center gap-3">
      <div className="relative" title={disabled ? disabledReason : undefined}>
        <AnimatePresence mode="wait" initial={false}>
          {state === 'idle' && (
            <motion.button
              key="idle"
              type="button"
              onClick={onSubmit}
              disabled={disabled}
              variants={variants}
              initial="enter"
              animate="center"
              exit="exit"
              transition={tweenTransition}
              layout
              {...(disabled ? {} : springTap)}
              className="rounded bg-orange-600 px-5 py-2 text-sm font-medium text-white hover:bg-orange-700 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              提交作业
            </motion.button>
          )}

          {state === 'submitted' && (
            <motion.button
              key="submitted"
              type="button"
              disabled
              variants={variants}
              initial="enter"
              animate="center"
              exit="exit"
              transition={tweenTransition}
              layout
              className="flex items-center gap-2 rounded bg-orange-400 px-5 py-2 text-sm font-medium text-white"
            >
              <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" aria-hidden />
              提交中
            </motion.button>
          )}

          {state === 'grading' && (
            <motion.div
              key="grading"
              variants={variants}
              initial="enter"
              animate="center"
              exit="exit"
              transition={tweenTransition}
              layout
              className="flex flex-col gap-1"
            >
              <div className="rounded bg-blue-100 px-5 py-2 text-sm font-medium text-blue-700">
                批改中
              </div>
              <div className="h-1 w-full overflow-hidden rounded-full bg-blue-100">
                {prefersReduced ? (
                  /* Static fallback — no animation when user prefers reduced motion */
                  <div className="h-full bg-blue-400 rounded-full" style={{ width: '60%' }} />
                ) : (
                  <div className="h-full bg-blue-500 animate-[progress_2s_ease-in-out_infinite]" style={{ width: '60%' }} />
                )}
              </div>
            </motion.div>
          )}

          {state === 'graded' && (
            <motion.div
              key="graded"
              variants={variants}
              initial="enter"
              animate="center"
              exit="exit"
              transition={tweenTransition}
              layout
              className="rounded bg-green-100 px-5 py-2 text-sm font-medium text-green-700"
            >
              <span className="inline-flex items-center gap-1">
                已批改
                <Check className="h-4 w-4" aria-hidden="true" />
              </span>
            </motion.div>
          )}

          {state === 'returned' && (
            <motion.div
              key="returned"
              variants={variants}
              initial="enter"
              animate="center"
              exit="exit"
              transition={tweenTransition}
              layout
              className="flex flex-col gap-1"
            >
              <div className="rounded bg-blue-100 px-5 py-2 text-sm font-medium text-blue-700">
                已返还 — 查看反馈
              </div>
              {returnedFeedback && (
                <p className="text-xs text-neutral-500 max-w-xs leading-snug">{returnedFeedback}</p>
              )}
            </motion.div>
          )}

          {state === 'failed' && (
            <motion.div
              key="failed"
              variants={variants}
              initial="enter"
              animate="center"
              exit="exit"
              transition={tweenTransition}
              layout
              className="flex flex-col gap-2"
            >
              <div className="flex items-center gap-2 flex-wrap">
                <span className="rounded bg-red-100 px-3 py-2 text-sm text-red-600">
                  {failReason ?? '提交失败'}
                </span>
                <button
                  type="button"
                  onClick={onRetry}
                  className="rounded border border-red-400 px-3 py-2 text-sm text-red-600 hover:bg-red-50"
                >
                  重试
                </button>
              </div>
              {onViewHistory && (
                <button
                  type="button"
                  onClick={onViewHistory}
                  className="self-start rounded border border-neutral-300 bg-white px-3 py-1.5 text-xs text-neutral-600 hover:bg-neutral-50 transition-colors"
                >
                  查看提交历史 →
                </button>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <style jsx global>{`
        @keyframes progress {
          0% { transform: translateX(-100%); }
          100% { transform: translateX(200%); }
        }
      `}</style>
    </div>
  )
}

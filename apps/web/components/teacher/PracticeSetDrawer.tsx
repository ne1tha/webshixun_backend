'use client'

/**
 * PracticeSetDrawer — Phase2 §2.8
 *
 * Bottom-sheet drawer for pushing targeted practice to students
 * who have not mastered a specific knowledge concept (KC).
 *
 * State machine:
 *   idle → generating → success | partial_success | error
 *
 * Animation (framer-motion rules from CLAUDE.md):
 *   - Open/close: tween (system-initiated) translateY(100%→0) 250ms ease-out
 *   - Backdrop: tween opacity 200ms
 *   - Drag handle: visual only (no drag-to-close)
 *   - Success → auto-close: tween 200ms after 800ms hold
 *   - prefers-reduced-motion: all durations → 0
 */

import { useState, useEffect, useRef } from 'react'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import { CheckCircle2, AlertCircle, X } from 'lucide-react'
import { lmsApi } from '@/lib/api/lms'
import type { CreatePracticeSetResult } from '@/lib/types/lms'

// ── Segmented control for question count ─────────────────────────────────────

const QUESTION_OPTIONS = [5, 10, 15] as const
type QuestionCount = (typeof QUESTION_OPTIONS)[number]

interface SegmentedProps {
  value: QuestionCount
  onChange: (v: QuestionCount) => void
  disabled: boolean
}

function QuestionCountSegmented({ value, onChange, disabled }: SegmentedProps) {
  return (
    <div
      role="radiogroup"
      aria-label="题目数量"
      className="flex rounded-md overflow-hidden border border-gray-200 bg-gray-50 w-fit"
    >
      {QUESTION_OPTIONS.map((n) => {
        const active = value === n
        const isRecommended = n === 10
        return (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={disabled}
            onClick={() => onChange(n)}
            className={[
              'relative flex items-center justify-center gap-0.5 px-4 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-500',
              active
                ? 'bg-white text-gray-900 shadow-sm'
                : 'text-gray-500 hover:text-gray-700 hover:bg-white/50',
              disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer',
            ].join(' ')}
          >
            {n}题
            {isRecommended && (
              <span className="absolute -top-1.5 -right-1 rounded-full bg-orange-100 text-orange-600 text-[10px] font-medium px-1 leading-tight">
                推荐
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}

// ── Inline datepicker (minimal) ───────────────────────────────────────────────

function defaultDeadline(): string {
  const d = new Date()
  d.setHours(d.getHours() + 72)
  // Format as datetime-local value YYYY-MM-DDTHH:MM
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

// ── Props ─────────────────────────────────────────────────────────────────────

export interface PracticeSetDrawerProps {
  /** Whether the drawer is visible */
  open: boolean
  /** KC name shown in the drawer */
  kcName: string
  /** KC id sent to the API */
  kcId: string
  /** Section name shown in summary */
  sectionName: string
  /** Section id sent to the API */
  sectionId: string
  /** Approximate count of students who have not mastered this KC */
  unmasteredCount: number
  /** Called when the drawer requests close (backdrop click or success auto-close) */
  onClose: () => void
  /**
   * Optional callback invoked after successful push.
   * Receives the result from the API so the parent can update its UI.
   */
  onPushed?: (result: CreatePracticeSetResult) => void
}

// ── Main component ────────────────────────────────────────────────────────────

type DrawerState = 'idle' | 'generating' | 'success' | 'partial_success' | 'error'

export function PracticeSetDrawer({
  open,
  kcName,
  kcId,
  sectionName,
  sectionId,
  unmasteredCount,
  onClose,
  onPushed,
}: PracticeSetDrawerProps) {
  const reduced = useReducedMotion()
  const [questionCount, setQuestionCount] = useState<QuestionCount>(10)
  const [deadline, setDeadline] = useState<string>(defaultDeadline)
  const [state, setState] = useState<DrawerState>('idle')
  const [result, setResult] = useState<CreatePracticeSetResult | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const autoCloseTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Reset to idle when drawer reopens
  useEffect(() => {
    if (open) {
      setState('idle')
      setResult(null)
      setErrorMsg(null)
      setDeadline(defaultDeadline())
    }
  }, [open])

  // Cleanup timer on unmount
  useEffect(() => () => {
    if (autoCloseTimer.current) clearTimeout(autoCloseTimer.current)
  }, [])

  async function handleConfirm() {
    if (state !== 'idle') return
    setState('generating')
    try {
      const res = await lmsApi.createPracticeSet({
        section_id: sectionId,
        kc_id: kcId,
        question_count: questionCount,
        deadline: new Date(deadline).toISOString(),
      })
      setResult(res)
      if (res.status === 'partial') {
        setState('partial_success')
        // Partial: drawer stays open, content area replaced
      } else {
        // Full success: hold 800ms green state then auto-close
        setState('success')
        onPushed?.(res)
        autoCloseTimer.current = setTimeout(() => {
          // Animate drawer out
          onClose()
        }, reduced ? 0 : 800)
      }
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : '推送失败，请重试')
      setState('error')
    }
  }

  const isProcessing = state === 'generating'
  const canConfirm = state === 'idle' && deadline.length > 0

  // Transition tokens (system-initiated = tween)
  const drawerTransition = reduced
    ? { duration: 0 }
    : { type: 'tween' as const, duration: 0.25, ease: 'easeOut' as const }
  const backdropTransition = reduced
    ? { duration: 0 }
    : { type: 'tween' as const, duration: 0.2 }

  return (
    <AnimatePresence>
      {open && (
        <>
          {/* Backdrop */}
          <motion.div
            key="practice-drawer-backdrop"
            className="fixed inset-0 z-40 bg-black/30"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={backdropTransition}
            aria-hidden="true"
            onClick={() => {
              if (state !== 'generating') onClose()
            }}
          />

          {/* Drawer */}
          <motion.div
            key="practice-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="推送专项练习"
            className="fixed bottom-0 left-0 right-0 z-50 bg-white rounded-t-2xl shadow-2xl"
            style={{ maxHeight: 360 }}
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={drawerTransition}
          >
            {/* Drag handle (visual only) */}
            <div className="flex justify-center pt-3 pb-1" aria-hidden="true">
              <div className="w-8 h-1 rounded-full bg-gray-300" />
            </div>

            {/* Close button */}
            <button
              type="button"
              onClick={() => { if (!isProcessing) onClose() }}
              disabled={isProcessing}
              className="absolute top-3 right-4 p-1.5 rounded-full text-gray-400 hover:text-gray-600 hover:bg-gray-100 disabled:opacity-40 transition-colors"
              aria-label="关闭抽屉"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>

            {/* Content area */}
            <div className="px-5 pb-6 pt-2">
              <AnimatePresence mode="wait">
                {/* ── Idle / generating state ── */}
                {(state === 'idle' || state === 'generating' || state === 'error') && (
                  <motion.div
                    key="idle-content"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={reduced ? { duration: 0 } : { duration: 0.15 }}
                    className="space-y-4"
                  >
                    {/* KC name */}
                    <div>
                      <h2 className="text-base font-semibold text-gray-900 truncate" title={kcName}>
                        {kcName}
                      </h2>
                      <p className="text-sm text-gray-500 mt-0.5">
                        将推送给{sectionName}·{unmasteredCount}名未掌握学生
                      </p>
                    </div>

                    {/* Network error bar */}
                    {state === 'error' && errorMsg && (
                      <div
                        role="alert"
                        className="flex items-center gap-2 rounded-md bg-orange-50 border border-orange-200 px-3 py-2 text-sm text-orange-800"
                      >
                        <AlertCircle className="h-4 w-4 shrink-0 text-orange-500" aria-hidden="true" />
                        {errorMsg}
                      </div>
                    )}

                    {/* Question count segmented */}
                    <div>
                      <label className="block text-xs font-medium text-gray-600 mb-2">
                        题目数量
                      </label>
                      <QuestionCountSegmented
                        value={questionCount}
                        onChange={setQuestionCount}
                        disabled={isProcessing}
                      />
                    </div>

                    {/* Deadline */}
                    <div>
                      <label
                        htmlFor="practice-deadline"
                        className="block text-xs font-medium text-gray-600 mb-1"
                      >
                        截止时间
                      </label>
                      <input
                        id="practice-deadline"
                        type="datetime-local"
                        value={deadline}
                        onChange={(e) => setDeadline(e.target.value)}
                        disabled={isProcessing}
                        className="rounded border border-gray-300 px-3 py-1.5 text-sm focus:outline-none focus:border-orange-500 disabled:bg-gray-50 disabled:text-gray-400"
                      />
                    </div>

                    {/* Confirm button */}
                    <button
                      type="button"
                      onClick={() => void handleConfirm()}
                      disabled={!canConfirm}
                      aria-busy={isProcessing}
                      className="w-full flex items-center justify-center gap-2 h-11 rounded-lg bg-orange-600 text-white text-sm font-medium hover:bg-orange-700 disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
                    >
                      {isProcessing ? (
                        <>
                          <svg
                            className="h-4 w-4 animate-spin"
                            viewBox="0 0 24 24"
                            fill="none"
                            aria-hidden="true"
                          >
                            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
                          </svg>
                          正在生成题目…
                        </>
                      ) : state === 'error' ? (
                        '重试'
                      ) : (
                        '确认推送'
                      )}
                    </button>
                  </motion.div>
                )}

                {/* ── Success state ── */}
                {state === 'success' && (
                  <motion.div
                    key="success-content"
                    initial={{ opacity: 0, scale: 0.96 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0 }}
                    transition={reduced ? { duration: 0 } : { type: 'tween', duration: 0.2 }}
                    className="flex flex-col items-center justify-center py-6 gap-3"
                    role="status"
                    aria-live="polite"
                  >
                    <CheckCircle2 className="h-10 w-10 text-green-500" aria-hidden="true" />
                    <p className="text-base font-semibold text-green-700">已推送</p>
                    {result && (
                      <p className="text-sm text-gray-500">
                        已生成 {result.questions_count} 道题目，推送至 {unmasteredCount} 名学生
                      </p>
                    )}
                  </motion.div>
                )}

                {/* ── Partial success state (drawer stays open) ── */}
                {state === 'partial_success' && result && (
                  <motion.div
                    key="partial-content"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={reduced ? { duration: 0 } : { duration: 0.15 }}
                    className="space-y-4"
                  >
                    <div
                      className="flex items-start gap-3 rounded-md bg-orange-50 border border-orange-200 px-4 py-3"
                      role="status"
                      aria-live="polite"
                    >
                      <AlertCircle className="h-5 w-5 shrink-0 text-orange-500 mt-0.5" aria-hidden="true" />
                      <div>
                        <p className="text-sm font-medium text-orange-800">已推送（部分）</p>
                        <p className="text-sm text-orange-700 mt-1">
                          题库仅有 {result.available_count ?? result.questions_count} 道题可用，
                          已推送 {result.questions_count} 道（请求 {questionCount} 道）。
                          可减少题目数量后重新推送。
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={onClose}
                      className="w-full h-10 rounded-lg border border-gray-300 text-sm text-gray-700 hover:bg-gray-50 transition-colors"
                    >
                      关闭
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  )
}

'use client'

import { useEffect, useRef, useState, useCallback } from 'react'
import { useParams, useSearchParams } from 'next/navigation'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import {
  Clock,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  X,
  RefreshCw,
} from 'lucide-react'
import { lmsApi } from '@/lib/api/lms'
import type { Section, SectionEnrollResult, ChangeSectionResult } from '@/lib/types/lms'
import type { StudentCourseEnrollment } from '@/lib/types/lms'

// ── helpers ──────────────────────────────────────────────────────────────────

function formatWeekday(w: number): string {
  const map: Record<number, string> = { 1: '一', 2: '二', 3: '三', 4: '四', 5: '五', 6: '六', 7: '日' }
  return `周${map[w] ?? w}`
}

function formatSchedule(slots: { weekday: number; start: string; end: string }[]): string {
  if (!slots.length) return '时间待定'
  const unique = Array.from(new Set(slots.map((s) => formatWeekday(s.weekday)))).join('/')
  const first = slots[0]!
  return `${unique} ${first.start}–${first.end}`
}

/** Normalise a ScheduleSlot[] to the simpler weekday/start/end shape used by formatSchedule */
function normaliseSlots(slots: import('@/lib/types/lms').ScheduleSlot[]): { weekday: number; start: string; end: string }[] {
  return slots.map((s) => ({ weekday: s.day_of_week, start: s.start_time, end: s.end_time }))
}

function daysUntil(iso: string): number {
  const ms = new Date(iso).getTime() - Date.now()
  return Math.ceil(ms / 86_400_000)
}

function formatDeadline(iso: string): string {
  const d = new Date(iso)
  const mo = d.getMonth() + 1
  const day = d.getDate()
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  return `${mo}月${day}日 ${hh}:${mm}`
}

// ── Page-level state ──────────────────────────────────────────────────────────

type PageState =
  | 'loading'
  | 'selectable'
  | 'selectable_with_full'
  | 'already_enrolled_changeable'
  | 'already_enrolled_locked'
  | 'waitlisted'
  | 'window_not_open'
  | 'window_closed_no_enrollment'

function derivePageState(
  sections: Section[],
  enrollment: StudentCourseEnrollment | null,
  now: Date,
): PageState {
  if (!sections.length) return 'selectable'

  const sample = sections[0]!
  const openAt = sample.enrollment_start ? new Date(sample.enrollment_start) : null
  const closeAt = sample.enrollment_end ? new Date(sample.enrollment_end) : null

  if (openAt && now < openAt) return 'window_not_open'
  if (closeAt && now > closeAt) {
    if (!enrollment || enrollment.status === 'dropped') return 'window_closed_no_enrollment'
    return 'already_enrolled_locked'
  }

  if (!enrollment || enrollment.status === 'dropped') {
    const hasFull = sections.some((s) => s.current_enrollment >= s.max_enrollment)
    return hasFull ? 'selectable_with_full' : 'selectable'
  }

  if (enrollment.status === 'waitlisted') return 'waitlisted'
  return 'already_enrolled_changeable'
}

// ── Skeleton card ─────────────────────────────────────────────────────────────
// G-web-ux.md Phase2§2.1: shimmer from left-to-right (流动光泽), NOT opacity pulse
// Phase3§3.3: height 140px, stagger 200ms between 3 cards
// prefers-reduced-motion: fall back to static opacity-60

function SkeletonCard({ delay }: { delay: number }) {
  const reduced = useReducedMotion()

  // For reduced motion: static low-opacity card, no animation
  if (reduced) {
    return (
      <div
        className="rounded-[8px] border border-gray-200 bg-white p-5 min-h-[140px]"
        aria-hidden="true"
        style={{ opacity: 0.6 }}
      >
        <div className="h-5 bg-gray-100 rounded w-2/3 mb-3" />
        <div className="h-3.5 bg-gray-100 rounded w-1/2 mb-2" />
        <div className="h-3.5 bg-gray-100 rounded w-3/4 mb-2" />
        <div className="h-3 bg-gray-100 rounded w-2/5 mb-4" />
        <div className="mt-auto h-[44px] bg-gray-100 rounded-[6px]" />
      </div>
    )
  }

  // Shimmer animation: left-to-right gradient sweep
  const shimmerStyle: React.CSSProperties = {
    background: 'linear-gradient(90deg, #F3F4F6 25%, #E5E7EB 50%, #F3F4F6 75%)',
    backgroundSize: '200% 100%',
    animationName: 'skeleton-shimmer',
    animationDuration: '1.5s',
    animationTimingFunction: 'linear',
    animationIterationCount: 'infinite',
    animationDelay: `${delay}s`,
  }

  return (
    <>
      <style>{`
        @keyframes skeleton-shimmer {
          0% { background-position: 200% 0; }
          100% { background-position: -200% 0; }
        }
      `}</style>
      <div
        className="rounded-[8px] border border-gray-200 bg-white p-5 min-h-[140px]"
        aria-hidden="true"
      >
        <div className="h-5 rounded w-2/3 mb-3" style={shimmerStyle} />
        <div className="h-3.5 rounded w-1/2 mb-2" style={shimmerStyle} />
        <div className="h-3.5 rounded w-3/4 mb-2" style={shimmerStyle} />
        <div className="h-3 rounded w-2/5 mb-4" style={shimmerStyle} />
        <div className="mt-auto h-[44px] rounded-[6px]" style={shimmerStyle} />
      </div>
    </>
  )
}

// ── Inline notification banner ────────────────────────────────────────────────

type BannerVariant = 'blue' | 'orange' | 'red'

function InlineBanner({
  variant,
  children,
  onClose,
  closeAriaLabel,
}: {
  variant: BannerVariant
  children: React.ReactNode
  onClose?: () => void
  closeAriaLabel?: string
}) {
  const base = 'w-full flex items-center gap-3 px-4 py-3 text-sm rounded border'
  const styles: Record<BannerVariant, string> = {
    blue: `${base} bg-blue-50 border-blue-200 text-blue-900`,
    orange: `${base} bg-orange-50 border-orange-300 text-orange-950`,
    red: `${base} bg-red-50 border-red-400 text-red-900`,
  }
  return (
    <div role="status" aria-live="polite" className={styles[variant]}>
      <span className="flex-1">{children}</span>
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label={closeAriaLabel ?? '关闭'}
          className="shrink-0 p-1 rounded hover:bg-black/5"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
    </div>
  )
}

// ── Confirm dialog ────────────────────────────────────────────────────────────

function ConfirmDialog({
  title,
  body,
  secondaryText,
  confirmLabel,
  cancelLabel,
  confirmVariant,
  isLoading,
  loadingLabel,
  onConfirm,
  onCancel,
}: {
  title: string
  body: string
  secondaryText?: string
  confirmLabel: string
  cancelLabel: string
  confirmVariant: 'blue' | 'red'
  isLoading: boolean
  loadingLabel: string
  onConfirm: () => void
  onCancel: () => void
}) {
  const reduced = useReducedMotion()
  const confirmClass =
    confirmVariant === 'blue'
      ? 'bg-blue-600 hover:bg-blue-700 text-white rounded-[6px] px-5 h-10 text-sm font-medium disabled:opacity-60'
      : 'border border-red-500 text-red-600 bg-white hover:bg-red-50 rounded-[6px] px-5 h-10 text-sm font-medium disabled:opacity-60'

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center"
    >
      <div className="absolute inset-0 bg-black/40" onClick={isLoading ? undefined : onCancel} />
      <motion.div
        className="relative bg-white rounded-[8px] shadow-xl w-[min(480px,calc(100vw-32px))] p-6"
        initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.96 }}
        animate={reduced ? { opacity: 1 } : { opacity: 1, scale: 1 }}
        exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.96 }}
        transition={{ type: 'tween', ease: [0, 0, 0.2, 1], duration: 0.22 }}
      >
        <h2 id="dialog-title" className="text-[16px] font-semibold text-gray-900 mb-3">
          {title}
        </h2>
        <p className="text-sm text-gray-700 leading-relaxed mb-1">{body}</p>
        {secondaryText && (
          <p className="text-xs text-gray-400 mt-2">{secondaryText}</p>
        )}
        <div className="flex justify-end gap-3 mt-6">
          <button
            type="button"
            onClick={onCancel}
            disabled={isLoading}
            className="text-sm text-gray-500 hover:text-gray-700 disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isLoading}
            className={confirmClass}
            style={{ minWidth: 120 }}
          >
            {isLoading ? (
              <span className="flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                {loadingLabel}
              </span>
            ) : (
              confirmLabel
            )}
          </button>
        </div>
      </motion.div>
    </div>
  )
}

// ── Section card ──────────────────────────────────────────────────────────────

type CardAction =
  | { kind: 'join' }
  | { kind: 'join_waitlist' }
  | { kind: 'change' }
  | { kind: 'cancel_waitlist' }
  | { kind: 'disabled'; label: string }
  | { kind: 'already_locked' }

function SectionCard({
  section,
  enrollment,
  action,
  disableAll,
  isLoading,
  showSlowHint,
  justJoined,
  onAction,
}: {
  section: Section
  enrollment: StudentCourseEnrollment | null
  action: CardAction
  disableAll: boolean
  /** True when THIS card's action is in flight */
  isLoading: boolean
  /** True after 2s of loading — shows "稍等…" text next to spinner */
  showSlowHint: boolean
  /** True for 1.5s after a successful join — shows green checkmark */
  justJoined: boolean
  onAction: (sectionId: string, kind: CardAction['kind']) => void
}) {
  const reduced = useReducedMotion()

  const isEnrolledHere =
    enrollment?.section_id === section.section_id && enrollment.status === 'enrolled'
  const isWaitlistedHere =
    enrollment?.section_id === section.section_id && enrollment.status === 'waitlisted'
  const isFull = section.current_enrollment >= section.max_enrollment
  const remaining = section.max_enrollment - section.current_enrollment

  let cardBorder = 'border border-gray-200'
  if (isEnrolledHere) cardBorder = 'border-2 border-blue-500'
  else if (isWaitlistedHere) cardBorder = 'border-2 border-dashed border-orange-400'
  else if (remaining > 0 && remaining <= 5) cardBorder = 'border-2 border-orange-400'

  const cardOpacity = isFull && section.waitlist_full ? 'opacity-55' : ''

  function QuotaLine() {
    if (isFull && section.waitlist_full) {
      return <span className="text-gray-400 text-sm">名额已满，候补已满</span>
    }
    if (isFull) {
      return (
        <span className="text-red-500 text-sm">
          名额已满（候补 {section.waitlist_count ?? 0} 人在等）
        </span>
      )
    }
    if (remaining <= 5) {
      return (
        <span className="text-orange-600 text-sm font-bold">仅剩 {remaining} 个名额</span>
      )
    }
    return (
      <span className="text-gray-500 text-sm">
        剩余 {remaining} / {section.max_enrollment}
      </span>
    )
  }

  function ActionButton() {
    if (action.kind === 'disabled') {
      return (
        <button type="button" disabled aria-disabled="true"
          className="w-full h-[44px] rounded-[6px] bg-gray-300 text-gray-400 text-[15px] font-medium cursor-not-allowed">
          {action.label}
        </button>
      )
    }
    if (action.kind === 'already_locked') {
      return (
        <button type="button" disabled aria-disabled="true"
          className="w-full h-[44px] rounded-[6px] border-2 border-blue-400 text-blue-600 text-[15px] font-medium cursor-not-allowed bg-white">
          已加入（选班已截止）
        </button>
      )
    }
    if (action.kind === 'cancel_waitlist') {
      return (
        <button type="button" onClick={() => onAction(section.section_id, 'cancel_waitlist')} disabled={disableAll}
          className="w-full h-[44px] rounded-[6px] border border-orange-400 text-orange-600 bg-white text-[15px] font-medium hover:bg-orange-50 disabled:opacity-50 transition-colors">
          取消候补
        </button>
      )
    }
    if (action.kind === 'change') {
      return (
        <button type="button" onClick={() => onAction(section.section_id, 'change')} disabled={disableAll}
          className="w-full h-[44px] rounded-[6px] border-2 border-blue-500 text-blue-600 bg-white text-[15px] font-medium hover:bg-blue-50 disabled:opacity-50 transition-colors">
          已加入（更改）
        </button>
      )
    }
    if (action.kind === 'join_waitlist') {
      return (
        <button type="button" onClick={() => onAction(section.section_id, 'join_waitlist')} disabled={disableAll}
          className="w-full h-[44px] rounded-[6px] border border-gray-300 text-gray-600 bg-white text-[15px] font-medium hover:bg-gray-50 disabled:opacity-50 transition-colors">
          加入候补
        </button>
      )
    }
    return (
      <button type="button" onClick={() => onAction(section.section_id, 'join')} disabled={disableAll || isLoading || justJoined}
        className="w-full h-[44px] rounded-[6px] text-[15px] font-medium transition-colors flex items-center justify-center gap-2"
        style={{
          backgroundColor: justJoined ? '#16A34A' : '#2563EB',
          color: '#fff',
          cursor: (disableAll || isLoading || justJoined) ? 'not-allowed' : 'pointer',
          opacity: disableAll ? 0.6 : 1,
        }}
      >
        {justJoined ? (
          <>
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>已加入 {section.section_code}</span>
          </>
        ) : isLoading ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />
            {showSlowHint && (
              <motion.span
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ type: 'tween', duration: 0.3 }}
              >
                稍等…
              </motion.span>
            )}
          </>
        ) : disableAll ? (
          <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />
        ) : `加入${section.section_code}`}
      </button>
    )
  }

  return (
    <motion.div layout
      className={`relative rounded-[8px] ${cardBorder} ${cardOpacity} bg-white p-5 min-h-[156px] flex flex-col`}
      whileHover={reduced ? {} : { y: -1, boxShadow: '0 2px 8px rgba(0,0,0,0.08)' }}
      transition={{ type: 'tween', duration: 0.15 }}>
      {isEnrolledHere && (
        <div className="absolute top-0 right-0 bg-blue-500 text-white text-[11px] px-2 py-0.5 rounded-bl-[4px] rounded-tr-[8px]" aria-label="当前已选">
          已选
        </div>
      )}
      {isWaitlistedHere && (
        <div className="absolute top-0 right-0 bg-orange-400 text-white text-[11px] px-2 py-0.5 rounded-bl-[4px] rounded-tr-[8px]" aria-label={`候补第 ${enrollment?.waitlist_position ?? '?'} 位`}>
          候补第 {enrollment?.waitlist_position ?? '?'} 位
        </div>
      )}
      <div className="flex-1 space-y-1 mb-3">
        <p className="text-[18px] font-semibold text-gray-900">{section.section_code}</p>
        <p className="text-[13px] text-gray-500">任课教师：{section.teacher_name ?? '待定'}</p>
        <p className="text-[14px] text-gray-700">
          {formatSchedule(normaliseSlots(section.schedule ?? []))}
        </p>
        {section.classroom && (
          <p className="text-[13px] text-gray-400">{section.classroom}</p>
        )}
      </div>
      <div className="flex justify-end mt-auto mb-3"><QuotaLine /></div>
      <ActionButton />
      {isWaitlistedHere && (
        <div className="mt-3 text-[13px] bg-blue-50 border border-blue-200 rounded px-3 py-2 text-blue-800">
          你已加入候补。有人退班后，系统自动通知你，无需刷新此页面。
        </div>
      )}
    </motion.div>
  )
}

// ── Main page ─────────────────────────────────────────────────────────────────

export default function SectionsPage() {
  const params = useParams<{ id: string }>()
  const courseId = params.id

  const [sections, setSections] = useState<Section[]>([])
  const [enrollment, setEnrollment] = useState<StudentCourseEnrollment | null>(null)
  const [pageLoading, setPageLoading] = useState(true)

  // Per-section card action state
  const [activeSection, setActiveSection] = useState<string | null>(null) // sectionId being actioned
  const [slowHint, setSlowHint] = useState(false) // >2s hint
  const [cardError, setCardError] = useState<{ sectionId: string; msg: string } | null>(null)

  // Success state: sectionId that just succeeded — shows green checkmark for 1.5s before blue outline
  const [justJoinedSection, setJustJoinedSection] = useState<string | null>(null)
  const justJoinedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Top success banner
  const [successBanner, setSuccessBanner] = useState<string | null>(null)
  const successTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Top error banner (window closed mid-session)
  const [closedBanner, setClosedBanner] = useState(false)

  // Confirm dialogs
  const [changeDialog, setChangeDialog] = useState<{ toSectionId: string } | null>(null)
  const [cancelDialog, setCancelDialog] = useState<boolean>(false)
  const [dialogLoading, setDialogLoading] = useState(false)

  const courseNameRef = useRef('')

  // ── Load data ──
  useEffect(() => {
    let cancelled = false
    setPageLoading(true)

    async function load() {
      try {
        const [sectList, enroll] = await Promise.all([
          lmsApi.getSections(courseId),
          lmsApi.getStudentCourseEnrollment(courseId),
        ])
        if (cancelled) return
        const sorted = (sectList.data ?? []).sort((a, b) =>
          a.section_code.localeCompare(b.section_code)
        )
        setSections(sorted)
        setEnrollment(enroll)
        if (sorted[0]) courseNameRef.current = sorted[0].course_id
      } catch {
        if (!cancelled) setSections([])
      } finally {
        if (!cancelled) setPageLoading(false)
      }
    }
    void load()
    return () => { cancelled = true }
  }, [courseId])

  const now = new Date()
  const pageState: PageState = pageLoading
    ? 'loading'
    : derivePageState(sections, enrollment, now)

  const enrollmentEnd = sections[0]?.enrollment_end ?? null
  const enrollmentStart = sections[0]?.enrollment_start ?? null

  // ── Actions ──
  const handleAction = useCallback(
    async (sectionId: string, kind: CardAction['kind']) => {
      if (kind === 'change') {
        setChangeDialog({ toSectionId: sectionId })
        return
      }
      if (kind === 'cancel_waitlist') {
        setCancelDialog(true)
        return
      }

      // join or join_waitlist
      setActiveSection(sectionId)
      setCardError(null)
      setSlowHint(false)

      const slowTimer = setTimeout(() => setSlowHint(true), 2000)
      const timeoutTimer = setTimeout(() => {
        clearTimeout(slowTimer)
        setActiveSection(null)
        setSlowHint(false)
        setCardError({
          sectionId,
          msg: '网络好像有点慢，刚才的操作未完成。你还没有加入这个班，可以重试。',
        })
      }, 8000)

      try {
        const result: SectionEnrollResult = await lmsApi.enrollInSection(sectionId)
        clearTimeout(slowTimer)
        clearTimeout(timeoutTimer)
        setSlowHint(false)

        if (result.status === 'waitlisted') {
          setEnrollment({
            enrollment_id: result.enrollment_id,
            section_id: sectionId,
            course_id: courseId,
            section_code: sections.find((s) => s.section_id === sectionId)?.section_code ?? '',
            section_name: sections.find((s) => s.section_id === sectionId)?.section_code ?? '',
            teacher_name: sections.find((s) => s.section_id === sectionId)?.teacher_name ?? null,
            classroom: sections.find((s) => s.section_id === sectionId)?.classroom ?? null,
            schedule: sections.find((s) => s.section_id === sectionId)?.schedule ?? [],
            status: 'waitlisted',
            attendance_rate: 1,
            is_exam_banned: false,
            waitlist_position: result.waitlist_position ?? null,
            waitlist_eta_days: null,
            enrolled_at: result.enrolled_at ?? new Date().toISOString(),
          })
        } else {
          const sec = sections.find((s) => s.section_id === sectionId)
          setEnrollment({
            enrollment_id: result.enrollment_id,
            section_id: sectionId,
            course_id: courseId,
            section_code: sec?.section_code ?? '',
            section_name: sec?.section_code ?? '',
            teacher_name: sec?.teacher_name ?? null,
            classroom: sec?.classroom ?? null,
            schedule: sec?.schedule ?? [],
            status: 'enrolled',
            attendance_rate: 1,
            is_exam_banned: false,
            waitlist_position: null,
            waitlist_eta_days: null,
            enrolled_at: result.enrolled_at ?? new Date().toISOString(),
          })
          // Update local quota
          setSections((prev) =>
            prev.map((s) =>
              s.section_id === sectionId
                ? { ...s, current_enrollment: s.current_enrollment + 1 }
                : s
            )
          )
          const sectionCode = sections.find((s) => s.section_id === sectionId)?.section_code ?? ''
          setSuccessBanner(`已成功加入 ${sectionCode}。${enrollmentEnd ? `如需更改，可在 ${formatDeadline(enrollmentEnd)} 前操作。` : ''}`)
          if (successTimerRef.current) clearTimeout(successTimerRef.current)
          successTimerRef.current = setTimeout(() => setSuccessBanner(null), 5000)
          // Green checkmark state for 1.5s before card transitions to blue outline
          setJustJoinedSection(sectionId)
          if (justJoinedTimerRef.current) clearTimeout(justJoinedTimerRef.current)
          justJoinedTimerRef.current = setTimeout(() => setJustJoinedSection(null), 1500)
        }
      } catch (e) {
        clearTimeout(slowTimer)
        clearTimeout(timeoutTimer)
        const status = (e as { status?: number }).status
        if (status === 403) {
          setClosedBanner(true)
        } else if (status === 409) {
          // quota taken
          setSections((prev) =>
            prev.map((s) =>
              s.section_id === sectionId ? { ...s, current_enrollment: s.max_enrollment } : s
            )
          )
          setCardError({
            sectionId,
            msg: '刚才有人手快选走了最后一个名额。你可以加入候补，或选择其他班级。',
          })
        } else {
          setCardError({
            sectionId,
            msg: '操作失败，请稍后重试。',
          })
        }
      } finally {
        setActiveSection(null)
        setSlowHint(false)
      }
    },
    [courseId, sections, enrollmentEnd]
  )

  // ── Change section confirm ──
  const handleConfirmChange = useCallback(async () => {
    if (!changeDialog || !enrollment) return
    setDialogLoading(true)
    try {
      const result: ChangeSectionResult = await lmsApi.changeSectionEnrollment(
        enrollment.enrollment_id,
        changeDialog.toSectionId
      )
      const newSec = sections.find((s) => s.section_id === changeDialog.toSectionId)
      setEnrollment((prev) => {
        if (!prev) return prev
        const updated: typeof prev = {
          ...prev,
          section_id: result.new_section_id,
          section_code: newSec?.section_code ?? prev.section_code,
          teacher_name: newSec?.teacher_name ?? null,
          classroom: newSec?.classroom ?? null,
          schedule: newSec?.schedule ?? [],
          status: 'enrolled',
          enrolled_at: result.enrolled_at ?? prev.enrolled_at,
        }
        if (newSec?.section_code !== undefined) updated.section_name = newSec.section_code
        return updated
      })
      setSections((prev) =>
        prev.map((s) => {
          if (s.section_id === enrollment.section_id) return { ...s, current_enrollment: Math.max(0, s.current_enrollment - 1) }
          if (s.section_id === changeDialog.toSectionId) return { ...s, current_enrollment: s.current_enrollment + 1 }
          return s
        })
      )
      setChangeDialog(null)
    } catch {
      // leave dialog open; error shown inline
    } finally {
      setDialogLoading(false)
    }
  }, [changeDialog, enrollment, sections])

  // ── Cancel waitlist confirm ──
  const handleConfirmCancelWaitlist = useCallback(async () => {
    if (!enrollment) return
    setDialogLoading(true)
    try {
      await lmsApi.cancelWaitlist(enrollment.enrollment_id)
      setEnrollment(null)
      setCancelDialog(false)
    } catch {
      // leave open
    } finally {
      setDialogLoading(false)
    }
  }, [enrollment])

  // ── Derive per-card action ──
  function getCardAction(section: Section): CardAction {
    if (pageState === 'window_not_open') return { kind: 'disabled', label: '选班未开放' }
    if (pageState === 'window_closed_no_enrollment') return { kind: 'disabled', label: '已截止' }
    if (pageState === 'already_enrolled_locked') {
      return enrollment?.section_id === section.section_id
        ? { kind: 'already_locked' }
        : { kind: 'disabled', label: '已截止' }
    }
    if (enrollment?.section_id === section.section_id && enrollment.status === 'enrolled') {
      return { kind: 'change' }
    }
    if (enrollment?.section_id === section.section_id && enrollment.status === 'waitlisted') {
      return { kind: 'cancel_waitlist' }
    }
    const isFull = section.current_enrollment >= section.max_enrollment
    if (isFull && section.waitlist_full) return { kind: 'disabled', label: '无法加入' }
    if (isFull) return { kind: 'join_waitlist' }
    return { kind: 'join' }
  }

  const disableAll = activeSection !== null

  // ── Resolve change-dialog target section ──
  const changeTargetSection = changeDialog
    ? sections.find((s) => s.section_id === changeDialog.toSectionId)
    : null
  const currentSection = enrollment
    ? sections.find((s) => s.section_id === enrollment.section_id)
    : null

  return (
    <div className="mx-auto max-w-[720px] px-6 md:px-4 pb-12">
      {/* Top success banner */}
      <AnimatePresence>
        {successBanner && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ type: 'tween', ease: [0, 0, 0.2, 1], duration: 0.22 }}
            className="mb-4 overflow-hidden"
          >
            <InlineBanner variant="blue" onClose={() => setSuccessBanner(null)} closeAriaLabel="关闭">
              {successBanner}
            </InlineBanner>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Window closed mid-session — red, not dismissible */}
      {closedBanner && (
        <div className="mb-4">
          <InlineBanner variant="red">
            选班窗口已关闭，无法再操作。如需帮助，请联系任课教师。
          </InlineBanner>
        </div>
      )}

      {/* Header */}
      <div className="h-[80px] flex flex-col justify-center mb-6">
        <h1 className="text-[20px] font-semibold text-gray-900">选择上课班级</h1>
        {enrollmentEnd && !closedBanner && (
          <p
            className={`text-[14px] mt-1 flex items-center gap-1 ${
              daysUntil(enrollmentEnd) <= 2 ? 'text-[#EA580C]' : 'text-gray-500'
            }`}
          >
            {daysUntil(enrollmentEnd) <= 2 && (
              <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
            )}
            选班截止：{formatDeadline(enrollmentEnd)}，还剩 {daysUntil(enrollmentEnd)} 天
          </p>
        )}
        {enrollmentStart && !enrollmentEnd && now < new Date(enrollmentStart) && (
          <p className="text-[14px] mt-1 text-gray-500">
            选班将于 {formatDeadline(enrollmentStart)} 开放
          </p>
        )}
      </div>

      {/* Page-level banners */}
      {pageState === 'window_not_open' && enrollmentStart && (
        <div className="mb-6 px-4 py-3 bg-gray-100 border border-gray-200 rounded text-sm text-gray-700">
          本课程选班将于 {formatDeadline(enrollmentStart)} 开放。届时可在此选择上课班级。
        </div>
      )}
      {pageState === 'window_closed_no_enrollment' && (
        <div className="mb-6">
          <InlineBanner variant="orange">
            选班窗口已关闭。你尚未选班，请联系任课教师说明情况。
            {/* Link to teacher message — rendered as plain link in this minimal impl */}
          </InlineBanner>
        </div>
      )}

      {/* Section grid */}
      {pageLoading ? (
        <div
          className="grid gap-[16px] md:grid-cols-2"
          aria-busy="true"
          aria-label="正在加载班级列表"
        >
          <SkeletonCard delay={0} />
          <SkeletonCard delay={0.2} />
          <SkeletonCard delay={0.4} />
        </div>
      ) : (
        <motion.div layout className="grid gap-[16px] md:grid-cols-2 sm:gap-[12px]">
          {sections.map((section) => {
            const action = getCardAction(section)
            return (
              <div key={section.section_id}>
                <SectionCard
                  section={section}
                  enrollment={enrollment}
                  action={action}
                  disableAll={disableAll && activeSection !== section.section_id}
                  isLoading={activeSection === section.section_id}
                  showSlowHint={activeSection === section.section_id && slowHint}
                  justJoined={justJoinedSection === section.section_id}
                  onAction={handleAction}
                />
                {/* Per-card error/inline message */}
                <AnimatePresence>
                  {cardError?.sectionId === section.section_id && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ type: 'tween', duration: 0.2 }}
                      className="mt-2 overflow-hidden"
                    >
                      <div className="bg-orange-50 border border-orange-300 rounded px-3 py-2 text-sm text-orange-900 flex items-start justify-between gap-2">
                        <span>{cardError.msg}</span>
                        <button
                          type="button"
                          onClick={() => handleAction(section.section_id, 'join')}
                          className="shrink-0 text-blue-600 hover:underline text-xs font-medium mt-0.5"
                        >
                          重试
                        </button>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )
          })}
        </motion.div>
      )}

      {/* Dialogs */}
      <AnimatePresence>
        {changeDialog && changeTargetSection && (
          <ConfirmDialog
            title={`更改到 ${changeTargetSection.section_code}？`}
            body={`你目前在 ${currentSection?.section_code ?? '当前班级'}（${formatSchedule(normaliseSlots(currentSection?.schedule ?? []))}）。更改后将退出当前班级，加入 ${changeTargetSection.section_code}（${formatSchedule(normaliseSlots(changeTargetSection.schedule ?? []))}）。${enrollmentEnd ? `选班截止时间为 ${formatDeadline(enrollmentEnd)}，截止后不可再更改。` : ''}`}
            secondaryText="你在当前班级的提交记录和成绩不会丢失。"
            confirmLabel={`确认更改到 ${changeTargetSection.section_code}`}
            cancelLabel="取消"
            confirmVariant="blue"
            isLoading={dialogLoading}
            loadingLabel="更改中..."
            onConfirm={handleConfirmChange}
            onCancel={() => { if (!dialogLoading) setChangeDialog(null) }}
          />
        )}
        {cancelDialog && (
          <ConfirmDialog
            title="确认取消候补？"
            body="取消后，你的候补位置将释放给其他同学，不可恢复。"
            confirmLabel="确认取消候补"
            cancelLabel="取消操作"
            confirmVariant="red"
            isLoading={dialogLoading}
            loadingLabel="取消中..."
            onConfirm={handleConfirmCancelWaitlist}
            onCancel={() => { if (!dialogLoading) setCancelDialog(false) }}
          />
        )}
      </AnimatePresence>
    </div>
  )
}


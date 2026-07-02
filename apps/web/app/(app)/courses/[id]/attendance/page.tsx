'use client'

import { useEffect, useRef, useState, useCallback } from 'react'
import { useParams } from 'next/navigation'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import {
  AlertTriangle,
  Ban,
  ChevronDown,
  X,
  Paperclip,
  CheckCircle2,
} from 'lucide-react'
import { lmsApi } from '@/lib/api/lms'
import type { StudentAttendanceSummary, StudentAttendanceRecord, StudentAttendanceStatus } from '@/lib/types/lms'
// ── LocalStorage-backed banner dismiss key (daily reset) ──────────────────────

function bannerDismissKey(): string {
  const today = new Date()
  const yyyy = today.getFullYear()
  const mm = String(today.getMonth() + 1).padStart(2, '0')
  const dd = String(today.getDate()).padStart(2, '0')
  return `att_banner_dismissed_${yyyy}-${mm}-${dd}`
}

function isBannerDismissed(): boolean {
  try { return localStorage.getItem(bannerDismissKey()) === '1' } catch { return false }
}

function markBannerDismissed(): void {
  try { localStorage.setItem(bannerDismissKey(), '1') } catch { /* ignore */ }
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function formatShortDate(iso: string): string {
  const d = new Date(iso)
  return `${d.getMonth() + 1}/${d.getDate()}`
}

function formatLongDate(iso: string): string {
  const d = new Date(iso)
  return `${d.getMonth() + 1}月${d.getDate()}日`
}

function toPercent(rate: number): string {
  return `${Math.round(rate * 100)}%`
}

/** Sessions until attendance rate drops below threshold if M more are missed */
function sessionsUntilBan(rate: number, threshold: number, total: number): number {
  // rate = present / total. We need present - x / (total + x) < threshold when x absent added
  // solve: present / (total + x) = threshold  =>  x = present / threshold - total
  const present = Math.round(rate * total)
  const maxAllowedAbsent = Math.floor(present / threshold) - total
  return Math.max(0, maxAllowedAbsent)
}

// ── Status cell color map (Phase 3§3.5 exact hex values) ──────────────────────

const STATUS_STYLES: Record<StudentAttendanceStatus, { bg: string; text: string; label: string }> = {
  present:           { bg: '#BBF7D0', text: '#15803D', label: '出勤' },
  absent:            { bg: '#E5E7EB', text: '#6B7280', label: '缺勤' },
  late:              { bg: '#FED7AA', text: '#C2410C', label: '迟到' },
  excused:           { bg: '#BFDBFE', text: '#1D4ED8', label: '请假' },
  amendment_pending: { bg: '#FED7AA', text: '#C2410C', label: '补签申请中' },
}

// ── Attendance banners ────────────────────────────────────────────────────────

/**
 * ExamBanBanner — G-web-ux.md §2.3
 *
 * State machine (is_exam_banned only):
 *   'banned'    — red-50 banner, dismiss button visible
 *   'lifting'   — bg transitions red-50→green-50 over 200ms
 *   'lifted'    — green-50 held for 800ms, then height collapses
 *   'dismissed' — completely hidden, shows 5s green notification bar
 *
 * Warning banner (rate approaching threshold):
 *   - Daily dismiss via localStorage key att_banner_dismissed_YYYY-MM-DD
 *   - If already dismissed today, render nothing
 */
function AttendanceWarningBanner({
  summary,
  onViewRecord,
  onBanLifted,
}: {
  summary: StudentAttendanceSummary
  onViewRecord?: () => void
  onBanLifted?: () => void
}) {
  type BanState = 'banned' | 'lifting' | 'lifted' | 'dismissed'
  const [banState, setBanState] = useState<BanState>('banned')
  const reduced = useReducedMotion()
  // Warning banner — localStorage daily dismiss
  const [warningDismissed, setWarningDismissed] = useState(() => isBannerDismissed())

  // Handle ban lift animation (triggered externally when teacher resolves ban)
  // For demo/manual testing: double-clicking the banner triggers lift sequence
  const liftTimers = useRef<ReturnType<typeof setTimeout>[]>([])
  function clearLiftTimers() {
    liftTimers.current.forEach(clearTimeout)
    liftTimers.current = []
  }

  function triggerBanLift() {
    if (banState !== 'banned') return
    setBanState('lifting')
    const t1 = setTimeout(() => {
      setBanState('lifted')
      const t2 = setTimeout(() => {
        setBanState('dismissed')
        onBanLifted?.()
        clearLiftTimers()
      }, reduced ? 0 : 800)
      liftTimers.current.push(t2)
    }, reduced ? 0 : 200)
    liftTimers.current.push(t1)
  }

  useEffect(() => () => clearLiftTimers(), [])

  // --- is_exam_banned branch ---
  if (summary.is_exam_banned && banState !== 'dismissed') {
    const bannerBg =
      banState === 'banned' ? '#FFF1F2' :
      banState === 'lifting' ? '#F0FDF4' :
      '#F0FDF4'
    const bannerBorder =
      banState === 'banned' ? '#F87171' :
      '#86EFAC'
    const textColor =
      banState === 'banned' ? '#DC2626' : '#15803D'

    return (
      <motion.div
        role="alert"
        aria-live="assertive"
        animate={{
          backgroundColor: bannerBg,
          borderColor: bannerBorder,
          color: textColor,
        }}
        transition={reduced ? { duration: 0 } : { type: 'tween', duration: 0.2, ease: 'easeInOut' }}
        className="flex items-center gap-3 px-4 py-3 border rounded text-[14px]"
        style={{ minHeight: 56 }}
        onDoubleClick={triggerBanLift}
        title="(双击模拟禁考解除)"
      >
        {banState === 'banned'
          ? <Ban className="h-4 w-4 shrink-0" aria-hidden="true" />
          : <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
        }
        <span className="flex-1 leading-relaxed">
          {banState === 'banned'
            ? `你已被标记为禁止参加本学期 ${summary.course_name} 考试，当前出勤率 ${toPercent(summary.attendance_rate)}。如有疑问，请联系任课教师。`
            : '禁考已解除，你可正常参加本学期考试。'
          }
        </span>
        {banState === 'banned' && onViewRecord && (
          <button
            type="button"
            onClick={onViewRecord}
            className="shrink-0 text-blue-600 underline text-sm font-medium"
          >
            申诉
          </button>
        )}
      </motion.div>
    )
  }

  // --- Warning branch (rate approaching threshold) ---
  const rate = summary.attendance_rate
  const threshold = summary.attendance_threshold
  if (summary.is_exam_banned || rate >= threshold + 0.05 || warningDismissed) return null

  const m = sessionsUntilBan(rate, threshold, summary.total_sessions)

  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-center gap-3 px-4 py-3 bg-[#FFF7ED] border border-[#FDBA74] rounded text-[14px] text-[#431407]"
      style={{ minHeight: 48 }}
    >
      <AlertTriangle className="h-4 w-4 shrink-0 text-[#F97316]" aria-hidden="true" />
      <span className="flex-1">
        再缺 {m} 次课将触发禁考。
        {onViewRecord && (
          <> <button type="button" onClick={onViewRecord} className="text-blue-600 underline font-medium">查看出勤记录</button></>
        )}
      </span>
      <button
        type="button"
        onClick={() => {
          markBannerDismissed()
          setWarningDismissed(true)
        }}
        className="shrink-0 p-1 text-gray-400 hover:text-gray-600 transition-colors"
        aria-label="关闭提示"
      >
        <X className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </div>
  )
}

// ── Status legend dot ─────────────────────────────────────────────────────────

function LegendDot({ status }: { status: StudentAttendanceStatus }) {
  const s = STATUS_STYLES[status]
  return (
    <span
      className="inline-block w-[10px] h-[10px] rounded-[2px] shrink-0"
      style={{ background: s.bg }}
      aria-hidden="true"
    />
  )
}

// ── Calendar cell tooltip ─────────────────────────────────────────────────────

function CellTooltip({ record }: { record: StudentAttendanceRecord }) {
  const statusLabel = STATUS_STYLES[record.status]?.label ?? record.status
  return (
    <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 z-30 pointer-events-none">
      <div className="bg-gray-900 text-white text-[12px] px-2 py-1 rounded-[4px] whitespace-nowrap shadow">
        第 {record.lesson_number} 次课 · {formatLongDate(record.session_date)} · {statusLabel}
      </div>
    </div>
  )
}

// ── Amendment accordion form ──────────────────────────────────────────────────

function AmendmentForm({
  record,
  onSubmit,
  onCancel,
}: {
  record: StudentAttendanceRecord
  onSubmit: (sessionId: string, recordId: string, reason: string, file?: File) => Promise<void>
  onCancel: () => void
}) {
  const [reason, setReason] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  async function handleSubmit() {
    if (!reason.trim()) return
    setSubmitting(true)
    try {
      await onSubmit(record.attendance_session_id, record.record_id, reason.trim(), file ?? undefined)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="mt-2 border-t border-gray-100 pt-3 pb-1 space-y-2">
      {/* Reason */}
      <div>
        <textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={200}
          rows={3}
          placeholder="请简述缺勤原因，例如：身体不适，已就医"
          className="w-full resize-none rounded border border-gray-300 px-3 py-2 text-sm text-gray-800 placeholder-gray-400 focus:outline-none focus:border-blue-400"
          style={{ height: 80 }}
          aria-label="缺勤原因"
        />
        <p className="text-right text-xs text-gray-400 mt-0.5">
          已输入 {reason.length} / 200 字
        </p>
      </div>

      {/* File upload */}
      <div>
        <label className="block text-xs text-gray-500 mb-1">上传证明材料（选填）</label>
        {file ? (
          <div className="flex items-center gap-2 bg-gray-50 border border-gray-200 rounded px-3 py-2 text-sm">
            <Paperclip className="h-3.5 w-3.5 text-gray-400 shrink-0" aria-hidden="true" />
            <span className="flex-1 truncate text-gray-700">{file.name}</span>
            <button
              type="button"
              onClick={() => { setFile(null); if (fileRef.current) fileRef.current.value = '' }}
              aria-label="移除附件"
              className="text-gray-400 hover:text-gray-600"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="w-full border-2 border-dashed border-gray-300 rounded px-3 py-3 text-sm text-gray-400 hover:border-gray-400 transition-colors"
          >
            拖拽或点击上传图片（JPG/PNG，≤ 5 MB）
          </button>
        )}
        <input
          ref={fileRef}
          type="file"
          accept="image/jpeg,image/png"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f && f.size <= 5 * 1024 * 1024) setFile(f)
          }}
          aria-hidden="true"
        />
      </div>

      {/* Buttons */}
      <div className="flex items-center gap-3 pt-1">
        <button
          type="button"
          onClick={handleSubmit}
          disabled={!reason.trim() || submitting}
          className="h-8 px-4 bg-blue-600 text-white text-sm rounded-[6px] font-medium hover:bg-blue-700 disabled:bg-gray-300 disabled:text-gray-400 transition-colors flex items-center gap-1.5"
        >
          {submitting ? (
            <>
              <svg className="animate-spin h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
              </svg>
              提交中
            </>
          ) : '提交申请'}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="text-sm text-gray-500 hover:text-gray-700"
        >
          取消
        </button>
      </div>
    </div>
  )
}

// ── Attendance row (per session) ──────────────────────────────────────────────

function AttendanceRow({
  record,
  onAmendmentSubmit,
}: {
  record: StudentAttendanceRecord
  onAmendmentSubmit: (sessionId: string, recordId: string, reason: string, file?: File) => Promise<void>
}) {
  const [showForm, setShowForm] = useState(false)
  const reduced = useReducedMotion()
  const [showTooltip, setShowTooltip] = useState(false)
  const tooltipTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const s = STATUS_STYLES[record.status]
  const isAbsent = record.status === 'absent'
  const isPending = record.status === 'amendment_pending'

  // Cell style — amendment_pending gets diagonal stripe pattern
  const cellStyle: React.CSSProperties = {
    background: isPending
      ? `repeating-linear-gradient(45deg, ${s.bg}, ${s.bg} 3px, white 3px, white 6px)`
      : s.bg,
    color: s.text,
    width: 40,
    height: 40,
    borderRadius: 6,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: 11,
    fontWeight: 500,
    flexShrink: 0,
    cursor: 'default',
    position: 'relative' as const,
  }

  function handleCellMouseEnter() {
    tooltipTimer.current = setTimeout(() => setShowTooltip(true), 200)
  }
  function handleCellMouseLeave() {
    if (tooltipTimer.current) clearTimeout(tooltipTimer.current)
    setShowTooltip(false)
  }

  async function handleSubmit(sessionId: string, recordId: string, reason: string, file?: File) {
    await onAmendmentSubmit(sessionId, recordId, reason, file)
    setShowForm(false)
  }

  return (
    <div className="py-2 border-b border-gray-50 last:border-b-0">
      <div className="flex items-center gap-3">
        {/* Status cell */}
        <div
          style={cellStyle}
          onMouseEnter={handleCellMouseEnter}
          onMouseLeave={handleCellMouseLeave}
          role="img"
          aria-label={`${formatShortDate(record.session_date)} ${STATUS_STYLES[record.status]?.label}`}
        >
          {formatShortDate(record.session_date)}
          {showTooltip && <CellTooltip record={record} />}
        </div>

        {/* Info */}
        <div className="flex-1 min-w-0">
          <span className="text-sm text-gray-700">
            第 {record.week_number} 周 · 第 {record.lesson_number} 次课
          </span>
          <span className="ml-2 text-xs text-gray-400">{formatLongDate(record.session_date)}</span>
        </div>

        {/* Right action */}
        {isAbsent && !showForm && (
          <button
            type="button"
            onClick={() => setShowForm(true)}
            className="shrink-0 text-[12px] text-gray-400 hover:text-gray-600"
          >
            说明情况
          </button>
        )}
        {isPending && (
          <button
            type="button"
            onClick={() => setShowForm((v) => !v)}
            className="shrink-0 text-[12px] text-gray-400 hover:text-gray-600 flex items-center gap-1"
          >
            查看申请
            <ChevronDown
              className={`h-3 w-3 transition-transform ${showForm ? 'rotate-180' : ''}`}
              aria-hidden="true"
            />
          </button>
        )}
        {record.amendment_approved === false && !showForm && (
          <button
            type="button"
            onClick={() => setShowForm(true)}
            className="shrink-0 text-[12px] text-red-400 hover:text-red-600"
          >
            申请未通过 · 查看原因
          </button>
        )}
      </div>

      {/* Accordion — amendment form or readonly view */}
      <AnimatePresence initial={false}>
        {showForm && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={reduced ? { duration: 0 } : { type: 'tween', ease: 'easeOut', duration: 0.2 }}
            style={{ overflow: 'hidden' }}
          >
            {isAbsent && !isPending ? (
              <AmendmentForm
                record={record}
                onSubmit={handleSubmit}
                onCancel={() => setShowForm(false)}
              />
            ) : isPending ? (
              <div className="mt-2 border-t border-gray-100 pt-3 text-sm text-gray-600 space-y-1">
                <p className="font-medium text-orange-700">申请中</p>
                {record.amendment_reason && (
                  <p className="text-gray-500">理由：{record.amendment_reason}</p>
                )}
              </div>
            ) : record.amendment_approved === false ? (
              <div className="mt-2 border-t border-gray-100 pt-3 text-sm space-y-1">
                <p className="text-red-600 font-medium">申请未通过</p>
                {record.amendment_rejection_reason && (
                  <p className="text-gray-500">原因：{record.amendment_rejection_reason}</p>
                )}
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="text-xs text-gray-400 hover:text-gray-600 mt-1"
                >
                  关闭
                </button>
              </div>
            ) : null}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

// ── Week group ────────────────────────────────────────────────────────────────

function WeekGroup({
  weekNumber,
  records,
  onAmendmentSubmit,
}: {
  weekNumber: number
  records: StudentAttendanceRecord[]
  onAmendmentSubmit: (sessionId: string, recordId: string, reason: string, file?: File) => Promise<void>
}) {
  return (
    <div className="mb-4">
      <p className="text-[12px] text-gray-400 mb-2">第 {weekNumber} 周</p>
      <div className="bg-white border border-gray-200 rounded-[6px] divide-y divide-gray-50 overflow-hidden">
        {records.map((r) => (
          <AttendanceRow key={r.record_id} record={r} onAmendmentSubmit={onAmendmentSubmit} />
        ))}
      </div>
    </div>
  )
}

// ── Statistics sidebar / header ───────────────────────────────────────────────

function AttendanceStats({ summary }: { summary: StudentAttendanceSummary }) {
  const rateColor =
    summary.attendance_rate < summary.attendance_threshold
      ? 'text-[#DC2626]'
      : 'text-[#374151]'

  const m = sessionsUntilBan(
    summary.attendance_rate,
    summary.attendance_threshold,
    summary.total_sessions
  )
  const showWarning =
    !summary.is_exam_banned &&
    summary.attendance_rate < summary.attendance_threshold + 0.05

  return (
    <div className="space-y-2" aria-label="出勤统计">
      <p className={`text-[32px] font-bold leading-none ${rateColor}`} aria-label={`出勤率 ${toPercent(summary.attendance_rate)}`}>
        {toPercent(summary.attendance_rate)}
      </p>
      <p className="text-[14px] text-gray-500">本学期出勤率</p>

      <div className="space-y-1.5 pt-2" style={{ width: 120 }}>
        {([
          ['present', `出勤 ${summary.present_count} 次`],
          ['late', `迟到 ${summary.late_count} 次`],
          ['absent', `缺勤 ${summary.absent_count} 次`],
          ['excused', `请假 ${summary.excused_count} 次`],
        ] as [StudentAttendanceStatus, string][]).map(([status, label]) => (
          <div key={status} className="flex items-center gap-2">
            <LegendDot status={status} />
            <span className="text-[13px] text-[#374151]">{label}</span>
          </div>
        ))}
      </div>

      {showWarning && (
        <div
          className="mt-3 text-[12px] px-[10px] py-[6px] rounded-[4px] bg-[#FFF7ED] text-[#D97706]"
          role="status"
          aria-live="polite"
        >
          再缺 {m} 次课将触发禁考
        </div>
      )}
      {summary.is_exam_banned && (
        <div className="mt-3 text-[12px] px-[10px] py-[6px] rounded-[4px] bg-[#FFF1F2] text-[#DC2626]" role="alert">
          已触发禁考
        </div>
      )}
    </div>
  )
}

// ── Main page ─────────────────────────────────────────────────────────────────

export default function AttendancePage() {
  const params = useParams<{ id: string }>()
  const courseId = params.id

  const [summary, setSummary] = useState<StudentAttendanceSummary | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  // Ban-lift notification bar (5s green bar at top of page)
  const [showBanLiftBar, setShowBanLiftBar] = useState(false)
  const banLiftBarTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const reducedPage = useReducedMotion()

  // Load enrollment → load attendance summary
  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)

    async function load() {
      try {
        // Step 1: find enrollment for this course
        const enrollments = await lmsApi.getStudentEnrollments({ course_id: courseId })
        const myEnroll = enrollments.data.find((e) => !e.status.includes('dropped'))
        if (!myEnroll) {
          if (!cancelled) setError('你尚未加入该课程的任何班级。')
          return
        }
        // Step 2: fetch attendance summary
        const s = await lmsApi.getStudentAttendanceSummary(myEnroll.enrollment_id)
        if (!cancelled) setSummary(s)
      } catch {
        if (!cancelled) setError('加载出勤记录失败，请稍后刷新重试。')
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => { cancelled = true }
  }, [courseId])

  function handleBanLifted() {
    if (banLiftBarTimer.current) clearTimeout(banLiftBarTimer.current)
    setShowBanLiftBar(true)
    banLiftBarTimer.current = setTimeout(() => setShowBanLiftBar(false), 5000)
  }

  useEffect(() => () => {
    if (banLiftBarTimer.current) clearTimeout(banLiftBarTimer.current)
  }, [])

  // Group records by week
  const weekGroups = summary
    ? Object.entries(
        summary.records.reduce<Record<number, StudentAttendanceRecord[]>>((acc, r) => {
          const w = r.week_number
          if (!acc[w]) acc[w] = []
          acc[w].push(r)
          return acc
        }, {})
      ).sort(([a], [b]) => Number(a) - Number(b))
    : []

  // Amendment submission handler
  const handleAmendmentSubmit = useCallback(
    async (sessionId: string, recordId: string, reason: string, file?: File) => {
      // Upload file if present (fire and forget OBS upload — backend handles via formData)
      // We pass file as a FormData multipart to the BFF; for now call the API directly
      // (attachment_url would be set after OBS presigned upload; simplified here)
      await lmsApi.submitAmendmentRequest(sessionId, recordId, reason, undefined)

      // Optimistically update record status
      setSummary((prev) => {
        if (!prev) return prev
        return {
          ...prev,
          records: prev.records.map((r) =>
            r.record_id === recordId
              ? {
                  ...r,
                  status: 'amendment_pending' as StudentAttendanceStatus,
                  amendment_submitted_at: new Date().toISOString(),
                  amendment_reason: reason,
                  amendment_approved: null,
                }
              : r
          ),
        }
      })
    },
    []
  )

  if (loading) {
    return (
      <div className="mx-auto max-w-[720px] px-6 md:px-4 pb-12" aria-busy="true" aria-label="正在加载出勤记录">
        <div className="animate-pulse space-y-4 mt-6">
          <div className="h-8 bg-gray-100 rounded w-1/4" />
          <div className="h-5 bg-gray-100 rounded w-2/5" />
          <div className="h-[120px] bg-gray-100 rounded mt-6" />
          <div className="h-[120px] bg-gray-100 rounded" />
        </div>
      </div>
    )
  }

  if (error || !summary) {
    return (
      <div className="mx-auto max-w-[720px] px-6 md:px-4 pb-12 pt-8">
        <p className="text-gray-500 text-sm">{error ?? '无法加载出勤数据。'}</p>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-[720px] px-6 md:px-4 pb-12">
      {/* Ban-lift 5s green notification bar */}
      <AnimatePresence>
        {showBanLiftBar && (
          <motion.div
            key="ban-lift-bar"
            role="status"
            aria-live="polite"
            className="fixed top-0 left-0 right-0 z-50 flex items-center justify-center gap-2 bg-green-600 text-white text-sm font-medium py-2.5 px-4 shadow"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={reducedPage ? { duration: 0 } : { type: 'tween', duration: 0.25, ease: 'easeOut' }}
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            禁考已解除，你可正常参加本学期考试
            <button
              type="button"
              onClick={() => setShowBanLiftBar(false)}
              className="ml-2 opacity-80 hover:opacity-100 p-0.5"
              aria-label="关闭通知"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Warning / ban banner */}
      {(summary.is_exam_banned ||
        summary.attendance_rate < summary.attendance_threshold + 0.05) && (
        <div className="mb-4 mt-2">
          <AttendanceWarningBanner
            summary={summary}
            onBanLifted={handleBanLifted}
          />
        </div>
      )}

      {/* Header */}
      <div className="mb-6">
        <h1 className="text-[20px] font-semibold text-gray-900">{summary.course_name}</h1>
        <p className="text-[14px] text-gray-500 mt-0.5">{summary.section_name}</p>
      </div>

      {/* Layout: desktop = stats right / calendar left; mobile = stats top */}
      <div className="flex flex-col-reverse md:flex-row md:gap-8 gap-6">
        {/* Left / bottom: calendar */}
        <div className="flex-1 min-w-0 overflow-x-auto" style={{ scrollSnapType: 'x mandatory' }}>
          {weekGroups.length === 0 ? (
            <p className="text-sm text-gray-400 py-4">
              本学期暂无出勤记录。教师记录出勤后，记录将显示在这里。
            </p>
          ) : (
            weekGroups.map(([week, records]) => (
              <WeekGroup
                key={week}
                weekNumber={Number(week)}
                records={records}
                onAmendmentSubmit={handleAmendmentSubmit}
              />
            ))
          )}
        </div>

        {/* Right / top: stats */}
        <div className="md:w-[160px] shrink-0">
          <AttendanceStats summary={summary} />
        </div>
      </div>
    </div>
  )
}


'use client'

/**
 * Teacher attendance management page
 * /teacher/courses/[courseId]/sections/[sectionId]/attendance
 *
 * G-web-ux.md §3.4 + Phase2§2.2 + Phase3§3.6
 * - Top area: open/close session buttons
 * - Roll-call name list with 4-segment status buttons
 * - Batch mark + undo toast (top-center, 3s, no progress bar)
 * - Sticky submit bar
 * - End-session confirmation modal
 * - Historical sessions accordion below
 */

import { useEffect, useState, useCallback, useRef } from 'react'
import { useRouter, useParams } from 'next/navigation'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import { MessageSquare, X, CheckCircle2, AlertTriangle, ClipboardCheck } from 'lucide-react'
import { lmsApi } from '@/lib/api/lms'
import type {
  Section, SectionStudent, SectionAttendanceSession,
  AttendanceRecord, AttendanceRecordStatus,
  AttendanceSessionListResponse, PendingAmendment,
} from '@/lib/types/lms'

// ── Motion tokens ─────────────────────────────────────────────────────────────
const TWEEN = { type: 'tween', ease: [0, 0, 0.2, 1], duration: 0.22 } as const
const SPRING = { type: 'spring', stiffness: 360, damping: 30 } as const

// ── Avatar hash ───────────────────────────────────────────────────────────────
const AVATAR_COLORS = [
  '#94A3B8','#6B7280','#78716C','#A8A29E','#9CA3AF',
  '#86BFAC','#7EA8BF','#A78BCA','#C9918B','#B5A96E',
  '#8BA8A8','#A8A88B',
]
function avatarColor(name: string): string {
  let h = 0
  for (let i = 0; i < name.length; i++) h = name.charCodeAt(i) + ((h << 5) - h)
  return AVATAR_COLORS[Math.abs(h) % AVATAR_COLORS.length] ?? '#94A3B8'
}

// ── Status segment colors ────────────────────────────────────────────────────
const STATUS_CONFIG: Record<AttendanceRecordStatus, { label: string; activeBg: string; activeText: string }> = {
  present: { label: '出勤', activeBg: '#22C55E', activeText: '#fff' },
  late:    { label: '迟到', activeBg: '#F97316', activeText: '#fff' },
  absent:  { label: '缺勤', activeBg: '#E5E7EB', activeText: '#374151' },
  excused: { label: '请假', activeBg: '#64748B', activeText: '#fff' },
}
const STATUS_ORDER: AttendanceRecordStatus[] = ['present', 'late', 'absent', 'excused']

// ── Per-row state ─────────────────────────────────────────────────────────────
interface RowState {
  student_id: string
  student_number: string
  real_name: string
  status: AttendanceRecordStatus | null
  note: string
  noteOpen: boolean
  attendance_rate: number
}

function buildRows(students: SectionStudent[]): RowState[] {
  return [...students]
    .sort((a, b) => (a.real_name ?? '').localeCompare(b.real_name ?? '', 'zh'))
    .map((s) => ({
      student_id: s.student_id,
      student_number: s.student_number ?? '',
      real_name: s.real_name ?? '',
      status: null,
      note: '',
      noteOpen: false,
      attendance_rate: s.attendance_rate,
    }))
}

// ── End-session confirm modal ─────────────────────────────────────────────────
interface EndSessionModalProps {
  rows: RowState[]
  onClose: () => void
  onConfirm: () => void
  isPending: boolean
}

function EndSessionModal({ rows, onClose, onConfirm, isPending }: EndSessionModalProps) {
  const reduced = useReducedMotion()
  const unmarked = rows.filter((r) => r.status === null)

  return (
    <motion.div
      className="fixed inset-0 z-50 flex items-center justify-center"
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      transition={reduced ? { duration: 0 } : TWEEN}
    >
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <motion.div
        className="relative bg-white rounded-lg shadow-xl w-full max-w-[480px] mx-4 p-6"
        initial={reduced ? {} : { opacity: 0, scale: 0.96, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={reduced ? {} : { opacity: 0, scale: 0.96 }}
        transition={reduced ? { duration: 0 } : TWEEN}
      >
        <h2 className="text-base font-semibold text-gray-900 mb-3">结束本次签到？</h2>
        {unmarked.length === 0 ? (
          <p className="text-sm text-gray-600 mb-5">全员已签到。结束后本次出勤记录将保存。</p>
        ) : (
          <p className="text-sm text-gray-600 mb-5">
            还有{' '}
            <strong>{unmarked.length} 名学生</strong>未签到
            {unmarked.length <= 5 ? `（${unmarked.map((r) => r.real_name).join('、')}）` : ''}
            。结束后，未签到的学生将被记录为缺勤。
          </p>
        )}
        <div className="flex items-center justify-end gap-3">
          <button
            onClick={onClose}
            className="px-4 py-2 text-sm text-gray-600 hover:text-gray-800 transition-colors"
          >
            继续等候
          </button>
          <button
            onClick={onConfirm}
            disabled={isPending}
            aria-busy={isPending}
            className="flex items-center gap-2 px-5 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-medium rounded-md transition-colors min-w-[160px] justify-center"
          >
            {isPending ? '保存中…' : '结束并记录缺勤'}
          </button>
        </div>
      </motion.div>
    </motion.div>
  )
}

// ── History session row ───────────────────────────────────────────────────────
interface HistoryRowProps {
  session: SectionAttendanceSession
  threshold: number
  sectionId: string
}

function HistoryRow({ session, threshold, sectionId }: HistoryRowProps) {
  const [expanded, setExpanded] = useState(false)
  const [records, setRecords] = useState<AttendanceRecord[] | null>(null)
  const reduced = useReducedMotion()

  const total = (session.present_count ?? 0) + (session.late_count ?? 0) + (session.absent_count ?? 0) + (session.excused_count ?? 0)
  const attended = (session.present_count ?? 0) + (session.late_count ?? 0)
  const rate = total > 0 ? attended / total : 0

  async function handleExpand() {
    setExpanded((e) => !e)
    if (!expanded && !records) {
      try {
        const res = await lmsApi.getAttendanceRecords(session.attendance_session_id)
        setRecords(res.data)
      } catch { /* empty */ }
    }
  }

  const dateStr = session.opens_at
    ? new Date(session.opens_at).toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'short' })
    : ''

  return (
    <div className="border border-gray-200 rounded-lg overflow-hidden">
      <button
        onClick={handleExpand}
        className="w-full flex items-center justify-between px-4 py-3 text-left hover:bg-gray-50 transition-colors"
        aria-expanded={expanded}
      >
        <div className="flex items-center gap-3">
          <span className="text-sm font-medium text-gray-900">{session.title}</span>
          <span className="text-xs text-gray-400">{dateStr}</span>
        </div>
        <div className="flex items-center gap-3">
          <span className={`text-sm font-medium ${rate < threshold ? 'text-red-600' : 'text-gray-700'}`}>
            出勤率 {Math.round(rate * 100)}%
          </span>
          <motion.div animate={{ rotate: expanded ? 180 : 0 }} transition={reduced ? { duration: 0 } : TWEEN}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-gray-400">
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </motion.div>
        </div>
      </button>

      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            initial={reduced ? {} : { height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={reduced ? {} : { height: 0, opacity: 0 }}
            transition={reduced ? { duration: 0 } : { ...TWEEN, duration: 0.2 }}
            className="overflow-hidden"
          >
            {records === null ? (
              <div className="px-4 py-3">
                <motion.div className="h-4 bg-gray-100 rounded w-48"
                  animate={{ opacity: [0.4, 1, 0.4] }}
                  transition={{ duration: 1.5, repeat: Infinity, ease: 'easeInOut' }}
                  aria-hidden />
              </div>
            ) : (
              <div className="border-t border-gray-100 px-4 py-3">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-gray-500">
                        <th className="text-left pb-2 font-medium">姓名</th>
                        <th className="text-left pb-2 font-medium">学号</th>
                        <th className="text-left pb-2 font-medium">状态</th>
                        <th className="text-left pb-2 font-medium">备注</th>
                      </tr>
                    </thead>
                    <tbody>
                      {records.map((r) => (
                        <tr key={r.record_id} className="border-t border-gray-50">
                          <td className="py-1.5 text-gray-900">{r.real_name}</td>
                          <td className="py-1.5 text-gray-400">{r.student_number}</td>
                          <td className="py-1.5">
                            <span style={{ color: r.status === 'present' ? '#15803D' : r.status === 'absent' ? '#6B7280' : r.status === 'late' ? '#C2410C' : '#1D4ED8' }}>
                              {STATUS_CONFIG[r.status]?.label ?? r.status}
                            </span>
                          </td>
                          <td className="py-1.5 text-gray-400">{r.note ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {/* Leave-request review panel */}
                <PendingAmendmentsPanel
                  sessionId={session.attendance_session_id}
                  sectionId={sectionId}
                />
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}


// ── Leave-request review panel (teacher) ─────────────────────────────────────
/**
 * PendingAmendmentsPanel — Phase2 §2.5
 *
 * Shows pending 补签申请 for a given closed session.
 * Features:
 *   - Row: student name, date, reason excerpt, approve/reject inline
 *   - Accordion expand for full reason + attachment
 *   - Batch select all → batch approve/reject confirmation modal
 *   - Optimistic row state: 'pending' → 'approved' | 'rejected' (shows colored badge)
 */

interface AmendmentRowState {
  amendment: PendingAmendment
  localStatus: 'pending' | 'approved' | 'rejected'
  expanded: boolean
}

interface BatchConfirmModalProps {
  action: 'approve' | 'reject'
  count: number
  comment: string
  onCommentChange: (v: string) => void
  onConfirm: () => void
  onCancel: () => void
  processing: boolean
  reduced: boolean
}

function BatchConfirmModal({
  action, count, comment, onCommentChange, onConfirm, onCancel, processing, reduced,
}: BatchConfirmModalProps) {
  const isApprove = action === 'approve'
  return (
    <motion.div
      className="fixed inset-0 z-50 flex items-center justify-center"
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      transition={reduced ? { duration: 0 } : { type: 'tween', ease: 'easeOut', duration: 0.2 }}
    >
      <div className="absolute inset-0 bg-black/40" onClick={onCancel} />
      <motion.div
        className="relative bg-white rounded-lg shadow-xl w-full max-w-[460px] mx-4 p-6"
        initial={reduced ? {} : { opacity: 0, scale: 0.96, y: 6 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={reduced ? {} : { opacity: 0, scale: 0.96 }}
        transition={reduced ? { duration: 0 } : { type: 'tween', ease: 'easeOut', duration: 0.2 }}
      >
        <h2 className="text-base font-semibold text-gray-900 mb-2">
          批量{isApprove ? '批准' : '拒绝'}补签申请
        </h2>
        <p className="text-sm text-gray-600 mb-4">
          确认{isApprove ? '批准' : '拒绝'}所选的{' '}
          <span className="font-medium text-gray-900">{count}</span> 条申请？
        </p>
        <div className="mb-4">
          <label htmlFor="batch-comment" className="block text-xs font-medium text-gray-600 mb-1">
            {isApprove ? '批准备注（可选）' : '拒绝原因（可选）'}
          </label>
          <textarea
            id="batch-comment"
            value={comment}
            onChange={(e) => onCommentChange(e.target.value)}
            rows={3}
            placeholder={isApprove ? '如：情况属实，已批准' : '如：证明材料不足'}
            className="w-full rounded border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-400 resize-none"
          />
        </div>
        <div className="flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={processing}
            className="px-4 py-2 text-sm text-gray-600 hover:text-gray-800 disabled:opacity-50 transition-colors"
          >
            取消
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={processing}
            aria-busy={processing}
            className={[
              'flex items-center gap-2 px-5 py-2 text-white text-sm font-medium rounded-md min-w-[120px] justify-center disabled:opacity-60 transition-colors',
              isApprove ? 'bg-green-600 hover:bg-green-700' : 'bg-red-600 hover:bg-red-700',
            ].join(' ')}
          >
            {processing ? (
              <>
                <svg className="h-3.5 w-3.5 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden>
                  <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" className="opacity-25" />
                  <path fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" className="opacity-75" />
                </svg>
                处理中…
              </>
            ) : (isApprove ? `批准 ${count} 条` : `拒绝 ${count} 条`)}
          </button>
        </div>
      </motion.div>
    </motion.div>
  )
}

interface PendingAmendmentsPanelProps {
  sessionId: string
  sectionId: string
}

function PendingAmendmentsPanel({ sessionId, sectionId }: PendingAmendmentsPanelProps) {
  const reduced = useReducedMotion()
  const [rows, setRows] = useState<AmendmentRowState[]>([])
  const [loading, setLoading] = useState(true)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [batchAction, setBatchAction] = useState<'approve' | 'reject' | null>(null)
  const [batchComment, setBatchComment] = useState('')
  const [batchProcessing, setBatchProcessing] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  function showToast(msg: string) {
    if (toastTimer.current) clearTimeout(toastTimer.current)
    setToast(msg)
    toastTimer.current = setTimeout(() => setToast(null), 3000)
  }

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    lmsApi.getSessionAmendments(sessionId)
      .then((res) => {
        if (!cancelled) {
          setRows(
            res.data
              .filter((a) => a.status === 'pending')
              .map((a) => ({ amendment: a, localStatus: 'pending' as const, expanded: false }))
          )
          setLoading(false)
        }
      })
      .catch(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [sessionId])

  async function handleSingle(
    amendment: PendingAmendment,
    action: 'approve' | 'reject',
    comment?: string
  ) {
    try {
      const payload = comment
        ? { action, comment }
        : { action }
      await lmsApi.reviewAmendment(
        amendment.attendance_session_id,
        amendment.record_id,
        amendment.amendment_id,
        payload
      )
      setRows((prev) =>
        prev.map((r) =>
          r.amendment.amendment_id === amendment.amendment_id
            ? { ...r, localStatus: action === 'approve' ? 'approved' : 'rejected' }
            : r
        )
      )
      showToast(`已${action === 'approve' ? '批准' : '拒绝'} ${amendment.student_name} 的申请`)
    } catch {
      showToast('操作失败，请重试')
    }
  }

  async function handleBatchConfirm() {
    if (!batchAction || selectedIds.size === 0) return
    setBatchProcessing(true)
    const comment = batchComment || undefined
    const actions: Array<{ amendment_id: string; action: 'approve' | 'reject'; comment?: string }> =
      Array.from(selectedIds).map((id) =>
        comment
          ? { amendment_id: id, action: batchAction, comment }
          : { amendment_id: id, action: batchAction }
      )
    try {
      // Use batch endpoint if available; fall back to serial
      try {
        await lmsApi.batchReviewAmendments(sessionId, { actions })
      } catch {
        // Fall back: process serially
        await Promise.allSettled(
          actions.map((a) => {
            const row = rows.find((r) => r.amendment.amendment_id === a.amendment_id)
            if (!row) return Promise.resolve()
            const p = a.comment
              ? { action: a.action, comment: a.comment }
              : { action: a.action }
            return lmsApi.reviewAmendment(
              row.amendment.attendance_session_id,
              row.amendment.record_id,
              a.amendment_id,
              p
            )
          })
        )
      }
      const newStatus = batchAction === 'approve' ? 'approved' as const : 'rejected' as const
      setRows((prev) =>
        prev.map((r) =>
          selectedIds.has(r.amendment.amendment_id) ? { ...r, localStatus: newStatus } : r
        )
      )
      showToast(`已${batchAction === 'approve' ? '批准' : '拒绝'} ${selectedIds.size} 条申请`)
      setSelectedIds(new Set())
      setBatchAction(null)
      setBatchComment('')
    } catch {
      showToast('批量操作失败，请重试')
    } finally {
      setBatchProcessing(false)
    }
  }

  const pendingRows = rows.filter((r) => r.localStatus === 'pending')

  if (loading) {
    return (
      <div className="mt-4">
        <h3 className="text-sm font-medium text-gray-700 mb-2">补签申请</h3>
        <div className="animate-pulse h-16 rounded bg-gray-100" />
      </div>
    )
  }

  if (rows.length === 0) return null

  return (
    <div className="mt-6" aria-label="补签申请列表">
      {/* Toast */}
      <AnimatePresence>
        {toast && (
          <motion.div
            key="amendment-toast"
            className="fixed top-4 left-1/2 -translate-x-1/2 z-50 bg-gray-900 text-white text-sm px-4 py-2.5 rounded-md shadow-lg"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={reduced ? { duration: 0 } : { type: 'tween', duration: 0.2 }}
            role="status"
            aria-live="polite"
          >
            {toast}
          </motion.div>
        )}
      </AnimatePresence>

      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <ClipboardCheck className="h-4 w-4 text-gray-500" aria-hidden="true" />
          <h3 className="text-sm font-medium text-gray-700">
            补签申请
            {pendingRows.length > 0 && (
              <span className="ml-1.5 rounded-full bg-orange-100 text-orange-700 text-xs px-1.5 py-0.5">
                {pendingRows.length} 待审
              </span>
            )}
          </h3>
        </div>
        {/* Batch action bar */}
        {selectedIds.size > 0 && (
          <div className="flex items-center gap-2">
            <span className="text-xs text-gray-500">已选 {selectedIds.size} 条</span>
            <button
              type="button"
              onClick={() => setBatchAction('approve')}
              className="text-xs px-3 py-1.5 rounded border border-green-400 text-green-700 hover:bg-green-50 transition-colors"
            >
              批量批准
            </button>
            <button
              type="button"
              onClick={() => setBatchAction('reject')}
              className="text-xs px-3 py-1.5 rounded border border-red-300 text-red-600 hover:bg-red-50 transition-colors"
            >
              批量拒绝
            </button>
          </div>
        )}
      </div>

      {/* Amendment rows */}
      <div className="rounded-lg border border-gray-200 overflow-hidden divide-y divide-gray-50">
        {rows.map((r) => {
          const a = r.amendment
          const isSelected = selectedIds.has(a.amendment_id)
          const isDone = r.localStatus !== 'pending'
          return (
            <div
              key={a.amendment_id}
              className={`px-4 py-3 ${isDone ? 'bg-gray-50 opacity-60' : 'bg-white'}`}
            >
              <div className="flex items-center gap-3">
                {/* Checkbox (only for pending) */}
                {!isDone && (
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => {
                      setSelectedIds((prev) => {
                        const next = new Set(prev)
                        if (isSelected) next.delete(a.amendment_id)
                        else next.add(a.amendment_id)
                        return next
                      })
                    }}
                    className="h-4 w-4 rounded border-gray-300 accent-orange-600 shrink-0"
                    aria-label={`选择 ${a.student_name} 的申请`}
                  />
                )}

                {/* Status badge */}
                {isDone && (
                  <span
                    className={`shrink-0 rounded px-2 py-0.5 text-xs font-medium ${
                      r.localStatus === 'approved'
                        ? 'bg-green-100 text-green-700'
                        : 'bg-red-100 text-red-700'
                    }`}
                  >
                    {r.localStatus === 'approved' ? '已批准' : '已拒绝'}
                  </span>
                )}

                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-medium text-gray-900">{a.student_name}</span>
                    <span className="text-xs text-gray-400">{a.student_number}</span>
                    <span className="text-xs text-gray-400">{a.session_date ? new Date(a.session_date).toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' }) : ''}</span>
                  </div>
                  <p className="text-xs text-gray-500 mt-0.5 line-clamp-1">{a.reason}</p>
                </div>

                {/* Row actions */}
                {!isDone && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleSingle(a, 'approve')}
                      className="text-xs px-2.5 py-1 rounded border border-green-400 text-green-700 hover:bg-green-50 transition-colors"
                    >
                      批准
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleSingle(a, 'reject')}
                      className="text-xs px-2.5 py-1 rounded border border-red-300 text-red-600 hover:bg-red-50 transition-colors"
                    >
                      拒绝
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRows((prev) =>
                          prev.map((row) =>
                            row.amendment.amendment_id === a.amendment_id
                              ? { ...row, expanded: !row.expanded }
                              : row
                          )
                        )
                      }}
                      className="text-xs text-gray-400 hover:text-gray-600 px-1"
                      aria-expanded={r.expanded}
                      aria-label="展开详情"
                    >
                      {r.expanded ? '收起' : '详情'}
                    </button>
                  </div>
                )}
              </div>

              {/* Accordion: full reason + attachment */}
              <AnimatePresence initial={false}>
                {r.expanded && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={reduced ? { duration: 0 } : { type: 'tween', ease: 'easeOut', duration: 0.2 }}
                    className="overflow-hidden"
                  >
                    <div className="mt-2 pt-2 border-t border-gray-100 space-y-2">
                      <div>
                        <p className="text-xs text-gray-500 mb-0.5">缺勤原因</p>
                        <p className="text-sm text-gray-700 leading-relaxed">{a.reason}</p>
                      </div>
                      {a.attachment_url && (
                        <div>
                          <p className="text-xs text-gray-500 mb-0.5">附件</p>
                          <a
                            href={a.attachment_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-sm text-blue-600 underline hover:text-blue-800"
                          >
                            查看证明材料
                          </a>
                        </div>
                      )}
                      <p className="text-xs text-gray-400">
                        提交时间：{new Date(a.submitted_at).toLocaleString('zh-CN')}
                      </p>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )
        })}
      </div>

      {/* Batch confirm modal */}
      <AnimatePresence>
        {batchAction !== null && (
          <BatchConfirmModal
            action={batchAction}
            count={selectedIds.size}
            comment={batchComment}
            onCommentChange={setBatchComment}
            onConfirm={() => void handleBatchConfirm()}
            onCancel={() => { setBatchAction(null); setBatchComment('') }}
            processing={batchProcessing}
            reduced={Boolean(reduced)}
          />
        )}
      </AnimatePresence>
    </div>
  )
}

// ── Student row ───────────────────────────────────────────────────────────────
interface StudentRowProps {  row: RowState
  threshold: number
  onChange: (studentId: string, status: AttendanceRecordStatus) => void
  onNoteChange: (studentId: string, note: string) => void
  onNoteToggle: (studentId: string) => void
}

function StudentRow({ row, threshold, onChange, onNoteChange, onNoteToggle }: StudentRowProps) {
  const reduced = useReducedMotion()
  const color = avatarColor(row.real_name)
  const firstChar = row.real_name.charAt(0)

  return (
    <div className={`border-b border-gray-100 last:border-0 ${row.attendance_rate < threshold ? 'bg-orange-50' : ''}`}>
      <div className="flex items-center gap-3 px-0 py-0" style={{ height: 52 }}>
        {/* Avatar */}
        <div
          className="w-6 h-6 rounded-full flex items-center justify-center shrink-0 text-white"
          style={{ backgroundColor: color, fontSize: 10, fontWeight: 500 }}
          aria-hidden
        >
          {firstChar}
        </div>

        {/* Name */}
        <div className="flex-1 min-w-0">
          <span className="text-sm font-medium text-gray-900">{row.real_name}</span>
          <span className="ml-2 text-xs text-gray-400">{row.student_number}</span>
        </div>

        {/* 4-segment status control */}
        <div
          className="flex items-center rounded-md overflow-hidden shrink-0"
          style={{ height: 32, backgroundColor: '#F3F4F6' }}
          role="group"
          aria-label={`${row.real_name}出勤状态`}
        >
          {STATUS_ORDER.map((s) => {
            const cfg = STATUS_CONFIG[s]
            const active = row.status === s
            return (
              <button
                key={s}
                onClick={() => onChange(row.student_id, s)}
                className="flex items-center justify-center text-xs transition-colors"
                style={{
                  width: 56,
                  height: 32,
                  backgroundColor: active ? cfg.activeBg : 'transparent',
                  color: active ? cfg.activeText : '#6B7280',
                  fontWeight: active ? 500 : 400,
                }}
                aria-pressed={active}
              >
                {cfg.label}
              </button>
            )
          })}
        </div>

        {/* Note icon */}
        <button
          onClick={() => onNoteToggle(row.student_id)}
          className="shrink-0 p-1 transition-colors"
          aria-label="备注"
          style={{ color: row.note ? '#60A5FA' : '#D1D5DB' }}
        >
          <MessageSquare size={16} />
        </button>
      </div>

      {/* Inline note input */}
      <AnimatePresence initial={false}>
        {row.noteOpen && (
          <motion.div
            initial={reduced ? {} : { height: 0, opacity: 0 }}
            animate={{ height: 60, opacity: 1 }}
            exit={reduced ? {} : { height: 0, opacity: 0 }}
            transition={reduced ? { duration: 0 } : { ...TWEEN, duration: 0.2 }}
            className="overflow-hidden"
          >
            <div className="pb-2 pl-9 pr-2">
              <input
                type="text"
                value={row.note}
                onChange={(e) => onNoteChange(row.student_id, e.target.value)}
                placeholder="备注（如：今天迟到 20 分钟）"
                className="w-full border border-gray-200 rounded-md px-3 py-1.5 text-xs focus:outline-none focus:border-blue-400"
                autoFocus
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}


// ── Page ──────────────────────────────────────────────────────────────────────
type PageMode = 'idle' | 'roll-call' | 'summary'

export default function AttendancePage() {
  const params = useParams<{ courseId: string; sectionId: string }>()
  const { courseId, sectionId } = params
  const router = useRouter()
  const reduced = useReducedMotion()

  const [section, setSection] = useState<Section | null>(null)
  const [activeSession, setActiveSession] = useState<SectionAttendanceSession | null>(null)
  const [historySessions, setHistorySessions] = useState<SectionAttendanceSession[]>([])
  const [mode, setMode] = useState<PageMode>('idle')
  const [rows, setRows] = useState<RowState[]>([])
  const [openingSession, setOpeningSession] = useState(false)
  const [showEndModal, setShowEndModal] = useState(false)
  const [endingSession, setEndingSession] = useState(false)
  const [toast, setToast] = useState<{ msg: string; undo?: () => void } | null>(null)
  const [summaryMsg, setSummaryMsg] = useState<string | null>(null)
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Load section + sessions
  const loadData = useCallback(async () => {
    try {
      const [sectionData, sessionsRes, studentsRes] = await Promise.all([
        lmsApi.getSection(sectionId),
        lmsApi.getAttendanceSessions2(sectionId),
        lmsApi.getSectionStudents(sectionId, { page_size: 200 }),
      ])
      setSection(sectionData)
      const open = sessionsRes.data.find((s) => s.status === 'open') ?? null
      const closed = sessionsRes.data.filter((s) => s.status === 'closed')
      setActiveSession(open)
      setHistorySessions(closed)
      if (open) {
        // Already have an open session — load existing records
        const recRes = await lmsApi.getAttendanceRecords(open.attendance_session_id, { page_size: 200 })
        const rowData = buildRows(studentsRes.data)
        const recordMap = new Map(recRes.data.map((r) => [r.student_id, r.status]))
        setRows(rowData.map((r) => ({ ...r, status: recordMap.get(r.student_id) ?? null })))
        setMode('roll-call')
      } else {
        setRows(buildRows(studentsRes.data))
        setMode('idle')
      }
    } catch { /* empty */ }
  }, [sectionId])

  useEffect(() => { loadData() }, [loadData])

  function showToast(msg: string, undo?: () => void) {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    setToast(undo ? { msg, undo } : { msg })
    toastTimerRef.current = setTimeout(() => setToast(null), 3000)
  }

  // Open session
  async function handleOpenSession() {
    setOpeningSession(true)
    try {
      const session = await lmsApi.createAttendanceSession(sectionId, {
        title: `第${historySessions.length + 1}次课签到`,
        check_in_method: 'code',
      })
      setActiveSession(session)
      setMode('roll-call')
    } catch { /* empty */ } finally {
      setOpeningSession(false)
    }
  }

  // Cancel session (abandon without saving)
  function handleCancelSession() {
    setActiveSession(null)
    setMode('idle')
    setRows((prev) => prev.map((r) => ({ ...r, status: null, note: '', noteOpen: false })))
  }

  // Mark all present
  function markAllPresent() {
    const previous = rows.map((r) => ({ ...r }))
    setRows((prev) => prev.map((r) => ({ ...r, status: 'present' })))
    const count = rows.length
    showToast(`已将 ${count} 名学生标记为出勤`, () => {
      setRows(previous)
      setToast(null)
    })
  }

  // Clear all
  function clearAll() {
    setRows((prev) => prev.map((r) => ({ ...r, status: null })))
  }

  // Change row status
  function handleRowChange(studentId: string, status: AttendanceRecordStatus) {
    setRows((prev) => prev.map((r) => r.student_id === studentId ? { ...r, status } : r))
  }

  // Change note
  function handleNoteChange(studentId: string, note: string) {
    setRows((prev) => prev.map((r) => r.student_id === studentId ? { ...r, note } : r))
  }

  // Toggle note field
  function handleNoteToggle(studentId: string) {
    setRows((prev) => prev.map((r) => r.student_id === studentId ? { ...r, noteOpen: !r.noteOpen } : r))
  }

  // End session
  async function handleEndConfirm() {
    if (!activeSession) return
    setEndingSession(true)
    try {
      // Submit all unmarked as absent
      const finalRows = rows.map((r) => ({ ...r, status: r.status ?? 'absent' as AttendanceRecordStatus }))
      await lmsApi.submitAttendanceBatch(
        activeSession.attendance_session_id,
        finalRows.map((r) => {
          const rec: { student_id: string; status: AttendanceRecordStatus; note?: string } = {
            student_id: r.student_id,
            status: r.status!,
          }
          if (r.note) rec.note = r.note
          return rec
        })
      )
      await lmsApi.closeAttendanceSession(activeSession.attendance_session_id)
      const attended = finalRows.filter((r) => r.status === 'present' || r.status === 'late').length
      const absent = finalRows.filter((r) => r.status === 'absent').length
      setSummaryMsg(`本次出勤：已签到 ${attended} / ${rows.length}，缺勤 ${absent} 人`)
      setMode('summary')
      setActiveSession(null)
      setShowEndModal(false)
      // Reload history
      const sessRes = await lmsApi.getAttendanceSessions2(sectionId)
      setHistorySessions(sessRes.data.filter((s) => s.status === 'closed'))
    } catch { /* empty */ } finally {
      setEndingSession(false)
    }
  }

  const markedCount = rows.filter((r) => r.status !== null).length
  const unmarkedCount = rows.length - markedCount
  const threshold = section?.attendance_threshold ?? 0.75

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Toast — top center */}
      <AnimatePresence>
        {toast && (
          <motion.div
            key="toast"
            className="fixed top-4 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 bg-gray-900 text-white text-sm rounded-md px-4 py-2.5 shadow-lg max-w-[360px]"
            initial={reduced ? {} : { opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduced ? {} : { opacity: 0, y: -8 }}
            transition={reduced ? { duration: 0 } : TWEEN}
            role="status"
            aria-live="polite"
          >
            <span>{toast.msg}</span>
            {toast.undo && (
              <button
                onClick={toast.undo}
                className="ml-1 underline text-white hover:text-gray-200 transition-colors"
              >
                撤销
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6">
        {/* Breadcrumb */}
        <div className="text-sm text-gray-500 mb-4">
          <button onClick={() => router.push('/teacher/courses')} className="hover:text-gray-700 transition-colors">课程</button>
          <span className="mx-1.5">/</span>
          <button onClick={() => router.push(`/teacher/courses/${courseId}/sections`)} className="hover:text-gray-700 transition-colors">
            {section?.course_name ?? '班级'}
          </button>
          <span className="mx-1.5">/</span>
          <button onClick={() => router.push(`/teacher/courses/${courseId}/sections/${sectionId}`)} className="hover:text-gray-700 transition-colors">
            {section?.section_code ?? '班级详情'}
          </button>
          <span className="mx-1.5">/</span>
          <span className="text-gray-700">出勤管理</span>
        </div>

        {/* Header */}
        <div className="flex items-center justify-between mb-6">
          <div>
            <h1 className="text-xl font-semibold text-gray-900">出勤管理</h1>
            {section && (
              <p className="text-sm text-gray-500 mt-0.5">
                {section.section_code} · {section.current_enrollment} 名学生
              </p>
            )}
          </div>
          {mode === 'idle' && (
            <button
              onClick={handleOpenSession}
              disabled={openingSession}
              aria-busy={openingSession}
              className="flex items-center gap-2 px-5 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-medium rounded-md transition-colors min-w-[120px] justify-center"
              style={{ height: 40 }}
            >
              {openingSession ? (
                <>
                  <svg className="h-3.5 w-3.5 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden>
                    <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" className="opacity-25" />
                    <path fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" className="opacity-75" />
                  </svg>
                  开启中…
                </>
              ) : '开启签到'}
            </button>
          )}
          {mode === 'roll-call' && (
            <div className="flex items-center gap-3">
              <button
                onClick={handleCancelSession}
                className="text-sm text-gray-500 hover:text-gray-700 transition-colors"
              >
                取消
              </button>
              <button
                onClick={() => setShowEndModal(true)}
                className="px-5 py-2 bg-red-600 hover:bg-red-700 text-white text-sm font-medium rounded-md transition-colors min-w-[120px]"
                style={{ height: 40 }}
              >
                结束签到
              </button>
            </div>
          )}
        </div>

        {/* No session today info */}
        {mode === 'idle' && section && (
          <p className="text-sm text-gray-400 mb-6">
            今天没有进行中的签到会话。点击"开启签到"开始本次课点名。
          </p>
        )}

        {/* Summary after close */}
        {mode === 'summary' && summaryMsg && (
          <div className="flex items-center gap-2 px-4 py-3 bg-green-50 border border-green-200 rounded-lg mb-6 text-sm text-green-800">
            <CheckCircle2 size={16} className="shrink-0 text-green-600" />
            {summaryMsg}
            <button
              onClick={() => { setSummaryMsg(null); setMode('idle') }}
              className="ml-1 text-green-700 hover:text-green-900 transition-colors underline"
            >
              查看完整名单
            </button>
          </div>
        )}

        {/* Roll-call panel */}
        {mode === 'roll-call' && (
          <div className="bg-white border border-gray-200 rounded-lg overflow-hidden mb-6">
            {/* Batch actions bar — sticky */}
            <div
              className="sticky z-10 flex items-center gap-3 px-4 border-b border-gray-200"
              style={{ top: 0, background: '#fff', padding: '8px 16px' }}
            >
              <button
                onClick={markAllPresent}
                className="text-xs h-8 px-3 rounded-md border border-green-400 text-green-700 bg-white hover:bg-green-50 transition-colors"
              >
                全部标记出勤
              </button>
              <button
                onClick={clearAll}
                className="text-xs h-8 px-3 rounded-md border border-gray-300 text-gray-600 bg-white hover:bg-gray-50 transition-colors"
              >
                清除所有标记
              </button>
              <span className="ml-auto text-xs text-gray-500">
                已标记 {markedCount} / {rows.length}
              </span>
            </div>

            {/* Student rows */}
            <div className="px-4">
              {rows.map((row) => (
                <StudentRow
                  key={row.student_id}
                  row={row}
                  threshold={threshold}
                  onChange={handleRowChange}
                  onNoteChange={handleNoteChange}
                  onNoteToggle={handleNoteToggle}
                />
              ))}
            </div>

            {/* Sticky submit bar */}
            <div
              className="sticky bottom-0 bg-white border-t border-gray-200 flex items-center justify-between px-4 py-3 z-10"
            >
              <div>
                <span className="text-xs text-gray-500">已标记 {markedCount} / {rows.length} 人</span>
                {unmarkedCount > 0 && (
                  <span className="ml-3 text-xs text-orange-600">
                    还有 {unmarkedCount} 人未标记，提交后将记录为缺勤
                  </span>
                )}
              </div>
              <button
                onClick={() => setShowEndModal(true)}
                className="flex items-center gap-1.5 px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-md transition-colors"
                style={{ minWidth: 160, height: 44 }}
              >
                提交本次出勤
              </button>
            </div>
          </div>
        )}

        {/* Historical sessions */}
        {historySessions.length > 0 && (
          <div className="mt-4">
            <h2 className="text-sm font-medium text-gray-700 mb-3">历史出勤记录</h2>
            <div className="space-y-2">
              {historySessions.map((s) => (
                <HistoryRow
                  key={s.attendance_session_id}
                  session={s}
                  threshold={threshold}
                  sectionId={sectionId}
                />
              ))}
            </div>
          </div>
        )}
      </div>

      {/* End session modal */}
      <AnimatePresence>
        {showEndModal && (
          <EndSessionModal
            rows={rows}
            onClose={() => setShowEndModal(false)}
            onConfirm={handleEndConfirm}
            isPending={endingSession}
          />
        )}
      </AnimatePresence>
    </div>
  )
}

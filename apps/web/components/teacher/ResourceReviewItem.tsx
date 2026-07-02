'use client'

import { useOptimistic, useTransition, useState, useEffect, useRef, useCallback } from 'react'
import dynamic from 'next/dynamic'
import { AnimatePresence, motion } from 'framer-motion'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { communityApi } from '@/lib/api/community'
import { formatDateShort } from '@/lib/utils/date'

const DynamicMonaco = dynamic(
  () => import('@/components/tasks/MonacoEditorWrapper'),
  { ssr: false, loading: () => <div className="animate-pulse bg-neutral-100 h-96 w-full rounded" /> }
)

export interface ReviewResource {
  resource_id: string
  title: string
  type: string
  contributor_id: string
  contributor_reputation: number
  auto_quality_score: number
  created_at?: string
  url?: string
  file_url?: string
  ai_quality_dimensions?: {
    relevance_score: number
    accuracy_score: number
    value_score: number
  }
}

interface Props {
  resource: ReviewResource
  reviewerId: string
  onRemove: (id: string) => void
  onRestore: (r: ReviewResource) => void
  onSelect?: (id: string, checked: boolean) => void
  selected?: boolean
}

const TYPE_LABEL: Record<string, string> = {
  document: '文档', video: '视频', code: '代码', exercise: '练习', pdf: 'PDF',
}

/** AI quality score progress bar with color gradient (red→yellow→green) */
function QualityScoreBar({ label, score }: { label: string; score: number }) {
  // Clamp score to [0, 1]
  const clampedScore = Math.max(0, Math.min(1, score))
  const percentage = Math.round(clampedScore * 100)

  // Color gradient: red (0) → yellow (0.5) → green (1)
  const getColor = (s: number): string => {
    if (s < 0.5) {
      // Red to Yellow: interpolate from rgb(220, 38, 38) to rgb(234, 179, 8)
      const ratio = s * 2
      const r = Math.round(220 + (234 - 220) * ratio)
      const g = Math.round(38 + (179 - 38) * ratio)
      const b = Math.round(38 + (8 - 38) * ratio)
      return `rgb(${r}, ${g}, ${b})`
    } else {
      // Yellow to Green: interpolate from rgb(234, 179, 8) to rgb(34, 197, 94)
      const ratio = (s - 0.5) * 2
      const r = Math.round(234 + (34 - 234) * ratio)
      const g = Math.round(179 + (197 - 179) * ratio)
      const b = Math.round(8 + (94 - 8) * ratio)
      return `rgb(${r}, ${g}, ${b})`
    }
  }

  const barColor = getColor(clampedScore)

  return (
    <div className="flex items-center gap-2">
      <span className="text-xs text-gray-600 w-16 shrink-0">{label}</span>
      <div className="flex-1 h-2 bg-gray-200 rounded-full overflow-hidden">
        <div
          className="h-full rounded-full transition-all duration-300"
          style={{
            width: `${percentage}%`,
            backgroundColor: barColor,
          }}
          role="progressbar"
          aria-valuenow={percentage}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={`${label}: ${percentage}%`}
        />
      </div>
      <span className="text-xs text-gray-500 w-10 text-right">{percentage}%</span>
    </div>
  )
}

function PreviewModal({
  resource,
  onClose,
}: {
  resource: ReviewResource
  onClose: () => void
}) {
  const overlayRef = useRef<HTMLDivElement>(null)
  const fileUrl = resource.url ?? resource.file_url ?? null

  // Close on Escape
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  function handleOverlayClick(e: React.MouseEvent<HTMLDivElement>) {
    if (e.target === overlayRef.current) onClose()
  }

  function renderContent() {
    if (!fileUrl) {
      return (
        <p className="text-sm text-gray-500 py-8 text-center">
          暂无预览 — 该资源未提供 URL
        </p>
      )
    }
    const type = resource.type.toLowerCase()
    if (type === 'pdf' || type === 'document') {
      return (
        <iframe
          src={fileUrl}
          className="w-full h-96 border-0"
          sandbox="allow-scripts allow-same-origin"
          title={`预览：${resource.title}`}
        />
      )
    }
    if (type === 'video') {
      return (
        <video controls className="w-full max-h-96" preload="metadata">
          <source src={fileUrl} />
          您的浏览器不支持 video 标签。
        </video>
      )
    }
    if (type === 'code') {
      return (
        <div className="h-[400px]">
          <DynamicMonaco
            value=""
            onChange={() => undefined}
            phase="ai_assisted"
            sessionId=""
            studentId=""
          />
        </div>
      )
    }
    return (
      <div className="py-6 flex flex-col items-center gap-3">
        <p className="text-sm text-gray-600">类型：{TYPE_LABEL[resource.type] ?? '未知类型'}</p>
        <a
          href={fileUrl}
          download
          className="rounded bg-orange-600 px-4 py-2 text-sm text-white hover:bg-orange-700"
        >
          下载文件
        </a>
      </div>
    )
  }

  const content = (
    <AnimatePresence>
      <motion.div
        ref={overlayRef}
        className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ type: 'spring', stiffness: 300, damping: 30 }}
        onClick={handleOverlayClick}
        role="dialog"
        aria-modal="true"
        aria-label={`预览：${resource.title}`}
      >
        <motion.div
          className="relative w-3/4 max-w-3xl bg-white rounded-lg p-4 shadow-xl"
          initial={{ scale: 0.92, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          exit={{ scale: 0.92, opacity: 0 }}
          transition={{ type: 'spring', stiffness: 350, damping: 28 }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-semibold text-gray-900 truncate pr-4" title={resource.title}>{resource.title}</h2>
            <button
              onClick={onClose}
              aria-label="关闭预览"
              className="rounded p-1 text-gray-500 hover:bg-gray-100 hover:text-gray-900"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          {renderContent()}
        </motion.div>
      </motion.div>
    </AnimatePresence>
  )

  if (typeof document === 'undefined') return null
  return createPortal(content, document.body)
}

// ── Modification request modal ─────────────────────────────────────────────────
interface ModificationModalProps {
  resourceTitle: string
  comment: string
  onChangeComment: (v: string) => void
  submitAttempted: boolean
  submitting: boolean
  onSubmit: () => void
  onClose: () => void
}

function ModificationModal({
  resourceTitle,
  comment,
  onChangeComment,
  submitAttempted,
  submitting,
  onSubmit,
  onClose,
}: ModificationModalProps) {
  const overlayRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const MAX = 500
  const trimLen = comment.trim().length
  const invalid = trimLen < 10
  const showError = submitAttempted && invalid

  // Escape closes
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  // Focus textarea on mount
  useEffect(() => {
    setTimeout(() => textareaRef.current?.focus(), 20)
  }, [])

  function handleOverlayClick(e: React.MouseEvent<HTMLDivElement>) {
    if (e.target === overlayRef.current) onClose()
  }

  return (
    <AnimatePresence>
      <motion.div
        ref={overlayRef}
        className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ type: 'tween', ease: [0, 0, 0.2, 1], duration: 0.18 }}
        onClick={handleOverlayClick}
        role="dialog"
        aria-modal="true"
        aria-label="要求修改"
      >
        <motion.div
          className="bg-white rounded-lg p-6 w-full max-w-md shadow-xl"
          initial={{ scale: 0.93, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          exit={{ scale: 0.93, opacity: 0 }}
          transition={{ type: 'spring', stiffness: 350, damping: 28 }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between mb-1">
            <h2 className="font-semibold text-gray-900">要求修改</h2>
            <button
              onClick={onClose}
              aria-label="关闭"
              className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <p className="text-xs text-gray-500 mb-4 truncate">
            资源：{resourceTitle}
          </p>

          <label htmlFor="mod-comment" className="block text-sm text-gray-700 mb-1">
            请说明需要修改的内容
          </label>
          <textarea
            id="mod-comment"
            ref={textareaRef}
            value={comment}
            onChange={(e) => onChangeComment(e.target.value)}
            placeholder="请说明需要修改的内容（最少 10 字）"
            rows={4}
            maxLength={MAX}
            aria-required="true"
            aria-invalid={showError}
            aria-describedby={showError ? 'mod-comment-error' : 'mod-comment-count'}
            className={`w-full rounded border px-3 py-2 text-sm focus:outline-none resize-none ${
              showError
                ? 'border-red-500 focus:border-red-500'
                : 'border-gray-300 focus:border-orange-500'
            }`}
          />
          <div className="flex items-center justify-between mt-1 mb-5">
            {showError ? (
              <p id="mod-comment-error" role="alert" className="text-xs text-red-600">
                修改说明不能少于 10 个字符
              </p>
            ) : (
              <span />
            )}
            <span id="mod-comment-count" className="text-xs text-gray-400 ml-auto">
              已输入 {comment.length} / {MAX} 字
            </span>
          </div>

          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="rounded border border-gray-300 px-4 py-2 text-sm text-gray-600 hover:bg-gray-50 disabled:opacity-60"
            >
              取消
            </button>
            <button
              type="button"
              onClick={onSubmit}
              disabled={submitting}
              className="rounded bg-amber-600 px-4 py-2 text-sm text-white hover:bg-amber-700 disabled:opacity-60"
            >
              {submitting ? '发送中…' : '发送修改请求'}
            </button>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  )
}

/** Post a student notification after a review decision. Best-effort — never throws. */
async function postReviewNotification(
  resourceId: string,
  contributorId: string,
  action: 'approve' | 'reject',
  reason?: string
): Promise<void> {
  try {
    await fetch(`/api/community/resources/${encodeURIComponent(resourceId)}/review-notify`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        student_id: contributorId,
        notification_type: action === 'approve' ? 'resource_approved' : 'resource_rejected',
        ...(reason ? { reason } : {}),
      }),
    })
  } catch {
    // best-effort: notification failure must not block the review flow
  }
}

export function ResourceReviewItem({ resource, reviewerId, onRemove, onRestore, onSelect, selected }: Props) {
  const [rejectReason, setRejectReason] = useState('')
  const [rejectSubmitAttempted, setRejectSubmitAttempted] = useState(false)
  const [showReject, setShowReject] = useState(false)
  const [showPreview, setShowPreview] = useState(false)
  const [toast, setToast] = useState<{ msg: string; onUndo: (() => void) | null } | null>(null)
  const [, startTransition] = useTransition()
  const [optimisticRemoved, setOptimisticRemoved] = useOptimistic(false)

  // ── Request-modification modal state ────────────────────────────────────────
  const [showModModal, setShowModModal] = useState(false)
  const [modComment, setModComment] = useState('')
  const [modSubmitAttempted, setModSubmitAttempted] = useState(false)
  const [modSubmitting, setModSubmitting] = useState(false)
  const modTextareaRef = useRef<HTMLTextAreaElement>(null)

  const openModModal = useCallback(() => {
    setModComment('')
    setModSubmitAttempted(false)
    setShowModModal(true)
  }, [])

  const closeModModal = useCallback(() => {
    setShowModModal(false)
  }, [])

  // Focus textarea when modal opens
  useEffect(() => {
    if (showModModal) {
      setTimeout(() => modTextareaRef.current?.focus(), 30)
    }
  }, [showModModal])

  async function handleModSubmit() {
    setModSubmitAttempted(true)
    if (modComment.trim().length < 10) return
    setModSubmitting(true)
    try {
      await communityApi.requestModification(resource.resource_id, { comment: modComment.trim() })
      setShowModModal(false)
      showToast('修改请求已发送')
      onRemove(resource.resource_id)
    } catch (err) {
      showToast(`发送失败：${err instanceof Error ? err.message : '未知错误'}`)
    } finally {
      setModSubmitting(false)
    }
  }

  function showToast(msg: string, onUndo?: () => void) {
    setToast({ msg, onUndo: onUndo ?? null })
    setTimeout(() => setToast(null), 5000)
  }

  async function handleApprove() {
    startTransition(() => { setOptimisticRemoved(true) })
    onRemove(resource.resource_id)

    try {
      await communityApi.reviewResource(resource.resource_id, { reviewer_id: reviewerId, action: 'approve' })
      // Notify student (best-effort)
      await postReviewNotification(resource.resource_id, resource.contributor_id, 'approve')
      showToast('已通过', () => { void handleUndoApprove() })
    } catch (err) {
      onRestore(resource)
      showToast(`通过失败：${err instanceof Error ? err.message : '未知错误'}`)
    }
  }

  async function handleUndoApprove() {
    try {
      await communityApi.reviewResource(resource.resource_id, { reviewer_id: reviewerId, action: 'edit', feedback: 'undo' })
    } catch {
      // best-effort
    }
    onRestore(resource)
    setToast(null)
  }

  async function handleReject() {
    setRejectSubmitAttempted(true)
    if (rejectReason.trim().length < 5) return
    startTransition(() => { setOptimisticRemoved(true) })
    onRemove(resource.resource_id)

    try {
      await communityApi.reviewResource(resource.resource_id, { reviewer_id: reviewerId, action: 'reject', feedback: rejectReason })
      // Notify student (best-effort)
      await postReviewNotification(resource.resource_id, resource.contributor_id, 'reject', rejectReason)
      showToast('已拒绝')
    } catch (err) {
      onRestore(resource)
      showToast(`拒绝失败：${err instanceof Error ? err.message : '未知错误'}`)
    }
  }

  if (optimisticRemoved) return null

  const charCount = rejectReason.length
  const rejectValid = rejectReason.trim().length >= 5
  const showRejectError = rejectSubmitAttempted && !rejectValid

  return (
    <li className="flex flex-col gap-2 rounded-lg border bg-white p-4 shadow-sm">
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          {onSelect !== undefined && (
            <input
              type="checkbox"
              checked={selected ?? false}
              onChange={(e) => onSelect(resource.resource_id, e.target.checked)}
              aria-label={`选择：${resource.title}`}
              className="mt-1 h-4 w-4 rounded border-gray-300 accent-orange-600 shrink-0"
            />
          )}
          <div className="min-w-0">
            <p className="font-medium text-gray-900 truncate" title={resource.title}>{resource.title}</p>
            <p className="text-xs text-gray-500 mt-0.5">
              {TYPE_LABEL[resource.type] ?? '未知类型'}
              {' · '}贡献者：{resource.contributor_id.slice(0, 8)}…
              {' · '}信誉：{resource.contributor_reputation.toFixed(1)}
              {resource.created_at && (' · ' + formatDateShort(resource.created_at))}
            </p>
            {/* AI quality dimensions with progress bars */}
            {resource.ai_quality_dimensions && (
              <div className="mt-2 space-y-1">
                <QualityScoreBar
                  label="相关性"
                  score={resource.ai_quality_dimensions.relevance_score}
                />
                <QualityScoreBar
                  label="准确性"
                  score={resource.ai_quality_dimensions.accuracy_score}
                />
                <QualityScoreBar
                  label="价值"
                  score={resource.ai_quality_dimensions.value_score}
                />
              </div>
            )}
          </div>
        </div>
        <div className="flex shrink-0 gap-2">
          <button
            onClick={() => setShowPreview(true)}
            className="rounded border border-gray-300 px-3 py-1 text-xs text-gray-600 hover:bg-gray-50"
          >
            预览
          </button>
          <button
            onClick={handleApprove}
            className="rounded bg-green-600 px-3 py-1 text-xs text-white hover:bg-green-700"
          >
            通过
          </button>
          <button
            onClick={() => { setShowReject((v) => !v); setRejectSubmitAttempted(false) }}
            className="rounded border border-red-300 px-3 py-1 text-xs text-red-600 hover:bg-red-50"
          >
            拒绝
          </button>
          <button
            onClick={openModModal}
            className="rounded border border-amber-400 px-3 py-1 text-xs text-amber-700 hover:bg-amber-50"
          >
            要求修改
          </button>
        </div>
      </div>

      {showReject && (
        <div className="flex flex-col gap-1 mt-1">
          <div className="flex gap-2">
            <div className="flex-1 flex flex-col gap-0.5">
              <textarea
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="请填写拒绝理由（最少 5 字）"
                aria-label="拒绝原因"
                maxLength={200}
                rows={2}
                className={`w-full rounded border px-2 py-1 text-xs focus:outline-none resize-none ${
                  showRejectError ? 'border-red-500 focus:border-red-500' : 'border-gray-300 focus:border-orange-500'
                }`}
              />
              <div className="flex items-center justify-between">
                {showRejectError ? (
                  <p role="alert" className="text-xs text-red-600">请填写拒绝理由</p>
                ) : (
                  <span />
                )}
                <span className="text-xs text-gray-400 ml-auto">{charCount} / 200 字</span>
              </div>
            </div>
            <button
              onClick={handleReject}
              disabled={false}
              className="self-start rounded bg-red-600 px-3 py-1 text-xs text-white hover:bg-red-700 disabled:opacity-50"
            >
              确认拒绝
            </button>
          </div>
        </div>
      )}

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center justify-between rounded bg-gray-800 px-3 py-2 text-xs text-white"
        >
          <span>{toast.msg}</span>
          {toast.onUndo && (
            <button
              onClick={() => { toast.onUndo?.() }}
              className="ml-4 underline hover:no-underline"
            >
              撤销
            </button>
          )}
        </div>
      )}

      {showPreview && (
        <PreviewModal resource={resource} onClose={() => setShowPreview(false)} />
      )}

      {showModModal && typeof document !== 'undefined' && createPortal(
        <ModificationModal
          resourceTitle={resource.title}
          comment={modComment}
          onChangeComment={(v) => setModComment(v)}
          submitAttempted={modSubmitAttempted}
          submitting={modSubmitting}
          onSubmit={handleModSubmit}
          onClose={closeModModal}
        />,
        document.body
      )}
    </li>
  )
}

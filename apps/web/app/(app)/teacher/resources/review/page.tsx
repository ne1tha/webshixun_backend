'use client'

import { useState, useEffect, useCallback } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import { useUserStore } from '@/lib/store/userStore'
import { ResourceReviewItem, type ReviewResource } from '@/components/teacher/ResourceReviewItem'
import { lmsApi } from '@/lib/api/lms'
import { communityApi } from '@/lib/api/community'
import type { Course } from '@/lib/types/lms'

type ReviewSortBy = 'quality' | 'date' | 'type'

const REVIEW_SORT_OPTIONS: Array<{ key: ReviewSortBy; label: string; description: string }> = [
  { key: 'quality', label: '质量优先', description: '高质量分数优先处理' },
  { key: 'date', label: '最新优先', description: '最新提交的资源优先' },
  { key: 'type', label: '按类型分组', description: '相同类型资源集中处理' },
]

const BACKLOG_DISMISSED_KEY = 'review_backlog_dismissed'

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

export default function ResourceReviewPage() {
  const user = useUserStore((s) => s.user)
  const searchParams = useSearchParams()
  const router = useRouter()

  // Sort preference from URL, defaults to 'quality'
  const sortFromUrl = searchParams.get('sort') as ReviewSortBy | null
  const initialSort: ReviewSortBy =
    sortFromUrl && ['quality', 'date', 'type'].includes(sortFromUrl)
      ? sortFromUrl
      : 'quality'
  const [activeSortBy, setActiveSortBy] = useState<ReviewSortBy>(initialSort)

  // Update URL when sort changes
  useEffect(() => {
    const params = new URLSearchParams(searchParams.toString())
    if (activeSortBy !== 'quality') {
      params.set('sort', activeSortBy)
    } else {
      params.delete('sort')
    }
    const newSearch = params.toString()
    const newUrl = newSearch ? `?${newSearch}` : '/teacher/resources/review'
    router.replace(newUrl, { scroll: false })
  }, [activeSortBy, router, searchParams])

  // Course selector
  const [courses, setCourses] = useState<Course[]>([])
  const [coursesLoading, setCoursesLoading] = useState(true)
  const [coursesError, setCoursesError] = useState<string | null>(null)
  const [courseId, setCourseId] = useState('')

  // Resource list — all items fetched, but rendered in pages for DOM performance
  const REVIEW_PAGE_SIZE = 20
  const [resources, setResources] = useState<ReviewResource[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [visibleCount, setVisibleCount] = useState(REVIEW_PAGE_SIZE)

  // Batch selection
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())

  // Batch reject modal
  const [showBatchRejectModal, setShowBatchRejectModal] = useState(false)
  const [batchRejectReason, setBatchRejectReason] = useState('')
  const [batchRejectSubmitAttempted, setBatchRejectSubmitAttempted] = useState(false)
  const [batchProcessing, setBatchProcessing] = useState(false)

  // Batch progress indicator: "正在处理 X/N…"
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number } | null>(null)

  // Backlog warning banner
  const [backlogDismissed, setBacklogDismissed] = useState(true) // start dismissed; hydrate from localStorage
  useEffect(() => {
    try {
      const dismissed = localStorage.getItem(BACKLOG_DISMISSED_KEY)
      setBacklogDismissed(dismissed === '1')
    } catch {
      // localStorage unavailable (SSR or blocked)
    }
  }, [])

  function dismissBacklog() {
    setBacklogDismissed(true)
    try {
      localStorage.setItem(BACKLOG_DISMISSED_KEY, '1')
    } catch {
      // ignore
    }
  }

  // Reset backlog dismiss when a new course is selected (fresh queue)
  useEffect(() => {
    if (!courseId) return
    try {
      localStorage.removeItem(BACKLOG_DISMISSED_KEY)
      setBacklogDismissed(false)
    } catch {
      setBacklogDismissed(false)
    }
  }, [courseId])

  // Toast
  const [pageToast, setPageToast] = useState<string | null>(null)

  // ── Keyboard shortcuts: ⌘+Enter = batch approve, ⌘+Delete = batch reject ──
  // Design source: audit requirement §3 — keyboard shortcuts for review interface
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const meta = e.metaKey || e.ctrlKey
      if (!meta) return
      if (e.key === 'Enter' && selectedIds.size > 0 && !batchProcessing) {
        e.preventDefault()
        void handleBatchApprove()
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedIds.size > 0 && !batchProcessing) {
        e.preventDefault()
        openBatchReject()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedIds, batchProcessing])


  function showPageToast(msg: string) {
    setPageToast(msg)
    setTimeout(() => setPageToast(null), 5000)
  }

  // Load courses on mount
  useEffect(() => {
    setCoursesLoading(true)
    lmsApi.getCourses()
      .then((data) => {
        setCourses(data)
        setCoursesError(null)
        setCoursesLoading(false)
      })
      .catch((e: unknown) => {
        setCoursesError(e instanceof Error ? e.message : '课程加载失败')
        setCoursesLoading(false)
      })
  }, [])

  // Auto-select first course once courses load
  useEffect(() => {
    const first = courses[0]
    if (first && !courseId) {
      setCourseId(first.id)
    }
  }, [courses, courseId])

  // Load review queue when courseId changes
  useEffect(() => {
    if (!courseId.trim()) return
    let cancelled = false
    setLoading(true)
    fetch(`/api/community/resources/review-queue?course_id=${encodeURIComponent(courseId)}`, {
      credentials: 'include',
    })
      .then((res) => {
        if (!res.ok) throw new Error(res.statusText)
        return res.json() as Promise<{ resources: ReviewResource[] }>
      })
      .then((data) => {
        if (!cancelled) {
          setResources(data.resources ?? [])
          setVisibleCount(REVIEW_PAGE_SIZE) // reset visible window on new course
          setError(null)
          setLoading(false)
          setSelectedIds(new Set())
        }
      })
      .catch((e: unknown) => {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : '加载失败')
          setLoading(false)
        }
      })
    return () => { cancelled = true }
  }, [courseId])

  function handleRemove(id: string) {
    setResources((prev) => prev.filter((r) => r.resource_id !== id))
    setSelectedIds((prev) => {
      const next = new Set(prev)
      next.delete(id)
      return next
    })
  }

  function handleRestore(r: ReviewResource) {
    setResources((prev) => {
      if (prev.some((x) => x.resource_id === r.resource_id)) return prev
      return [r, ...prev]
    })
  }

  const handleSelect = useCallback((id: string, checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (checked) next.add(id)
      else next.delete(id)
      return next
    })
  }, [])

  const allSelected = resources.length > 0 && selectedIds.size === resources.length
  const someSelected = selectedIds.size > 0 && !allSelected

  // Sort resources based on active sort preference
  const sortedResources = [...resources].sort((a, b) => {
    if (activeSortBy === 'quality') {
      // Higher quality score first (descending)
      const aScore = a.auto_quality_score ?? 0
      const bScore = b.auto_quality_score ?? 0
      return bScore - aScore
    }
    if (activeSortBy === 'date') {
      // Newest first (descending by created_at)
      const aDate = a.created_at ? new Date(a.created_at).getTime() : 0
      const bDate = b.created_at ? new Date(b.created_at).getTime() : 0
      return bDate - aDate
    }
    if (activeSortBy === 'type') {
      // Group by type (alphabetical type name)
      return (a.type ?? '').localeCompare(b.type ?? '')
    }
    return 0
  })

  function handleSelectAll(checked: boolean) {
    if (checked) {
      setSelectedIds(new Set(resources.map((r) => r.resource_id)))
    } else {
      setSelectedIds(new Set())
    }
  }

  async function handleBatchApprove() {
    const ids = Array.from(selectedIds)
    if (ids.length === 0) return
    setBatchProcessing(true)
    setBatchProgress({ done: 0, total: ids.length })
    const reviewerId = user?.id ?? ''

    // Find contributor IDs for notifications (look up in current resource list)
    const resourceMap = new Map(resources.map((r) => [r.resource_id, r]))

    let done = 0
    await Promise.all(
      ids.map(async (id) => {
        await communityApi.reviewResource(id, { reviewer_id: reviewerId, action: 'approve' }).catch(() => null)

        // Post notification to student
        const res = resourceMap.get(id)
        if (res) {
          await postReviewNotification(id, res.contributor_id, 'approve')
        }

        done += 1
        setBatchProgress({ done, total: ids.length })
      })
    )

    setResources((prev) => prev.filter((r) => !selectedIds.has(r.resource_id)))
    const count = ids.length
    setSelectedIds(new Set())
    setBatchProcessing(false)
    setBatchProgress(null)
    showPageToast(`已处理 ${count} 条资源`)
  }

  function openBatchReject() {
    setBatchRejectReason('')
    setBatchRejectSubmitAttempted(false)
    setShowBatchRejectModal(true)
  }

  async function handleBatchRejectSubmit() {
    setBatchRejectSubmitAttempted(true)
    if (batchRejectReason.trim().length < 5) return
    const ids = Array.from(selectedIds)
    setBatchProcessing(true)
    setBatchProgress({ done: 0, total: ids.length })
    const reviewerId = user?.id ?? ''

    // Find contributor IDs for notifications
    const resourceMap = new Map(resources.map((r) => [r.resource_id, r]))

    let done = 0
    await Promise.all(
      ids.map(async (id) => {
        await communityApi.reviewResource(id, { reviewer_id: reviewerId, action: 'reject', feedback: batchRejectReason }).catch(() => null)

        // Post notification to student
        const res = resourceMap.get(id)
        if (res) {
          await postReviewNotification(id, res.contributor_id, 'reject', batchRejectReason)
        }

        done += 1
        setBatchProgress({ done, total: ids.length })
      })
    )

    setResources((prev) => prev.filter((r) => !selectedIds.has(r.resource_id)))
    const count = ids.length
    setSelectedIds(new Set())
    setBatchProcessing(false)
    setBatchProgress(null)
    setShowBatchRejectModal(false)
    showPageToast(`已处理 ${count} 条资源`)
  }

  const batchRejectValid = batchRejectReason.trim().length >= 5
  const showBatchRejectError = batchRejectSubmitAttempted && !batchRejectValid

  return (
    <section className="pb-24">
      <h1 className="mb-6 text-2xl font-bold text-gray-900">资源审核</h1>

      {/* Backlog warning banner: shown when pending resources > 20 and not dismissed */}
      {!backlogDismissed && resources.length > 20 && (
        <div
          role="alert"
          className="mb-4 flex items-center justify-between rounded-lg border border-amber-300 bg-amber-50 px-4 py-3"
        >
          <span className="text-sm text-amber-800">
            待审核资源积压（{resources.length} 个），建议优先处理
          </span>
          <button
            onClick={dismissBacklog}
            aria-label="关闭积压提示"
            className="ml-4 text-amber-600 hover:text-amber-900 text-lg leading-none"
          >
            ×
          </button>
        </div>
      )}

      {/* Course selector */}
      <div className="mb-6 flex gap-3 items-center flex-wrap">
        {coursesLoading ? (
          <div className="h-10 w-64 animate-pulse rounded bg-gray-100" />
        ) : coursesError ? (
          <p role="alert" className="text-sm text-red-600">{coursesError}</p>
        ) : (
          <select
            value={courseId}
            onChange={(e) => setCourseId(e.target.value)}
            aria-label="选择课程"
            className="w-72 rounded border border-gray-300 px-3 py-2 text-sm focus:border-orange-500 focus:outline-none bg-white"
          >
            {courses.length === 0 && (
              <option value="" disabled>暂无课程</option>
            )}
            {courses.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        )}
      </div>

      {error && <p role="alert" className="mb-4 text-sm text-red-600">{error}</p>}

      {loading && (
        <p className="text-sm text-gray-500 mb-4">加载中…</p>
      )}

      {/* Sort controls */}
      {resources.length > 0 && !loading && (
        <div className="mb-4 flex items-center gap-3 flex-wrap">
          <span className="text-sm text-gray-600">排序方式：</span>
          {REVIEW_SORT_OPTIONS.map((opt) => {
            const isActive = activeSortBy === opt.key
            return (
              <button
                key={opt.key}
                type="button"
                onClick={() => setActiveSortBy(opt.key)}
                aria-pressed={isActive}
                title={opt.description}
                className={[
                  'rounded px-3 py-1.5 text-sm font-medium transition-colors',
                  isActive
                    ? 'bg-orange-600 text-white'
                    : 'bg-gray-100 text-gray-700 hover:bg-gray-200',
                ].join(' ')}
              >
                {opt.label}
              </button>
            )
          })}
        </div>
      )}

      {/* Select-all header */}
      {resources.length > 0 && !loading && (
        <div className="mb-2 flex items-center gap-2 px-1">
          <input
            type="checkbox"
            id="select-all"
            checked={allSelected}
            ref={(el) => {
              if (el) el.indeterminate = someSelected
            }}
            onChange={(e) => handleSelectAll(e.target.checked)}
            className="h-4 w-4 rounded border-gray-300 accent-orange-600"
          />
          <label htmlFor="select-all" className="text-sm text-gray-600 select-none">
            全选（共 {resources.length} 条）
          </label>
        </div>
      )}

      {resources.length === 0 && !loading && courseId && (
        <p className="text-sm text-gray-500">暂无待审核资源</p>
      )}

      <ul className="space-y-3">
        {sortedResources.slice(0, visibleCount).map((r) => (
          <ResourceReviewItem
            key={r.resource_id}
            resource={r}
            reviewerId={user?.id ?? ''}
            onRemove={handleRemove}
            onRestore={handleRestore}
            onSelect={handleSelect}
            selected={selectedIds.has(r.resource_id)}
          />
        ))}
      </ul>

      {/* "Load more" — shows when there are more items beyond the current visible window */}
      {!loading && visibleCount < sortedResources.length && (
        <div className="mt-4 flex flex-col items-center gap-1">
          <p className="text-xs text-gray-400">
            已显示 {visibleCount} / {sortedResources.length} 条
          </p>
          <button
            type="button"
            onClick={() => setVisibleCount((n) => n + REVIEW_PAGE_SIZE)}
            aria-label="加载更多待审核资源"
            className="flex items-center gap-2 rounded-md border border-gray-300 px-5 py-2 text-sm text-gray-700 hover:border-orange-400 hover:text-orange-700 transition-colors"
          >
            加载更多
          </button>
        </div>
      )}

      {/* Page-level toast */}
      {pageToast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-24 left-1/2 -translate-x-1/2 rounded bg-gray-800 px-4 py-2 text-sm text-white shadow-lg z-50"
        >
          {pageToast}
        </div>
      )}

      {/* Sticky batch action bar */}
      {selectedIds.size > 0 && (
        <div className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 shadow-[0_-2px_8px_rgba(0,0,0,0.08)] p-4 flex items-center gap-3 z-40">
          <span className="text-sm text-gray-600 mr-auto">已选 {selectedIds.size} 条</span>

          {/* Progress indicator shown during batch processing */}
          {batchProcessing && batchProgress && (
            <span
              role="status"
              aria-live="polite"
              className="text-sm text-orange-700 font-medium"
            >
              正在处理 {batchProgress.done}/{batchProgress.total}…
            </span>
          )}

          <button
            onClick={handleBatchApprove}
            disabled={batchProcessing}
            className="rounded bg-orange-600 px-4 py-2 text-sm text-white hover:bg-orange-700 disabled:opacity-60"
          >
            {batchProcessing && !showBatchRejectModal ? '处理中…' : `批量通过（${selectedIds.size}）`}
          </button>
          <button
            onClick={openBatchReject}
            disabled={batchProcessing}
            className="rounded border border-red-300 px-4 py-2 text-sm text-red-600 hover:bg-red-50 disabled:opacity-60"
          >
            {`批量拒绝（${selectedIds.size}）`}
          </button>
        </div>
      )}

      {/* Batch reject modal */}
      {showBatchRejectModal && (
        <div
          className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center"
          onClick={(e) => { if (e.target === e.currentTarget) setShowBatchRejectModal(false) }}
          role="dialog"
          aria-modal="true"
          aria-label="批量拒绝原因"
        >
          <div
            className="bg-white rounded-lg p-6 w-full max-w-md shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="font-semibold text-gray-900 mb-3">批量拒绝原因</h2>
            <p className="text-xs text-gray-500 mb-3">
              此原因将应用于所选的 {selectedIds.size} 条资源。
            </p>
            <textarea
              value={batchRejectReason}
              onChange={(e) => setBatchRejectReason(e.target.value)}
              placeholder="请填写拒绝理由（最少 5 字）"
              rows={4}
              maxLength={200}
              aria-label="批量拒绝原因"
              aria-required="true"
              aria-invalid={showBatchRejectError}
              aria-describedby={showBatchRejectError ? 'batch-reject-error' : 'batch-reject-count'}
              className={`w-full rounded border px-3 py-2 text-sm focus:outline-none resize-none ${
                showBatchRejectError ? 'border-red-500 focus:border-red-500' : 'border-gray-300 focus:border-orange-500'
              }`}
            />
            <div className="flex items-center justify-between mt-1 mb-4">
              {showBatchRejectError ? (
                <p id="batch-reject-error" role="alert" className="text-xs text-red-600">请填写拒绝理由</p>
              ) : (
                <span />
              )}
              <span id="batch-reject-count" className="text-xs text-gray-400 ml-auto">{batchRejectReason.length} / 200 字</span>
            </div>
            <div className="flex justify-end gap-3">
              <button
                onClick={() => setShowBatchRejectModal(false)}
                className="rounded border border-gray-300 px-4 py-2 text-sm text-gray-600 hover:bg-gray-50"
              >
                取消
              </button>
              <button
                onClick={handleBatchRejectSubmit}
                disabled={batchProcessing}
                className="rounded bg-red-600 px-4 py-2 text-sm text-white hover:bg-red-700 disabled:opacity-60"
              >
                {batchProcessing ? '处理中…' : '确认拒绝'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}

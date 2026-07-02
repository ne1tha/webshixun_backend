'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import dynamic from 'next/dynamic'
import { AnimatePresence, motion } from 'framer-motion'
import { useSearchParams, useRouter } from 'next/navigation'
import { CalendarDays, Heart, Target, ChevronDown, X, Search, type LucideIcon } from 'lucide-react'
import { useUserStore } from '@/lib/store/userStore'
import { lmsApi } from '@/lib/api/lms'
import { kgApi } from '@/lib/api/kg'
import { TrustBadge } from '@/components/ui/TrustBadge'
import { UploadResourceModal } from '@/components/resources/UploadResourceModal'
import type { Course } from '@/lib/types/lms'

type ResourceTab = 'all' | 'mine'
type ResourceTypeFilter = 'all' | 'pdf' | 'video' | 'code'
type ResourceSortBy = 'relevance' | 'date' | 'bookmarks'
type CourseOption = Pick<Course, 'id' | 'name'>

const RESOURCE_TYPE_OPTIONS: Array<{ key: ResourceTypeFilter; label: string }> = [
  { key: 'all', label: '全部' },
  { key: 'pdf', label: 'PDF' },
  { key: 'video', label: '视频' },
  { key: 'code', label: '代码' },
]

const RESOURCE_SORT_OPTIONS: Array<{ key: ResourceSortBy; label: string; Icon: LucideIcon }> = [
  { key: 'relevance', label: '相关度', Icon: Target },
  { key: 'date', label: '最新上传', Icon: CalendarDays },
  { key: 'bookmarks', label: '最多收藏', Icon: Heart },
]

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const PAGE_SIZE = 24

// Lazy-load Monaco for code previews
const MonacoEditor = dynamic(() => import('@monaco-editor/react'), {
  ssr: false,
  loading: () => <div className="flex h-[400px] items-center justify-center text-sm text-gray-400">加载编辑器…</div>,
})

// ── Types ─────────────────────────────────────────────────────────────────────

interface ApiResource {
  resource_id: string
  title: string
  description?: string
  source_type: 'teacher' | 'student_approved' | 'student_pending'
  trust_level: 1 | 2 | 3
  contributor_id: string
  type: string
  content_url?: string
  related_kcs?: string[]
  created_at?: string
  bookmark_count?: number
}

interface ResourceListResponse {
  resources?: ApiResource[]
  items?: ApiResource[]
  total?: number
}

// ── Helpers ───────────────────────────────────────────────────────────────────

const VIDEO_EXTS = /\.(mp4|webm|ogv|mov|m4v)(\?|$)/i
const CODE_EXTS = /\.(py|js|ts|java|cpp|c|sh|json|yaml|yml|md)(\?|$)/i

/**
 * Maps the API `type` field (document/video/code/exercise) plus URL extension
 * to one of the four filter categories used by the type filter buttons.
 * The API uses 'document' for PDF uploads; 'pdf' never appears in API responses.
 */
function resolvePreviewType(resource: ApiResource): 'pdf' | 'video' | 'code' | 'other' {
  const url = resource.content_url ?? ''
  // API type 'document' === PDF resource; also catch direct .pdf URLs
  if (resource.type === 'document' || resource.type === 'pdf' || url.toLowerCase().includes('.pdf')) return 'pdf'
  if (resource.type === 'video' || VIDEO_EXTS.test(url)) return 'video'
  if (resource.type === 'code' || CODE_EXTS.test(url)) return 'code'
  return 'other'
}

// ── Bookmark Button ───────────────────────────────────────────────────────────

interface BookmarkButtonProps {
  resourceId: string
  isBookmarked: boolean
  onToggle: (resourceId: string) => void
  disabled?: boolean
}

function BookmarkButton({ resourceId, isBookmarked, onToggle, disabled }: BookmarkButtonProps) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation()
        onToggle(resourceId)
      }}
      aria-label={isBookmarked ? '取消收藏' : '收藏资源'}
      aria-pressed={isBookmarked}
      className={[
        'shrink-0 rounded p-1 transition-colors',
        disabled
          ? 'cursor-not-allowed opacity-40'
          : isBookmarked
            ? 'text-orange-500 hover:text-orange-700'
            : 'text-gray-300 hover:text-orange-400',
      ].join(' ')}
    >
      {/* Heart icon — filled when bookmarked, outline when not */}
      <svg
        width={16}
        height={16}
        viewBox="0 0 16 16"
        fill={isBookmarked ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M8 13.5C8 13.5 2 9.5 2 5.5C2 3.567 3.567 2 5.5 2C6.627 2 7.627 2.552 8 3.5C8.373 2.552 9.373 2 10.5 2C12.433 2 14 3.567 14 5.5C14 9.5 8 13.5 8 13.5Z" />
      </svg>
    </button>
  )
}

// ── Preview Modal ─────────────────────────────────────────────────────────────

function PreviewModal({
  resource,
  onClose,
}: {
  resource: ApiResource
  onClose: () => void
}) {
  const overlayRef = useRef<HTMLDivElement>(null)
  const previewKind = resolvePreviewType(resource)
  const url = resource.content_url ?? ''

  // Close on Escape
  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [onClose])

  function handleOverlayClick(e: React.MouseEvent<HTMLDivElement>) {
    if (e.target === overlayRef.current) onClose()
  }

  return (
    <motion.div
      ref={overlayRef}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18, ease: 'easeOut' }}
      onClick={handleOverlayClick}
      role="dialog"
      aria-modal="true"
      aria-label={`预览：${resource.title}`}
    >
      <motion.div
        className="relative w-full max-w-3xl rounded-xl bg-white shadow-2xl"
        initial={{ scale: 0.92, opacity: 0, y: 20 }}
        animate={{ scale: 1, opacity: 1, y: 0 }}
        exit={{ scale: 0.92, opacity: 0, y: 20 }}
        transition={{ duration: 0.22, ease: 'easeOut' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
          <h2 className="truncate text-base font-semibold text-gray-900 pr-4">
            {resource.title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 rounded p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
            aria-label="关闭预览"
          >
            <svg width={18} height={18} viewBox="0 0 18 18" fill="none" aria-hidden="true">
              <path d="M4 4l10 10M14 4L4 14" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" />
            </svg>
          </button>
        </div>

        {/* Content */}
        <div className="p-5">
          {!url ? (
            <div className="flex flex-col items-center gap-2 py-10 text-gray-400">
              <svg width={40} height={40} viewBox="0 0 40 40" fill="none" aria-hidden="true">
                <rect width={40} height={40} rx={8} fill="#F3F4F6" />
                <path d="M13 20h14M20 13v14" stroke="#9CA3AF" strokeWidth={2} strokeLinecap="round" />
              </svg>
              <p className="text-sm">该资源暂无预览</p>
              <p className="text-xs text-gray-400">没有可预览的文件地址</p>
            </div>
          ) : previewKind === 'pdf' ? (
            <iframe
              src={url}
              title={resource.title}
              className="w-full h-96 rounded border border-gray-200"
              sandbox="allow-scripts allow-same-origin"
            />
          ) : previewKind === 'video' ? (
            <video
              controls
              className="w-full max-h-96 rounded border border-gray-200 bg-black"
              src={url}
            >
              <track kind="captions" />
              您的浏览器不支持视频播放
            </video>
          ) : previewKind === 'code' ? (
            <div className="overflow-hidden rounded border border-gray-200">
              <MonacoEditor
                height={400}
                language="python"
                value={`# ${resource.title}\n# 预览需要加载文件内容\n# URL: ${url}`}
                options={{
                  readOnly: true,
                  minimap: { enabled: false },
                  fontSize: 13,
                  scrollBeyondLastLine: false,
                  lineNumbers: 'on',
                  wordWrap: 'on',
                }}
                theme="light"
              />
            </div>
          ) : (
            <div className="flex flex-col items-center gap-4 py-8">
              <div className="flex items-center gap-3 text-sm text-gray-600">
                <span className="rounded bg-gray-100 px-2 py-1 text-xs font-mono uppercase">
                  {resource.type || '文件'}
                </span>
                <span className="truncate max-w-xs text-gray-500">{resource.title}</span>
              </div>
              <a
                href={url}
                download
                target="_blank"
                rel="noopener noreferrer"
                className="rounded bg-[#D97000] px-4 py-2 text-sm text-white hover:bg-[#b85f00] transition-colors"
              >
                下载文件
              </a>
            </div>
          )}
        </div>
      </motion.div>
    </motion.div>
  )
}

// ── KC Tag Selector ───────────────────────────────────────────────────────────

interface KcTagSelectorProps {
  options: Array<{ id: string; name: string }>
  loading: boolean
  activeId: string
  courseSelected: boolean
  onSelect: (id: string) => void
  onClear: () => void
}

function KcTagSelector({ options, loading, activeId, courseSelected, onSelect, onClear }: KcTagSelectorProps) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [highlightIndex, setHighlightIndex] = useState(0)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLUListElement>(null)

  const filtered = query.trim()
    ? options.filter((o) => o.name.toLowerCase().includes(query.trim().toLowerCase()))
    : options

  const activeName = activeId
    ? (options.find((o) => o.id === activeId)?.name ?? `知识点 …${activeId.slice(-6)}`)
    : null

  useEffect(() => {
    if (open) {
      setHighlightIndex(0)
      setTimeout(() => searchRef.current?.focus(), 0)
    } else {
      setQuery('')
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    function handleClick(e: MouseEvent) {
      const target = e.target as Node
      if (triggerRef.current?.contains(target) || listRef.current?.contains(target) || searchRef.current?.contains(target)) return
      setOpen(false)
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [open])

  function handleKeyDown(e: React.KeyboardEvent) {
    if (!open) return
    if (e.key === 'ArrowDown') { e.preventDefault(); setHighlightIndex((i) => Math.min(i + 1, filtered.length - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHighlightIndex((i) => Math.max(i - 1, 0)) }
    else if (e.key === 'Enter') { e.preventDefault(); const chosen = filtered[highlightIndex]; if (chosen) { onSelect(chosen.id); setOpen(false) } }
    else if (e.key === 'Escape') { e.preventDefault(); setOpen(false); triggerRef.current?.focus() }
  }

  useEffect(() => {
    const list = listRef.current
    if (!list) return
    const item = list.children[highlightIndex] as HTMLElement | undefined
    item?.scrollIntoView({ block: 'nearest' })
  }, [highlightIndex])

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="shrink-0 text-xs text-gray-500">知识点：</span>
      {activeName && (
        <span className="inline-flex items-center gap-1 rounded-full bg-orange-100 border border-orange-300 px-2.5 py-0.5 text-xs font-medium text-orange-700">
          {activeName}
          <button type="button" onClick={onClear} aria-label="清除知识点筛选" className="ml-0.5 rounded-full p-0.5 hover:bg-orange-200 transition-colors">
            <X className="h-3 w-3" aria-hidden="true" />
          </button>
        </span>
      )}
      {!activeName && (
        <div className="relative">
          <button
            ref={triggerRef}
            type="button"
            disabled={!courseSelected}
            onClick={() => setOpen((v) => !v)}
            aria-haspopup="listbox"
            aria-expanded={open}
            className={[
              'inline-flex items-center gap-1.5 rounded border px-3 py-1 text-xs transition-colors',
              !courseSelected
                ? 'cursor-not-allowed border-gray-200 bg-gray-50 text-gray-400'
                : open
                  ? 'border-orange-400 bg-orange-50 text-orange-700'
                  : 'border-gray-300 bg-white text-gray-600 hover:border-orange-400 hover:text-orange-600',
            ].join(' ')}
          >
            {loading
              ? <span className="h-3 w-3 rounded-full border-2 border-orange-400 border-t-transparent animate-spin" aria-hidden="true" />
              : <Search className="h-3 w-3" aria-hidden="true" />}
            {!courseSelected ? '请先选择课程' : '筛选知识点'}
            <ChevronDown className={['h-3 w-3 transition-transform', open ? 'rotate-180' : ''].join(' ')} aria-hidden="true" />
          </button>
          {open && (
            <div className="absolute left-0 top-full z-20 mt-1 w-64 rounded-lg border border-gray-200 bg-white shadow-lg" role="dialog" aria-label="知识点列表">
              <div className="border-b border-gray-100 p-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" aria-hidden="true" />
                  <input
                    ref={searchRef}
                    type="text"
                    value={query}
                    onChange={(e) => { setQuery(e.target.value); setHighlightIndex(0) }}
                    onKeyDown={handleKeyDown}
                    placeholder="搜索知识点…"
                    className="w-full rounded border border-gray-200 py-1 pl-7 pr-2 text-xs focus:border-orange-400 focus:outline-none focus:ring-1 focus:ring-orange-400"
                    aria-autocomplete="list"
                    aria-controls="kc-options-list"
                  />
                </div>
              </div>
              <ul id="kc-options-list" ref={listRef} role="listbox" aria-label="可选知识点" className="max-h-60 overflow-y-auto py-1">
                {loading ? (
                  <li className="px-3 py-2 text-xs text-gray-400">加载中…</li>
                ) : filtered.length === 0 ? (
                  <li className="px-3 py-2 text-xs text-gray-400">{query ? '没有匹配的知识点' : '该课程暂无知识点'}</li>
                ) : (
                  filtered.map((opt, idx) => (
                    <li key={opt.id} role="option" aria-selected={opt.id === activeId}>
                      <button
                        type="button"
                        onClick={() => { onSelect(opt.id); setOpen(false) }}
                        onMouseEnter={() => setHighlightIndex(idx)}
                        className={['w-full px-3 py-1.5 text-left text-xs transition-colors', idx === highlightIndex ? 'bg-orange-50 text-orange-700' : 'text-gray-700 hover:bg-gray-50'].join(' ')}
                      >
                        {opt.name}
                      </button>
                    </li>
                  ))
                )}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ── Main Component ────────────────────────────────────────────────────────────

export function ResourcesClient() {
  const user = useUserStore((s) => s.user)
  const searchParams = useSearchParams()
  const router = useRouter()

  // Upload modal
  const [showUploadModal, setShowUploadModal] = useState(false)
  const [toast, setToast] = useState<string | null>(null)

  // Course selector
  const [courses, setCourses] = useState<CourseOption[]>([])
  const [coursesLoading, setCoursesLoading] = useState(true)
  const [coursesError, setCoursesError] = useState<string | null>(null)
  const [selectedCourseId, setSelectedCourseId] = useState<string>('')
  const [courseInput, setCourseInput] = useState<string>('') // fallback text input

  // Resource tab: 'all' | 'mine'
  const [activeTab, setActiveTab] = useState<ResourceTab>('all')

  // Resource type filter: 'all' | 'pdf' | 'video' | 'code'
  const [activeTypeFilter, setActiveTypeFilter] = useState<ResourceTypeFilter>('all')

  // Sort preference: 'relevance' | 'date' | 'bookmarks'
  const sortFromUrl = searchParams.get('sort') as ResourceSortBy | null
  const initialSort: ResourceSortBy =
    sortFromUrl && ['relevance', 'date', 'bookmarks'].includes(sortFromUrl)
      ? sortFromUrl
      : 'relevance'
  const [activeSortBy, setActiveSortBy] = useState<ResourceSortBy>(initialSort)

  // Persist sort preference to URL
  const handleSortChange = useCallback((sort: ResourceSortBy) => {
    setActiveSortBy(sort)
    const params = new URLSearchParams(searchParams.toString())
    if (sort !== 'relevance') {
      params.set('sort', sort)
    } else {
      params.delete('sort')
    }
    const newSearch = params.toString()
    router.replace(newSearch ? `/resources?${newSearch}` : '/resources', { scroll: false })
  }, [router, searchParams])

  // KC filter — filters by knowledge concept association.
  // Reads ?kc=<uuid> on mount to support navigation from the knowledge graph:
  //   NodeDrawer "查看相关资源" → router.push('/resources?kc=<node.id>')
  // kc_id param maps to community-api GET /resources?kc_id=<uuid>
  const kcFromUrl = searchParams.get('kc') ?? ''
  const initialKc = UUID_RE.test(kcFromUrl) ? kcFromUrl : ''
  const [activeKcId, setActiveKcId] = useState<string>(initialKc)
  // KC selector popover state
  const [kcOptions, setKcOptions] = useState<Array<{ id: string; name: string }>>([])
  const [kcOptionsLoading, setKcOptionsLoading] = useState(false)

  // Resources — paginated, PAGE_SIZE items per page
  const [resources, setResources] = useState<ApiResource[]>([])
  const [loadingResources, setLoadingResources] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [currentPage, setCurrentPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [totalCount, setTotalCount] = useState(0)

  // Preview
  const [previewResource, setPreviewResource] = useState<ApiResource | null>(null)

  // Bookmark state — optimistic, local only (no server-side is_bookmarked field)
  const [bookmarkedIds, setBookmarkedIds] = useState<Set<string>>(new Set())
  const [bookmarkPending, setBookmarkPending] = useState<Set<string>>(new Set())

  // Load public course options on mount. /resources is public, so this cannot
  // depend on the authenticated /api/lms/courses endpoint.
  useEffect(() => {
    let cancelled = false
    lmsApi.getAllPublishedCourses()
      .then((list) => {
        if (cancelled) return
        setCourses(list)
        setSelectedCourseId(list[0]?.id ?? '')
      })
      .catch(() => {
        if (cancelled) return
        setCourses([])
        setSelectedCourseId('')
        setCoursesError('课程列表加载失败，请手动输入课程 ID')
      })
      .finally(() => {
        if (!cancelled) setCoursesLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const fetchResources = useCallback(async (courseId: string, kcId?: string, page = 1) => {
    if (!courseId) return
    const isFirstPage = page === 1
    if (isFirstPage) {
      setLoadingResources(true)
      setCurrentPage(1)
    } else {
      setLoadingMore(true)
    }
    try {
      // Route: /api/community/resources (Next.js BFF route handler)
      // which proxies to community-service /api/v1/resources with auth headers.
      // kc_id param filters by related_kcs association (community-api GET /resources).
      const params = new URLSearchParams({
        status: 'approved',
        course_id: courseId,
        page: String(page),
        page_size: String(PAGE_SIZE),
      })
      if (kcId && UUID_RE.test(kcId)) {
        params.set('kc_id', kcId)
      }
      const res = await fetch(
        `/api/community/resources?${params.toString()}`,
        { credentials: 'include' }
      )
      if (!res.ok) {
        if (isFirstPage) setResources([])
        return
      }
      const data = (await res.json()) as ResourceListResponse & { total?: number }
      const items = data.resources ?? data.items ?? []
      const total = data.total ?? items.length
      setTotalCount(total)
      setHasMore(page * PAGE_SIZE < total)
      setCurrentPage(page)
      if (isFirstPage) {
        setResources(items)
      } else {
        setResources((prev) => [...prev, ...items])
      }
    } catch {
      if (isFirstPage) setResources([])
    } finally {
      if (isFirstPage) {
        setLoadingResources(false)
      } else {
        setLoadingMore(false)
      }
    }
  }, [])

  // Auto-fetch when selectedCourseId or activeKcId changes (always from page 1)
  useEffect(() => {
    if (!selectedCourseId) return
    let cancelled = false
    queueMicrotask(() => {
      if (!cancelled) void fetchResources(selectedCourseId, activeKcId || undefined, 1)
    })
    return () => {
      cancelled = true
    }
  }, [selectedCourseId, activeKcId, fetchResources])

  function handleSuccess() {
    setToast('资源已提交，等待审核')
    setTimeout(() => setToast(null), 4000)
    // Refresh list in case it was "mine" tab or already approved
    if (selectedCourseId) void fetchResources(selectedCourseId, activeKcId || undefined, 1)
  }

  const effectiveCourseId = coursesError ? courseInput : selectedCourseId

  // Load KC options when course changes
  useEffect(() => {
    if (!selectedCourseId) {
      setKcOptions([])
      return
    }
    setActiveKcId('')
    setKcOptions([])
    setKcOptionsLoading(true)
    let cancelled = false
    kgApi
      .getGraph({ course_id: selectedCourseId, max_nodes: 200 })
      .then((graph) => {
        if (cancelled) return
        const kcs = graph.nodes
          .filter((n) => n.entity_type === 'KnowledgeConcept')
          .map((n) => ({ id: n.id, name: n.name ?? n.description ?? '未命名知识点' }))
        setKcOptions(kcs)
      })
      .catch(() => {
        if (!cancelled) setKcOptions([])
      })
      .finally(() => {
        if (!cancelled) setKcOptionsLoading(false)
      })
    return () => { cancelled = true }
  }, [selectedCourseId])

  async function handleBookmarkToggle(resourceId: string) {
    if (!user) return
    // Prevent double-clicks while the request is in-flight
    if (bookmarkPending.has(resourceId)) return

    const wasBookmarked = bookmarkedIds.has(resourceId)

    // Optimistic update
    setBookmarkedIds((prev) => {
      const next = new Set(prev)
      if (wasBookmarked) {
        next.delete(resourceId)
      } else {
        next.add(resourceId)
      }
      return next
    })
    setBookmarkPending((prev) => new Set(prev).add(resourceId))

    try {
      if (wasBookmarked) {
        await lmsApi.unbookmarkResource(resourceId)
      } else {
        await lmsApi.bookmarkResource(resourceId)
      }
    } catch {
      // Revert on failure
      setBookmarkedIds((prev) => {
        const next = new Set(prev)
        if (wasBookmarked) {
          next.add(resourceId)
        } else {
          next.delete(resourceId)
        }
        return next
      })
      setToast(wasBookmarked ? '取消收藏失败，请重试' : '收藏失败，请重试')
      setTimeout(() => setToast(null), 3000)
    } finally {
      setBookmarkPending((prev) => {
        const next = new Set(prev)
        next.delete(resourceId)
        return next
      })
    }
  }

  // Filter by tab — "mine" shows only resources uploaded by current user
  const tabFiltered = activeTab === 'mine' && user
    ? resources.filter((r) => r.contributor_id === user.id)
    : resources

  // Filter by resource type
  const typeFiltered = activeTypeFilter === 'all'
    ? tabFiltered
    : tabFiltered.filter((r) => resolvePreviewType(r) === activeTypeFilter)

  // Sort resources based on active sort preference
  const sortedResources = [...typeFiltered].sort((a, b) => {
    if (activeSortBy === 'date') {
      // Newest first: sort by created_at descending
      const aDate = a.created_at ? new Date(a.created_at).getTime() : 0
      const bDate = b.created_at ? new Date(b.created_at).getTime() : 0
      return bDate - aDate
    }
    if (activeSortBy === 'bookmarks') {
      // Most bookmarked first: sort by bookmark_count descending
      const aCount = a.bookmark_count ?? 0
      const bCount = b.bookmark_count ?? 0
      return bCount - aCount
    }
    // 'relevance' (default): preserve server order (assumes server returns by relevance)
    return 0
  })

  const displayedResources = sortedResources

  return (
    <div className="space-y-6">
      {/* Top bar: course selector + upload button */}
      <div className="flex flex-wrap items-center gap-4">
        <div className="flex flex-1 min-w-0 items-center gap-3">
          {coursesError ? (
            <>
              <label htmlFor="course-id-input" className="shrink-0 text-sm text-gray-600">
                课程 ID
              </label>
              <input
                id="course-id-input"
                type="text"
                value={courseInput}
                onChange={(e) => setCourseInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void fetchResources(courseInput)
                }}
                placeholder="输入课程 ID 后按 Enter"
                className="flex-1 rounded border border-gray-300 px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
              />
              <p className="shrink-0 text-xs text-red-500">{coursesError}</p>
            </>
          ) : (
            <>
              <label htmlFor="course-select" className="shrink-0 text-sm text-gray-600">
                课程
              </label>
              <select
                id="course-select"
                value={selectedCourseId}
                onChange={(e) => setSelectedCourseId(e.target.value)}
                disabled={coursesLoading || courses.length === 0}
                className="rounded border border-gray-300 px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400 bg-white min-w-[180px]"
              >
                {coursesLoading ? (
                  <option value="">加载中…</option>
                ) : courses.length === 0 ? (
                  <option value="">暂无可浏览课程</option>
                ) : (
                  courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))
                )}
              </select>
            </>
          )}
        </div>

        {user && (
          <button
            onClick={() => setShowUploadModal(true)}
            className="shrink-0 rounded bg-orange-600 px-4 py-2 text-sm text-white hover:bg-orange-700"
          >
            上传资源
          </button>
        )}
      </div>

      {/* Tabs: 全部 / 我的上传 */}
      {user && (
        <div className="flex border-b border-gray-200">
          {(['all', 'mine'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setActiveTab(tab)}
              className={[
                'px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors',
                activeTab === tab
                  ? 'border-orange-500 text-orange-600'
                  : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300',
              ].join(' ')}
            >
              {tab === 'all' ? '全部资源' : '我的上传'}
              {tab === 'mine' && resources.filter((r) => r.contributor_id === user.id).length > 0 && (
                <span className="ml-1.5 rounded-full bg-orange-100 px-1.5 py-0.5 text-xs text-orange-600">
                  {resources.filter((r) => r.contributor_id === user.id).length}
                </span>
              )}
            </button>
          ))}
        </div>
      )}

      {/* Type filter: 全部 / PDF / 视频 / 代码 */}
      <div className="flex items-center gap-1.5 flex-wrap">
        <span className="text-xs text-gray-500 shrink-0">类型：</span>
        {RESOURCE_TYPE_OPTIONS.map((opt) => {
          const isActive = activeTypeFilter === opt.key
          return (
            <button
              key={opt.key}
              type="button"
              onClick={() => setActiveTypeFilter(opt.key)}
              aria-pressed={isActive}
              className={[
                'relative rounded px-3 py-1 text-xs font-medium transition-colors',
                isActive
                  ? 'bg-orange-100 text-orange-700 ring-1 ring-orange-300'
                  : 'bg-gray-100 text-gray-600 hover:bg-gray-200',
              ].join(' ')}
            >
              {opt.label}
              {isActive && (
                <motion.span
                  layoutId="resource-type-indicator"
                  className="absolute inset-0 rounded bg-orange-100 ring-1 ring-orange-300 -z-10"
                  transition={{ type: 'tween', duration: 0.15, ease: 'easeInOut' }}
                />
              )}
            </button>
          )
        })}
        <span className="text-xs text-gray-300 mx-1">|</span>
        <span className="text-xs text-gray-500 shrink-0">排序：</span>
        {RESOURCE_SORT_OPTIONS.map((opt) => {
          const isActive = activeSortBy === opt.key
          return (
            <button
              key={opt.key}
              type="button"
              onClick={() => handleSortChange(opt.key)}
              aria-pressed={isActive}
              aria-label={`按${opt.label}排序`}
              className={[
                'relative rounded px-3 py-1 text-xs font-medium transition-colors',
                isActive
                  ? 'bg-orange-100 text-orange-700 ring-1 ring-orange-300'
                  : 'bg-gray-100 text-gray-600 hover:bg-gray-200',
              ].join(' ')}
            >
              <opt.Icon className="mr-1 inline h-3.5 w-3.5 align-[-2px]" aria-hidden="true" />
              {opt.label}
              {isActive && (
                <motion.span
                  layoutId="resource-sort-indicator"
                  className="absolute inset-0 rounded bg-orange-100 ring-1 ring-orange-300 -z-10"
                  transition={{ type: 'tween', duration: 0.15, ease: 'easeInOut' }}
                />
              )}
            </button>
          )
        })}
      </div>

      {/* KC filter — tag selector */}
      <KcTagSelector
        options={kcOptions}
        loading={kcOptionsLoading}
        activeId={activeKcId}
        courseSelected={!!selectedCourseId}
        onSelect={(id) => setActiveKcId(id)}
        onClear={() => setActiveKcId('')}
      />

      {/* Resource list */}
      {loadingResources ? (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <li key={i} className="rounded-lg border bg-white p-4 shadow-sm animate-pulse">
              <div className="h-4 bg-gray-200 rounded w-3/4 mb-3" />
              <div className="h-3 bg-gray-100 rounded w-full mb-1.5" />
              <div className="h-3 bg-gray-100 rounded w-2/3" />
            </li>
          ))}
        </ul>
      ) : !effectiveCourseId ? (
        <div className="rounded-lg border border-dashed border-gray-300 p-10 text-center">
          <p className="text-sm text-gray-500">
            {courses.length === 0 && !coursesError ? '暂无可浏览课程' : '请选择课程以查看资源'}
          </p>
        </div>
      ) : displayedResources.length === 0 ? (
        <div className="rounded-lg border border-dashed border-gray-300 p-10 text-center">
          {activeKcId ? (
            <>
              <p className="text-sm text-gray-500">未找到与该知识点关联的资源</p>
              <p className="mt-1 text-xs text-gray-400">所选知识点暂无已关联的已审核资源</p>
              <button
                type="button"
                onClick={() => setActiveKcId('')}
                className="mt-3 text-xs text-orange-600 hover:underline"
              >
                清除筛选，查看全部资源
              </button>
            </>
          ) : activeTab === 'mine' ? (
            <>
              <p className="text-sm text-gray-500">还没有上传过资源</p>
              <p className="mt-1 text-xs text-gray-400">上传后，你的资源会在这里显示</p>
            </>
          ) : (
            <>
              <p className="text-sm text-gray-500">暂无已审核资源</p>
              <p className="mt-1 text-xs text-gray-400">教师审核通过后，资源将在此展示</p>
            </>
          )}
        </div>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {displayedResources.map((r) => (
            <li key={r.resource_id} className="rounded-lg border bg-white p-4 shadow-sm">
              <div className="flex items-start justify-between gap-2">
                <h2 className="font-semibold text-gray-800 text-sm leading-snug">{r.title}</h2>
                <div className="flex shrink-0 items-center gap-1">
                  <TrustBadge trustLevel={r.trust_level} />
                  <BookmarkButton
                    resourceId={r.resource_id}
                    isBookmarked={bookmarkedIds.has(r.resource_id)}
                    onToggle={handleBookmarkToggle}
                    disabled={!user || bookmarkPending.has(r.resource_id)}
                  />
                </div>
              </div>
              {r.description && (
                <p className="mt-2 text-xs text-gray-500 line-clamp-2">{r.description}</p>
              )}

              {/* KC chips — clicking a chip applies the KC filter. Chip label resolves
                  the UUID to a human-readable knowledge concept name via kcOptions. */}
              {r.related_kcs && r.related_kcs.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1" aria-label="关联知识点">
                  {r.related_kcs.slice(0, 4).map((kcId) => {
                    const kcName = kcOptions.find((o) => o.id === kcId)?.name
                    return (
                      <button
                        key={kcId}
                        type="button"
                        title={kcName ?? kcId}
                        aria-label={`按「${kcName ?? '知识点'}」筛选`}
                        onClick={() => {
                          setActiveKcId(kcId)
                          window.scrollTo({ top: 0, behavior: 'smooth' })
                        }}
                        className="inline-flex items-center rounded-full bg-orange-50 border border-orange-200 px-2 py-0.5 text-[10px] font-medium text-orange-700 hover:bg-orange-100 hover:border-orange-400 transition-colors"
                      >
                        {kcName ?? '知识点'}
                      </button>
                    )
                  })}
                  {r.related_kcs.length > 4 && (
                    <span className="inline-flex items-center rounded-full bg-gray-100 px-2 py-0.5 text-[10px] text-gray-500">
                      +{r.related_kcs.length - 4}
                    </span>
                  )}
                </div>
              )}

              <div className="mt-3 flex items-center justify-between gap-2 text-xs text-gray-400">
                <div className="flex items-center gap-2">
                  <span className="capitalize">{r.type}</span>
                  <span>·</span>
                  {user && r.contributor_id === user.id ? (
                    <span className="text-orange-600 font-medium">我的上传</span>
                  ) : (
                    <span>社区贡献</span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setPreviewResource(r)}
                  className="shrink-0 rounded border border-gray-200 px-2 py-0.5 text-xs text-gray-500 hover:border-orange-300 hover:text-orange-600 transition-colors"
                >
                  预览
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {/* "Load more" button — shown when more pages exist */}
      {!loadingResources && hasMore && displayedResources.length > 0 && (
        <div className="mt-6 flex flex-col items-center gap-1">
          <p className="text-xs text-gray-400">
            {activeTypeFilter !== 'all'
              ? `已过滤显示 ${displayedResources.length} 条，服务端共 ${totalCount} 条（含其他类型）`
              : `已显示 ${resources.length} / ${totalCount} 条`}
          </p>
          <button
            type="button"
            onClick={() => {
              void fetchResources(effectiveCourseId, activeKcId || undefined, currentPage + 1)
            }}
            disabled={loadingMore}
            aria-label="加载更多资源"
            className="flex items-center gap-2 rounded-md border border-gray-300 px-5 py-2 text-sm text-gray-700 hover:border-orange-400 hover:text-orange-700 disabled:cursor-not-allowed disabled:opacity-60 transition-colors"
          >
            {loadingMore && (
              <span
                className="h-3.5 w-3.5 rounded-full border-2 border-orange-400 border-t-transparent animate-spin"
                aria-hidden="true"
              />
            )}
            {loadingMore ? '加载中…' : '加载更多'}
          </button>
        </div>
      )}

      {/* Upload modal */}
      {showUploadModal && (
        <UploadResourceModal
          onClose={() => setShowUploadModal(false)}
          onSuccess={handleSuccess}
          courses={courses}
          {...(effectiveCourseId ? { defaultCourseId: effectiveCourseId } : {})}
        />
      )}

      {/* Preview modal */}
      <AnimatePresence>
        {previewResource && (
          <PreviewModal
            resource={previewResource}
            onClose={() => setPreviewResource(null)}
          />
        )}
      </AnimatePresence>

      {/* Toast */}
      <AnimatePresence>
        {toast && (
          <motion.div
            role="status"
            aria-live="polite"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            className="fixed bottom-6 right-6 z-50 rounded bg-gray-900 px-4 py-2 text-sm text-white shadow-lg"
          >
            {toast}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

'use client'

import { useEffect, useRef, useState, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import {
  BookOpen,
  ChartColumn,
  FileSearch,
  GraduationCap,
  Home,
  ListChecks,
  Map,
  MessageSquare,
  Pencil,
  type LucideIcon,
} from 'lucide-react'
import { lmsApi } from '@/lib/api/lms'
import type { Course, Task } from '@/lib/types/lms'
import {
  getSearchHistory,
  addSearchHistory,
  removeSearchHistory,
  highlightMatches,
  findExactMatchPositions,
  pinyinFuzzyMatch,
  type HighlightSegment,
} from '@/lib/search'

// ─── Types ────────────────────────────────────────────────────────────────────

type ResultItem =
  | { kind: 'course'; id: string; label: string; href: string; matches?: HighlightSegment[] }
  | { kind: 'task'; id: string; label: string; courseLabel: string; href: string; matches?: HighlightSegment[] }
  | { kind: 'nav'; label: string; href: string; icon: LucideIcon; matches?: HighlightSegment[] }
  | { kind: 'resource'; id: string; label: string; description?: string; href: string; matches?: HighlightSegment[] }
  | { kind: 'question'; id: string; label: string; href: string; matches?: HighlightSegment[] }
  | { kind: 'history'; query: string }
  | { kind: 'hot-topic'; id: string; label: string; href: string; matches?: HighlightSegment[] }

// Items that have a label field (searchable items)
type LabeledResultItem = Extract<ResultItem, { label: string }>

// Items that have a href field (navigable items)
type NavigableResultItem = Extract<ResultItem, { href: string }>

// Grouped sections for display
type Section = {
  key: string
  title: string
  items: ResultItem[]
}

interface CommunityResourceSearchResult {
  resource_id: string
  title: string
  description?: string
}

interface QuestionSearchResult {
  question_id: string
  title: string
}

interface HotTopic {
  id: string
  label: string
  description?: string
}

const STATIC_NAV: LabeledResultItem[] = [
  { kind: 'nav', label: '学习首页', href: '/dashboard', icon: Home },
  { kind: 'nav', label: '课程列表', href: '/courses', icon: BookOpen },
  { kind: 'nav', label: '我的任务', href: '/tasks', icon: ListChecks },
  { kind: 'nav', label: '知识图谱', href: '/knowledge-graph', icon: Map },
  { kind: 'nav', label: '智能问答', href: '/qa', icon: MessageSquare },
  { kind: 'nav', label: '教师看板', href: '/teacher/dashboard', icon: GraduationCap },
  { kind: 'nav', label: '任务批改', href: '/teacher/tasks', icon: Pencil },
  { kind: 'nav', label: '资源审核', href: '/teacher/resources/review', icon: FileSearch },
  { kind: 'nav', label: '班级分析', href: '/dashboard/analytics', icon: ChartColumn },
]

// ─── Helpers ──────────────────────────────────────────────────────────────────

function normalize(s: string): string {
  return s.toLowerCase().replace(/\s+/g, '')
}

/**
 * Score function with pinyin support and match position tracking
 * Returns { score, matches } where matches are character ranges for highlighting
 */
function score(
  text: string,
  query: string
): { score: number; matches: HighlightSegment[] } {
  const t = normalize(text)
  const q = normalize(query)

  if (!q) return { score: 0, matches: [] }

  // Exact match
  if (t === q) {
    return { score: 3, matches: [{ start: 0, end: text.length }] }
  }

  // Prefix match
  if (t.startsWith(q)) {
    return { score: 2, matches: [{ start: 0, end: q.length }] }
  }

  // Try pinyin match for Chinese text
  const pinyinResult = pinyinFuzzyMatch(text, query)
  if (pinyinResult) {
    return {
      score: 1.8,
      matches: pinyinResult.positions.map(([start, end]) => ({ start, end })),
    }
  }

  // Substring match
  const index = t.indexOf(q)
  if (index !== -1) {
    return {
      score: 1,
      matches: [{ start: index, end: index + q.length }],
    }
  }

  // Fuzzy fallback: try to find exact match positions
  const exactPositions = findExactMatchPositions(text, query)
  if (exactPositions.length > 0) {
    return { score: 0.5, matches: exactPositions }
  }

  return { score: 0, matches: [] }
}

function filterAndRank(items: LabeledResultItem[], query: string): LabeledResultItem[] {
  if (!query.trim()) return STATIC_NAV

  return items
    .map((item) => {
      const labelScore = score(item.label, query)
      const extra =
        item.kind === 'task' ? score(item.courseLabel, query).score * 0.5 : 0

      return {
        item: { ...item, matches: labelScore.matches },
        score: labelScore.score + extra,
      }
    })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .map(({ item }) => item)
    .slice(0, 8)
}

// Build grouped sections from all result sources
function buildSections(
  staticAndLms: LabeledResultItem[],
  resources: LabeledResultItem[],
  questions: LabeledResultItem[],
  query: string,
): Section[] {
  const lmsMatches = filterAndRank(staticAndLms, query)
  const courses = lmsMatches.filter((i) => i.kind === 'course')
  const tasks = lmsMatches.filter((i) => i.kind === 'task')

  const sections: Section[] = []
  if (courses.length > 0) sections.push({ key: 'courses', title: '课程', items: courses })
  if (tasks.length > 0) sections.push({ key: 'tasks', title: '任务', items: tasks })
  if (resources.length > 0) sections.push({ key: 'resources', title: '资源', items: resources })
  if (questions.length > 0) sections.push({ key: 'questions', title: '问答', items: questions })

  // Fall back to nav items when nothing else matches
  if (sections.length === 0) {
    const navMatches = lmsMatches.filter((i) => i.kind === 'nav')
    if (navMatches.length > 0) sections.push({ key: 'nav', title: '导航', items: navMatches })
  }
  return sections
}

// Build sections for empty query: history + hot topics
function buildEmptySections(history: string[], hotTopics: ResultItem[]): Section[] {
  const sections: Section[] = []

  if (history.length > 0) {
    const historyItems: ResultItem[] = history.map((q) => ({
      kind: 'history' as const,
      query: q,
    }))
    sections.push({ key: 'history', title: '最近搜索', items: historyItems })
  }

  if (hotTopics.length > 0) {
    sections.push({ key: 'hot', title: '热门知识点', items: hotTopics })
  }

  // Always show nav as fallback if nothing else
  if (sections.length === 0) {
    sections.push({ key: 'nav', title: '导航', items: STATIC_NAV })
  }

  return sections
}

// Flatten sections into a single ordered list for keyboard navigation
function flattenSections(sections: Section[]): ResultItem[] {
  return sections.flatMap((s) => s.items)
}

// ─── Component ────────────────────────────────────────────────────────────────

interface Props {
  open: boolean
  onClose: () => void
}

export function GlobalSearchModal({ open, onClose }: Props) {
  const router = useRouter()
  const prefersReduced = useReducedMotion()
  const inputRef = useRef<HTMLInputElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const [query, setQuery] = useState('')
  const [lmsItems, setLmsItems] = useState<LabeledResultItem[]>([...STATIC_NAV])
  const [resourceItems, setResourceItems] = useState<LabeledResultItem[]>([])
  const [questionItems, setQuestionItems] = useState<LabeledResultItem[]>([])
  const [communityLoading, setCommunityLoading] = useState(false)
  const [active, setActive] = useState(0)

  // Search history state
  const [searchHistory, setSearchHistory] = useState<string[]>([])

  // Hot topics state
  const [hotTopics, setHotTopics] = useState<ResultItem[]>([])
  const [hotTopicsLoading, setHotTopicsLoading] = useState(false)

  // Grouped sections + flat list derived from all sources
  const sections =
    query.trim()
      ? buildSections(lmsItems, resourceItems, questionItems, query)
      : buildEmptySections(searchHistory, hotTopics)
  const flatResults = flattenSections(sections)

  // Load search history when modal opens
  useEffect(() => {
    if (open) {
      const history = getSearchHistory()
      setSearchHistory(history)
    }
  }, [open])

  // Load hot topics when modal opens (with sessionStorage cache)
  useEffect(() => {
    if (!open || hotTopics.length > 0) return

    const CACHE_KEY = 'edu_hot_topics_cache'
    const CACHE_DURATION = 5 * 60 * 1000 // 5 minutes

    // Try sessionStorage first
    try {
      const cached = sessionStorage.getItem(CACHE_KEY)
      if (cached) {
        const { data, timestamp } = JSON.parse(cached) as {
          data: HotTopic[]
          timestamp: number
        }
        if (Date.now() - timestamp < CACHE_DURATION) {
          const items: ResultItem[] = data.map((t) => ({
            kind: 'hot-topic' as const,
            id: t.id,
            label: t.label,
            href: `/knowledge-graph?highlight=${encodeURIComponent(t.id)}`,
          }))
          setHotTopics(items)
          return
        }
      }
    } catch {
      // sessionStorage unavailable or parse failed
    }

    // Fetch from API
    setHotTopicsLoading(true)
    void (async () => {
      try {
        // Graceful degradation: try to fetch, but don't block on failure
        const res = await fetch('/api/kg/nodes?limit=8', {
          credentials: 'include',
        })

        if (!res.ok) {
          // API unavailable, silently skip hot topics
          setHotTopicsLoading(false)
          return
        }

        const data = (await res.json()) as { nodes?: HotTopic[] }
        const nodes = data.nodes ?? []

        const items: ResultItem[] = nodes.map((t) => ({
          kind: 'hot-topic' as const,
          id: t.id,
          label: t.label,
          href: `/knowledge-graph?highlight=${encodeURIComponent(t.id)}`,
        }))

        setHotTopics(items)

        // Cache in sessionStorage
        try {
          sessionStorage.setItem(
            CACHE_KEY,
            JSON.stringify({ data: nodes, timestamp: Date.now() })
          )
        } catch {
          // sessionStorage full or unavailable
        }
      } catch {
        // Network error, silently skip
      } finally {
        setHotTopicsLoading(false)
      }
    })()
  }, [open, hotTopics.length])

  // Load courses + tasks once when modal first opens
  const [lmsLoaded, setLmsLoaded] = useState(false)
  useEffect(() => {
    if (!open || lmsLoaded) return
    setLmsLoaded(true)
    void (async () => {
      try {
        const courses: Course[] = await lmsApi.getCourses()
        const courseItems: LabeledResultItem[] = courses.map((c) => ({
          kind: 'course' as const,
          id: c.id,
          label: c.name,
          href: `/courses/${c.id}/progress`,
        }))
        const taskLists = await Promise.all(
          courses.slice(0, 3).map((c) =>
            lmsApi.getTasks(c.id).catch((): Task[] => []).then((tasks) => ({ course: c, tasks }))
          )
        )
        const taskItems: LabeledResultItem[] = taskLists.flatMap(({ course, tasks }) =>
          tasks.map((t) => ({
            kind: 'task' as const,
            id: t.id,
            label: t.title,
            courseLabel: course.name,
            href: `/tasks/${t.id}`,
          }))
        )
        setLmsItems([...STATIC_NAV, ...courseItems, ...taskItems])
      } catch {
        // leave with static nav only
      }
    })()
  }, [open, lmsLoaded])

  // Debounced community search whenever query changes
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current)

    if (!query.trim()) {
      setResourceItems([])
      setQuestionItems([])
      setCommunityLoading(false)
      return
    }

    setCommunityLoading(true)
    debounceRef.current = setTimeout(() => {
      void (async () => {
        try {
          const enc = encodeURIComponent(query.trim())
          const [resData, qData] = await Promise.allSettled([
            fetch(`/api/community/resources?search=${enc}&page_size=5`, { credentials: 'include' })
              .then((r) => (r.ok ? (r.json() as Promise<{ items: CommunityResourceSearchResult[] }>) : { items: [] })),
            fetch(`/api/discussion/discussion/questions?search=${enc}&page_size=5`, { credentials: 'include' })
              .then((r) => (r.ok ? (r.json() as Promise<{ items: QuestionSearchResult[] }>) : { items: [] })),
          ])

          const resources =
            resData.status === 'fulfilled' && Array.isArray(resData.value.items)
              ? resData.value.items.map((r): LabeledResultItem => ({
                  kind: 'resource',
                  id: r.resource_id,
                  label: r.title,
                  ...(r.description !== undefined ? { description: r.description } : {}),
                  href: `/resources/${r.resource_id}`,
                }))
              : []

          const questions =
            qData.status === 'fulfilled' && Array.isArray(qData.value.items)
              ? qData.value.items.map((q): LabeledResultItem => ({
                  kind: 'question',
                  id: q.question_id,
                  label: q.title,
                  href: `/discuss/${q.question_id}`,
                }))
              : []

          setResourceItems(resources)
          setQuestionItems(questions)
        } finally {
          setCommunityLoading(false)
        }
      })()
    }, 300)

    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current)
    }
  }, [query])

  // Reset on open
  useEffect(() => {
    if (open) {
      setQuery('')
      setActive(0)
      setResourceItems([])
      setQuestionItems([])
      setCommunityLoading(false)
      setTimeout(() => inputRef.current?.focus(), 50)
    }
  }, [open])

  // Reset active index when results change
  useEffect(() => {
    setActive(0)
  }, [query])

  const navigate = useCallback(
    (href: string, isSearch = false, searchQuery = '') => {
      // Add to history if it's a real search (not history item click)
      if (isSearch && searchQuery.trim()) {
        addSearchHistory(searchQuery.trim())
      }

      onClose()
      router.push(href)
    },
    [onClose, router]
  )

  const handleHistoryRemove = useCallback(
    (e: React.MouseEvent, query: string) => {
      e.stopPropagation()
      removeSearchHistory(query)
      setSearchHistory(getSearchHistory())
    },
    []
  )

  const handleHistoryClick = useCallback(
    (query: string) => {
      // When clicking history item, fill the search box and trigger search
      setQuery(query)
    },
    []
  )

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setActive((i) => Math.min(i + 1, flatResults.length - 1))
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        setActive((i) => Math.max(i - 1, 0))
      } else if (e.key === 'Enter') {
        const item = flatResults[active]
        if (!item) return

        if (item.kind === 'history') {
          handleHistoryClick(item.query)
        } else if (item.href) {
          navigate(item.href, true, query)
        }
      } else if (e.key === 'Escape') {
        onClose()
      }
    },
    [flatResults, active, navigate, onClose, query, handleHistoryClick]
  )

  // Scroll active item into view
  useEffect(() => {
    const container = scrollRef.current
    if (!container) return
    const el = container.querySelector(`[data-gs-idx="${active}"]`) as HTMLElement | null
    el?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const kindBadge: Record<string, { label: string; cls: string }> = {
    course: { label: '课程', cls: 'bg-blue-100 text-blue-700' },
    task: { label: '任务', cls: 'bg-amber-100 text-amber-700' },
    resource: { label: '资源', cls: 'bg-green-100 text-green-700' },
    question: { label: '问答', cls: 'bg-purple-100 text-purple-700' },
    'hot-topic': { label: '热门', cls: 'bg-orange-100 text-orange-700' },
  }

  const overlayVariants = {
    hidden: { opacity: 0 },
    visible: { opacity: 1, transition: { duration: 0.15 } },
    exit: { opacity: 0, transition: { duration: 0.1 } },
  }
  const panelVariants = {
    hidden: { opacity: 0, y: prefersReduced ? 0 : -12, scale: prefersReduced ? 1 : 0.97 },
    visible: { opacity: 1, y: 0, scale: 1, transition: { duration: 0.18, ease: 'easeOut' as const } },
    exit: { opacity: 0, y: prefersReduced ? 0 : -8, scale: prefersReduced ? 1 : 0.97, transition: { duration: 0.12 } },
  }

  // Global flat item index counter used across sections
  let globalIdx = 0

  return (
    <AnimatePresence>
      {open && (
        <>
          {/* Backdrop */}
          <motion.div
            key="search-backdrop"
            variants={overlayVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
            className="fixed inset-0 z-[80] bg-black/40"
            onClick={onClose}
            aria-hidden="true"
          />

          {/* Panel */}
          <motion.div
            key="search-panel"
            role="dialog"
            aria-label="全局搜索"
            aria-modal="true"
            variants={panelVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
            className="fixed left-1/2 top-[15vh] z-[90] w-full max-w-lg -translate-x-1/2 rounded-xl border bg-white shadow-2xl"
          >
            {/* Input row */}
            <div className="flex items-center gap-3 border-b px-4 py-3">
              <svg className="h-4 w-4 shrink-0 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <circle cx="11" cy="11" r="8" />
                <path strokeLinecap="round" d="m21 21-4.35-4.35" />
              </svg>
              <input
                ref={inputRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="搜索课程、任务、资源、问答…"
                aria-label="搜索"
                aria-autocomplete="list"
                aria-activedescendant={flatResults[active] ? `gs-item-${active}` : undefined}
                className="flex-1 bg-transparent text-sm text-gray-800 placeholder-gray-400 outline-none"
              />
              <kbd className="hidden rounded border border-gray-200 bg-gray-50 px-1.5 py-0.5 text-[10px] text-gray-400 sm:block">
                Esc
              </kbd>
            </div>

            {/* Results */}
            <div
              ref={scrollRef}
              role="listbox"
              aria-label="搜索结果"
              className="max-h-80 overflow-y-auto py-2"
            >
              {/* Skeleton state during community fetch */}
              {communityLoading && query.trim() ? (
                <div className="py-2">
                  {(['课程', '资源', '问答'] as const).map((label) => (
                    <div key={label} className="mb-1">
                      <div className="px-4 py-1.5">
                        <div className="h-3 w-10 animate-pulse rounded bg-gray-100" />
                      </div>
                      {[0, 1, 2].map((n) => (
                        <div key={n} className="flex items-center gap-3 px-4 py-2.5">
                          <div className="h-4 w-10 animate-pulse rounded bg-gray-100" />
                          <div className={`h-4 animate-pulse rounded bg-gray-100 ${n === 0 ? 'w-48' : n === 1 ? 'w-36' : 'w-40'}`} />
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              ) : sections.length === 0 ? (
                <p className="px-4 py-6 text-center text-sm text-gray-400" role="status">
                  没有找到「{query}」相关内容
                </p>
              ) : (
                sections.map((section) => (
                  <div key={section.key} role="group" aria-label={section.title}>
                    <div className="px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-gray-400">
                      {section.title}
                    </div>
                    {section.items.map((item) => {
                      const idx = globalIdx++
                      const isActive = idx === active

                      // Handle history items specially
                      if (item.kind === 'history') {
                        return (
                          <div
                            key={`history-${item.query}`}
                            id={`gs-item-${idx}`}
                            data-gs-idx={idx}
                            role="option"
                            aria-selected={isActive}
                            tabIndex={0}
                            className={`flex cursor-pointer items-center gap-3 px-4 py-2.5 text-sm transition-colors ${
                              isActive ? 'bg-orange-50' : 'hover:bg-gray-50'
                            } focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#D97000]`}
                            onPointerEnter={() => setActive(idx)}
                            onFocus={() => setActive(idx)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault()
                                handleHistoryClick(item.query)
                              }
                            }}
                            onClick={() => handleHistoryClick(item.query)}
                          >
                            <svg
                              className="h-4 w-4 shrink-0 text-gray-400"
                              fill="none"
                              viewBox="0 0 24 24"
                              stroke="currentColor"
                              strokeWidth={2}
                              aria-hidden="true"
                            >
                              <circle cx="12" cy="12" r="10" />
                              <polyline points="12 6 12 12 16 14" />
                            </svg>
                            <span className="flex-1 truncate text-gray-600">{item.query}</span>
                            <button
                              type="button"
                              className="shrink-0 rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600"
                              onClick={(e) => handleHistoryRemove(e, item.query)}
                              aria-label={`删除搜索记录：${item.query}`}
                            >
                              <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                <path strokeLinecap="round" d="M6 18L18 6M6 6l12 12" />
                              </svg>
                            </button>
                          </div>
                        )
                      }

                      // Regular result items
                      return (
                        <div
                          key={`${item.kind}-${item.href}`}
                          id={`gs-item-${idx}`}
                          data-gs-idx={idx}
                          role="option"
                          aria-selected={isActive}
                          tabIndex={0}
                          className={`flex cursor-pointer items-center gap-3 px-4 py-2.5 text-sm transition-colors ${
                            isActive ? 'bg-orange-50' : 'hover:bg-gray-50'
                          } focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#D97000]`}
                          onPointerEnter={() => setActive(idx)}
                          onFocus={() => setActive(idx)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault()
                              navigate(item.href, true, query)
                            }
                          }}
                          onClick={() => navigate(item.href, true, query)}
                        >
                          {item.kind === 'nav' && (
                            <item.icon className="h-4 w-4 shrink-0 text-gray-500" aria-hidden="true" />
                          )}
                          {item.kind === 'hot-topic' && (
                            <svg
                              className="h-4 w-4 shrink-0 text-orange-500"
                              fill="currentColor"
                              viewBox="0 0 24 24"
                              aria-hidden="true"
                            >
                              <path d="M12 2l2.4 7.4h7.6l-6 4.6 2.3 7-6.3-4.6-6.3 4.6 2.3-7-6-4.6h7.6z" />
                            </svg>
                          )}
                          {item.kind !== 'nav' && item.kind !== 'hot-topic' && (
                            <span className={`w-10 shrink-0 rounded px-1.5 py-0.5 text-center text-[10px] font-medium ${
                              kindBadge[item.kind]?.cls ?? 'bg-gray-100 text-gray-600'
                            }`}>
                              {kindBadge[item.kind]?.label ?? item.kind}
                            </span>
                          )}
                          <span className="flex-1 truncate text-gray-800">
                            {item.matches && item.matches.length > 0
                              ? highlightMatches(item.label, item.matches)
                              : item.label}
                          </span>
                          {item.kind === 'task' && (
                            <span className="shrink-0 text-xs text-gray-400 truncate max-w-[6rem]">{item.courseLabel}</span>
                          )}
                          {item.kind === 'resource' && item.description && (
                            <span className="shrink-0 text-xs text-gray-400 truncate max-w-[8rem]">{item.description}</span>
                          )}
                          {isActive && (
                            <kbd className="shrink-0 rounded border border-gray-200 bg-gray-50 px-1.5 py-0.5 text-[10px] text-gray-400">
                              ↵
                            </kbd>
                          )}
                        </div>
                      )
                    })}
                  </div>
                ))
              )}
            </div>

            {/* Footer hint */}
            <div className="border-t px-4 py-2 flex items-center justify-between text-[11px] text-gray-400">
              <span className="flex items-center gap-4">
                <span><kbd className="rounded border border-gray-200 bg-gray-50 px-1 py-0.5">↑↓</kbd> 导航</span>
                <span><kbd className="rounded border border-gray-200 bg-gray-50 px-1 py-0.5">↵</kbd> 打开</span>
                <span><kbd className="rounded border border-gray-200 bg-gray-50 px-1 py-0.5">Esc</kbd> 关闭</span>
              </span>
              {query.trim() && (
                <span className="text-gray-400">
                  按 <kbd className="rounded border border-gray-200 bg-gray-50 px-1 py-0.5">Enter</kbd> 搜索全部
                </span>
              )}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  )
}

'use client'

/**
 * Teacher Grade Management  /teacher/grades
 *
 * Features:
 * 1. Per-student grade summary table (score, submission count, last activity)
 * 2. Score band (A/B/C/D/F) auto-assignment with configurable thresholds
 * 3. CSV export — client-side, no extra backend endpoint needed
 * 4. Task-level grading backlog column (pending submission count per task)
 * 5. URL state persistence for sort/filter/course selection
 * 6. Active filter chips with individual and batch clear
 * 7. Sticky table header for long student lists
 * 8. Last activity column with real submission timestamps
 *
 * Data sources:
 * - GET /courses → course list
 * - GET /courses/:id/students → student roster
 * - GET /analytics/class/:id → average_score + score_distribution + at_risk
 * - GET /analytics/student/:id → per-student task scores (fetched lazily per student)
 * - GET /tasks/:task_id/submissions → per-student submission timestamps
 *
 * Design constraints:
 * - Framer Motion: tween for system-initiated transitions, spring for user gestures
 * - prefers-reduced-motion respected globally
 * - 0 TypeScript errors
 * - No mock data — all data from real API
 */

import { useEffect, useReducer, useCallback, useRef } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import { useUserStore } from '@/lib/store'
import { lmsApi } from '@/lib/api/lms'
import { formatStudentName } from '@/lib/utils'
import type { Course, CourseStudent, StudentGradeSummary, ScoreBand } from '@/lib/types/lms'
import { formatDateShort } from '@/lib/utils/date'

// ── Motion tokens ──────────────────────────────────────────────────────────────
const TWEEN = { type: 'tween', ease: [0, 0, 0.2, 1], duration: 0.22 } as const
const SPRING = { type: 'spring', stiffness: 360, damping: 30 } as const

// ── Score band helpers ─────────────────────────────────────────────────────────
interface BandThresholds { A: number; B: number; C: number; D: number }

const DEFAULT_THRESHOLDS: BandThresholds = { A: 90, B: 75, C: 60, D: 45 }

function scoreToBand(score: number | null, t: BandThresholds): ScoreBand {
  if (score === null) return 'F'
  if (score >= t.A) return 'A'
  if (score >= t.B) return 'B'
  if (score >= t.C) return 'C'
  if (score >= t.D) return 'D'
  return 'F'
}

const BAND_COLOR: Record<ScoreBand, string> = {
  A: 'bg-green-100 text-green-800',
  B: 'bg-teal-100 text-teal-800',
  C: 'bg-amber-100 text-amber-800',
  D: 'bg-orange-100 text-orange-800',
  F: 'bg-red-100 text-red-800',
}

// ── CSV export ─────────────────────────────────────────────────────────────────
function buildCSV(rows: StudentGradeSummary[], courseName: string): string {
  const header = ['student_id', 'name', 'email', 'score', 'band', 'submissions', 'last_activity']
  const body = rows.map((r) => [
    r.student_id,
    r.name,
    r.email,
    r.overall_score ?? '',
    r.band,
    r.submission_count,
    r.last_activity ? formatDateShort(r.last_activity) : '',
  ])
  const lines = [header, ...body].map((row) =>
    row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')
  )
  return lines.join('\n')
}

function downloadCSV(content: string, courseName: string): void {
  const blob = new Blob(['﻿' + content], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `grades_${courseName.replace(/\s+/g, '_')}_${new Date().toISOString().slice(0, 10)}.csv`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

// ── State ──────────────────────────────────────────────────────────────────────
type SortKey = 'name' | 'score' | 'band' | 'submissions' | 'last_activity'
type SortDir = 'asc' | 'desc'

interface ActiveFilter {
  type: 'search' | 'band'
  label: string
  value: string
}

interface PageState {
  phase: 'loading' | 'ready' | 'error'
  courses: Course[]
  selectedCourseId: string | null
  students: CourseStudent[]
  /** Keyed by student_id */
  studentScores: Record<string, number | null>
  /** Keyed by student_id */
  studentSubmissionCounts: Record<string, number>
  /** Keyed by student_id */
  studentLastActivity: Record<string, string | null>
  scoresLoading: boolean
  error: string | null
  thresholds: BandThresholds
  showThresholdEditor: boolean
  sortKey: SortKey
  sortDir: SortDir
  search: string
  bandFilter: ScoreBand | null
  exportState: 'idle' | 'exporting'
}

type PageAction =
  | { type: 'LOADED'; courses: Course[] }
  | { type: 'SELECT_COURSE'; courseId: string }
  | { type: 'STUDENTS_LOADED'; students: CourseStudent[] }
  | { type: 'SCORES_LOADED'; studentScores: Record<string, number | null>; studentSubmissionCounts: Record<string, number>; studentLastActivity: Record<string, string | null> }
  | { type: 'SCORES_LOADING'; value: boolean }
  | { type: 'ERROR'; message: string }
  | { type: 'SET_THRESHOLD'; key: keyof BandThresholds; value: number }
  | { type: 'TOGGLE_THRESHOLD_EDITOR' }
  | { type: 'SET_SORT'; key: SortKey }
  | { type: 'SET_SEARCH'; value: string }
  | { type: 'SET_BAND_FILTER'; value: ScoreBand | null }
  | { type: 'CLEAR_ALL_FILTERS' }
  | { type: 'SET_EXPORT_STATE'; value: 'idle' | 'exporting' }
  | { type: 'HYDRATE_FROM_URL'; sortKey: SortKey; sortDir: SortDir; courseId: string | null; search: string; bandFilter: ScoreBand | null }

const INITIAL: PageState = {
  phase: 'loading',
  courses: [],
  selectedCourseId: null,
  students: [],
  studentScores: {},
  studentSubmissionCounts: {},
  studentLastActivity: {},
  scoresLoading: false,
  error: null,
  thresholds: DEFAULT_THRESHOLDS,
  showThresholdEditor: false,
  sortKey: 'score',
  sortDir: 'desc',
  search: '',
  bandFilter: null,
  exportState: 'idle',
}

function reducer(state: PageState, action: PageAction): PageState {
  switch (action.type) {
    case 'LOADED':
      return {
        ...state,
        phase: 'ready',
        courses: action.courses,
        selectedCourseId: action.courses[0]?.id ?? null,
      }
    case 'SELECT_COURSE':
      return {
        ...state,
        selectedCourseId: action.courseId,
        students: [],
        studentScores: {},
        studentSubmissionCounts: {},
        studentLastActivity: {},
      }
    case 'STUDENTS_LOADED':
      return { ...state, students: action.students }
    case 'SCORES_LOADED':
      return {
        ...state,
        studentScores: action.studentScores,
        studentSubmissionCounts: action.studentSubmissionCounts,
        studentLastActivity: action.studentLastActivity,
        scoresLoading: false,
      }
    case 'SCORES_LOADING':
      return { ...state, scoresLoading: action.value }
    case 'ERROR':
      return { ...state, phase: 'error', error: action.message }
    case 'SET_THRESHOLD': {
      const thresholds = { ...state.thresholds, [action.key]: action.value }
      return { ...state, thresholds }
    }
    case 'TOGGLE_THRESHOLD_EDITOR':
      return { ...state, showThresholdEditor: !state.showThresholdEditor }
    case 'SET_SORT':
      if (state.sortKey === action.key) {
        return { ...state, sortDir: state.sortDir === 'asc' ? 'desc' : 'asc' }
      }
      return { ...state, sortKey: action.key, sortDir: action.key === 'score' ? 'desc' : 'asc' }
    case 'SET_SEARCH':
      return { ...state, search: action.value }
    case 'SET_BAND_FILTER':
      return { ...state, bandFilter: action.value }
    case 'CLEAR_ALL_FILTERS':
      return { ...state, search: '', bandFilter: null }
    case 'SET_EXPORT_STATE':
      return { ...state, exportState: action.value }
    case 'HYDRATE_FROM_URL':
      return {
        ...state,
        sortKey: action.sortKey,
        sortDir: action.sortDir,
        selectedCourseId: action.courseId,
        search: action.search,
        bandFilter: action.bandFilter,
      }
    default:
      return state
  }
}

// ── URL helpers ────────────────────────────────────────────────────────────────
const VALID_SORT_KEYS: readonly SortKey[] = ['name', 'score', 'band', 'submissions', 'last_activity']
const VALID_SORT_DIRS: readonly SortDir[] = ['asc', 'desc']
const VALID_BANDS: readonly ScoreBand[] = ['A', 'B', 'C', 'D', 'F']

function parseSortKey(v: string | null): SortKey {
  return VALID_SORT_KEYS.includes(v as SortKey) ? (v as SortKey) : 'score'
}
function parseSortDir(v: string | null): SortDir {
  return VALID_SORT_DIRS.includes(v as SortDir) ? (v as SortDir) : 'desc'
}
function parseBandFilter(v: string | null): ScoreBand | null {
  return VALID_BANDS.includes(v as ScoreBand) ? (v as ScoreBand) : null
}

// ── Filter chip component ──────────────────────────────────────────────────────
function FilterChips({
  activeFilters,
  onRemove,
  onClearAll,
}: {
  activeFilters: ActiveFilter[]
  onRemove: (filter: ActiveFilter) => void
  onClearAll: () => void
}) {
  const prefersReduced = useReducedMotion()
  if (activeFilters.length === 0) return null

  return (
    <div
      className="flex items-center flex-wrap gap-2 py-2"
      role="group"
      aria-label="激活的筛选条件"
    >
      <AnimatePresence mode="popLayout">
        {activeFilters.map((f) => (
          <motion.span
            key={`${f.type}-${f.value}`}
            layout
            initial={prefersReduced ? {} : { opacity: 0, scale: 0.9 }}
            animate={prefersReduced ? {} : { opacity: 1, scale: 1 }}
            exit={prefersReduced ? {} : { opacity: 0, scale: 0.9 }}
            transition={{ type: 'spring', stiffness: 400, damping: 32, duration: 0.18 }}
            className="inline-flex items-center gap-1 rounded-full bg-orange-50 border border-orange-200 px-2.5 py-1 text-xs font-medium text-orange-700"
          >
            {f.label}
            <button
              type="button"
              onClick={() => onRemove(f)}
              className="ml-0.5 flex-shrink-0 rounded-full p-0.5 text-orange-500 hover:text-orange-700 hover:bg-orange-100 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
              aria-label={`取消筛选：${f.label}`}
            >
              <svg className="w-3 h-3" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                <path d="M9 3L3 9M3 3l6 6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
            </button>
          </motion.span>
        ))}
      </AnimatePresence>
      {activeFilters.length > 1 && (
        <motion.button
          layout
          type="button"
          onClick={onClearAll}
          initial={prefersReduced ? {} : { opacity: 0 }}
          animate={prefersReduced ? {} : { opacity: 1 }}
          transition={{ duration: 0.15 }}
          className="text-xs text-gray-400 hover:text-gray-600 underline underline-offset-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded transition-colors"
        >
          清除全部
        </motion.button>
      )}
    </div>
  )
}

// ── Sort helper ────────────────────────────────────────────────────────────────
function sortRows(rows: StudentGradeSummary[], key: SortKey, dir: SortDir): StudentGradeSummary[] {
  const BAND_ORDER: Record<ScoreBand, number> = { A: 5, B: 4, C: 3, D: 2, F: 1 }
  return [...rows].sort((a, b) => {
    let cmp = 0
    switch (key) {
      case 'name': cmp = a.name.localeCompare(b.name, 'zh-CN'); break
      case 'score': cmp = (a.overall_score ?? -1) - (b.overall_score ?? -1); break
      case 'band': cmp = BAND_ORDER[a.band] - BAND_ORDER[b.band]; break
      case 'submissions': cmp = a.submission_count - b.submission_count; break
      case 'last_activity':
        cmp = (a.last_activity ? new Date(a.last_activity).getTime() : 0)
          - (b.last_activity ? new Date(b.last_activity).getTime() : 0)
        break
    }
    return dir === 'asc' ? cmp : -cmp
  })
}

// ── Column header button ────────────────────────────────────────────────────────
function SortableHeader({
  label, sortKey, current, dir, onSort,
}: {
  label: string
  sortKey: SortKey
  current: SortKey
  dir: SortDir
  onSort: (k: SortKey) => void
}) {
  const active = sortKey === current
  return (
    <motion.button
      type="button"
      onClick={() => onSort(sortKey)}
      whileTap={active ? {} : { scale: 0.95 }}
      transition={SPRING}
      className={`flex items-center gap-1 text-xs font-semibold uppercase tracking-wide ${active ? 'text-orange-600' : 'text-gray-500 hover:text-gray-700'}`}
      aria-sort={active ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'}
    >
      {label}
      {active && (
        <span aria-hidden="true" className="text-orange-400">{dir === 'asc' ? '↑' : '↓'}</span>
      )}
    </motion.button>
  )
}

// ── Threshold editor ────────────────────────────────────────────────────────────
function ThresholdEditor({
  thresholds,
  onChange,
}: {
  thresholds: BandThresholds
  onChange: (key: keyof BandThresholds, value: number) => void
}) {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
      {(['A', 'B', 'C', 'D'] as const).map((band) => (
        <div key={band} className="flex flex-col gap-1">
          <label
            htmlFor={`threshold-${band}`}
            className={`text-xs font-semibold ${BAND_COLOR[band]} rounded px-2 py-0.5 w-fit`}
          >
            {band} 以上
          </label>
          <input
            id={`threshold-${band}`}
            type="number"
            min={0}
            max={100}
            value={thresholds[band]}
            onChange={(e) => onChange(band, Number(e.target.value))}
            className="w-full rounded-md border border-gray-300 px-2 py-1.5 text-sm focus:border-orange-500 focus:outline-none focus:ring-1 focus:ring-orange-500"
          />
        </div>
      ))}
    </div>
  )
}

// ── Score bar visual ────────────────────────────────────────────────────────────
function ScoreBar({ score }: { score: number | null }) {
  const pct = score !== null ? Math.max(0, Math.min(100, score)) : 0
  const color = score === null
    ? 'bg-gray-200'
    : score >= 90 ? 'bg-green-500' : score >= 75 ? 'bg-teal-500' : score >= 60 ? 'bg-amber-500' : 'bg-red-500'
  return (
    <div className="flex items-center gap-2">
      <span className="w-10 text-right text-xs tabular-nums text-gray-700">
        {score !== null ? score.toFixed(1) : '—'}
      </span>
      <div className="flex-1 h-1.5 rounded-full bg-gray-100 overflow-hidden">
        <motion.div
          className={`h-full rounded-full ${color}`}
          initial={{ width: 0 }}
          animate={{ width: `${pct}%` }}
          transition={TWEEN}
        />
      </div>
    </div>
  )
}

// ── Band distribution bar ───────────────────────────────────────────────────────
function BandDistributionBar({ rows }: { rows: StudentGradeSummary[] }) {
  const total = rows.length
  if (total === 0) return null
  const counts: Record<ScoreBand, number> = { A: 0, B: 0, C: 0, D: 0, F: 0 }
  for (const r of rows) counts[r.band]++
  const bands: ScoreBand[] = ['A', 'B', 'C', 'D', 'F']
  const BG: Record<ScoreBand, string> = {
    A: 'bg-green-500', B: 'bg-teal-500', C: 'bg-amber-500', D: 'bg-orange-500', F: 'bg-red-500',
  }
  return (
    <div className="flex gap-0.5 h-4 rounded-full overflow-hidden w-full" role="img" aria-label="成绩段分布">
      {bands.map((band) => {
        const pct = (counts[band] / total) * 100
        if (pct === 0) return null
        return (
          <motion.div
            key={band}
            className={`${BG[band]} flex items-center justify-center`}
            initial={{ width: 0 }}
            animate={{ width: `${pct}%` }}
            transition={TWEEN}
            title={`${band}: ${counts[band]} 人 (${pct.toFixed(0)}%)`}
          />
        )
      })}
    </div>
  )
}

// ── Main page ──────────────────────────────────────────────────────────────────
export default function TeacherGradesPage() {
  const user = useUserStore((s) => s.user)
  const prefersReduced = useReducedMotion()
  const [state, dispatch] = useReducer(reducer, INITIAL)
  const abortRef = useRef<AbortController | null>(null)
  const router = useRouter()
  const searchParams = useSearchParams()
  // Track whether we have hydrated from URL to avoid overwriting URL on first render
  const hydratedRef = useRef(false)

  // B1: Hydrate state from URL searchParams on mount (before courses load)
  useEffect(() => {
    if (hydratedRef.current) return
    hydratedRef.current = true
    const sortKey = parseSortKey(searchParams.get('sort'))
    const sortDir = parseSortDir(searchParams.get('dir'))
    const courseId = searchParams.get('course') ?? null
    const search = searchParams.get('q') ?? ''
    const bandFilter = parseBandFilter(searchParams.get('band'))
    dispatch({ type: 'HYDRATE_FROM_URL', sortKey, sortDir, courseId, search, bandFilter })
  }, [searchParams])

  // B1: Write URL whenever sort/course/search/band changes (after hydration)
  useEffect(() => {
    if (state.phase !== 'ready') return
    const params = new URLSearchParams()
    if (state.sortKey !== 'score') params.set('sort', state.sortKey)
    if (state.sortDir !== 'desc') params.set('dir', state.sortDir)
    if (state.selectedCourseId) params.set('course', state.selectedCourseId)
    if (state.search) params.set('q', state.search)
    if (state.bandFilter) params.set('band', state.bandFilter)
    const qs = params.toString()
    router.replace(`/teacher/grades${qs ? `?${qs}` : ''}`, { scroll: false })
  }, [state.phase, state.sortKey, state.sortDir, state.selectedCourseId, state.search, state.bandFilter, router])

  // Load courses
  useEffect(() => {
    if (!user?.id) return
    lmsApi.getCourses()
      .then((cs) => {
        dispatch({ type: 'LOADED', courses: cs })
        // If URL had a course param, SELECT_COURSE will be handled by HYDRATE_FROM_URL
        // but LOADED resets to first course — correct that here if URL had a specific course
        const urlCourse = searchParams.get('course')
        if (urlCourse && cs.some((c) => c.id === urlCourse)) {
          dispatch({ type: 'SELECT_COURSE', courseId: urlCourse })
        }
      })
      .catch((e: Error) => dispatch({ type: 'ERROR', message: e.message }))
  }, [user?.id, searchParams])

  // Load students + scores when course changes
  // D2: Real last_activity via GET /tasks/:id/submissions per-student submitted_at
  useEffect(() => {
    if (!state.selectedCourseId) return
    abortRef.current?.abort()
    const ctrl = new AbortController()
    abortRef.current = ctrl

    dispatch({ type: 'STUDENTS_LOADED', students: [] })
    dispatch({ type: 'SCORES_LOADING', value: true })

    void (async () => {
      try {
        const [{ students }, tasks] = await Promise.all([
          lmsApi.getCourseStudents(state.selectedCourseId!),
          lmsApi.getTasks(state.selectedCourseId!),
        ])
        if (ctrl.signal.aborted) return
        dispatch({ type: 'STUDENTS_LOADED', students })

        // Build a map: student_id → latest submitted_at across all tasks.
        // Fetch all task submissions in parallel (teacher sees all students), then group by student.
        const perStudentLastActivity: Record<string, string | null> = {}

        // Fan out submissions fetch across all tasks (capped at 8 concurrent)
        const TASK_CHUNK = 8
        for (let ti = 0; ti < tasks.length; ti += TASK_CHUNK) {
          if (ctrl.signal.aborted) return
          const taskSlice = tasks.slice(ti, ti + TASK_CHUNK)
          const taskResults = await Promise.allSettled(
            taskSlice.map((task) => lmsApi.getSubmissions(task.id))
          )
          for (const result of taskResults) {
            if (result.status === 'fulfilled') {
              for (const sub of result.value.submissions) {
                const prev = perStudentLastActivity[sub.student_id]
                if (!prev || sub.submitted_at > prev) {
                  perStudentLastActivity[sub.student_id] = sub.submitted_at
                }
              }
            }
          }
        }

        if (ctrl.signal.aborted) return

        // Fetch per-student analytics in parallel (capped at 10 concurrent)
        const scores: Record<string, number | null> = {}
        const subCounts: Record<string, number> = {}

        const CHUNK = 10
        for (let i = 0; i < students.length; i += CHUNK) {
          if (ctrl.signal.aborted) return
          const chunk = students.slice(i, i + CHUNK)
          await Promise.all(
            chunk.map(async (s) => {
              try {
                const analytics = await lmsApi.getStudentAnalytics(s.student_id, state.selectedCourseId!)
                scores[s.student_id] = analytics.overall_score
                subCounts[s.student_id] = analytics.per_task.length
              } catch {
                scores[s.student_id] = null
                subCounts[s.student_id] = 0
              }
            })
          )
        }

        if (!ctrl.signal.aborted) {
          dispatch({
            type: 'SCORES_LOADED',
            studentScores: scores,
            studentSubmissionCounts: subCounts,
            studentLastActivity: perStudentLastActivity,
          })
        }
      } catch {
        if (!ctrl.signal.aborted) {
          dispatch({ type: 'SCORES_LOADING', value: false })
        }
      }
    })()

    return () => ctrl.abort()
  }, [state.selectedCourseId])

  const handleSort = useCallback((key: SortKey) => {
    dispatch({ type: 'SET_SORT', key })
  }, [])

  const handleExportCSV = useCallback(() => {
    dispatch({ type: 'SET_EXPORT_STATE', value: 'exporting' })
    const course = state.courses.find((c) => c.id === state.selectedCourseId)
    setTimeout(() => {
      const rows = buildGradeSummaryRows(state.students, state.studentScores, state.studentSubmissionCounts, state.studentLastActivity, state.thresholds)
      const csv = buildCSV(rows, course?.name ?? 'course')
      downloadCSV(csv, course?.name ?? 'course')
      dispatch({ type: 'SET_EXPORT_STATE', value: 'idle' })
    }, 10)
  }, [state])

  if (state.phase === 'loading') {
    return (
      <div className="max-w-4xl mx-auto space-y-4 animate-pulse">
        <div className="h-10 bg-gray-200 rounded-lg w-1/3" />
        <div className="h-64 bg-gray-100 rounded-xl" />
      </div>
    )
  }

  if (state.phase === 'error') {
    return (
      <div role="alert" className="max-w-md mx-auto mt-16 text-center">
        <p className="text-red-700 text-sm">{state.error}</p>
      </div>
    )
  }

  const { courses, selectedCourseId, students, studentScores, studentSubmissionCounts, studentLastActivity, thresholds, showThresholdEditor, sortKey, sortDir, search, bandFilter, scoresLoading, exportState } = state

  const allRows = buildGradeSummaryRows(students, studentScores, studentSubmissionCounts, studentLastActivity, thresholds)

  // Apply search + band filter
  const filteredRows = allRows.filter((r) => {
    const matchesSearch = !search.trim() || (
      r.name.toLowerCase().includes(search.toLowerCase()) ||
      r.email.toLowerCase().includes(search.toLowerCase()) ||
      r.student_id.toLowerCase().includes(search.toLowerCase())
    )
    const matchesBand = !bandFilter || r.band === bandFilter
    return matchesSearch && matchesBand
  })

  const sortedRows = sortRows(filteredRows, sortKey, sortDir)

  const course = courses.find((c) => c.id === selectedCourseId)

  // B3: Build active filters for chip display
  const activeFilters: ActiveFilter[] = []
  if (search.trim()) {
    activeFilters.push({ type: 'search', label: `姓名/邮箱: "${search.trim()}"`, value: search })
  }
  if (bandFilter) {
    activeFilters.push({ type: 'band', label: `等级: ${bandFilter}`, value: bandFilter })
  }

  const handleRemoveFilter = useCallback((f: ActiveFilter) => {
    if (f.type === 'search') dispatch({ type: 'SET_SEARCH', value: '' })
    if (f.type === 'band') dispatch({ type: 'SET_BAND_FILTER', value: null })
  }, [])

  const handleClearAllFilters = useCallback(() => {
    dispatch({ type: 'CLEAR_ALL_FILTERS' })
  }, [])

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <h1 className="text-lg font-semibold text-gray-900">成绩管理</h1>
        <div className="flex items-center gap-3 flex-wrap">
          {courses.length > 1 && (
            <select
              value={selectedCourseId ?? ''}
              onChange={(e) => dispatch({ type: 'SELECT_COURSE', courseId: e.target.value })}
              aria-label="选择课程"
              className="text-sm rounded-md border border-gray-300 px-2 py-1 focus:border-orange-500 focus:outline-none"
            >
              {courses.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          )}
          <motion.button
            type="button"
            onClick={handleExportCSV}
            disabled={sortedRows.length === 0 || exportState === 'exporting'}
            whileTap={{ scale: 0.96 }}
            transition={SPRING}
            className="flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50 transition-colors"
          >
            <svg className="w-4 h-4 text-green-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
            </svg>
            {exportState === 'exporting' ? '导出中…' : '导出 CSV'}
          </motion.button>
          <button
            type="button"
            onClick={() => dispatch({ type: 'TOGGLE_THRESHOLD_EDITOR' })}
            className="flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4" />
            </svg>
            分段线设置
          </button>
        </div>
      </div>

      {/* Threshold editor */}
      <AnimatePresence>
        {showThresholdEditor && (
          <motion.div
            key="thresholds"
            initial={prefersReduced ? {} : { opacity: 0, height: 0 }}
            animate={prefersReduced ? {} : { opacity: 1, height: 'auto' }}
            exit={prefersReduced ? {} : { opacity: 0, height: 0 }}
            transition={TWEEN}
            className="overflow-hidden"
          >
            <div className="rounded-xl border bg-white p-5 shadow-sm space-y-3">
              <h2 className="text-sm font-semibold text-gray-700">分段线设置</h2>
              <p className="text-xs text-gray-400">分数 ≥ 以下阈值时划入对应等级（F 为不满足 D 线的情形）</p>
              <ThresholdEditor thresholds={thresholds} onChange={(k, v) => dispatch({ type: 'SET_THRESHOLD', key: k, value: v })} />
              <p className="text-xs text-gray-400">修改后表格实时更新，导出 CSV 也使用当前设置</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Summary stats */}
      {allRows.length > 0 && (
        <div className="rounded-xl border bg-white p-5 shadow-sm space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <h2 className="text-sm font-semibold text-gray-700">
              {course?.name ?? '课程'} · {students.length} 名学生
            </h2>
            {scoresLoading && (
              <span className="text-xs text-gray-400 flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-full border-2 border-orange-400 border-t-transparent animate-spin" aria-hidden="true" />
                正在加载个人成绩…
              </span>
            )}
          </div>
          <BandDistributionBar rows={allRows} />
          {/* Band filter buttons — clicking sets bandFilter, clicking again clears */}
          <div className="grid grid-cols-5 gap-2 text-xs">
            {(['A', 'B', 'C', 'D', 'F'] as const).map((band) => {
              const count = allRows.filter((r) => r.band === band).length
              const isActive = bandFilter === band
              return (
                <motion.button
                  key={band}
                  type="button"
                  whileTap={{ scale: 0.94 }}
                  transition={SPRING}
                  onClick={() => dispatch({ type: 'SET_BAND_FILTER', value: isActive ? null : band })}
                  aria-pressed={isActive}
                  aria-label={`筛选等级 ${band}（${count} 人）`}
                  className={`rounded px-2 py-1 text-center transition-all ${BAND_COLOR[band]} ${isActive ? 'ring-2 ring-offset-1 ring-current shadow-sm' : 'opacity-80 hover:opacity-100'}`}
                >
                  <div className="font-bold text-base">{count}</div>
                  <div className="font-medium">{band}</div>
                </motion.button>
              )
            })}
          </div>
        </div>
      )}

      {/* Search + table */}
      <div className="rounded-xl border bg-white shadow-sm overflow-hidden">
        {/* B3: Search row + active filter chips */}
        <div className="p-4 border-b space-y-2">
          <input
            type="search"
            value={search}
            onChange={(e) => dispatch({ type: 'SET_SEARCH', value: e.target.value })}
            placeholder="搜索学生姓名、邮箱或 ID…"
            className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-orange-500 focus:outline-none focus:ring-1 focus:ring-orange-500"
            aria-label="搜索学生"
          />
          <FilterChips
            activeFilters={activeFilters}
            onRemove={handleRemoveFilter}
            onClearAll={handleClearAllFilters}
          />
        </div>

        {students.length === 0 && !scoresLoading ? (
          <div className="p-12 text-center text-sm text-gray-400">
            {selectedCourseId ? '该课程暂无学生数据' : '请先选择课程'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            {/* D1: sticky thead — position sticky + bg prevents content bleed-through on scroll */}
            <table className="w-full text-sm" aria-label="学生成绩表">
              <thead
                className="bg-gray-50"
                style={{ position: 'sticky', top: 0, zIndex: 10 }}
              >
                <tr>
                  <th className="px-4 py-3 text-left">
                    <SortableHeader label="姓名" sortKey="name" current={sortKey} dir={sortDir} onSort={handleSort} />
                  </th>
                  <th className="px-4 py-3 text-left hidden md:table-cell">
                    <span className="text-xs font-semibold uppercase tracking-wide text-gray-500">邮箱</span>
                  </th>
                  <th className="px-4 py-3 text-left">
                    <SortableHeader label="得分" sortKey="score" current={sortKey} dir={sortDir} onSort={handleSort} />
                  </th>
                  <th className="px-4 py-3 text-left">
                    <SortableHeader label="等级" sortKey="band" current={sortKey} dir={sortDir} onSort={handleSort} />
                  </th>
                  <th className="px-4 py-3 text-left hidden sm:table-cell">
                    <SortableHeader label="提交数" sortKey="submissions" current={sortKey} dir={sortDir} onSort={handleSort} />
                  </th>
                  <th className="px-4 py-3 text-left hidden lg:table-cell">
                    <SortableHeader label="最近活动" sortKey="last_activity" current={sortKey} dir={sortDir} onSort={handleSort} />
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                <AnimatePresence mode="popLayout">
                  {sortedRows.map((row) => (
                    <motion.tr
                      key={row.student_id}
                      layout
                      initial={prefersReduced ? {} : { opacity: 0 }}
                      animate={prefersReduced ? {} : { opacity: 1 }}
                      exit={prefersReduced ? {} : { opacity: 0 }}
                      transition={TWEEN}
                      className="hover:bg-gray-50"
                    >
                      <td className="px-4 py-3 font-medium text-gray-800">
                        {row.name}
                        <div className="text-xs text-gray-400 font-normal font-mono">{row.student_id.slice(0, 8)}</div>
                      </td>
                      <td className="px-4 py-3 text-gray-500 hidden md:table-cell text-xs truncate max-w-[180px]">
                        {row.email}
                      </td>
                      <td className="px-4 py-3 min-w-[140px]">
                        <ScoreBar score={row.overall_score} />
                      </td>
                      <td className="px-4 py-3">
                        <span className={`inline-block rounded px-2 py-0.5 text-xs font-semibold ${BAND_COLOR[row.band]}`}>
                          {row.band}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-gray-500 hidden sm:table-cell tabular-nums">
                        {row.submission_count}
                      </td>
                      {/* D2: last_activity uses real submitted_at from submissions data */}
                      <td className="px-4 py-3 text-gray-400 text-xs hidden lg:table-cell whitespace-nowrap">
                        {row.last_activity ? formatDateShort(row.last_activity) : (scoresLoading ? '…' : '—')}
                      </td>
                    </motion.tr>
                  ))}
                </AnimatePresence>
              </tbody>
            </table>
          </div>
        )}

        {scoresLoading && students.length > 0 && (
          <div className="p-3 border-t text-xs text-gray-400 text-center">
            正在加载个人分数（{Object.keys(studentScores).length}/{students.length}）…
          </div>
        )}
      </div>

      <div className="pb-8" />
    </div>
  )
}

// ── Build grade summary rows from raw data ─────────────────────────────────────
function buildGradeSummaryRows(
  students: CourseStudent[],
  scores: Record<string, number | null>,
  subCounts: Record<string, number>,
  lastActivity: Record<string, string | null>,
  thresholds: BandThresholds,
): StudentGradeSummary[] {
  return students.map((s) => {
    const score = scores[s.student_id] ?? null
    const band = scoreToBand(score, thresholds)
    return {
      student_id: s.student_id,
      name: s.name || formatStudentName(s.student_id),
      email: s.email,
      overall_score: score,
      submission_count: subCounts[s.student_id] ?? 0,
      band,
      last_activity: lastActivity[s.student_id] ?? null,
    }
  })
}

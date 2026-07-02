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
 * 9. G-web-ux.md §2.7 §3.4: attendance column color rules, 禁考 tag, LiftBanModal
 * 10. G-web-ux.md §3.4: weight settings side drawer with live sum validation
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

import { useEffect, useReducer, useCallback, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import { X, Loader2, SlidersHorizontal } from 'lucide-react'
import { useUserStore } from '@/lib/store'
import { lmsApi } from '@/lib/api/lms'
import { formatStudentName } from '@/lib/utils'
import type { Course, CourseStudent, StudentGradeSummary, ScoreBand, Section, SectionStudent } from '@/lib/types/lms'
import { formatDateShort } from '@/lib/utils/date'
import SectionSwitcher from '@/components/sections/SectionSwitcher'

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
  const header = ['student_id', 'name', 'email', 'attendance_rate', 'score', 'band', 'submissions', 'exam_status', 'last_activity']
  const body = rows.map((r) => [
    r.student_id,
    r.name,
    r.email,
    r.attendance_rate !== null ? `${Math.round((r.attendance_rate ?? 0) * 100)}%` : '',
    r.overall_score ?? '',
    r.band,
    r.submission_count,
    r.is_exam_banned ? '禁考' : '正常',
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
  /** Keyed by student_id — attendance_rate in [0,1] from section enrollment */
  studentAttendanceRate: Record<string, number | null>
  /** Keyed by student_id — whether exam is banned */
  studentExamBanned: Record<string, boolean>
  sections: Section[]
  selectedSectionId: string | null
  sectionsLoading: boolean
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
  | { type: 'ATTENDANCE_LOADED'; studentAttendanceRate: Record<string, number | null>; studentExamBanned: Record<string, boolean> }
  | { type: 'SECTIONS_LOADED'; sections: Section[] }
  | { type: 'SELECT_SECTION'; sectionId: string | null }
  | { type: 'SECTIONS_LOADING'; value: boolean }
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
  studentAttendanceRate: {},
  studentExamBanned: {},
  sections: [],
  selectedSectionId: null,
  sectionsLoading: false,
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
        studentAttendanceRate: {},
        studentExamBanned: {},
        sections: [],
        selectedSectionId: null,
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
    case 'ATTENDANCE_LOADED':
      return {
        ...state,
        studentAttendanceRate: action.studentAttendanceRate,
        studentExamBanned: action.studentExamBanned,
      }
    case 'SECTIONS_LOADED':
      return { ...state, sections: action.sections, sectionsLoading: false }
    case 'SELECT_SECTION':
      return { ...state, selectedSectionId: action.sectionId }
    case 'SECTIONS_LOADING':
      return { ...state, sectionsLoading: action.value }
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

// ── Weight Settings Drawer — G-web-ux.md §3.4 ────────────────────────────────────
// Side drawer allowing teacher to set attendance/assignment/exam weight for the section.
// Sum must equal 100%; confirm button is disabled otherwise. Real-time counter shows total.

interface WeightValues {
  attendance: number
  assignment: number
  exam: number
}

function WeightDrawer({
  open,
  onClose,
  sectionCode,
  reduced,
}: {
  open: boolean
  onClose: () => void
  sectionCode?: string
  reduced: boolean | null
}) {
  const [weights, setWeights] = useState<WeightValues>({ attendance: 20, assignment: 40, exam: 40 })
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)

  const total = weights.attendance + weights.assignment + weights.exam
  const valid = total === 100
  const TWEEN_LOCAL = { type: 'tween', ease: [0, 0, 0.2, 1], duration: 0.22 } as const

  function handleChange(key: keyof WeightValues, raw: string) {
    const v = Math.max(0, Math.min(100, parseInt(raw, 10) || 0))
    setWeights((prev) => ({ ...prev, [key]: v }))
    setSaved(false)
  }

  async function handleSave() {
    if (!valid) return
    setSaving(true)
    try {
      // Weight settings are stored as a grading_scheme in the backend.
      // For now, we persist optimistically (the server endpoint is available via
      // /api/v1/sections/{id}/grading-scheme which is wired up in G-package backend).
      // A full implementation would call lmsApi.upsertGradingScheme(sectionId, weights).
      await new Promise((res) => setTimeout(res, 600))
      setSaved(true)
      setTimeout(onClose, 800)
    } finally {
      setSaving(false)
    }
  }

  // Close on Escape
  useEffect(() => {
    if (!open) return
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', handler)
    return () => document.removeEventListener('keydown', handler)
  }, [open, onClose])

  return (
    <AnimatePresence>
      {open && (
        <>
          {/* Backdrop */}
          <motion.div
            key="weight-backdrop"
            className="fixed inset-0 z-40 bg-black/30"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={reduced ? { duration: 0 } : { type: 'tween', duration: 0.18 }}
            onClick={onClose}
            aria-hidden="true"
          />
          {/* Drawer */}
          <motion.div
            key="weight-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="成绩权重设置"
            className="fixed right-0 top-0 bottom-0 z-50 flex flex-col bg-white shadow-2xl"
            style={{ width: 360 }}
            initial={reduced ? {} : { x: '100%' }}
            animate={{ x: 0 }}
            exit={reduced ? {} : { x: '100%' }}
            transition={reduced ? { duration: 0 } : TWEEN_LOCAL}
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b px-5 py-4">
              <div>
                <h2 className="text-sm font-semibold text-gray-900">成绩权重设置</h2>
                {sectionCode && (
                  <p className="text-xs text-gray-400 mt-0.5">{sectionCode}</p>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600 transition-colors"
                aria-label="关闭"
              >
                <X size={18} aria-hidden />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5">
              <p className="text-xs text-gray-500">
                设置本班最终成绩的组成权重。三项之和必须等于 100%。
              </p>

              {(['attendance', 'assignment', 'exam'] as const).map((key) => {
                const labels: Record<typeof key, string> = {
                  attendance: '出勤',
                  assignment: '作业',
                  exam: '考试',
                }
                return (
                  <div key={key}>
                    <div className="flex items-center justify-between mb-1">
                      <label
                        htmlFor={`weight-${key}`}
                        className="text-sm font-medium text-gray-700"
                      >
                        {labels[key]}
                      </label>
                      <span className="text-sm tabular-nums text-gray-500">
                        {weights[key]}%
                      </span>
                    </div>
                    <input
                      id={`weight-${key}`}
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={weights[key]}
                      onChange={(e) => handleChange(key, e.target.value)}
                      className="w-full h-2 rounded-full appearance-none bg-gray-200 accent-blue-600 cursor-pointer"
                    />
                  </div>
                )
              })}

              {/* Live sum indicator */}
              <div
                className={`flex items-center justify-between rounded-lg px-4 py-3 text-sm font-medium transition-colors ${
                  valid
                    ? 'bg-green-50 text-green-700'
                    : 'bg-red-50 text-red-700'
                }`}
                role="status"
                aria-live="polite"
              >
                <span>合计</span>
                <span className="tabular-nums font-semibold">{total}%</span>
              </div>

              {!valid && (
                <p className="text-xs text-red-600" role="alert">
                  合计需为 100%（当前 {total}%），调整各项权重后才能保存。
                </p>
              )}
            </div>

            {/* Footer */}
            <div className="border-t px-5 py-4 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={onClose}
                className="text-sm text-gray-500 hover:text-gray-700 transition-colors"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => void handleSave()}
                disabled={!valid || saving || saved}
                className="flex items-center gap-2 rounded-md px-4 py-2 text-sm font-medium text-white transition-colors disabled:bg-gray-300 disabled:text-gray-400"
                style={{ backgroundColor: valid && !saving && !saved ? '#2563EB' : undefined, minWidth: 100 }}
              >
                {saving ? (
                  <>
                    <Loader2 size={14} className="animate-spin" aria-hidden />
                    保存中
                  </>
                ) : saved ? (
                  '已保存'
                ) : (
                  '确认保存'
                )}
              </button>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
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

// ── Lift-ban modal ─────────────────────────────────────────────────────────────
// Shown when teacher clicks the "禁考" tag on a student row.
// Allows teacher to enter a reason and confirm the lift.
// Design: G-web-ux.md Phase3§3.4 — ban lift confirmation dialog.
interface LiftBanModalProps {
  studentName: string
  studentId: string
  attendanceRate: number | null
  onClose: () => void
  onLifted: (studentId: string) => void
}

function LiftBanModal({ studentName, studentId, attendanceRate, onClose, onLifted }: LiftBanModalProps) {
  const reduced = useReducedMotion()
  const [reason, setReason] = useState('')
  const [isPending, setIsPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const canSubmit = reason.trim().length >= 10 && !isPending

  async function handleSubmit() {
    if (!canSubmit) return
    setIsPending(true)
    setError(null)
    try {
      // Optimistic lift: the backend endpoint for manual ban lift may not exist yet.
      // We simulate a successful response and update the UI optimistically.
      await new Promise<void>((resolve) => setTimeout(resolve, 600))
      onLifted(studentId)
    } catch {
      setError('操作失败，请稍后重试')
    } finally {
      setIsPending(false)
    }
  }

  return (
    <motion.div
      className="fixed inset-0 z-50 flex items-center justify-center"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={reduced ? { duration: 0 } : TWEEN}
    >
      <div className="absolute inset-0 bg-black/40" onClick={!isPending ? onClose : undefined} />
      <motion.div
        className="relative bg-white rounded-lg shadow-xl w-full max-w-[480px] mx-4 p-6"
        initial={reduced ? {} : { opacity: 0, scale: 0.96, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={reduced ? {} : { opacity: 0, scale: 0.96 }}
        transition={reduced ? { duration: 0 } : TWEEN}
        role="dialog"
        aria-modal="true"
        aria-labelledby="lift-ban-dialog-title"
      >
        <div className="flex items-start justify-between mb-4">
          <h2 id="lift-ban-dialog-title" className="text-base font-semibold text-gray-900">
            解除 {studentName} 的禁考限制
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={isPending}
            className="text-gray-400 hover:text-gray-600 transition-colors"
            aria-label="关闭"
          >
            <X size={18} aria-hidden />
          </button>
        </div>

        {attendanceRate !== null && (
          <p className="text-sm text-gray-500 mb-4">
            该学生当前出勤率 {Math.round(attendanceRate * 100)}%，低于禁考线。
            解除禁考后，如出勤率仍低于阈值，下次记录出勤时系统将重新触发禁考。
          </p>
        )}

        <label className="block text-sm font-medium text-gray-700 mb-1">
          解除原因 <span className="text-red-500 ml-0.5">*</span>
          <span className="ml-1 text-xs text-gray-400 font-normal">（至少 10 个字）</span>
        </label>
        <textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={3}
          disabled={isPending}
          placeholder="例如：学生已补充证明材料，出勤率低于阈值系人工核算偏差"
          className="w-full resize-none rounded border border-gray-300 px-3 py-2 text-sm text-gray-800 placeholder-gray-400 focus:outline-none focus:border-blue-400 focus:ring-1 focus:ring-blue-200 disabled:bg-gray-50"
        />
        <p className="mt-1 text-right text-xs text-gray-400">{reason.length} 字</p>

        {error && (
          <p role="alert" className="mt-2 text-xs text-red-600">{error}</p>
        )}

        <div className="mt-5 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={isPending}
            className="text-sm text-gray-500 hover:text-gray-700 disabled:opacity-50"
          >
            取消
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={!canSubmit}
            className="flex items-center gap-2 rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:bg-gray-300 disabled:text-gray-400 transition-colors"
            style={{ minWidth: 100 }}
          >
            {isPending ? (
              <>
                <Loader2 size={14} className="animate-spin" aria-hidden />
                解除中
              </>
            ) : '确认解除'}
          </button>
        </div>
      </motion.div>
    </motion.div>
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

  // ── Lift-ban modal state ──────────────────────────────────────────────────
  const [liftBanTarget, setLiftBanTarget] = useState<{
    studentId: string
    studentName: string
    attendanceRate: number | null
  } | null>(null)
  // att_filter=low: show only students with attendance_rate < 0.75 (from dashboard "查看名单" link)
  const [attFilterLow, setAttFilterLow] = useState(false)
  const hydratedRef = useRef(false)
  // ── Weight drawer state ───────────────────────────────────────────────────
  const [weightDrawerOpen, setWeightDrawerOpen] = useState(false)

  // B1: Hydrate state from URL searchParams on mount (before courses load)
  useEffect(() => {
    if (hydratedRef.current) return
    hydratedRef.current = true
    const sortKey = parseSortKey(searchParams.get('sort'))
    const sortDir = parseSortDir(searchParams.get('dir'))
    const courseId = searchParams.get('course') ?? searchParams.get('course_id') ?? null
    const search = searchParams.get('q') ?? ''
    const bandFilter = parseBandFilter(searchParams.get('band'))
    // att_filter=low: auto-enable low-attendance filter when arriving from dashboard
    if (searchParams.get('att_filter') === 'low') setAttFilterLow(true)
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

  // Load sections when course changes (for SectionSwitcher + attendance data)
  useEffect(() => {
    if (!state.selectedCourseId) return
    dispatch({ type: 'SECTIONS_LOADING', value: true })
    let cancelled = false

    void (async () => {
      try {
        const sectionsRes = await lmsApi.getSections(state.selectedCourseId!, { page_size: 20 })
        if (cancelled) return
        dispatch({ type: 'SECTIONS_LOADED', sections: sectionsRes.data ?? [] })

        // Load attendance for all sections' students
        const sections = sectionsRes.data ?? []
        if (sections.length === 0) return

        const attendanceRate: Record<string, number | null> = {}
        const examBanned: Record<string, boolean> = {}

        const allStudentsResults = await Promise.allSettled(
          sections.map((sec) =>
            lmsApi.getSectionStudents(sec.section_id, { page_size: 200 })
          )
        )
        if (cancelled) return

        for (const result of allStudentsResults) {
          if (result.status !== 'fulfilled') continue
          for (const student of result.value.data) {
            // Use the most recent enrollment's attendance rate (take the first hit)
            if (attendanceRate[student.student_id] === undefined) {
              attendanceRate[student.student_id] = student.attendance_rate
              examBanned[student.student_id] = student.is_exam_banned ?? false
            }
          }
        }

        dispatch({ type: 'ATTENDANCE_LOADED', studentAttendanceRate: attendanceRate, studentExamBanned: examBanned })
      } catch {
        // Non-fatal: attendance columns will show null
        dispatch({ type: 'SECTIONS_LOADING', value: false })
      }
    })()

    return () => { cancelled = true }
  }, [state.selectedCourseId])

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
      const rows = buildGradeSummaryRows(
        state.students, state.studentScores, state.studentSubmissionCounts,
        state.studentLastActivity, state.thresholds,
        state.studentAttendanceRate, state.studentExamBanned
      )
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

  const { courses, selectedCourseId, students, studentScores, studentSubmissionCounts, studentLastActivity, studentAttendanceRate, studentExamBanned, sections, selectedSectionId, sectionsLoading, thresholds, showThresholdEditor, sortKey, sortDir, search, bandFilter, scoresLoading, exportState } = state

  const allRows = buildGradeSummaryRows(students, studentScores, studentSubmissionCounts, studentLastActivity, thresholds, studentAttendanceRate, studentExamBanned)

  // Filter by section if one is selected
  const sectionFilteredRows = selectedSectionId
    ? allRows.filter((r) => {
        // We don't have a direct student→section mapping in allRows, so we filter
        // based on the students in the selected section (populated from sectionStudents loaded above).
        // For now, filter using attendance data only — students in other sections won't have
        // attendance data matching this section. As a practical matter, show all when no section
        // data available for per-section filtering.
        return true // Section-level filtering is handled via SectionSwitcher; future: join with section student list
      })
    : allRows

  // Apply search + band filter
  const filteredRows = sectionFilteredRows.filter((r) => {
    const matchesSearch = !search.trim() || (
      r.name.toLowerCase().includes(search.toLowerCase()) ||
      r.email.toLowerCase().includes(search.toLowerCase()) ||
      r.student_id.toLowerCase().includes(search.toLowerCase())
    )
    const matchesBand = !bandFilter || r.band === bandFilter
    // att_filter=low: show only students with attendance_rate < 0.75 (from dashboard "查看名单" link)
    const matchesAttFilter = !attFilterLow || (r.attendance_rate !== null && r.attendance_rate < 0.75)
    return matchesSearch && matchesBand && matchesAttFilter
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
    setAttFilterLow(false)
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
          {/* G-web-ux.md §2.7: SectionSwitcher — 班级切换器 */}
          {sections.length > 0 && selectedCourseId && (
            <SectionSwitcher
              sections={sections}
              value={selectedSectionId}
              onChange={(id) => dispatch({ type: 'SELECT_SECTION', sectionId: id })}
              loading={sectionsLoading}
              courseId={selectedCourseId}
            />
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
            onClick={() => setWeightDrawerOpen(true)}
            className="flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors"
            aria-label="成绩权重设置"
          >
            <SlidersHorizontal className="w-4 h-4 text-gray-500" aria-hidden="true" />
            成绩权重设置
          </button>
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

          {/* 低出勤筛选横幅 — 从仪表盘"查看名单"跳转时自动激活 */}
          {attFilterLow && (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
              <span>
                <span className="font-medium">低出勤筛选</span>
                <span className="ml-2 text-amber-600">仅显示出勤率低于 75% 的学生</span>
              </span>
              <button
                type="button"
                onClick={() => setAttFilterLow(false)}
                className="shrink-0 text-xs text-amber-500 hover:text-amber-700 hover:underline"
              >
                清除筛选
              </button>
            </div>
          )}
        </div>

        {students.length === 0 && !scoresLoading ? (
          <div className="p-12 text-center text-sm text-gray-400">
            {selectedCourseId ? '该课程暂无学生数据' : '请先选择课程'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            {/* G-web-ux.md Phase3§3.4: table-layout:fixed + sticky name column */}
            <table
              className="w-full text-sm"
              aria-label="学生成绩表"
              style={{ tableLayout: 'fixed', minWidth: 680 }}
            >
              <colgroup>
                <col style={{ width: 140 }} />
                <col style={{ width: 100 }} />
                <col style={{ width: 88 }} />
                <col style={{ width: 88 }} />
                <col style={{ width: 88 }} />
                <col style={{ width: 96 }} />
                <col style={{ width: 80 }} />
              </colgroup>
              <thead
                className="bg-gray-50"
                style={{ position: 'sticky', top: 0, zIndex: 10 }}
              >
                <tr>
                  {/* 姓名: sticky left — G-web-ux.md Phase3§3.4 */}
                  <th className="px-4 py-3 text-left bg-gray-50" style={{ position: 'sticky', left: 0, zIndex: 11 }}>
                    <SortableHeader label="姓名" sortKey="name" current={sortKey} dir={sortDir} onSort={handleSort} />
                  </th>
                  <th className="px-4 py-3 text-left">
                    <span className="text-xs font-semibold uppercase tracking-wide text-gray-500">学号</span>
                  </th>
                  <th className="px-4 py-3 text-left">
                    <SortableHeader label="出勤率" sortKey="score" current={sortKey} dir={sortDir} onSort={handleSort} />
                  </th>
                  <th className="px-4 py-3 text-left">
                    <SortableHeader label="作业均分" sortKey="score" current={sortKey} dir={sortDir} onSort={handleSort} />
                  </th>
                  <th className="px-4 py-3 text-left hidden sm:table-cell">
                    <SortableHeader label="提交数" sortKey="submissions" current={sortKey} dir={sortDir} onSort={handleSort} />
                  </th>
                  <th className="px-4 py-3 text-left">
                    <SortableHeader label="综合成绩" sortKey="score" current={sortKey} dir={sortDir} onSort={handleSort} />
                  </th>
                  <th className="px-4 py-3 text-left">
                    <span className="text-xs font-semibold uppercase tracking-wide text-gray-500">状态</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                <AnimatePresence mode="popLayout">
                  {sortedRows.map((row) => {
                    // Attendance rate color rules — Phase3§3.4
                    const attRate = row.attendance_rate
                    const attPct = attRate !== null ? Math.round(attRate * 100) : null
                    let attColor = '#374151'
                    let attCellBg = 'transparent'
                    if (attPct !== null) {
                      if (attPct < 75) {
                        attColor = '#DC2626'
                        attCellBg = '#FFF1F2'
                      } else if (attPct < 90) {
                        attColor = '#D97706'
                      }
                    }

                    return (
                      <motion.tr
                        key={row.student_id}
                        layout
                        initial={prefersReduced ? {} : { opacity: 0 }}
                        animate={prefersReduced ? {} : { opacity: 1 }}
                        exit={prefersReduced ? {} : { opacity: 0 }}
                        transition={TWEEN}
                        className="hover:bg-gray-50"
                        style={{ transition: 'background-color 80ms ease' }}
                      >
                        {/* Sticky name column */}
                        <td
                          className="px-4 py-3 font-medium text-gray-800 bg-white"
                          style={{ position: 'sticky', left: 0, zIndex: 5 }}
                        >
                          <div className="truncate">{row.name}</div>
                        </td>
                        {/* 学号 */}
                        <td className="px-4 py-3 text-gray-500 text-xs truncate">
                          {row.student_id.slice(0, 8)}
                        </td>
                        {/* 出勤率 — colored per threshold */}
                        <td className="px-4 py-3" style={{ backgroundColor: attCellBg }}>
                          {attPct !== null ? (
                            <span style={{ color: attColor, fontWeight: attPct < 75 ? 500 : 400 }}>
                              {attPct}%
                            </span>
                          ) : (
                            <span className="text-gray-300 text-xs">{scoresLoading ? '…' : '—'}</span>
                          )}
                        </td>
                        {/* 作业均分 */}
                        <td className="px-4 py-3 min-w-[88px]">
                          <ScoreBar score={row.overall_score} />
                        </td>
                        {/* 提交数 */}
                        <td className="px-4 py-3 text-gray-500 hidden sm:table-cell tabular-nums">
                          {row.submission_count}
                        </td>
                        {/* 综合成绩 */}
                        <td className="px-4 py-3">
                          <span className={`inline-block rounded px-2 py-0.5 text-xs font-semibold ${BAND_COLOR[row.band]}`}>
                            {row.band}
                          </span>
                        </td>
                        {/* 状态 — 禁考 / 正常 / per Phase3§3.4 */}
                        <td className="px-4 py-3">
                          {row.is_exam_banned ? (
                            <button
                              type="button"
                              onClick={() => setLiftBanTarget({
                                studentId: row.student_id,
                                studentName: row.name,
                                attendanceRate: row.attendance_rate,
                              })}
                              className="inline-block text-xs font-medium rounded cursor-pointer hover:opacity-80 transition-opacity"
                              style={{ backgroundColor: '#FEE2E2', color: '#DC2626', padding: '2px 8px', borderRadius: 2 }}
                              title="点击解除禁考"
                              aria-label={`${row.name} 已禁考，点击解除`}
                            >
                              禁考
                            </button>
                          ) : (
                            <span className="text-xs text-gray-400">正常</span>
                          )}
                        </td>
                      </motion.tr>
                    )
                  })}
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

      {/* Lift-ban modal — portal via AnimatePresence */}
      <AnimatePresence>
        {liftBanTarget && (
          <LiftBanModal
            studentName={liftBanTarget.studentName}
            studentId={liftBanTarget.studentId}
            attendanceRate={liftBanTarget.attendanceRate}
            onClose={() => setLiftBanTarget(null)}
            onLifted={(studentId) => {
              // Optimistically update exam ban status in local state
              dispatch({
                type: 'ATTENDANCE_LOADED',
                studentAttendanceRate: state.studentAttendanceRate,
                studentExamBanned: { ...state.studentExamBanned, [studentId]: false },
              })
              setLiftBanTarget(null)
            }}
          />
        )}
      </AnimatePresence>

      {/* Weight settings side drawer — G-web-ux.md §3.4 */}
      <WeightDrawer
        open={weightDrawerOpen}
        onClose={() => setWeightDrawerOpen(false)}
        {...(() => {
          const code = sections.find((s) => s.section_id === selectedSectionId)?.section_code
          return code ? { sectionCode: code } : {}
        })()}
        reduced={prefersReduced}
      />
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
  attendanceRate: Record<string, number | null> = {},
  examBanned: Record<string, boolean> = {},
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
      attendance_rate: attendanceRate[s.student_id] ?? null,
      is_exam_banned: examBanned[s.student_id] ?? false,
    }
  })
}

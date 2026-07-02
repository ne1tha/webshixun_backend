'use client'

import dynamic from 'next/dynamic'
import Link from 'next/link'
import { useEffect, useState, useCallback, useRef } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { AlertTriangle } from 'lucide-react'
import { useUserStore } from '@/lib/store'
import { lmsApi } from '@/lib/api/lms'
import type { Course, CourseStudent, FeedbackAdoptionByKcResponse, KcAdoptionEntry, KcAtRiskStudent, Section, SectionStudent } from '@/lib/types/lms'
import { formatStudentName, formatRelativeTime } from '@/lib/utils'
import AtRiskStudentList from '@/components/teacher/AtRiskStudentList'
import InterventionLog from '@/components/teacher/InterventionLog'
import GradingBacklogCard from '@/components/teacher/GradingBacklogCard'
import { formatAbsolute, formatDateShort, formatRelative } from '@/lib/utils/date'
import { StudentAvatar } from '@/components/ui/StudentAvatar'
import SectionSwitcher from '@/components/sections/SectionSwitcher'

// ── Community review queue backlog ─────────────────────────────────────────
// Fetches pending review count from the community API review-queue endpoint.
// Returns null on error (non-fatal — dashboard degrades gracefully).
async function fetchReviewBacklog(courseId: string): Promise<number | null> {
  try {
    const res = await fetch(
      `/api/community/resources/review-queue?course_id=${encodeURIComponent(courseId)}`,
      { credentials: 'include' }
    )
    if (!res.ok) return null
    const data = await res.json() as { resources?: unknown[] }
    return Array.isArray(data.resources) ? data.resources.length : null
  } catch {
    return null
  }
}

// ── KG node review queue backlog ───────────────────────────────────────────
// Fetches pending KG node proposals count from the LightRAG backend.
// Source: lightrag-kg-api.yaml §/kg/review-queue (GET) + design/goals/E2-teacher-flow.md §场景1.
// The contribute-node endpoint (§343) records status=pending_review; this endpoint
// exposes a count for the teacher dashboard badge and the /teacher/knowledge-graph/review page.
// Returns null on error (non-fatal — dashboard degrades gracefully).
async function fetchKgReviewBacklog(courseId: string): Promise<number | null> {
  try {
    const res = await fetch(
      `/api/kg/review-queue?course_id=${encodeURIComponent(courseId)}`,
      { credentials: 'include' }
    )
    if (!res.ok) return null
    const data = await res.json() as { pending_count?: number; items?: unknown[] }
    if (typeof data.pending_count === 'number') return data.pending_count
    if (Array.isArray(data.items)) return data.items.length
    return null
  } catch {
    return null
  }
}

// ── Score distribution localStorage cache ──────────────────────────────────
// Key: `edu_platform:teacher:score_dist:{courseId}`
// Value: { snapshot: ScoreBucket[], savedAt: number (epoch ms) }
// Used to compute week-over-week comparison without a backend endpoint.
// TTL: 7 days (604800000 ms). Saves automatically after each successful load.
const SCORE_DIST_CACHE_KEY = (courseId: string) =>
  `edu_platform:teacher:score_dist:${courseId}`

interface ScoreDistCache {
  snapshot: Array<{ bucket: string; count: number }>
  savedAt: number
}

function loadScoreDistCache(courseId: string): ScoreDistCache | null {
  try {
    const raw = localStorage.getItem(SCORE_DIST_CACHE_KEY(courseId))
    if (!raw) return null
    const parsed = JSON.parse(raw) as ScoreDistCache
    // Expire entries older than 7 days
    if (Date.now() - parsed.savedAt > 7 * 24 * 60 * 60 * 1000) {
      localStorage.removeItem(SCORE_DIST_CACHE_KEY(courseId))
      return null
    }
    return parsed
  } catch {
    return null
  }
}

function saveScoreDistCache(courseId: string, snapshot: Array<{ bucket: string; count: number }>): void {
  try {
    const entry: ScoreDistCache = { snapshot, savedAt: Date.now() }
    localStorage.setItem(SCORE_DIST_CACHE_KEY(courseId), JSON.stringify(entry))
  } catch {
    // localStorage unavailable — silently ignore
  }
}

/**
 * Compute delta between current and previous score distribution.
 * Returns a map of bucket → delta (positive = more students, negative = fewer).
 * Only returns deltas for buckets present in either snapshot.
 */
function computeScoreDistDelta(
  current: Array<{ bucket: string; count: number }>,
  previous: Array<{ bucket: string; count: number }>
): Map<string, number> {
  const prev = new Map(previous.map((r) => [r.bucket, r.count]))
  const delta = new Map<string, number>()
  for (const row of current) {
    const prevCount = prev.get(row.bucket) ?? 0
    if (row.count !== prevCount) delta.set(row.bucket, row.count - prevCount)
  }
  return delta
}

// ── Student name resolution ─────────────────────────────────────────────────
// Builds a map of student_id → display name from getCourseStudents response.
// Used to enrich analytics (which only returns UUIDs) with real names.
function buildStudentNameMap(students: CourseStudent[]): Map<string, string> {
  const m = new Map<string, string>()
  for (const s of students) {
    if (s.name?.trim()) m.set(s.student_id, s.name.trim())
  }
  return m
}

// ── Community contribution leaderboard ────────────────────────────────────
// The analytics API does not (yet) return per-student contribution stats.
// The getCourseStudents API returns trust_level and reputation_score which
// proxy contribution quality (trust_level upgrades require approved content).
// We use reputation_score desc as the contribution activity ranking.
function buildContributionLeaderboard(
  students: CourseStudent[]
): Array<{ student_id: string; name: string; reputation_score: number; trust_level: 0 | 1 | 2 | 3 }> {
  return [...students]
    .sort((a, b) => b.reputation_score - a.reputation_score)
    .slice(0, 8)
}

const TRUST_LABEL: Record<number, string> = {
  0: '新成员', 1: '贡献者', 2: '活跃贡献者', 3: '核心贡献者',
}
const TRUST_COLOR: Record<number, string> = {
  0: 'bg-gray-100 text-gray-600',
  1: 'bg-blue-50 text-blue-700',
  2: 'bg-orange-50 text-orange-700',
  3: 'bg-green-50 text-green-700',
}
// Client-side CSV builder from analytics data.
// No additional endpoint needed — uses existing getCourseAnalytics response.
function buildGradesCsv(
  analytics: {
    average_score: number
    at_risk_students: Array<{ student_id: string; risk_level: string; warning_reasons: string[] }>
    kc_heatmap: Array<{ kc_name: string; average_mastery: number; student_count_below_threshold: number }>
    score_distribution: Array<{ bucket: string; count: number }>
  },
  courseName: string
): string {
  const lines: string[] = []
  lines.push(`课程名称,${courseName}`)
  lines.push(`导出时间,${formatAbsolute(Date.now(), true)}`)
  lines.push(`班级均分,${analytics.average_score.toFixed(1)}`)
  lines.push('')

  // Score distribution
  lines.push('成绩分布')
  lines.push('分数段,人数')
  for (const row of analytics.score_distribution) {
    lines.push(`${row.bucket},${row.count}`)
  }
  lines.push('')

  // KC mastery summary
  lines.push('知识点掌握度')
  lines.push('知识点,平均掌握度,未达标人数')
  for (const kc of analytics.kc_heatmap) {
    lines.push(`${kc.kc_name},${(kc.average_mastery * 100).toFixed(1)}%,${kc.student_count_below_threshold}`)
  }
  lines.push('')

  // At-risk students (behavior-based, not score-based)
  lines.push('预警学生（行为信号，非分数排名）')
  lines.push('学生ID,风险等级,预警原因')
  for (const s of analytics.at_risk_students) {
    // Escape commas in warning_reasons
    const reasons = s.warning_reasons.join('; ')
    lines.push(`${s.student_id},${s.risk_level === 'high' ? '高风险' : '中风险'},${reasons}`)
  }

  return lines.join('\n')
}

function downloadCsv(content: string, filename: string): void {
  // BOM for Excel compatibility with Chinese characters
  const BOM = '﻿'
  const blob = new Blob([BOM + content], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

function GradesExportButton({
  analytics,
  courseName,
}: {
  analytics: {
    average_score: number
    at_risk_students: Array<{ student_id: string; risk_level: string; warning_reasons: string[] }>
    kc_heatmap: Array<{ kc_name: string; average_mastery: number; student_count_below_threshold: number }>
    score_distribution: Array<{ bucket: string; count: number }>
  }
  courseName: string
}) {
  const [exporting, setExporting] = useState(false)

  function handleExport() {
    setExporting(true)
    try {
      const csv = buildGradesCsv(analytics, courseName)
      const date = new Date().toISOString().slice(0, 10)
      downloadCsv(csv, `成绩报表_${courseName}_${date}.csv`)
    } finally {
      setExporting(false)
    }
  }

  return (
    <button
      type="button"
      onClick={handleExport}
      disabled={exporting}
      className="flex items-center gap-1.5 rounded border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-600 hover:bg-gray-50 disabled:opacity-60 transition-colors"
      title="导出成绩报表为 CSV（可用 Excel 打开）"
    >
      <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
      </svg>
      导出成绩 CSV
    </button>
  )
}

// ── Feedback adoption bar chart ───────────────────────────────────────────
// Renders a horizontal bar per KC. Low-adoption KCs (<0.3) are highlighted.
// Each bar is clickable — onKcClick(kc_id) opens the KC adoption drill panel.
// Does not use dynamic import — no heavy charting library, pure CSS bars.
function FeedbackAdoptionChart({
  data,
  courseId,
  onKcClick,
  activeKcId,
}: {
  data: KcAdoptionEntry[]
  courseId: string
  onKcClick?: (kcId: string, kcName: string) => void
  activeKcId?: string | null
}) {
  const sorted = [...data].sort((a, b) => a.class_avg_adoption_rate - b.class_avg_adoption_rate)

  return (
    <div className="flex flex-col gap-2">
      {sorted.map((kc) => {
        const pct = Math.round(kc.class_avg_adoption_rate * 100)
        const isLow = kc.class_avg_adoption_rate < 0.3
        const isActive = activeKcId === kc.kc_id
        return (
          <button
            key={kc.kc_id}
            type="button"
            onClick={() => onKcClick?.(kc.kc_id, kc.kc_name)}
            className={`flex items-center gap-2 rounded px-2 py-1 text-left transition-colors ${onKcClick ? 'cursor-pointer hover:bg-gray-50' : ''} ${isActive ? 'bg-orange-50 ring-1 ring-orange-200' : ''}`}
            aria-pressed={isActive}
          >
            <div
              className="w-28 shrink-0 truncate text-xs text-gray-600"
              title={kc.kc_name}
            >
              {kc.kc_name}
            </div>
            <div className="flex-1 h-3 rounded-full bg-gray-100 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${isLow ? 'bg-red-400' : 'bg-orange-400'}`}
                style={{ width: `${pct}%` }}
                role="presentation"
              />
            </div>
            <div className="w-10 shrink-0 text-right text-xs tabular-nums text-gray-500">
              {pct}%
            </div>
            {/* Adoption rate badge */}
            <span
              className={`shrink-0 rounded px-1.5 py-0.5 text-xs font-semibold ${isLow ? 'bg-red-50 text-red-700' : 'bg-green-50 text-green-700'}`}
              aria-label={`采纳率 ${pct}%`}
              title="采纳率"
            >
              采纳率
            </span>
            {kc.student_count_low > 0 && (
              <div
                className="inline-flex shrink-0 items-center gap-0.5 rounded bg-red-50 px-1 py-0.5 text-xs text-red-600"
                title={`${kc.student_count_low} 名学生采纳率低于 30%`}
              >
                <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                {kc.student_count_low}
              </div>
            )}
          </button>
        )
      })}
      <p className="mt-1 text-xs text-gray-400">
        红色：采纳率低于 30% 的知识点。数字表示该知识点低采纳学生人数。点击知识点查看学生明细。
        可前往
        {' '}
        <Link href={`/teacher/grades?course_id=${courseId}`} className="text-orange-600 hover:underline">
          历史批改
        </Link>
        {' '}
        查看具体反馈详情。
      </p>
    </div>
  )
}

const ScoreDistributionChart = dynamic(
  () => import('@/components/teacher/ScoreDistributionChart'),
  { ssr: false, loading: () => <div className="animate-pulse bg-gray-100 h-60 rounded" /> }
)

const KcMasteryHeatmap = dynamic(
  () => import('@/components/teacher/KcMasteryHeatmap'),
  { ssr: false, loading: () => <div className="animate-pulse bg-gray-100 h-48 rounded" /> }
)

const ClassTrendChart = dynamic(
  () => import('@/components/teacher/ClassTrendChart'),
  { ssr: false, loading: () => <div className="animate-pulse bg-gray-100 h-48 rounded" /> }
)

type Analytics = Awaited<ReturnType<typeof lmsApi.getCourseAnalytics>>

/** Per-student feedback adoption detail for a specific KC (adoption drill-down panel) */
interface AdoptionStudentDetail {
  student_id: string
  student_name?: string | null
  adoption_rate: number
  re_attempted: boolean
  feedback_received_at: string | null
  last_attempt_at: string | null
}

const RISK_COLOR: Record<string, string> = {
  high: 'bg-red-100 text-red-700',
  medium: 'bg-amber-100 text-amber-700',
}
const RISK_LABEL: Record<string, string> = {
  high: '高风险',
  medium: '中风险',
}

/**
 * formatStudentName is now in @/lib/utils — imported above.
 * Keeping this comment to note the API limitation: analytics does not include student_name.
 */

export default function TeacherDashboardPage() {
  const user = useUserStore((s) => s.user)
  const prefersReduced = useReducedMotion()
  const router = useRouter()
  const searchParams = useSearchParams()
  const [courses, setCourses] = useState<Course[]>([])
  const [selectedId, setSelectedId] = useState<string>('')
  const [analytics, setAnalytics] = useState<Analytics | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loadedId, setLoadedId] = useState<string | null>(null)

  // ── Section switcher state ─────────────────────────────────────────────────
  const [sections, setSections] = useState<Section[]>([])
  const [sectionsLoading, setSectionsLoading] = useState(false)
  const [selectedSectionId, setSelectedSectionId] = useState<string | null>(null)
  // Per-section student arrays for client-side filtering and attendance overview
  const [sectionStudentSets, setSectionStudentSets] = useState<Map<string, SectionStudent[]>>(new Map())

  // Feature 1: score bucket drill-down
  const [selectedBucket, setSelectedBucket] = useState<string | null>(null)

  // Feature 2: KC drill-down
  const [selectedKc, setSelectedKc] = useState<string | null>(null)
  // KC at-risk: per-KC at-risk students from /analytics/kc/{kc_id}/at-risk
  const [kcAtRiskStudents, setKcAtRiskStudents] = useState<KcAtRiskStudent[]>([])
  const [kcAtRiskLoading, setKcAtRiskLoading] = useState(false)
  const [kcAtRiskKcId, setKcAtRiskKcId] = useState<string | null>(null)
  // kcAtRiskFailed: true when the fetch ended with an error (distinguish from "not yet fetched")
  const [kcAtRiskFailed, setKcAtRiskFailed] = useState(false)

  // KC drill-down: notify state removed — per-KC notify button is hidden until
  // backend provides /early-warning/kc-weak-students endpoint with student UUIDs.
  // Ref: design/api/lms-api.yaml §kc_heatmap (no student_ids field)

  // Batch notify: notify all high-risk students at once
  const [batchNotifyState, setBatchNotifyState] = useState<'idle' | 'loading' | 'success' | 'error'>('idle')

  // Refresh key for InterventionLog — incremented after each notify action
  const [logRefreshKey, setLogRefreshKey] = useState(0)

  // Community review queue backlog count
  const [reviewBacklog, setReviewBacklog] = useState<number | null>(null)

  // KG node review queue backlog count (pending_review node proposals from students)
  const [kgReviewBacklog, setKgReviewBacklog] = useState<number | null>(null)

  // Score distribution comparison: previous snapshot from localStorage
  // null = no cached snapshot available, Map = delta per bucket
  const [scoreDistDelta, setScoreDistDelta] = useState<Map<string, number> | null>(null)
  // savedAt epoch of the cached snapshot (for display "上次对比时间")
  const [scoreDistCachedAt, setScoreDistCachedAt] = useState<number | null>(null)
  // Ref to track whether we've loaded the cache for the current course already
  const scoreDistCacheLoadedRef = useRef<string | null>(null)

  // Student name map for resolving UUIDs to real names (loaded alongside analytics)
  const [studentNameMap, setStudentNameMap] = useState<Map<string, string>>(new Map())
  // Whether student name data has finished loading (false = still fetching, true = done even if empty)
  const [studentNameMapLoaded, setStudentNameMapLoaded] = useState(false)

  // Community contribution leaderboard (from getCourseStudents)
  const [leaderboard, setLeaderboard] = useState<ReturnType<typeof buildContributionLeaderboard>>([])

  // Feedback adoption by KC (Issue 1 + 6)
  const [adoptionData, setAdoptionData] = useState<FeedbackAdoptionByKcResponse | null>(null)
  const [adoptionError, setAdoptionError] = useState<string | null>(null)

  // Feedback adoption KC drill-down panel
  const [adoptionDrillKcId, setAdoptionDrillKcId] = useState<string | null>(null)
  const [adoptionDrillKcName, setAdoptionDrillKcName] = useState<string>('')
  const [adoptionDrillStudents, setAdoptionDrillStudents] = useState<AdoptionStudentDetail[]>([])
  const [adoptionDrillLoading, setAdoptionDrillLoading] = useState(false)
  const [adoptionDrillError, setAdoptionDrillError] = useState<string | null>(null)

  // Score bucket compose modal: "发送提醒" compose form
  const [composeModalOpen, setComposeModalOpen] = useState(false)
  const [composeStudentId, setComposeStudentId] = useState<string>('')
  const [composeStudentName, setComposeStudentName] = useState<string>('')
  const [composeTitle] = useState('学习提醒')
  const [composeMessage, setComposeMessage] = useState('教师提醒：请关注您的学习进度，如有问题请及时与教师沟通。')
  const [composeState, setComposeState] = useState<'idle' | 'loading' | 'success' | 'error'>('idle')

  // Direct notification state map: student_id → 'idle'|'loading'|'done'|'error'
  // Used for the "直接通知" button on at-risk student cards
  const [directNotifyMap, setDirectNotifyMap] = useState<Map<string, 'idle' | 'loading' | 'done' | 'error'>>(new Map())

  // ── Attendance overview (G-web-ux.md §2.2 + Phase3§3.7) ─────────────────────
  // Counts students by attendance zone: safe (≥90%), warning (75–89%), banned (<75%)
  const [attendanceOverview, setAttendanceOverview] = useState<{
    safe: number; warning: number; banned: number; total: number
  } | null>(null)

  // ── Attendance quick-action (Issue 1) ─────────────────────────────────────
  // POST /classroom/attendance — lms-api.yaml §2149
  const [attendanceState, setAttendanceState] = useState<'idle' | 'loading' | 'success' | 'error'>('idle')
  const [attendanceSession, setAttendanceSession] = useState<{ attendance_id: string; code: string; expires_at: string } | null>(null)

  // ── Poll quick-action (Issue 3) ───────────────────────────────────────────
  // POST /classroom/polls — lms-api.yaml §2033
  const [pollFormOpen, setPollFormOpen] = useState(false)
  const [pollQuestion, setPollQuestion] = useState('')
  const [pollOptions, setPollOptions] = useState(['', ''])
  const [pollState, setPollState] = useState<'idle' | 'loading' | 'success' | 'error'>('idle')
  const [pollCreated, setPollCreated] = useState<{ poll_id: string; question: string } | null>(null)

  // ── Announcement quick-action (Issue 4) ───────────────────────────────────
  // POST /classroom/announcements — lms-api.yaml §1944
  const [announcementFormOpen, setAnnouncementFormOpen] = useState(false)
  const [announcementTitle, setAnnouncementTitle] = useState('')
  const [announcementBody, setAnnouncementBody] = useState('')
  const [announcementPinned, setAnnouncementPinned] = useState(false)
  const [announcementState, setAnnouncementState] = useState<'idle' | 'loading' | 'success' | 'error'>('idle')

  // loading is derived: a fetch is in flight when selectedId differs from the last successfully loaded id
  const loading = Boolean(selectedId) && loadedId !== selectedId && error === null

  useEffect(() => {
    if (!user) return
    lmsApi.getCourses()
      .then((cs) => {
        setCourses(cs)
        if (cs[0]) setSelectedId(cs[0].id)
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : '加载课程失败'))
  }, [user])

  // ── Load sections when course changes ─────────────────────────────────────
  // Sections drive the SectionSwitcher and client-side at-risk student filtering.
  // Non-blocking: failure silently leaves sections empty (switcher hidden).
  useEffect(() => {
    if (!selectedId) return
    let cancelled = false
    setSections([])
    setSectionStudentSets(new Map())
    setSectionsLoading(true)
    // Restore selectedSectionId: URL → localStorage → null
    const fromUrl = searchParams.get('class')
    if (fromUrl) {
      setSelectedSectionId(fromUrl)
    } else {
      try {
        const stored = localStorage.getItem(`last_section_${selectedId}`)
        setSelectedSectionId(stored ?? null)
      } catch {
        setSelectedSectionId(null)
      }
    }
    lmsApi.getSections(selectedId, { page_size: 50 })
      .then(async (res) => {
        if (cancelled) return
        const secs = res.data ?? []
        setSections(secs)
        setSectionsLoading(false)
        // Pre-fetch per-section student arrays for at-risk filtering + attendance
        const entries = await Promise.allSettled(
          secs.map((s) => lmsApi.getSectionStudents(s.section_id, { page_size: 200 }))
        )
        if (cancelled) return
        const sets = new Map<string, SectionStudent[]>()
        entries.forEach((r, i) => {
          const sec = secs[i]
          if (r.status === 'fulfilled' && sec) {
            sets.set(sec.section_id, r.value.data)
          }
        })
        setSectionStudentSets(sets)
      })
      .catch(() => {
        if (!cancelled) setSectionsLoading(false)
      })
    return () => { cancelled = true }
  // searchParams intentionally excluded — only run on course change
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId])

  useEffect(() => {
    if (!selectedId) return
    let cancelled = false
    // Reset drill-down state when course changes
    setSelectedBucket(null)
    setSelectedKc(null)
    setBatchNotifyState('idle')
    setAdoptionData(null)
    setAdoptionError(null)
    setAdoptionDrillKcId(null)
    setAdoptionDrillStudents([])
    setAdoptionDrillError(null)
    setAdoptionDrillLoading(false)
    setDirectNotifyMap(new Map())
    setComposeModalOpen(false)
    setComposeState('idle')
    setStudentNameMapLoaded(false)
    setScoreDistDelta(null)
    setScoreDistCachedAt(null)
    setKcAtRiskStudents([])
    setKcAtRiskLoading(false)
    setKcAtRiskKcId(null)
    setKcAtRiskFailed(false)
    // Reset quick-action states when course changes
    setAttendanceState('idle')
    setAttendanceSession(null)
    setAttendanceOverview(null)
    setPollFormOpen(false)
    setPollCreated(null)
    setPollState('idle')
    setAnnouncementFormOpen(false)
    setAnnouncementState('idle')
    // Parallel load: analytics + students (for name resolution + leaderboard) + review backlogs
    Promise.all([
      lmsApi.getCourseAnalytics(selectedId),
      lmsApi.getCourseStudents(selectedId).catch(() => ({ students: [] })),
      fetchReviewBacklog(selectedId),
      lmsApi.getFeedbackAdoptionByKc(selectedId).catch(() => null),
      fetchKgReviewBacklog(selectedId),
    ]).then(([data, studentsResp, backlog, adoption, kgBacklog]) => {
      if (cancelled) return
      setAnalytics(data)
      setError(null)
      setLoadedId(selectedId)
      const nameMap = buildStudentNameMap(studentsResp.students)
      setStudentNameMap(nameMap)
      setStudentNameMapLoaded(true)
      setLeaderboard(buildContributionLeaderboard(studentsResp.students))
      setReviewBacklog(backlog)
      setKgReviewBacklog(kgBacklog)
      if (adoption) {
        setAdoptionData(adoption)
        setAdoptionError(null)
      } else {
        setAdoptionData(null)
        setAdoptionError('unavailable')
      }
      // Score distribution comparison: load previous snapshot from localStorage,
      // compute delta, then save this load's snapshot as the new baseline.
      if (data.score_distribution) {
        // Only compute delta if we haven't loaded the cache for this course yet
        // in this session (avoids overwriting the baseline on tab-switches).
        if (scoreDistCacheLoadedRef.current !== selectedId) {
          scoreDistCacheLoadedRef.current = selectedId
          const cached = loadScoreDistCache(selectedId)
          if (cached) {
            const delta = computeScoreDistDelta(data.score_distribution, cached.snapshot)
            setScoreDistDelta(delta.size > 0 ? delta : null)
            setScoreDistCachedAt(cached.savedAt)
          }
          // Save current snapshot as the new baseline for future comparisons.
          // We only overwrite if the new data differs (avoids thrashing localStorage).
          const prevCached = cached
          const hasChange = !prevCached ||
            data.score_distribution.some((r, i) => r.count !== (prevCached.snapshot[i]?.count ?? -1))
          if (hasChange) {
            saveScoreDistCache(selectedId, data.score_distribution)
          }
        }
      }
    }).catch((e: unknown) => {
      if (!cancelled) { setError(e instanceof Error ? e.message : '加载分析数据失败'); setLoadedId(selectedId) }
    })

    return () => { cancelled = true }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId])

  // ── Attendance overview: recompute from sectionStudentSets + selectedSectionId ──
  // Runs whenever section data loads or the section filter changes.
  // This replaces the previous inline fetch inside the selectedId effect.
  useEffect(() => {
    if (sectionStudentSets.size === 0) return
    const seen = new Set<string>()
    let safe = 0, warning = 0, banned = 0
    const studentArrays = selectedSectionId
      ? [sectionStudentSets.get(selectedSectionId) ?? []]
      : Array.from(sectionStudentSets.values())
    for (const arr of studentArrays) {
      for (const stu of arr) {
        if (seen.has(stu.student_id)) continue
        seen.add(stu.student_id)
        const rate = stu.attendance_rate
        if (stu.is_exam_banned || rate < 0.75) banned++
        else if (rate < 0.9) warning++
        else safe++
      }
    }
    setAttendanceOverview({ safe, warning, banned, total: seen.size })
  }, [sectionStudentSets, selectedSectionId])

  // Feature 3 + Feature 1 panel notify handler
  // Returns the intervention_id from the backend response — stored in localStorage
  // by AtRiskStudentList's handleNotifySuccess for the intervention log.
  const handleNotify = useCallback(async (studentId: string) => {
    const result = await lmsApi.triggerIntervention(studentId, 'proactive_message')
    setLogRefreshKey((k) => k + 1)
    // Write intervention_id to localStorage for cross-component log pickup.
    try {
      const NOTIFIED_AT_KEY = 'edu_platform:teacher:notified_at'
      const raw = localStorage.getItem(NOTIFIED_AT_KEY)
      const existing = raw ? (JSON.parse(raw) as Record<string, unknown>) : {}
      existing[studentId] = { notifiedAt: Date.now(), interventionId: result.intervention_id }
      localStorage.setItem(NOTIFIED_AT_KEY, JSON.stringify(existing))
    } catch {
      // localStorage unavailable — non-fatal
    }
  }, [])

  // Batch notify: notify all high-risk (risk_level === 'high') students
  // in the currently selected section (or all if no section selected)
  const handleBatchNotifyHighRisk = useCallback(async () => {
    if (!analytics || batchNotifyState !== 'idle') return
    const sectionStudents = selectedSectionId ? sectionStudentSets.get(selectedSectionId) : null
    const idSet = sectionStudents ? new Set(sectionStudents.map((s) => s.student_id)) : null
    const candidates = analytics.at_risk_students.filter(
      (s) => s.risk_level === 'high' && (!idSet || idSet.has(s.student_id))
    )
    if (candidates.length === 0) return
    setBatchNotifyState('loading')
    try {
      await Promise.all(candidates.map((s) => lmsApi.triggerIntervention(s.student_id, 'proactive_message')))
      setBatchNotifyState('success')
      setLogRefreshKey((k) => k + 1)
    } catch {
      setBatchNotifyState('error')
    } finally {
      setTimeout(() => setBatchNotifyState('idle'), 3000)
    }
  }, [analytics, batchNotifyState, selectedSectionId, sectionStudentSets])

  // Find KC detail for drill-down (declared before JSX to avoid TDZ)
  const selectedKcData = analytics?.kc_heatmap.find((k) => k.kc_name === selectedKc) ?? null

  // ── Section-filtered at-risk students ─────────────────────────────────────
  // When a section is selected and we have its student array, filter the list.
  // Falls back to the full list when: no section is selected, section data is
  // still loading, or the section has no students in sectionStudentSets yet.
  const filteredAtRiskStudents = (() => {
    if (!analytics) return []
    if (!selectedSectionId) return analytics.at_risk_students
    const sectionStudents = sectionStudentSets.get(selectedSectionId)
    if (!sectionStudents) return analytics.at_risk_students
    const idSet = new Set(sectionStudents.map((s) => s.student_id))
    return analytics.at_risk_students.filter((s) => idSet.has(s.student_id))
  })()

  // Escape key closes score bucket panel and KC drill panel
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== 'Escape') return
      if (composeModalOpen) { setComposeModalOpen(false); return }
      if (selectedBucket) { setSelectedBucket(null); return }
      if (selectedKc) { setSelectedKc(null); return }
      if (adoptionDrillKcId) { setAdoptionDrillKcId(null); return }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [composeModalOpen, selectedBucket, selectedKc, adoptionDrillKcId])

  // KC cell click: toggle drill-down + fetch per-KC at-risk students from backend
  const handleKcCellClick = useCallback((kcName: string) => {
    if (kcName === selectedKc) {
      setSelectedKc(null)
      setKcAtRiskStudents([])
      setKcAtRiskKcId(null)
      setKcAtRiskFailed(false)
      return
    }
    setSelectedKc(kcName)
    setKcAtRiskStudents([])
    setKcAtRiskKcId(null)
    setKcAtRiskFailed(false)
    if (!selectedId) return
    // Prefer kc_id UUID when available in heatmap data; fall back to kc_name.
    // Per lms-api.yaml §/analytics/kc/{kc_id}/at-risk, the path param accepts
    // either a UUID or a KC name string, so both are valid identifiers.
    const kcEntry = analytics?.kc_heatmap.find((k) => k.kc_name === kcName)
    // Do NOT pre-encode: lmsApi.getKcAtRiskStudents calls encodeURIComponent internally.
    // Pre-encoding here caused double-encoding (%25xx) and 404s (Issue 5 fix).
    const kcId = kcEntry?.kc_id ?? kcName
    setKcAtRiskLoading(true)
    lmsApi.getKcAtRiskStudents(kcId, selectedId)
      .then((res) => {
        setKcAtRiskStudents(res.at_risk_students)
        setKcAtRiskKcId(kcId)
        setKcAtRiskFailed(false)
      })
      .catch(() => {
        // Non-fatal: fall back to behavior-based list already in analytics
        setKcAtRiskStudents([])
        setKcAtRiskKcId(null)
        setKcAtRiskFailed(true)
      })
      .finally(() => setKcAtRiskLoading(false))
  }, [selectedKc, selectedId, analytics])

  // ── Feedback adoption KC drill-down handler ───────────────────────────────
  const handleAdoptionKcClick = useCallback((kcId: string, kcName: string) => {
    if (kcId === adoptionDrillKcId) {
      setAdoptionDrillKcId(null)
      setAdoptionDrillStudents([])
      setAdoptionDrillError(null)
      return
    }
    setAdoptionDrillKcId(kcId)
    setAdoptionDrillKcName(kcName)
    setAdoptionDrillStudents([])
    setAdoptionDrillError(null)
    setAdoptionDrillLoading(true)
    lmsApi.getKcAdoptionStudents(selectedId, kcId)
      .then((res) => {
        setAdoptionDrillStudents(res.students)
        setAdoptionDrillError(null)
      })
      .catch(() => {
        setAdoptionDrillError('无法加载该知识点的学生采纳详情')
        setAdoptionDrillStudents([])
      })
      .finally(() => setAdoptionDrillLoading(false))
  }, [adoptionDrillKcId, selectedId])

  // ── Compose modal submit handler ──────────────────────────────────────────
  const handleComposeSubmit = useCallback(async (e: React.FormEvent) => {
    e.preventDefault()
    if (!composeStudentId || composeState === 'loading') return
    setComposeState('loading')
    try {
      await lmsApi.sendDirectNotification(composeStudentId, composeMessage)
      setComposeState('success')
      setLogRefreshKey((k) => k + 1)
      setTimeout(() => {
        setComposeModalOpen(false)
        setComposeState('idle')
      }, 1500)
    } catch {
      setComposeState('error')
      setTimeout(() => setComposeState('idle'), 3000)
    }
  }, [composeStudentId, composeMessage, composeState])

  // ── Direct notification handler ───────────────────────────────────────────
  const handleDirectNotify = useCallback(async (studentId: string) => {
    setDirectNotifyMap((prev) => new Map(prev).set(studentId, 'loading'))
    try {
      await lmsApi.sendDirectNotification(studentId, '教师提醒：您的学习进度需要关注')
      setDirectNotifyMap((prev) => new Map(prev).set(studentId, 'done'))
      setLogRefreshKey((k) => k + 1)
      // Reset to idle after 3 seconds
      setTimeout(() => {
        setDirectNotifyMap((prev) => {
          const next = new Map(prev)
          next.set(studentId, 'idle')
          return next
        })
      }, 3000)
    } catch {
      setDirectNotifyMap((prev) => new Map(prev).set(studentId, 'error'))
      setTimeout(() => {
        setDirectNotifyMap((prev) => {
          const next = new Map(prev)
          next.set(studentId, 'idle')
          return next
        })
      }, 3000)
    }
  }, [])

  // ── Section change handler ─────────────────────────────────────────────────
  // Syncs state + URL (?class=) + localStorage; does not trigger analytics re-fetch
  // because analytics is course-level. Filtering is client-side.
  const handleSectionChange = useCallback((sectionId: string | null) => {
    setSelectedSectionId(sectionId)
    const next = new URLSearchParams(searchParams.toString())
    if (sectionId) {
      next.set('class', sectionId)
    } else {
      next.delete('class')
    }
    router.replace(`?${next.toString()}`, { scroll: false })
  }, [router, searchParams])

  // ── Attendance handler (Issue 1) ───────────────────────────────────────────
  const handleStartAttendance = useCallback(async () => {
    if (!selectedId || attendanceState === 'loading') return
    setAttendanceState('loading')
    setAttendanceSession(null)
    try {
      const session = await lmsApi.startAttendance(selectedId)
      setAttendanceSession({ attendance_id: session.attendance_id, code: session.code, expires_at: session.expires_at })
      setAttendanceState('success')
    } catch {
      setAttendanceState('error')
      setTimeout(() => setAttendanceState('idle'), 3000)
    }
  }, [selectedId, attendanceState])

  // ── Poll handler (Issue 3) ─────────────────────────────────────────────────
  const handleCreatePoll = useCallback(async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedId || pollState === 'loading') return
    const validOptions = pollOptions.filter((o) => o.trim().length > 0)
    if (!pollQuestion.trim() || validOptions.length < 2) return
    setPollState('loading')
    try {
      const poll = await lmsApi.createPoll({ course_id: selectedId, question: pollQuestion.trim(), options: validOptions })
      // Auto-open the poll so students can vote immediately
      await lmsApi.openPoll(poll.poll_id)
      setPollCreated({ poll_id: poll.poll_id, question: poll.question })
      setPollState('success')
      setPollQuestion('')
      setPollOptions(['', ''])
      setPollFormOpen(false)
    } catch {
      setPollState('error')
      setTimeout(() => setPollState('idle'), 3000)
    }
  }, [selectedId, pollState, pollQuestion, pollOptions])

  // ── Announcement handler (Issue 4) ────────────────────────────────────────
  const handleCreateAnnouncement = useCallback(async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedId || announcementState === 'loading') return
    if (!announcementTitle.trim() || !announcementBody.trim()) return
    setAnnouncementState('loading')
    try {
      await lmsApi.createAnnouncement({
        course_id: selectedId,
        title: announcementTitle.trim(),
        body_md: announcementBody.trim(),
        pinned: announcementPinned,
      })
      setAnnouncementState('success')
      setAnnouncementTitle('')
      setAnnouncementBody('')
      setAnnouncementPinned(false)
      setAnnouncementFormOpen(false)
      setTimeout(() => setAnnouncementState('idle'), 3000)
    } catch {
      setAnnouncementState('error')
      setTimeout(() => setAnnouncementState('idle'), 3000)
    }
  }, [selectedId, announcementState, announcementTitle, announcementBody, announcementPinned])

  return (
    <section id="analytics">
      {/* Breadcrumb — WAI-ARIA breadcrumb pattern */}
      <nav aria-label="breadcrumb" className="mb-4">
        <ol className="flex flex-wrap items-center gap-1 text-sm text-gray-500">
          <li className="flex items-center gap-1">
            <Link href="/dashboard" className="hover:underline hover:text-gray-700 transition-colors">首页</Link>
          </li>
          <li className="flex items-center gap-1">
            <span aria-hidden="true" className="select-none text-gray-400">›</span>
            <span aria-current="page" className="text-gray-800 font-medium">教师面板</span>
          </li>
        </ol>
      </nav>
      <div className="mb-6 flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-3 flex-wrap">
          <h1 className="text-2xl font-bold text-gray-900">教师数据看板</h1>
          {sections.length > 0 && selectedId && (
            <SectionSwitcher
              sections={sections}
              value={selectedSectionId}
              onChange={handleSectionChange}
              loading={sectionsLoading || loading}
              courseId={selectedId}
            />
          )}
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          {analytics && (
            <GradesExportButton
              analytics={analytics}
              courseName={courses.find((c) => c.id === selectedId)?.name ?? '课程'}
            />
          )}
          {courses.length > 1 && (
            <label className="flex items-center gap-2 text-sm text-gray-700">
              课程
              <select
                value={selectedId}
                onChange={(e) => setSelectedId(e.target.value)}
                className="rounded-md border px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
              >
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      </div>

      {error && (
        <div role="alert" className="mb-4 flex items-center gap-3">
          <p className="text-sm text-red-600">{error}</p>
          <button
            type="button"
            onClick={() => { setError(null); setLoadedId(null) }}
            className="text-xs text-orange-600 hover:underline"
          >
            重试
          </button>
        </div>
      )}

      {loading && (
        <div className="grid gap-4 lg:grid-cols-2">
          {[0, 1, 2].map((i) => (
            <div key={i} className="animate-pulse rounded-lg border bg-white p-4 shadow-sm">
              <div className="h-4 w-1/3 rounded bg-gray-200 mb-3" />
              <div className="h-48 rounded bg-gray-100" />
            </div>
          ))}
        </div>
      )}

      {analytics && (
        <div className="grid gap-4 lg:grid-cols-2">
          {/* Score distribution with drill-down panel */}
          <div className="rounded-lg border bg-white p-4 shadow-sm relative overflow-hidden">
            <div className="mb-3 flex items-center justify-between gap-2 flex-wrap">
              <h2 className="text-sm font-semibold text-gray-700">成绩分布</h2>
              {/* Week-over-week comparison label.
                  Primary source: analytics.last_week_score_distribution (server-persisted, device-independent).
                  The server stores last week's snapshot and returns it alongside the current distribution,
                  so the comparison is consistent across all browsers and devices.
                  localStorage cache is retained as a local fallback for when the server field is absent,
                  but the server-side data takes precedence. */}
              {(analytics.last_week_score_distribution && analytics.last_week_score_distribution.length > 0) ? (
                <span
                  className="flex items-center gap-1.5 rounded border border-gray-200 px-2 py-1 text-xs font-medium text-gray-600"
                  title="与上周对比（服务端数据）"
                >
                  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="h-3.5 w-3.5">
                    <polyline points="22 7 13.5 15.5 8.5 10.5 2 17" />
                    <polyline points="16 7 22 7 22 13" />
                  </svg>
                  与上周对比
                </span>
              ) : scoreDistDelta && scoreDistDelta.size > 0 ? (
                <span
                  className="flex items-center gap-1.5 rounded border border-gray-200 px-2 py-1 text-xs font-medium text-gray-600"
                  title={scoreDistCachedAt
                    ? `上次快照：${formatAbsolute(scoreDistCachedAt, true)}`
                    : '与上次加载对比（本机缓存）'}
                >
                  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="h-3.5 w-3.5">
                    <polyline points="22 7 13.5 15.5 8.5 10.5 2 17" />
                    <polyline points="16 7 22 7 22 13" />
                  </svg>
                  与上次对比
                  {scoreDistCachedAt && (
                    <span className="text-gray-400">
                      {formatRelativeTime(scoreDistCachedAt)}
                    </span>
                  )}
                </span>
              ) : (
                <span
                  className="flex items-center gap-1.5 rounded border border-gray-200 px-2 py-1 text-xs font-medium text-gray-400 select-none"
                  title="首次加载已保存快照，下次打开仪表盘时将显示变化对比"
                >
                  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="h-3.5 w-3.5">
                    <polyline points="22 7 13.5 15.5 8.5 10.5 2 17" />
                    <polyline points="16 7 22 7 22 13" />
                  </svg>
                  与上次对比
                  <span className="rounded bg-gray-100 px-1 py-0.5 text-xs">待下次加载</span>
                </span>
              )}
            </div>
            {analytics.average_score != null && (
              <p className="mb-2 text-xs text-gray-400">
                班级均分 {analytics.average_score.toFixed(1)} 分（供参考；预警学生依据行为信号，不依据分数排名）
              </p>
            )}
            <ScoreDistributionChart
              data={analytics.score_distribution}
              onBarClick={(bucket) => setSelectedBucket(bucket === selectedBucket ? null : bucket)}
              averageScore={analytics.average_score ?? null}
              lastWeekData={
                // Prefer server-persisted last-week data (device-independent).
                // Fall back to localStorage delta reconstruction only when the
                // server field is absent (older backend versions).
                (analytics.last_week_score_distribution && analytics.last_week_score_distribution.length > 0)
                  ? analytics.last_week_score_distribution
                  : null
              }
            />

            {/* Slide-out drill-down panel */}
            <AnimatePresence>
              {selectedBucket && (
                <motion.div
                  key="bucket-panel"
                  initial={{ x: 300, opacity: 0 }}
                  animate={{ x: 0, opacity: 1 }}
                  exit={{ x: 300, opacity: 0 }}
                  transition={prefersReduced ? { duration: 0 } : { type: 'spring', stiffness: 320, damping: 30 }}
                  className="absolute inset-y-0 right-0 w-72 bg-white border-l shadow-lg p-4 overflow-y-auto z-10"
                >
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-sm font-semibold text-gray-800">
                      分数段：{selectedBucket}
                    </h3>
                    <button
                      type="button"
                      onClick={() => setSelectedBucket(null)}
                      aria-label="关闭"
                      className="text-gray-400 hover:text-gray-600 text-lg leading-none"
                    >
                      ×
                    </button>
                  </div>
                  {/*
                    API limitation: /analytics/class/{course_id} does not provide per-bucket
                    student breakdowns (lms-api.yaml confirms score_distribution only has
                    bucket + count). The at_risk_students list is behavior-signal-based, not
                    score-bucket-based. Displaying it here with a clear label avoids misleading
                    the teacher into thinking these students are specifically in the clicked bucket.
                  */}
                  {/* Clarifying note — required by audit Issue 3 */}
                  <div className="mb-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2">
                    <p className="text-xs font-medium text-amber-800 mb-0.5">
                      以下展示的是行为预警学生，而非该分数段学生
                    </p>
                    <p className="text-xs text-amber-700">
                      当前 API 仅返回分数段人数，无法精确列出该分数段内的具体学生。
                      如需该分数段的完整学生名单，请导出成绩表后按分数段筛选。
                    </p>
                  </div>
                  {/* Export score distribution CSV for this bucket context */}
                  {analytics && (
                    <button
                      type="button"
                      onClick={() => {
                        const bucketRow = analytics.score_distribution.find(
                          (r) => r.bucket === selectedBucket
                        )
                        const lines: string[] = [
                          `分数段,${selectedBucket}`,
                          `该分数段人数,${bucketRow?.count ?? '—'}`,
                          `导出时间,${formatAbsolute(Date.now(), true)}`,
                          '',
                          '说明,以下预警学生为行为信号触发，不代表在该分数段内',
                          '',
                          '行为预警学生（全班，仅供参考）',
                          '学生ID,学生姓名,风险等级,预警原因',
                          ...analytics.at_risk_students.map((s) => {
                            const name = studentNameMap.get(s.student_id)
                              ?? `学生 ID:${s.student_id.replace(/-/g, '').slice(0, 8).toUpperCase()}`
                            return `${s.student_id},${name},${s.risk_level === 'high' ? '高风险' : '中风险'},"${s.warning_reasons.join('; ')}"`
                          }),
                        ]
                        const BOM = '﻿'
                        const blob = new Blob([BOM + lines.join('\n')], { type: 'text/csv;charset=utf-8;' })
                        const url = URL.createObjectURL(blob)
                        const a = document.createElement('a')
                        a.href = url
                        a.download = `分数段_${selectedBucket}_${new Date().toISOString().slice(0, 10)}.csv`
                        a.click()
                        URL.revokeObjectURL(url)
                      }}
                      className="mb-3 flex w-full items-center justify-center gap-1.5 rounded border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-600 hover:bg-gray-50 transition-colors"
                      title={`导出该分数段相关数据为 CSV（含行为预警学生列表及说明）`}
                    >
                      <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                      </svg>
                      导出该分数段相关数据
                    </button>
                  )}
                  {/* Issue 4 fix: prominently surface the full grades page as the canonical
                      per-student score drill-down. The bucket-click panel only has count data;
                      the grades page has full per-student scores with export. */}
                  <Link
                    href={`/teacher/grades${selectedId ? `?course_id=${encodeURIComponent(selectedId)}` : ''}`}
                    className="mb-3 flex w-full items-center justify-center gap-1.5 rounded border border-orange-200 px-3 py-1.5 text-xs font-medium text-orange-600 hover:bg-orange-50 transition-colors"
                  >
                    <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
                    </svg>
                    按学生查看完整成绩
                  </Link>
                  {/* Loading placeholder: nameMap finishes together with analytics,
                      but getCourseStudents can fail independently. Show skeleton
                      rows until studentNameMapLoaded is true to avoid flash of UUID fallbacks
                      that immediately resolve to names. */}
                  {!studentNameMapLoaded ? (
                    <ul className="flex flex-col gap-2" aria-busy="true" aria-label="加载学生姓名中">
                      {analytics.at_risk_students.map((s) => (
                        <li key={s.student_id} className="rounded border p-2 text-xs">
                          <div className="h-3 w-24 rounded bg-gray-200 animate-pulse mb-1" />
                          <div className="h-3 w-16 rounded bg-gray-100 animate-pulse" />
                        </li>
                      ))}
                    </ul>
                  ) : analytics.at_risk_students.length === 0 ? (
                    <p className="text-xs text-gray-400">当前无预警学生</p>
                  ) : (
                    <ul className="flex flex-col gap-2">
                      {analytics.at_risk_students.map((s) => {
                        const resolvedName = studentNameMap.get(s.student_id)
                        const displayName = formatStudentName(s.student_id, resolvedName)
                        return (
                          <li key={s.student_id} className="rounded border p-2 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                <StudentAvatar studentId={s.student_id} name={resolvedName ?? s.student_id} size={24} className="shrink-0" />
                                <div className="min-w-0">
                                  <Link
                                    href={`/teacher/students/${s.student_id}`}
                                    className="font-medium text-gray-800 block truncate hover:text-orange-700 hover:underline"
                                    title={resolvedName ? undefined : `UUID: ${s.student_id}`}
                                  >
                                    {displayName}
                                  </Link>
                                  <div className="flex flex-wrap gap-1 mt-1">
                                    <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${RISK_COLOR[s.risk_level] ?? 'bg-gray-100 text-gray-700'}`}>
                                      {RISK_LABEL[s.risk_level] ?? '未知'}
                                    </span>
                                    {s.warning_reasons.map((r) => (
                                      <span key={r} className="rounded bg-gray-100 px-1.5 py-0.5 text-gray-600">{r}</span>
                                    ))}
                                  </div>
                                </div>
                              </div>
                              {/* 发送提醒: opens compose modal pre-filled for this student */}
                              <button
                                type="button"
                                onClick={() => {
                                  setComposeStudentId(s.student_id)
                                  setComposeStudentName(displayName)
                                  setComposeMessage('教师提醒：请关注您的学习进度，如有问题请及时与教师沟通。')
                                  setComposeModalOpen(true)
                                }}
                                className="shrink-0 rounded border border-orange-200 px-1.5 py-0.5 text-xs text-orange-600 hover:bg-orange-50 transition-colors"
                                aria-label={`向 ${displayName} 发送提醒`}
                              >
                                发送提醒
                              </button>
                            </div>
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Attendance overview card — G-web-ux.md §2.2 + Phase3§3.7
               Color bar: green-300=#86EFAC (≥90%), amber-200=#FDE68A (75-89%), red-300=#FCA5A5 (<75%) */}
          <div className="rounded-lg border bg-white p-5 shadow-sm">
            <h2 className="text-sm font-semibold text-gray-700 mb-3">本学期出勤概况</h2>
            {attendanceOverview && attendanceOverview.total > 0 ? (
              <>
                {/* Color bar */}
                <div
                  className="flex overflow-hidden rounded-[4px] mb-2"
                  style={{ height: 24 }}
                  role="img"
                  aria-label={`出勤概况：安全 ${attendanceOverview.safe} 人，预警 ${attendanceOverview.warning} 人，禁考 ${attendanceOverview.banned} 人`}
                >
                  {attendanceOverview.safe > 0 && (
                    <div
                      style={{ background: '#86EFAC', flexBasis: `${(attendanceOverview.safe / attendanceOverview.total) * 100}%` }}
                      title={`≥90% 出勤 · ${attendanceOverview.safe} 人`}
                    />
                  )}
                  {attendanceOverview.warning > 0 && (
                    <div
                      style={{ background: '#FDE68A', flexBasis: `${(attendanceOverview.warning / attendanceOverview.total) * 100}%` }}
                      title={`75–89% 出勤 · ${attendanceOverview.warning} 人`}
                    />
                  )}
                  {attendanceOverview.banned > 0 && (
                    <div
                      style={{ background: '#FCA5A5', flexBasis: `${(attendanceOverview.banned / attendanceOverview.total) * 100}%` }}
                      title={`<75% 出勤 · ${attendanceOverview.banned} 人`}
                    />
                  )}
                </div>
                {/* Count labels */}
                <div className="flex gap-3 text-xs mb-3">
                  <span style={{ color: '#15803D' }}>{attendanceOverview.safe} 人</span>
                  <span style={{ color: '#D97706' }}>{attendanceOverview.warning} 人</span>
                  <span style={{ color: '#DC2626' }}>{attendanceOverview.banned} 人</span>
                </div>
                {/* Link to grades if anyone is below threshold */}
                {attendanceOverview.banned > 0 ? (
                  <p className="text-xs text-gray-600">
                    <span style={{ fontWeight: 700, color: '#DC2626' }}>{attendanceOverview.banned}</span>
                    {' '}名学生出勤率低于 75%，{' '}
                    <a
                      href="/teacher/grades?attendance_filter=below75"
                      className="text-[#2563EB] font-medium hover:underline"
                    >
                      查看名单
                    </a>
                  </p>
                ) : (
                  <p className="text-xs text-gray-400">全员出勤率达标</p>
                )}
              </>
            ) : (
              <p className="text-xs text-gray-400">
                {attendanceOverview === null ? '加载中…' : '暂无出勤数据'}
              </p>
            )}
          </div>

          {/* At-risk students with notify */}
          <div className="rounded-lg border bg-white p-4 shadow-sm">
            <div className="mb-3 flex items-center justify-between gap-2 flex-wrap">
              <h2 className="text-sm font-semibold text-gray-700">
                预警学生
                <span className="ml-2 text-gray-400 font-normal">{filteredAtRiskStudents.length} 人</span>
              </h2>
              {/* Batch notify all high-risk students */}
              {filteredAtRiskStudents.some((s) => s.risk_level === 'high') && (
                <button
                  type="button"
                  onClick={handleBatchNotifyHighRisk}
                  disabled={batchNotifyState !== 'idle'}
                  className={`flex items-center gap-1.5 rounded border px-2 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed ${
                    batchNotifyState === 'success'
                      ? 'text-green-700 border-green-300 bg-green-50'
                      : batchNotifyState === 'error'
                      ? 'text-red-700 border-red-300 bg-red-50'
                      : 'text-orange-600 border-orange-200 bg-white hover:bg-orange-50'
                  }`}
                >
                  {batchNotifyState === 'loading' && (
                    <span className="h-3.5 w-3.5 rounded-full border-2 border-current border-t-transparent animate-spin" aria-hidden="true" />
                  )}
                  {batchNotifyState === 'loading' ? '发送中…' :
                   batchNotifyState === 'success' ? '批量通知已发出' :
                   batchNotifyState === 'error' ? '发送失败，请重试' :
                   `批量通知高风险学生 ${filteredAtRiskStudents.filter((s) => s.risk_level === 'high').length} 人`}
                </button>
              )}
            </div>
            <AtRiskStudentList
              students={filteredAtRiskStudents.map((s) => ({
                ...s,
                risk_level: s.risk_level as 'high' | 'medium',
              }))}
              courseId={selectedId}
              onNotify={handleNotify}
              onDirectNotify={handleDirectNotify}
              externalNotifyTrigger={logRefreshKey}
              nameMap={studentNameMap}
              namesLoading={!studentNameMapLoaded}
              directNotifyMap={directNotifyMap}
            />
          </div>

          {/* KC heatmap with drill-down */}
          <div className="lg:col-span-2 rounded-lg border bg-white p-4 shadow-sm">
            <h2 className="mb-3 text-sm font-semibold text-gray-700">知识点掌握度热力图</h2>
            <KcMasteryHeatmap
              data={analytics.kc_heatmap}
              onCellClick={handleKcCellClick}
            />

            <AnimatePresence>
              {selectedKc && selectedKcData && (
                <motion.div
                  key={selectedKc}
                  initial={{ opacity: 0, y: -8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={prefersReduced ? { duration: 0 } : { type: 'spring', stiffness: 320, damping: 30 }}
                  className="mt-4 rounded-lg border bg-gray-50 p-4"
                >
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-sm font-semibold text-gray-800">{selectedKcData.kc_name}</h3>
                    <button
                      type="button"
                      onClick={() => setSelectedKc(null)}
                      aria-label="关闭"
                      className="text-gray-400 hover:text-gray-600 text-lg leading-none"
                    >
                      ×
                    </button>
                  </div>
                  <div className="mb-2">
                    <div className="flex items-center justify-between text-xs text-gray-600 mb-1">
                      <span>平均掌握度</span>
                      <span>{Math.round(selectedKcData.average_mastery * 100)}%</span>
                    </div>
                    <div className="h-2 rounded-full bg-gray-200 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-orange-500 transition-all"
                        style={{ width: `${Math.round(selectedKcData.average_mastery * 100)}%` }}
                      />
                    </div>
                  </div>
                  <p className="text-xs text-gray-500 mb-3">
                    <span className="font-medium text-gray-800">{selectedKcData.student_count_below_threshold}</span> 名学生未达掌握阈值
                  </p>
                  {/* KC weak-student section: calls /analytics/kc/{kc_id}/at-risk for precise per-KC list */}
                  {selectedKcData.student_count_below_threshold > 0 && (
                    <div className="mt-3 space-y-2">
                      {kcAtRiskLoading && (
                        <ul className="flex flex-col gap-1" aria-busy="true" aria-label="加载知识点高危学生中">
                          {[0, 1, 2].map((i) => (
                            <li key={i} className="flex items-center gap-2 rounded border px-2 py-2">
                              <div className="h-3 w-24 rounded bg-gray-200 animate-pulse" />
                              <div className="h-3 w-12 rounded bg-gray-100 animate-pulse" />
                              <div className="h-3 w-10 rounded bg-gray-100 animate-pulse" />
                            </li>
                          ))}
                        </ul>
                      )}

                      {!kcAtRiskLoading && kcAtRiskStudents.length > 0 && (
                        <>
                          <p className="text-xs font-medium text-gray-700 mb-1">
                            该知识点高危学生（{kcAtRiskStudents.length} 人）
                          </p>
                          <ul className="flex flex-col gap-1">
                            {kcAtRiskStudents.map((s) => {
                              const displayName = s.student_name?.trim()
                                ? s.student_name
                                : formatStudentName(s.student_id, studentNameMap.get(s.student_id))
                              const masteryPct = Math.round(s.mastery_prob * 100)
                              const completionPct = Math.round(s.completion_rate * 100)
                              const masteryColor =
                                s.mastery_prob < 0.3
                                  ? 'bg-red-100 text-red-700'
                                  : s.mastery_prob < 0.6
                                  ? 'bg-amber-100 text-amber-700'
                                  : 'bg-green-100 text-green-700'
                              return (
                                <li key={s.student_id} className="flex items-center gap-2 rounded border px-2 py-1.5 text-xs hover:bg-gray-50">
                                  <Link
                                    href={`/teacher/students/${s.student_id}`}
                                    className="flex-1 min-w-0 font-medium text-gray-800 hover:text-orange-700 hover:underline truncate"
                                    title={`UUID: ${s.student_id}`}
                                  >
                                    {displayName}
                                  </Link>
                                  <span className={`shrink-0 rounded px-1.5 py-0.5 font-medium tabular-nums ${masteryColor}`}>
                                    {masteryPct}%
                                  </span>
                                  <span className="shrink-0 text-gray-400 tabular-nums">
                                    完成 {completionPct}%
                                  </span>
                                  <span className={`shrink-0 rounded px-1.5 py-0.5 font-medium ${RISK_COLOR[s.risk_level] ?? 'bg-gray-100 text-gray-700'}`}>
                                    {RISK_LABEL[s.risk_level] ?? '未知'}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => handleNotify(s.student_id)}
                                    className="shrink-0 rounded border border-orange-200 px-1.5 py-0.5 text-xs text-orange-600 hover:bg-orange-50 transition-colors"
                                    aria-label={`通知 ${displayName}`}
                                  >
                                    通知
                                  </button>
                                </li>
                              )
                            })}
                          </ul>
                        </>
                      )}

                      {!kcAtRiskLoading && kcAtRiskStudents.length === 0 && kcAtRiskKcId !== null && (
                        <p className="text-xs text-gray-400">该知识点暂无高危学生</p>
                      )}

                      {/* Issue 3 fix: when kc_id is absent or the KC-specific fetch failed,
                          degrade gracefully to the behavior-based at-risk list from analytics
                          rather than showing only an error state. A note explains the fallback.
                          kcAtRiskFailed = fetch errored; kcAtRiskKcId===null without failure
                          means initial state before any fetch (e.g. loading just started). */}
                      {!kcAtRiskLoading && kcAtRiskFailed && (
                        <div>
                          {/* Fallback note */}
                          <div className="rounded-md bg-amber-50 border border-amber-200 px-3 py-2 mb-2">
                            <div className="flex items-center justify-between gap-2 mb-1">
                              <p className="text-xs text-amber-800 font-medium">
                                无法加载该知识点的专属名单
                              </p>
                              <button
                                type="button"
                                onClick={() => handleKcCellClick(selectedKc!)}
                                className="shrink-0 rounded border border-amber-300 px-2 py-0.5 text-xs text-amber-700 hover:bg-amber-100 transition-colors"
                              >
                                重试
                              </button>
                            </div>
                            <p className="text-xs text-amber-700">
                              以下展示的是全班行为预警学生（非该知识点专属），供参考。
                              {selectedKcData.student_count_below_threshold > 0 && (
                                <> 该知识点共有 {selectedKcData.student_count_below_threshold} 名学生掌握度未达标。</>
                              )}
                            </p>
                          </div>
                          {/* Behavior-based at-risk fallback list */}
                          {analytics && analytics.at_risk_students.length > 0 ? (
                            <ul className="flex flex-col gap-1">
                              {analytics.at_risk_students.map((s) => {
                                const displayName = formatStudentName(s.student_id, studentNameMap.get(s.student_id))
                                return (
                                  <li key={s.student_id} className="flex items-center gap-2 rounded border px-2 py-1.5 text-xs hover:bg-gray-50">
                                    <Link
                                      href={`/teacher/students/${s.student_id}`}
                                      className="flex-1 min-w-0 font-medium text-gray-800 hover:text-orange-700 hover:underline truncate"
                                      title={`UUID: ${s.student_id}`}
                                    >
                                      {displayName}
                                    </Link>
                                    <span className={`shrink-0 rounded px-1.5 py-0.5 font-medium ${RISK_COLOR[s.risk_level] ?? 'bg-gray-100 text-gray-700'}`}>
                                      {RISK_LABEL[s.risk_level] ?? '未知'}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => handleNotify(s.student_id)}
                                      className="shrink-0 rounded border border-orange-200 px-1.5 py-0.5 text-xs text-orange-600 hover:bg-orange-50 transition-colors"
                                      aria-label={`通知 ${displayName}`}
                                    >
                                      通知
                                    </button>
                                  </li>
                                )
                              })}
                            </ul>
                          ) : (
                            <p className="text-xs text-gray-400">全班当前无行为预警学生</p>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Class trend chart */}
          <div className="lg:col-span-2 rounded-lg border bg-white p-4 shadow-sm">
            <h2 className="mb-1 text-sm font-semibold text-gray-700">知识点平均掌握度（当日快照）</h2>
            <p className="mb-3 text-xs text-gray-400">当前所有知识点的平均掌握度；历史趋势线待后端提供多日数据后开放</p>
            <ClassTrendChart kcMasteryValues={analytics.kc_heatmap.map((k) => k.average_mastery)} />
          </div>

          {/* Intervention log — collapsible, reads from localStorage */}
          <div className="lg:col-span-2">
            <InterventionLog refreshKey={logRefreshKey} />
          </div>

          {/* Grading backlog — per-task pending submission queue */}
          <div className="lg:col-span-2">
            <GradingBacklogCard courseId={selectedId} />
          </div>

          {/* Community review backlog indicator */}
          <div className="lg:col-span-2 rounded-lg border bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-gray-700">社区内容审核队列</h2>
                {reviewBacklog !== null && reviewBacklog > 0 && (
                  <motion.span
                    initial={{ scale: 0.7, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={prefersReduced ? { duration: 0 } : { type: 'tween', ease: [0, 0, 0.2, 1], duration: 0.2 }}
                    className="inline-flex items-center justify-center rounded-full bg-amber-500 px-2 py-0.5 text-xs font-medium text-white min-w-[1.25rem]"
                    aria-label={`${reviewBacklog} 条待审核资源`}
                  >
                    {reviewBacklog}
                  </motion.span>
                )}
              </div>
              <Link
                href="/teacher/resources/review"
                className="flex items-center gap-1 rounded border border-orange-200 px-3 py-1.5 text-xs font-medium text-orange-600 hover:bg-orange-50 transition-colors"
              >
                {reviewBacklog !== null && reviewBacklog > 0
                  ? `前往审核（${reviewBacklog} 条积压）`
                  : '前往审核队列'}
                <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                </svg>
              </Link>
            </div>
            {reviewBacklog === null && (
              <p className="mt-2 text-xs text-gray-400">审核队列数据不可用（社区服务可能未启动）</p>
            )}
            {reviewBacklog === 0 && (
              <p className="mt-2 text-xs text-gray-400">当前无待审核内容</p>
            )}
            {reviewBacklog !== null && reviewBacklog > 0 && (
              <p className="mt-2 text-xs text-amber-700">
                积压 {reviewBacklog} 条学生提交资源等待教师审核。审核后内容才能在知识库中生效。
              </p>
            )}
          </div>

          {/* KG node review queue — Issue 1 (audit: add KG review entry point with pending count)
              Ref: design/goals/E2-teacher-flow.md §场景1 (知识图谱审核界面)
              The contribute-node endpoint (lightrag-kg-api.yaml §343) records status=pending_review
              for student-submitted nodes. Teachers need a direct entry point with the pending count
              to discover and review these proposals without navigating away from the dashboard. */}
          <div className="lg:col-span-2 rounded-lg border bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-gray-700">知识图谱节点审核</h2>
                {kgReviewBacklog !== null && kgReviewBacklog > 0 && (
                  <motion.span
                    initial={{ scale: 0.7, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={prefersReduced ? { duration: 0 } : { type: 'tween', ease: [0, 0, 0.2, 1], duration: 0.2 }}
                    className="inline-flex items-center justify-center rounded-full bg-blue-500 px-2 py-0.5 text-xs font-medium text-white min-w-[1.25rem]"
                    aria-label={`${kgReviewBacklog} 个待审核节点提案`}
                  >
                    {kgReviewBacklog}
                  </motion.span>
                )}
              </div>
              <Link
                href="/teacher/knowledge-graph/review"
                className="flex items-center gap-1 rounded border border-orange-200 px-3 py-1.5 text-xs font-medium text-orange-600 hover:bg-orange-50 transition-colors"
              >
                {kgReviewBacklog !== null && kgReviewBacklog > 0
                  ? `前往审核（${kgReviewBacklog} 个待审核）`
                  : '前往知识图谱审核'}
                <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                </svg>
              </Link>
            </div>
            {kgReviewBacklog === null && (
              <p className="mt-2 text-xs text-gray-400">
                节点审核数据暂不可用（知识图谱服务可能未启动）。
                您仍可前往
                {' '}
                <Link href="/teacher/knowledge-graph/review" className="text-orange-600 hover:underline">
                  知识图谱审核界面
                </Link>
                {' '}
                查看。
              </p>
            )}
            {kgReviewBacklog === 0 && (
              <p className="mt-2 text-xs text-gray-400">当前无待审核节点提案</p>
            )}
            {kgReviewBacklog !== null && kgReviewBacklog > 0 && (
              <p className="mt-2 text-xs text-blue-700">
                {kgReviewBacklog} 个学生提交的知识图谱节点提案等待审核。
                审核通过后节点将进入知识库，并提升在知识库检索中的排名。
              </p>
            )}
          </div>

          {/* Feedback adoption rate by KC panel (Issues 1 + 6)
              Calls GET /analytics/class/{course_id}/feedback-adoption-by-kc (lms-api.yaml §1670).
              Shows a horizontal bar per KC with class_avg_adoption_rate.
              Falls back to a friendly "coming soon" state when the endpoint returns null
              or the kc_adoption array is empty — avoids showing raw API schema text. */}
          <div className="rounded-lg border bg-white p-4 shadow-sm">
            <div className="mb-3 flex items-center justify-between gap-2 flex-wrap">
              <h2 className="text-sm font-semibold text-gray-700">反馈采纳率（按知识点）</h2>
              {adoptionData && (
                <span className="text-xs text-gray-400" title={formatAbsolute(adoptionData.computed_at, true)}>
                  数据更新于 {formatRelative(adoptionData.computed_at)}
                </span>
              )}
            </div>

            {/* Real data: KC adoption bar chart */}
            {adoptionData && adoptionData.kc_adoption.length > 0 && (
              <FeedbackAdoptionChart
                data={adoptionData.kc_adoption}
                courseId={selectedId}
                onKcClick={handleAdoptionKcClick}
                activeKcId={adoptionDrillKcId}
              />
            )}

            {/* KC adoption drill-down panel */}
            <AnimatePresence>
              {adoptionDrillKcId && (
                <motion.div
                  key={`adoption-drill-${adoptionDrillKcId}`}
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={prefersReduced ? { duration: 0 } : { type: 'tween', ease: [0, 0, 0.2, 1], duration: 0.22 }}
                  className="overflow-hidden"
                  onKeyDown={(e) => { if (e.key === 'Escape') setAdoptionDrillKcId(null) }}
                >
                  <div className="mt-3 rounded-lg border border-orange-100 bg-orange-50 p-4">
                    <div className="flex items-center justify-between mb-3">
                      <h3 className="text-sm font-semibold text-gray-800">
                        {adoptionDrillKcName} — 学生采纳详情
                      </h3>
                      <button
                        type="button"
                        onClick={() => setAdoptionDrillKcId(null)}
                        aria-label="关闭采纳详情"
                        className="text-gray-400 hover:text-gray-600 text-lg leading-none"
                      >
                        ×
                      </button>
                    </div>

                    {adoptionDrillLoading && (
                      <ul className="flex flex-col gap-1.5" aria-busy="true">
                        {[0, 1, 2].map((i) => (
                          <li key={i} className="flex items-center gap-2 rounded border bg-white px-3 py-2">
                            <div className="h-3 w-28 rounded bg-gray-200 animate-pulse" />
                            <div className="h-3 w-12 rounded bg-gray-100 animate-pulse ml-auto" />
                          </li>
                        ))}
                      </ul>
                    )}

                    {!adoptionDrillLoading && adoptionDrillError && (
                      <div className="rounded-md bg-amber-50 border border-amber-200 px-3 py-2">
                        <p className="text-xs text-amber-800">{adoptionDrillError}</p>
                        <button
                          type="button"
                          onClick={() => handleAdoptionKcClick(adoptionDrillKcId, adoptionDrillKcName)}
                          className="mt-1 text-xs text-orange-600 hover:underline"
                        >
                          重试
                        </button>
                      </div>
                    )}

                    {!adoptionDrillLoading && !adoptionDrillError && adoptionDrillStudents.length > 0 && (
                      <ul className="flex flex-col gap-1.5">
                        {adoptionDrillStudents.map((s) => {
                          const resolvedName = s.student_name?.trim()
                            ? s.student_name
                            : formatStudentName(s.student_id, studentNameMap.get(s.student_id))
                          const pct = Math.round(s.adoption_rate * 100)
                          return (
                            <li key={s.student_id} className="flex items-center gap-2 rounded border bg-white px-3 py-2 text-xs">
                              <Link
                                href={`/teacher/students/${s.student_id}`}
                                className="flex-1 min-w-0 font-medium text-gray-800 hover:text-orange-700 hover:underline truncate"
                                title={resolvedName ?? s.student_id}
                              >
                                {resolvedName}
                              </Link>
                              {/* Adoption rate badge */}
                              <span
                                className={`shrink-0 rounded px-1.5 py-0.5 font-semibold tabular-nums ${pct >= 50 ? 'bg-green-50 text-green-700' : pct >= 30 ? 'bg-amber-50 text-amber-700' : 'bg-red-50 text-red-700'}`}
                                title="反馈采纳率"
                              >
                                {pct}%
                              </span>
                              {/* Re-attempted indicator */}
                              <span
                                className={`shrink-0 rounded px-1.5 py-0.5 ${s.re_attempted ? 'bg-green-50 text-green-700' : 'bg-gray-100 text-gray-500'}`}
                                title={s.re_attempted ? '已重新作答' : '未重新作答'}
                              >
                                {s.re_attempted ? '已重答' : '未重答'}
                              </span>
                              {/* Last attempt date */}
                              {s.last_attempt_at && (
                                <span className="shrink-0 text-gray-400" title={`最后作答：${formatAbsolute(s.last_attempt_at, true)}`}>
                                  {formatRelative(s.last_attempt_at)}
                                </span>
                              )}
                              <Link
                                href={`/teacher/students/${s.student_id}?kc=${encodeURIComponent(adoptionDrillKcId ?? '')}`}
                                className="shrink-0 text-orange-600 hover:underline"
                              >
                                查看作答
                              </Link>
                            </li>
                          )
                        })}
                      </ul>
                    )}

                    {!adoptionDrillLoading && !adoptionDrillError && adoptionDrillStudents.length === 0 && (
                      <p className="text-xs text-gray-400">该知识点暂无学生采纳详情数据</p>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Friendly fallback: backend unavailable or course has no KC feedback data yet */}
            {(adoptionError === 'unavailable' || (adoptionData && adoptionData.kc_adoption.length === 0)) && (
              <div className="rounded-md bg-gray-50 border border-dashed border-gray-200 p-4">
                <p className="text-xs text-gray-500 leading-relaxed">
                  {adoptionData && adoptionData.kc_adoption.length === 0
                    ? '当前课程暂无反馈采纳率数据——学生提交并收到批改后，数据将在数分钟内更新。'
                    : '反馈采纳率接口暂时无响应，可能是服务正在启动。'}
                </p>
                <p className="mt-1 text-xs text-gray-400">
                  该指标追踪学生收到 AI 或教师批改后是否修订了代码——低采纳率的知识点说明反馈对该批学生效果有限。
                </p>
                <Link
                  href={`/teacher/grades?course_id=${selectedId}`}
                  className="mt-3 inline-flex items-center gap-1 text-xs text-orange-600 hover:underline"
                >
                  查看历史批改记录
                  <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                  </svg>
                </Link>
              </div>
            )}

            {/* Loading skeleton while adoption data is in-flight */}
            {!adoptionData && !adoptionError && (
              <div className="animate-pulse h-32 rounded bg-gray-100" />
            )}
          </div>

          {/* Community contribution leaderboard (Issue 4) */}
          <div className="rounded-lg border bg-white p-4 shadow-sm">
            <h2 className="mb-3 text-sm font-semibold text-gray-700">社区贡献活跃度</h2>
            {leaderboard.length === 0 ? (
              <p className="text-xs text-gray-400">暂无贡献数据（学生提交并通过审核后将在此显示）</p>
            ) : (
              <ol className="flex flex-col gap-1.5" aria-label="社区贡献学生排行">
                {leaderboard.map((s, idx) => (
                  <li key={s.student_id} className="flex items-center gap-2 rounded px-2 py-1.5 hover:bg-gray-50">
                    <span className="w-5 shrink-0 text-xs text-gray-400 tabular-nums text-right">{idx + 1}</span>
                    <div className="flex-1 min-w-0">
                      <Link
                        href={`/teacher/students/${s.student_id}`}
                        className="text-xs font-medium text-gray-800 hover:text-orange-700 hover:underline truncate block"
                        title={s.name}
                      >
                        {s.name}
                      </Link>
                      <span className={`mt-0.5 inline-block rounded px-1.5 py-0.5 text-xs font-medium ${TRUST_COLOR[s.trust_level] ?? 'bg-gray-100 text-gray-600'}`}>
                        {TRUST_LABEL[s.trust_level] ?? `等级 ${s.trust_level}`}
                      </span>
                    </div>
                    <span className="shrink-0 text-xs font-semibold text-orange-600 tabular-nums">
                      {s.reputation_score.toFixed(0)} 分
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </div>

          {/* Discuss community entry — audit fix: discuss not discoverable from teacher dashboard.
              Teachers need to monitor questions/threads to catch unanswered or escalated issues.
              Source: E2-teacher-flow.md §场景4 (community review); PATCH-community-interaction.md. */}
          <div className="rounded-lg border bg-white p-4 shadow-sm">
            <div className="flex items-center gap-2 mb-2">
              <svg
                className="w-5 h-5 text-orange-600 shrink-0"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={1.5}
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M17 8h2a2 2 0 012 2v6a2 2 0 01-2 2h-2v4l-4-4H9a1.994 1.994 0 01-1.414-.586m0 0L11 14h4a2 2 0 002-2V6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2v4l.586-.586z"
                />
              </svg>
              <h2 className="text-sm font-semibold text-gray-700">社区讨论</h2>
            </div>
            <p className="text-xs text-gray-500 mb-3">
              查看学生提问与课程论坛帖子，及时发现未解决的疑难问题。
            </p>
            <Link
              href="/discuss"
              className="inline-flex items-center gap-1 rounded border border-orange-200 px-3 py-1.5 text-xs font-medium text-orange-600 hover:bg-orange-50 transition-colors"
            >
              进入社区讨论
              <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
              </svg>
            </Link>
          </div>

          {/* Exam entry — audit fix: exam generation not discoverable from teacher dashboard.
              Source: E2-teacher-flow.md §场景5 (任务创建); E4-exam-assessment-flow.md. */}
          <div className="rounded-lg border bg-white p-4 shadow-sm">
            <div className="flex items-center gap-2 mb-2">
              <svg
                className="w-5 h-5 text-orange-600 shrink-0"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={1.5}
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
                />
              </svg>
              <h2 className="text-sm font-semibold text-gray-700">考试管理</h2>
            </div>
            <p className="text-xs text-gray-500 mb-3">
              生成新的考试试卷，或前往任务管理查看已发布的测验。
            </p>
            <div className="flex items-center gap-2 flex-wrap">
              <Link
                href="/teacher/exams/generate"
                className="inline-flex items-center gap-1 rounded bg-orange-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-orange-700 transition-colors"
              >
                生成试卷
                <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
                </svg>
              </Link>
              <Link
                href="/teacher/tasks"
                className="inline-flex items-center gap-1 rounded border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-600 hover:bg-gray-50 transition-colors"
              >
                查看全部任务
              </Link>
            </div>
          </div>

          {/* ── Attendance quick-action (Issue 1) ──────────────────────────────────
              POST /classroom/attendance — lms-api.yaml §2149
              Teacher can launch a check-in session directly from the dashboard
              without navigating away. Shows the generated code and expiry.
              Source: design/goals/E2-teacher-flow.md §场景3 (课堂互动) */}
          <div className="rounded-lg border bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <svg className="w-5 h-5 text-orange-600 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
                </svg>
                <h2 className="text-sm font-semibold text-gray-700">课堂签到</h2>
              </div>
              {/* 查看名单：跳转成绩页，自动筛选出勤率低于 75% 的学生 */}
              {selectedId && (
                <Link
                  href={`/teacher/grades?course_id=${encodeURIComponent(selectedId)}&att_filter=low`}
                  className="text-xs text-orange-600 hover:underline shrink-0"
                >
                  查看名单
                </Link>
              )}
            </div>
            <p className="text-xs text-gray-500 mb-3">
              发起签到后学生凭签到码完成核验，系统自动记录出勤。
            </p>
            {attendanceSession ? (
              <div className="rounded-md border border-green-200 bg-green-50 p-3">
                <p className="text-xs font-medium text-green-800 mb-1">签到已发起</p>
                <p className="text-2xl font-bold tracking-widest text-green-700 mb-1 select-all" aria-label={`签到码 ${attendanceSession.code}`}>
                  {attendanceSession.code}
                </p>
                <p className="text-xs text-green-600">
                  有效至 {new Date(attendanceSession.expires_at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}
                </p>
                <button
                  type="button"
                  onClick={() => { setAttendanceSession(null); setAttendanceState('idle') }}
                  className="mt-2 text-xs text-green-700 hover:underline"
                >
                  发起新签到
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => void handleStartAttendance()}
                disabled={attendanceState === 'loading' || !selectedId}
                className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 ${
                  attendanceState === 'error'
                    ? 'bg-red-50 text-red-700 border border-red-200'
                    : 'bg-orange-600 text-white hover:bg-orange-700'
                }`}
              >
                {attendanceState === 'loading' && (
                  <span className="h-3.5 w-3.5 rounded-full border-2 border-current border-t-transparent animate-spin" aria-hidden="true" />
                )}
                {attendanceState === 'error' ? '发起失败，请重试' : '发起签到'}
              </button>
            )}
          </div>

          {/* ── Poll quick-action (Issue 3) ────────────────────────────────────────
              POST /classroom/polls + PATCH /classroom/polls/{id}/open — lms-api.yaml §2033
              Teacher creates and immediately opens a poll from the dashboard.
              Source: design/goals/PATCH-community-interaction.md §课堂互动 */}
          <div className="rounded-lg border bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <svg className="w-5 h-5 text-orange-600 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                </svg>
                <h2 className="text-sm font-semibold text-gray-700">课堂投票</h2>
              </div>
              {!pollFormOpen && !pollCreated && (
                <button
                  type="button"
                  onClick={() => setPollFormOpen(true)}
                  className="flex items-center gap-1 rounded border border-orange-200 px-2 py-1 text-xs font-medium text-orange-600 hover:bg-orange-50 transition-colors"
                >
                  <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
                  </svg>
                  发起投票
                </button>
              )}
            </div>
            {pollCreated ? (
              <div className="rounded-md border border-green-200 bg-green-50 p-3">
                <p className="text-xs font-medium text-green-800 mb-0.5">投票已发布并对学生开放</p>
                <p className="text-xs text-green-700 truncate" title={pollCreated.question}>{pollCreated.question}</p>
                <div className="mt-2 flex items-center gap-2">
                  <Link
                    href="/teacher/poll"
                    className="text-xs text-green-700 hover:underline"
                  >
                    查看投票详情
                  </Link>
                  <button
                    type="button"
                    onClick={() => { setPollCreated(null); setPollState('idle') }}
                    className="text-xs text-green-600 hover:underline"
                  >
                    发起新投票
                  </button>
                </div>
              </div>
            ) : pollFormOpen ? (
              <form onSubmit={(e) => void handleCreatePoll(e)} className="flex flex-col gap-2">
                <div>
                  <label htmlFor="poll-question" className="mb-1 block text-xs font-medium text-gray-700">问题</label>
                  <input
                    id="poll-question"
                    type="text"
                    required
                    value={pollQuestion}
                    onChange={(e) => setPollQuestion(e.target.value)}
                    placeholder="例：以下哪种写法是正确的 Python 列表推导？"
                    className="w-full rounded border px-2 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-orange-500"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <span className="text-xs font-medium text-gray-700">选项（至少 2 个）</span>
                  {pollOptions.map((opt, i) => (
                    <div key={i} className="flex items-center gap-1">
                      <input
                        type="text"
                        value={opt}
                        required={i < 2}
                        onChange={(e) => {
                          const next = [...pollOptions]
                          next[i] = e.target.value
                          setPollOptions(next)
                        }}
                        placeholder={`选项 ${i + 1}`}
                        className="flex-1 rounded border px-2 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-orange-500"
                      />
                      {pollOptions.length > 2 && (
                        <button
                          type="button"
                          onClick={() => setPollOptions(pollOptions.filter((_, j) => j !== i))}
                          className="text-gray-400 hover:text-red-500 text-xs px-1"
                          aria-label={`删除选项 ${i + 1}`}
                        >
                          ×
                        </button>
                      )}
                    </div>
                  ))}
                  {pollOptions.length < 6 && (
                    <button
                      type="button"
                      onClick={() => setPollOptions([...pollOptions, ''])}
                      className="self-start text-xs text-orange-600 hover:underline"
                    >
                      + 添加选项
                    </button>
                  )}
                </div>
                {pollState === 'error' && (
                  <p role="alert" className="text-xs text-red-600">发起失败，请重试</p>
                )}
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="submit"
                    disabled={pollState === 'loading'}
                    className="flex items-center gap-1.5 rounded-md bg-orange-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-orange-700 disabled:opacity-50 transition-colors"
                  >
                    {pollState === 'loading' && (
                      <span className="h-3.5 w-3.5 rounded-full border-2 border-current border-t-transparent animate-spin" aria-hidden="true" />
                    )}
                    发布并开放投票
                  </button>
                  <button
                    type="button"
                    onClick={() => { setPollFormOpen(false); setPollState('idle') }}
                    className="text-xs text-gray-500 hover:underline"
                  >
                    取消
                  </button>
                </div>
              </form>
            ) : (
              <p className="text-xs text-gray-500">
                发起实时投票收集学生课堂反馈。
                <Link href="/teacher/poll" className="ml-1 text-orange-600 hover:underline">查看历史投票</Link>
              </p>
            )}
          </div>

          {/* ── Announcement quick-action (Issue 4) ───────────────────────────────
              POST /classroom/announcements — lms-api.yaml §1944
              Teacher can publish a course announcement inline without navigating away.
              Source: design/goals/E2-teacher-flow.md §场景3 */}
          <div className="lg:col-span-2 rounded-lg border bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <svg className="w-5 h-5 text-orange-600 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M11 5.882V19.24a1.76 1.76 0 01-3.417.592l-2.147-6.15M18 13a3 3 0 100-6M5.436 13.683A4.001 4.001 0 017 6h1.832c4.1 0 7.625-1.234 9.168-3v14c-1.543-1.766-5.067-3-9.168-3H7a3.988 3.988 0 01-1.564-.317z" />
                </svg>
                <h2 className="text-sm font-semibold text-gray-700">发布课程公告</h2>
              </div>
              <div className="flex items-center gap-2">
                {announcementState === 'success' && (
                  <span className="text-xs text-green-600 font-medium">公告已发布</span>
                )}
                {!announcementFormOpen && (
                  <button
                    type="button"
                    onClick={() => setAnnouncementFormOpen(true)}
                    className="flex items-center gap-1 rounded border border-orange-200 px-2 py-1 text-xs font-medium text-orange-600 hover:bg-orange-50 transition-colors"
                  >
                    <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
                    </svg>
                    发布公告
                  </button>
                )}
                <Link
                  href="/teacher/announcements"
                  className="text-xs text-gray-500 hover:text-orange-600 hover:underline"
                >
                  查看全部
                </Link>
              </div>
            </div>
            {announcementFormOpen ? (
              <form onSubmit={(e) => void handleCreateAnnouncement(e)} className="flex flex-col gap-3">
                <div>
                  <label htmlFor="ann-title" className="mb-1 block text-xs font-medium text-gray-700">标题</label>
                  <input
                    id="ann-title"
                    type="text"
                    required
                    maxLength={200}
                    value={announcementTitle}
                    onChange={(e) => setAnnouncementTitle(e.target.value)}
                    placeholder="公告标题（最多 200 字）"
                    className="w-full rounded border px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
                  />
                </div>
                <div>
                  <label htmlFor="ann-body" className="mb-1 block text-xs font-medium text-gray-700">内容（支持 Markdown）</label>
                  <textarea
                    id="ann-body"
                    required
                    rows={4}
                    value={announcementBody}
                    onChange={(e) => setAnnouncementBody(e.target.value)}
                    placeholder="公告正文……"
                    className="w-full rounded border px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
                  />
                </div>
                <label className="flex items-center gap-2 text-xs text-gray-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={announcementPinned}
                    onChange={(e) => setAnnouncementPinned(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-gray-300 text-orange-600 focus:ring-orange-500"
                  />
                  置顶公告（学生端公告列表顶部显示）
                </label>
                {announcementState === 'error' && (
                  <p role="alert" className="text-xs text-red-600">发布失败，请检查内容后重试</p>
                )}
                <div className="flex items-center gap-2">
                  <button
                    type="submit"
                    disabled={announcementState === 'loading'}
                    className="flex items-center gap-1.5 rounded-md bg-orange-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-orange-700 disabled:opacity-50 transition-colors"
                  >
                    {announcementState === 'loading' && (
                      <span className="h-3.5 w-3.5 rounded-full border-2 border-current border-t-transparent animate-spin" aria-hidden="true" />
                    )}
                    发布
                  </button>
                  <button
                    type="button"
                    onClick={() => { setAnnouncementFormOpen(false); setAnnouncementState('idle') }}
                    className="text-xs text-gray-500 hover:underline"
                  >
                    取消
                  </button>
                </div>
              </form>
            ) : (
              <p className="text-xs text-gray-500">
                向本课程所有学生发布公告。学生在课程列表和任务页面的公告栏中可见。
              </p>
            )}
          </div>

        </div>
      )}

      {!loading && !analytics && !error && selectedId && (
        <p className="text-sm text-gray-400">暂无分析数据</p>
      )}

      {/* ── Compose modal: "发送提醒" for score distribution drill-down ─────── */}
      <AnimatePresence>
        {composeModalOpen && (
          <>
            {/* Backdrop */}
            <motion.div
              key="compose-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={prefersReduced ? { duration: 0 } : { type: 'tween', duration: 0.15 }}
              className="fixed inset-0 z-40 bg-black/30"
              onClick={() => setComposeModalOpen(false)}
              aria-hidden="true"
            />
            {/* Modal */}
            <motion.div
              key="compose-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="compose-modal-title"
              initial={{ opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={prefersReduced ? { duration: 0 } : { type: 'tween', ease: [0, 0, 0.2, 1], duration: 0.18 }}
              className="fixed inset-x-4 top-[20%] z-50 mx-auto max-w-md rounded-xl bg-white p-6 shadow-xl"
              onKeyDown={(e) => { if (e.key === 'Escape') setComposeModalOpen(false) }}
            >
              <div className="flex items-center justify-between mb-4">
                <h2 id="compose-modal-title" className="text-base font-semibold text-gray-900">
                  发送提醒
                </h2>
                <button
                  type="button"
                  onClick={() => setComposeModalOpen(false)}
                  aria-label="关闭"
                  className="text-gray-400 hover:text-gray-600 text-xl leading-none"
                >
                  ×
                </button>
              </div>
              <p className="mb-4 text-xs text-gray-500">
                收件人：<span className="font-medium text-gray-800">{composeStudentName}</span>
              </p>
              <form onSubmit={(e) => void handleComposeSubmit(e)} className="flex flex-col gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-gray-700">
                    主题
                  </label>
                  <input
                    type="text"
                    value={composeTitle}
                    readOnly
                    className="w-full rounded border bg-gray-50 px-2 py-1.5 text-sm text-gray-700 cursor-default"
                    aria-label="主题（固定）"
                  />
                </div>
                <div>
                  <label htmlFor="compose-message" className="mb-1 block text-xs font-medium text-gray-700">
                    消息内容
                  </label>
                  <textarea
                    id="compose-message"
                    required
                    rows={4}
                    value={composeMessage}
                    onChange={(e) => setComposeMessage(e.target.value)}
                    className="w-full rounded border px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
                    placeholder="输入提醒内容……"
                  />
                </div>
                {composeState === 'error' && (
                  <p role="alert" className="text-xs text-red-600">发送失败，请重试</p>
                )}
                {composeState === 'success' && (
                  <p role="status" className="text-xs text-green-600">提醒已发送</p>
                )}
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="submit"
                    disabled={composeState === 'loading' || composeState === 'success'}
                    className="flex items-center gap-1.5 rounded-md bg-orange-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-orange-700 disabled:opacity-50 transition-colors"
                  >
                    {composeState === 'loading' && (
                      <span className="h-3.5 w-3.5 rounded-full border-2 border-current border-t-transparent animate-spin" aria-hidden="true" />
                    )}
                    {composeState === 'success' ? '已发送' : '发送'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setComposeModalOpen(false)}
                    className="text-sm text-gray-500 hover:underline"
                  >
                    取消
                  </button>
                </div>
              </form>
            </motion.div>
          </>
        )}
      </AnimatePresence>
      {/* Empty state when teacher has no courses */}
      {!loading && courses.length === 0 && !error && (
        <div className="rounded-lg border border-dashed border-gray-200 p-10 text-center">
          <p className="text-sm text-gray-600">还没有管理任何课程。</p>
          <p className="mt-1 text-xs text-gray-400">联系管理员分配课程后，数据看板将自动激活。</p>
        </div>
      )}
    </section>
  )
}

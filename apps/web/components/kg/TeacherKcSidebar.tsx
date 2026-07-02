'use client'

/**
 * TeacherKcSidebar — Knowledge-graph node sidebar for the teacher view.
 *
 * Design: G-web-ux.md §2.7 + Phase 2 §2.7 + Phase 3 (visual spec)
 *
 * Features:
 *  - Mastery distribution color-bar (精通/熟练/练习中/未开始)
 *  - Student list sorted by mastery from low → high, sortable by name
 *  - Per-student mastery label chips
 *  - Section mini-switcher (inherits parent's selected section)
 *  - "Push practice" sticky bottom button + bottom sheet
 *  - Esc / click outside / click blank graph area → close
 *  - Entry: translateX(100%→0) 200ms tween ease-out
 *  - Exit: translateX(0→100%) 150ms tween
 *  - Graph main area shrinks: width 100%→calc(100%-360px) 200ms
 *
 * Motion rules:
 *  - Sidebar slide: system-initiated tween
 *  - Button taps: spring stiffness:360 damping:30 per task spec
 */

import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { X, ExternalLink, Users, ArrowUpDown, ArrowDownUp } from 'lucide-react'
import Link from 'next/link'
import { lmsApi } from '@/lib/api/lms'
import type { KcSectionMastery, KcMasteryLevel, KcStudentMasteryRow } from '@/lib/types/lms'
import { TeachingReferencePanel, type TeachingRecommendation } from '@/components/ai/TeacherAiSuggestions'

// ── Design tokens ──────────────────────────────────────────────────────────

const MASTERY_CONFIG: Record<
  KcMasteryLevel,
  { label: string; barBg: string; chipColor: string; order: number }
> = {
  not_started: {
    label: '未开始',
    barBg: 'bg-gray-200',
    chipColor: 'text-gray-500 border-gray-300',
    order: 0,
  },
  practicing: {
    label: '练习中',
    barBg: 'bg-orange-400',
    chipColor: 'text-orange-500 border-orange-300',
    order: 1,
  },
  proficient: {
    label: '熟练',
    barBg: 'bg-blue-400',
    chipColor: 'text-blue-500 border-blue-300',
    order: 2,
  },
  mastered: {
    label: '精通',
    barBg: 'bg-green-500',
    chipColor: 'text-green-600 border-green-300',
    order: 3,
  },
}

type SortMode = 'mastery' | 'name'

// ── Color bar segment ──────────────────────────────────────────────────────

interface BarSegmentProps {
  level: KcMasteryLevel
  count: number
  total: number
}

function BarSegment({ level, count, total }: BarSegmentProps) {
  const cfg = MASTERY_CONFIG[level]
  const pct = total > 0 ? (count / total) * 100 : 0
  if (pct === 0) return null

  return (
    <div
      className={`${cfg.barBg} h-full first:rounded-l-[4px] last:rounded-r-[4px] group relative`}
      style={{ flexBasis: `${pct}%` }}
      title={`${cfg.label} · ${count}人`}
    >
      <span className="sr-only">{cfg.label} {count} 人</span>
      {/* Hover tooltip */}
      <span
        className="pointer-events-none absolute -top-8 left-1/2 -translate-x-1/2 whitespace-nowrap rounded bg-gray-900 px-2 py-0.5 text-[11px] text-white opacity-0 group-hover:opacity-100 transition-opacity"
        aria-hidden="true"
      >
        {cfg.label}·{count}人
      </span>
    </div>
  )
}

// ── Mastery chip ───────────────────────────────────────────────────────────

function MasteryChip({ level }: { level: KcMasteryLevel }) {
  const cfg = MASTERY_CONFIG[level]
  return (
    <span
      className={`inline-flex items-center justify-center w-14 rounded border px-1 py-0.5 text-xs leading-none ${cfg.chipColor}`}
    >
      {cfg.label}
    </span>
  )
}

// ── Push practice bottom sheet ─────────────────────────────────────────────

type QuestionCount = 5 | 10 | 15
type PushState = 'idle' | 'loading' | 'success' | 'partial' | 'error'

interface PushSheetProps {
  kcName: string
  sectionId: string
  kcId: string
  unmastered: number
  onClose: () => void
}

function PushSheet({ kcName, sectionId, kcId, unmastered, onClose }: PushSheetProps) {
  const reduced = useReducedMotion()
  const [count, setCount] = useState<QuestionCount>(10)
  const [state, setState] = useState<PushState>('idle')
  const [result, setResult] = useState<{ pushed: number; taskId: string } | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  async function handleConfirm() {
    setState('loading')
    setErrorMsg(null)
    try {
      const res = await lmsApi.pushKcPractice(kcId, sectionId, {
        question_count: count,
        deadline_hours: 72,
      })
      setResult({ pushed: res.pushed_to_count, taskId: res.task_id })
      setState('success')
    } catch {
      setState('error')
      setErrorMsg('推送失败，请检查网络后重试。')
    }
  }

  const COUNTS: QuestionCount[] = [5, 10, 15]

  return (
    <motion.div
      initial={reduced ? {} : { y: '100%' }}
      animate={{ y: 0 }}
      exit={reduced ? {} : { y: '100%' }}
      transition={{ type: 'tween', duration: 0.25, ease: 'easeOut' }}
      className="fixed inset-x-0 bottom-0 z-[60] rounded-t-xl bg-white shadow-[0_-4px_24px_rgba(0,0,0,0.14)]"
      style={{ maxHeight: 360 }}
      role="dialog"
      aria-label="推送专项练习"
    >
      {/* Drag indicator (visual only, no drag behavior) */}
      <div className="flex justify-center pt-3 pb-1">
        <span className="h-1 w-8 rounded-full bg-gray-300" aria-hidden="true" />
      </div>

      <div className="px-5 pb-6">
        <h3 className="mb-3 text-base font-semibold text-gray-900">
          推送专项练习：{kcName}
        </h3>

        {state === 'idle' || state === 'loading' ? (
          <>
            <p className="mb-4 text-sm text-gray-700">
              将推送给{' '}
              <span className="font-medium text-gray-900">{unmastered} 名</span>
              {' '}未掌握该知识点的学生
            </p>

            {/* Question count segmented control */}
            <div className="mb-4">
              <p className="mb-2 text-xs text-gray-500">题目数量</p>
              <div className="flex rounded-lg border border-gray-200 bg-gray-50 p-0.5 gap-0.5 w-fit">
                {COUNTS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setCount(c)}
                    className={`relative h-8 w-20 rounded-md text-sm transition-colors ${
                      count === c ? 'bg-white text-gray-900 font-medium shadow-sm' : 'text-gray-500'
                    }`}
                  >
                    {c} 题
                    {c === 10 && (
                      <span className="absolute -top-1.5 -right-1 rounded bg-orange-100 px-1 text-[10px] text-orange-600 leading-tight">
                        推荐
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </div>

            <p className="mb-4 text-xs text-gray-400">截止时间：72 小时后（可在任务列表修改）</p>

            {errorMsg && (
              <p className="mb-3 rounded bg-orange-50 px-3 py-2 text-sm text-orange-700" role="alert">
                {errorMsg}
              </p>
            )}

            <div className="flex gap-3">
              <button
                type="button"
                onClick={onClose}
                disabled={state === 'loading'}
                className="text-sm text-gray-500 hover:text-gray-700 disabled:opacity-50"
              >
                取消
              </button>
              <motion.button
                type="button"
                onClick={handleConfirm}
                disabled={state === 'loading'}
                whileTap={{ scale: state === 'loading' ? 1 : 0.97 }}
                transition={{ type: 'spring', stiffness: 360, damping: 30 }}
                className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-blue-600 py-3 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60 transition-colors"
              >
                {state === 'loading' && (
                  <span
                    className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent"
                    aria-hidden="true"
                  />
                )}
                {state === 'loading' ? '正在生成题目…' : '确认推送'}
              </motion.button>
            </div>
          </>
        ) : state === 'success' ? (
          <div>
            <p className="mb-4 text-sm text-gray-700">
              已推送给{' '}
              <span className="font-medium text-gray-900">{result?.pushed} 名</span>
              {' '}学生，练习将在 3 天后截止。
            </p>
            <div className="flex gap-3">
              {result && (
                <Link
                  href={`/teacher/tasks?highlight=${result.taskId}`}
                  target="_blank"
                  className="text-sm text-blue-600 hover:underline flex items-center gap-1"
                >
                  查看任务 <ExternalLink size={12} aria-hidden="true" />
                </Link>
              )}
              <button
                type="button"
                onClick={onClose}
                className="ml-auto rounded-lg border border-gray-300 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50"
              >
                关闭
              </button>
            </div>
          </div>
        ) : /* error — handled inline above */ null}
      </div>
    </motion.div>
  )
}

// ── Main sidebar ───────────────────────────────────────────────────────────

export interface TeacherKcSidebarProps {
  kcId: string
  kcName: string
  moduleName?: string
  sectionId: string | null
  sections: Array<{ section_id: string; section_code: string; current_enrollment: number }>
  onClose: () => void
  onSectionChange?: (id: string | null) => void
}

export default function TeacherKcSidebar({
  kcId,
  kcName,
  moduleName,
  sectionId,
  sections,
  onClose,
  onSectionChange,
}: TeacherKcSidebarProps) {
  const reduced = useReducedMotion()
  const sidebarRef = useRef<HTMLElement>(null)
  const selectId = useId()

  const [mastery, setMastery] = useState<KcSectionMastery | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sortMode, setSortMode] = useState<SortMode>('mastery')
  const [showPushSheet, setShowPushSheet] = useState(false)
  // §4.4 teaching recommendations — fetched when average mastery < 0.65
  const [teachingRecs, setTeachingRecs] = useState<TeachingRecommendation[]>([])
  const [teachingRecsLoaded, setTeachingRecsLoaded] = useState(false)

  // Fetch mastery data when kcId or sectionId changes
  useEffect(() => {
    if (!sectionId) {
      setMastery(null)
      return
    }
    let cancelled = false
    setLoading(true)
    setError(null)
    lmsApi.getKcSectionMastery(kcId, sectionId)
      .then((data) => {
        if (!cancelled) {
          setMastery(data)
          // §4.4 fetch teaching recommendations when class mastery is low
          const avgMastery = data.total_students > 0
            ? (data.mastered_count * 1.0 + data.proficient_count * 0.7 + data.practicing_count * 0.4) / data.total_students
            : 1.0
          if (avgMastery < 0.65 && !teachingRecsLoaded) {
            setTeachingRecsLoaded(true)
            lmsApi.getKcTeachingRecommendations?.(kcId, sectionId)
              .then((recs: TeachingRecommendation[]) => {
                if (!cancelled) setTeachingRecs(recs ?? [])
              })
              .catch(() => {
                // Non-fatal — generate a placeholder rec based on mastery data
                if (!cancelled) {
                  setTeachingRecs([{
                    text: `数据显示，${data.total_students} 名学生中有 ${data.not_started_count + data.practicing_count} 名学生（${Math.round((data.not_started_count + data.practicing_count) / data.total_students * 100)}%）尚未掌握「${kcName}」。建议在下次课复习该知识点的核心概念，并增加练习题密度。`,
                  }])
                }
              })
          }
        }
      })
      .catch(() => {
        if (!cancelled) setError('加载数据失败')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => { cancelled = true }
  }, [kcId, sectionId])

  // Esc key: close sidebar when focus is inside
  const handleKeyDown = useCallback((e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      if (showPushSheet) {
        setShowPushSheet(false)
      } else {
        onClose()
      }
    }
  }, [onClose, showPushSheet])

  useEffect(() => {
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [handleKeyDown])

  // Derived values
  const total = mastery?.total_students ?? 0
  const unmasteredCount = (mastery?.not_started_count ?? 0) + (mastery?.practicing_count ?? 0)

  const sortedStudents: KcStudentMasteryRow[] = mastery?.students
    ? [...mastery.students].sort((a, b) => {
        if (sortMode === 'mastery') {
          return MASTERY_CONFIG[a.mastery_level].order - MASTERY_CONFIG[b.mastery_level].order
        }
        return a.student_name.localeCompare(b.student_name, 'zh')
      })
    : []

  // Avatar color from name hash (12-color palette, low saturation)
  const AVATAR_COLORS = [
    '#C7D2FE','#BBF7D0','#FDE68A','#FBCFE8','#BAE6FD','#D9F99D',
    '#FED7AA','#E9D5FF','#CFFAFE','#FECACA','#DDD6FE','#F5D0A9',
  ]
  function avatarColor(name: string): string {
    let hash = 0
    for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash)
    return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length] ?? '#94A3B8'
  }

  const selectedSection = sections.find((s) => s.section_id === sectionId)
  const sectionLabel = selectedSection
    ? `${selectedSection.section_code}（${selectedSection.current_enrollment}人）`
    : '全部班级'

  return (
    <>
      <motion.aside
        ref={sidebarRef}
        initial={reduced ? { opacity: 0 } : { x: '100%', opacity: 1 }}
        animate={reduced ? { opacity: 1 } : { x: 0 }}
        exit={reduced ? { opacity: 0 } : { x: '100%' }}
        transition={{ type: 'tween', duration: 0.20, ease: 'easeOut' }}
        style={{ width: 360 }}
        className="absolute right-0 top-0 flex h-full flex-col bg-white border-l border-gray-200 shadow-lg z-10 overflow-hidden"
        aria-label="知识点班级掌握情况"
        tabIndex={-1}
      >
        {/* Header */}
        <div className="flex items-start justify-between px-4 pt-4 pb-3 border-b border-gray-100 shrink-0">
          <div className="min-w-0 pr-2">
            <h2 className="text-[20px] font-bold text-gray-900 leading-snug truncate">
              {kcName}
            </h2>
            {moduleName && (
              <p className="mt-0.5 text-xs text-gray-500">所属模块：{moduleName}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭侧边栏"
            className="shrink-0 flex h-8 w-8 items-center justify-center rounded-md text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors"
          >
            <X size={24} aria-hidden="true" />
          </button>
        </div>

        {/* Section selector */}
        {sections.length > 1 && onSectionChange && (
          <div className="flex items-center gap-2 px-4 py-2.5 border-b border-gray-100 shrink-0">
            <label htmlFor={selectId} className="text-xs text-gray-500 shrink-0">班级</label>
            <select
              id={selectId}
              value={sectionId ?? ''}
              onChange={(e) => onSectionChange(e.target.value || null)}
              className="h-8 w-[120px] rounded border border-gray-300 px-2 text-xs text-gray-800 focus:border-blue-500 focus:outline-none"
            >
              <option value="">全部班级</option>
              {sections.map((s) => (
                <option key={s.section_id} value={s.section_id}>
                  {s.section_code}（{s.current_enrollment}人）
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Scrollable content */}
        <div className="flex-1 overflow-y-auto">
          {loading && (
            <div className="px-4 py-8 flex flex-col gap-3" aria-label="加载中">
              <div className="h-7 w-full rounded bg-gray-200 animate-pulse" />
              <div className="mt-2 space-y-2">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="h-10 w-full rounded bg-gray-100 animate-pulse" />
                ))}
              </div>
            </div>
          )}

          {!loading && error && (
            <p className="px-4 py-6 text-sm text-red-500">{error}</p>
          )}

          {!loading && !error && !sectionId && (
            <p className="px-4 py-6 text-sm text-gray-400">请先选择班级以查看掌握情况。</p>
          )}

          {!loading && !error && sectionId && mastery && (
            <>
              {/* Mastery distribution bar */}
              <div className="px-4 pt-4 pb-3 border-b border-gray-100">
                <div
                  className="flex h-7 w-full overflow-visible rounded-[4px]"
                  role="img"
                  aria-label={`掌握度分布：精通${mastery.mastered_count}人，熟练${mastery.proficient_count}人，练习中${mastery.practicing_count}人，未开始${mastery.not_started_count}人`}
                >
                  {(
                    [
                      { level: 'mastered' as KcMasteryLevel, count: mastery.mastered_count },
                      { level: 'proficient' as KcMasteryLevel, count: mastery.proficient_count },
                      { level: 'practicing' as KcMasteryLevel, count: mastery.practicing_count },
                      { level: 'not_started' as KcMasteryLevel, count: mastery.not_started_count },
                    ] as Array<{ level: KcMasteryLevel; count: number }>
                  ).map(({ level, count }) => (
                    <BarSegment key={level} level={level} count={count} total={total} />
                  ))}
                </div>
                <p className="mt-2 text-xs text-gray-500">
                  {unmasteredCount > 0
                    ? `${unmasteredCount} 名学生未掌握（练习中 + 未开始）`
                    : '所有学生已掌握此知识点'}
                </p>
              </div>

              {/* Student list */}
              <div className="px-4 py-3">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs text-gray-500">
                    <Users size={12} className="inline mr-1 text-gray-400" aria-hidden="true" />
                    学生掌握情况
                  </span>
                  <button
                    type="button"
                    onClick={() => setSortMode((m) => m === 'mastery' ? 'name' : 'mastery')}
                    className="flex items-center gap-1 text-xs text-blue-500 hover:text-blue-700 transition-colors"
                    aria-label={sortMode === 'mastery' ? '当前按掌握度排序，点击切换为姓名排序' : '当前按姓名排序，点击切换为掌握度排序'}
                  >
                    {sortMode === 'mastery' ? (
                      <ArrowUpDown size={12} aria-hidden="true" />
                    ) : (
                      <ArrowDownUp size={12} aria-hidden="true" />
                    )}
                    {sortMode === 'mastery' ? '按掌握度排序' : '按姓名排序'}
                  </button>
                </div>

                <ul aria-label="学生掌握情况列表" className="flex flex-col divide-y divide-gray-50">
                  {sortedStudents.map((student) => (
                    <li key={student.student_id}>
                      <Link
                        href={`/teacher/students/${student.student_id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-2.5 py-2 hover:bg-gray-50 rounded px-1 transition-colors group"
                        aria-label={`${student.student_name}，${MASTERY_CONFIG[student.mastery_level].label}，在新标签页查看详情`}
                      >
                        {/* Avatar */}
                        <span
                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-medium text-gray-700"
                          style={{ backgroundColor: avatarColor(student.student_name) }}
                          aria-hidden="true"
                        >
                          {student.student_name.slice(0, 1)}
                        </span>
                        <span className="flex-1 min-w-0 text-sm text-gray-800 truncate">
                          {student.student_name}
                        </span>
                        <MasteryChip level={student.mastery_level} />
                      </Link>
                    </li>
                  ))}
                  {sortedStudents.length === 0 && (
                    <li className="py-4 text-xs text-gray-400 text-center">暂无学生数据</li>
                  )}
                </ul>
              </div>
              {/* §4.4 AI 教学建议 — 全班掌握度<65% 时出现 */}
              <TeachingReferencePanel
                recommendations={teachingRecs}
                show={teachingRecs.length > 0}
              />
            </>
          )}
        </div>

        {/* Sticky bottom action */}
        {!loading && !error && sectionId && mastery && (
          <div className="shrink-0 border-t border-gray-200 bg-white p-4">
            {unmasteredCount > 0 ? (
              <motion.button
                type="button"
                onClick={() => setShowPushSheet(true)}
                whileTap={{ scale: 0.98 }}
                transition={{ type: 'spring', stiffness: 360, damping: 30 }}
                className="w-full rounded-lg bg-blue-600 py-2.5 text-sm font-medium text-white hover:bg-blue-700 transition-colors"
                aria-label={`为 ${unmasteredCount} 名未掌握学生推送专项练习`}
              >
                为未掌握学生推送专项练习
              </motion.button>
            ) : (
              <button
                type="button"
                disabled
                title="所有学生已掌握此知识点"
                className="w-full cursor-not-allowed rounded-lg bg-gray-200 py-2.5 text-sm text-gray-400"
              >
                为未掌握学生推送专项练习
              </button>
            )}
          </div>
        )}
      </motion.aside>

      {/* Push practice bottom sheet + scrim */}
      <AnimatePresence>
        {showPushSheet && sectionId && (
          <>
            {/* Scrim */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ type: 'tween', duration: 0.15 }}
              className="fixed inset-0 z-50 bg-black/30"
              onClick={() => setShowPushSheet(false)}
              aria-hidden="true"
            />
            <PushSheet
              kcName={kcName}
              kcId={kcId}
              sectionId={sectionId}
              unmastered={unmasteredCount}
              onClose={() => setShowPushSheet(false)}
            />
          </>
        )}
      </AnimatePresence>
    </>
  )
}

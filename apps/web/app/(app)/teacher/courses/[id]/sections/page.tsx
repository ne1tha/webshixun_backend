'use client'

/**
 * Teacher section management list — /teacher/courses/[courseId]/sections
 * G-web-ux.md §3.2 (第一级: 班级列表)
 * G-lms-foundation-patch.md Phase 3 §API 模块 3
 */

import { useEffect, useState, useCallback } from 'react'
import { useRouter, useParams } from 'next/navigation'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import {
  Plus, ChevronRight, Settings, Users, Clock, AlertTriangle, Ban,
  X, CheckCircle2
} from 'lucide-react'
import { lmsApi } from '@/lib/api/lms'
import type { Section } from '@/lib/types/lms'

// ── Motion tokens ─────────────────────────────────────────────────────────────
const TWEEN = { type: 'tween', ease: [0, 0, 0.2, 1], duration: 0.22 } as const
const SPRING = { type: 'spring', stiffness: 360, damping: 30 } as const

// ── Helpers ───────────────────────────────────────────────────────────────────

const WEEKDAY_NAMES = ['', '周一', '周二', '周三', '周四', '周五', '周六', '周日']

function formatSchedule(schedule: import('@/lib/types/lms').ScheduleSlot[]): string {
  if (!schedule.length) return '时间待定'
  return schedule
    .map((s) => `${WEEKDAY_NAMES[s.day_of_week] ?? ''} ${s.start_time}–${s.end_time}`)
    .join(' / ')
}

type SectionStatus = Section['status']

function statusLabel(status: SectionStatus): { text: string; className: string } {
  switch (status) {
    case 'open':
    case 'active':
      return { text: '开放选班', className: 'bg-green-100 text-green-700' }
    case 'draft':
      return { text: '草稿', className: 'bg-yellow-100 text-yellow-700' }
    case 'closed':
      return { text: '已关闭', className: 'bg-gray-100 text-gray-500' }
    case 'cancelled':
      return { text: '已取消', className: 'bg-red-100 text-red-600' }
    case 'completed':
    case 'archived':
      return { text: '已结课', className: 'bg-blue-100 text-blue-600' }
    default:
      return { text: '未知', className: 'bg-gray-100 text-gray-400' }
  }
}

// ── Create section modal ──────────────────────────────────────────────────────

interface CreateSectionModalProps {
  courseId: string
  onClose: () => void
  onCreated: (section: Section) => void
}

function CreateSectionModal({ courseId, onClose, onCreated }: CreateSectionModalProps) {
  const reduced = useReducedMotion()
  const [form, setForm] = useState({
    section_code: '',
    location: '',
    max_enrollment: 60,
    attendance_threshold: 75,
    semester_id: '',
  })
  // Editable schedule slots
  const [slots, setSlots] = useState<Array<{ weekday: string; start: string; end: string }>>([
    { weekday: '1', start: '08:00', end: '09:40' },
  ])
  const [isPending, setIsPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [semesterError, setSemesterError] = useState(false)
  const [semesters, setSemesters] = useState<Array<{
    semester_id: string;
    name: string;
    academic_year_name?: string;
    start_date: string;
    end_date: string;
  }>>([])
  const [semestersLoading, setSemestersLoading] = useState(true)

  // Load semesters on mount
  useEffect(() => {
    async function loadSemesters() {
      setSemestersLoading(true)
      try {
        const res = await lmsApi.getSemesters({ is_current: true })
        setSemesters(res.data.map((s) => ({
          semester_id: s.semester_id,
          name: s.name,
          academic_year_name: s.academic_year_name || '未知学年',
          start_date: s.start_date,
          end_date: s.end_date,
        })))
        // Auto-select current semester if exists
        const current = res.data.find((s) => s.is_current)
        if (current) {
          setForm((f) => ({ ...f, semester_id: current.semester_id }))
        }
      } catch {
        setSemesters([])
      } finally {
        setSemestersLoading(false)
      }
    }
    loadSemesters()
  }, [])

  function addSlot() {
    setSlots((prev) => [...prev, { weekday: '1', start: '08:00', end: '09:40' }])
  }
  function removeSlot(idx: number) {
    setSlots((prev) => prev.filter((_, i) => i !== idx))
  }
  function updateSlot(idx: number, field: string, value: string) {
    setSlots((prev) => prev.map((s, i) => (i === idx ? { ...s, [field]: value } : s)))
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!form.section_code.trim()) return
    // semester_id: use a placeholder if not set — backend will handle default
    const semId = form.semester_id.trim()
    if (!semId) {
      setSemesterError(true)
      return
    }
    setSemesterError(false)
    setIsPending(true)
    setError(null)
    const scheduleJson = slots.map((s) => ({
      day_of_week: Number(s.weekday),
      start_time: s.start,
      end_time: s.end,
    }))
    const locationVal = form.location.trim()
    try {
      const created = await lmsApi.createSection(courseId, {
        semester_id: semId,
        section_code: form.section_code.trim(),
        max_enrollment: form.max_enrollment,
        ...(locationVal ? { location: locationVal } : {}),
        schedule_json: scheduleJson,
        attendance_threshold: form.attendance_threshold / 100,
      })
      onCreated(created)
    } catch {
      setError('创建失败，请重试')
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
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <motion.div
        className="relative bg-white rounded-lg shadow-xl w-full max-w-[480px] mx-4 p-6 max-h-[90vh] overflow-y-auto"
        initial={reduced ? {} : { opacity: 0, scale: 0.95, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={reduced ? {} : { opacity: 0, scale: 0.95 }}
        transition={reduced ? { duration: 0 } : TWEEN}
      >
        <div className="flex items-center justify-between mb-5">
          <h2 className="text-base font-semibold text-gray-900">新建班级</h2>
          <button
            onClick={onClose}
            className="p-1.5 rounded-md text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition-colors"
            aria-label="关闭"
          >
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              学期 <span className="text-red-500">*</span>
            </label>
            {semestersLoading ? (
              <div className="w-full h-10 bg-gray-100 animate-pulse rounded-md" />
            ) : semesters.length === 0 ? (
              <div className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm text-gray-500 bg-gray-50">
                当前无可用学期。请联系管理员创建学期。
              </div>
            ) : (
              <select
                value={form.semester_id}
                onChange={(e) => setForm((f) => ({ ...f, semester_id: e.target.value }))}
                required
                className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
                aria-invalid={semesterError}
              >
                <option value="">请选择学期</option>
                {semesters.map((sem) => (
                  <option key={sem.semester_id} value={sem.semester_id}>
                    {sem.academic_year_name} {sem.name}（{sem.start_date} ~ {sem.end_date}）
                  </option>
                ))}
              </select>
            )}
            {semesterError && (
              <p className="text-xs text-red-600 mt-1" role="alert">请选择学期</p>
            )}
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              班级代码 <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              value={form.section_code}
              onChange={(e) => setForm((f) => ({ ...f, section_code: e.target.value }))}
              placeholder="如 CS101-A"
              maxLength={20}
              required
              className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">上课时间</label>
            <div className="space-y-2">
              {slots.map((slot, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <select
                    value={slot.weekday}
                    onChange={(e) => updateSlot(idx, 'weekday', e.target.value)}
                    className="border border-gray-300 rounded-md px-2 py-1.5 text-sm focus:outline-none focus:border-blue-500"
                  >
                    {WEEKDAY_NAMES.slice(1).map((name, wi) => (
                      <option key={wi + 1} value={wi + 1}>{name}</option>
                    ))}
                  </select>
                  <input
                    type="time"
                    value={slot.start}
                    onChange={(e) => updateSlot(idx, 'start', e.target.value)}
                    className="border border-gray-300 rounded-md px-2 py-1.5 text-sm focus:outline-none focus:border-blue-500 w-28"
                  />
                  <span className="text-gray-400 text-sm">–</span>
                  <input
                    type="time"
                    value={slot.end}
                    onChange={(e) => updateSlot(idx, 'end', e.target.value)}
                    className="border border-gray-300 rounded-md px-2 py-1.5 text-sm focus:outline-none focus:border-blue-500 w-28"
                  />
                  {slots.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeSlot(idx)}
                      className="p-1 text-gray-400 hover:text-red-500 transition-colors"
                      aria-label="删除此时间段"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
              ))}
              <button
                type="button"
                onClick={addSlot}
                className="text-sm text-blue-600 hover:text-blue-700 transition-colors"
              >
                + 添加另一个时间段
              </button>
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">教室</label>
            <input
              type="text"
              value={form.location}
              onChange={(e) => setForm((f) => ({ ...f, location: e.target.value }))}
              placeholder="如 理工楼 301"
              className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">人数上限</label>
              <input
                type="number"
                value={form.max_enrollment}
                onChange={(e) => setForm((f) => ({ ...f, max_enrollment: Number(e.target.value) }))}
                min={1}
                max={500}
                className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">禁考阈值 (%)</label>
              <input
                type="number"
                value={form.attendance_threshold}
                onChange={(e) => setForm((f) => ({ ...f, attendance_threshold: Number(e.target.value) }))}
                min={0}
                max={100}
                className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          {error && (
            <p className="text-sm text-red-600" role="alert">{error}</p>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm text-gray-600 hover:text-gray-800 transition-colors"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={isPending || !form.section_code.trim()}
              aria-busy={isPending}
              className="flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-medium rounded-md transition-colors"
            >
              {isPending && (
                <motion.span
                  initial={{ opacity: 0, width: 0 }}
                  animate={{ opacity: 1, width: 14 }}
                  className="inline-block"
                >
                  <svg className="h-3.5 w-3.5 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden>
                    <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" className="opacity-25" />
                    <path fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" className="opacity-75" />
                  </svg>
                </motion.span>
              )}
              {isPending ? '创建中…' : '创建班级'}
            </button>
          </div>
        </form>
      </motion.div>
    </motion.div>
  )
}

// ── Section card ──────────────────────────────────────────────────────────────

interface SectionCardProps {
  section: Section
  courseId: string
}

function SectionCard({ section, courseId }: SectionCardProps) {
  const router = useRouter()
  const reduced = useReducedMotion()
  const { text: statusText, className: statusClass } = statusLabel(section.status)

  // Pending badge — placeholder counts (real data would come from a summary endpoint)
  const waitlistCount = section.waitlist_count ?? 0
  const enrollmentRate = section.max_enrollment > 0
    ? section.current_enrollment / section.max_enrollment
    : 0
  const lowAttendanceCount = 0 // Would come from a stats endpoint in production

  return (
    <motion.div
      layout
      transition={reduced ? { duration: 0 } : SPRING}
      className="bg-white border border-gray-200 rounded-lg p-5 hover:shadow-md hover:-translate-y-px transition-all duration-150"
    >
      {/* Card header */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-lg font-semibold text-gray-900 truncate">
              {section.section_code}
            </h3>
            <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${statusClass}`}>
              {statusText}
            </span>
          </div>

          {/* Pending badges */}
          {(waitlistCount > 0 || lowAttendanceCount > 0) && (
            <div className="flex items-center gap-2 mt-1 flex-wrap">
              {waitlistCount > 0 && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-orange-50 border border-orange-200 rounded-full text-xs text-orange-700">
                  <AlertTriangle size={11} />
                  {waitlistCount} 名候补待处理
                </span>
              )}
              {lowAttendanceCount > 0 && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-orange-50 border border-orange-200 rounded-full text-xs text-orange-700">
                  <Ban size={11} />
                  {lowAttendanceCount} 人出勤率低于阈值
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Card info */}
      <div className="mt-3 space-y-1.5">
        <div className="flex items-center gap-1.5 text-sm text-gray-500">
          <Users size={14} className="shrink-0" />
          <span>
            {section.current_enrollment} / {section.max_enrollment} 人
            {enrollmentRate >= 0.9 && (
              <span className="ml-1.5 text-orange-600 font-medium text-xs">名额紧张</span>
            )}
          </span>
        </div>
        <div className="flex items-center gap-1.5 text-sm text-gray-500">
          <Clock size={14} className="shrink-0" />
          <span>{formatSchedule(section.schedule ?? [])}</span>
        </div>
        {section.location && (
          <div className="text-sm text-gray-400 pl-[22px]">{section.location}</div>
        )}
      </div>

      {/* Actions */}
      <div className="flex items-center gap-3 mt-4 pt-4 border-t border-gray-100">
        <button
          onClick={() => router.push(`/teacher/courses/${courseId}/sections/${section.section_id}`)}
          className="flex items-center gap-1 text-sm text-blue-600 hover:text-blue-700 font-medium transition-colors"
        >
          查看详情
          <ChevronRight size={14} />
        </button>
        <button
          onClick={() => router.push(`/teacher/courses/${courseId}/sections/${section.section_id}?tab=settings`)}
          className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700 transition-colors"
        >
          <Settings size={13} />
          编辑设置
        </button>
      </div>
    </motion.div>
  )
}

// ── Skeleton ──────────────────────────────────────────────────────────────────

function SectionCardSkeleton() {
  return (
    <motion.div
      className="bg-white border border-gray-200 rounded-lg p-5"
      animate={{ opacity: [0.4, 1, 0.4] }}
      transition={{ duration: 1.5, repeat: Infinity, ease: 'easeInOut' }}
      aria-hidden
    >
      <div className="h-5 bg-gray-200 rounded w-32 mb-3" />
      <div className="h-4 bg-gray-100 rounded w-24 mb-2" />
      <div className="h-4 bg-gray-100 rounded w-48" />
    </motion.div>
  )
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function TeacherSectionsPage() {
  const params = useParams<{ id: string }>()
  const courseId = params.id
  const router = useRouter()
  const reduced = useReducedMotion()

  const [sections, setSections] = useState<Section[]>([])
  const [courseName, setCourseName] = useState<string>('')
  const [loading, setLoading] = useState(true)
  const [showCreate, setShowCreate] = useState(false)
  const [successMsg, setSuccessMsg] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [courseRes, sectionsRes] = await Promise.all([
        lmsApi.getCourse(courseId),
        lmsApi.getSections(courseId),
      ])
      setCourseName(courseRes.name)
      setSections(sectionsRes.data)
    } catch {
      // Handled by empty state
    } finally {
      setLoading(false)
    }
  }, [courseId])

  useEffect(() => { load() }, [load])

  function handleCreated(section: Section) {
    setSections((prev) => [section, ...prev])
    setShowCreate(false)
    setSuccessMsg(`班级「${section.section_code}」已创建`)
    setTimeout(() => setSuccessMsg(null), 4000)
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="max-w-5xl mx-auto px-6 py-8">
        {/* Page header */}
        <div className="flex items-center justify-between mb-6">
          <div>
            <div className="text-sm text-gray-500 mb-1">
              <button
                onClick={() => router.push('/teacher/courses')}
                className="hover:text-gray-700 transition-colors"
              >
                课程管理
              </button>
              <span className="mx-1.5">/</span>
              <span className="text-gray-700">{courseName || '课程'}</span>
            </div>
            <h1 className="text-xl font-semibold text-gray-900">
              {courseName ? `${courseName} 班级管理` : '班级管理'}
            </h1>
          </div>
          <button
            onClick={() => setShowCreate(true)}
            className="flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-md transition-colors"
          >
            <Plus size={15} />
            新建班级
          </button>
        </div>

        {/* Success toast */}
        <AnimatePresence>
          {successMsg && (
            <motion.div
              key="success"
              className="fixed top-4 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 bg-gray-900 text-white text-sm rounded-md px-4 py-2.5 shadow-lg max-w-[360px]"
              initial={reduced ? {} : { opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduced ? {} : { opacity: 0, y: -8 }}
              transition={reduced ? { duration: 0 } : TWEEN}
              role="status"
              aria-live="polite"
            >
              <CheckCircle2 size={15} className="text-green-400 shrink-0" />
              {successMsg}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Section grid */}
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {[0, 1, 2].map((i) => <SectionCardSkeleton key={i} />)}
          </div>
        ) : sections.length === 0 ? (
          <div className="bg-white border border-dashed border-gray-300 rounded-lg p-10 text-center">
            <p className="text-sm text-gray-500 mb-3">
              尚未创建班级。新建班级后学生可在选班窗口选择加入。
            </p>
            <button
              onClick={() => setShowCreate(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-md transition-colors"
            >
              <Plus size={14} />
              新建班级
            </button>
          </div>
        ) : (
          <motion.div
            layout
            className="grid grid-cols-1 sm:grid-cols-2 gap-4"
            transition={reduced ? { duration: 0 } : SPRING}
          >
            <AnimatePresence mode="popLayout" initial={false}>
              {sections.map((s) => (
                <SectionCard key={s.section_id} section={s} courseId={courseId} />
              ))}
            </AnimatePresence>
          </motion.div>
        )}
      </div>

      {/* Create modal */}
      <AnimatePresence>
        {showCreate && (
          <CreateSectionModal
            courseId={courseId}
            onClose={() => setShowCreate(false)}
            onCreated={handleCreated}
          />
        )}
      </AnimatePresence>
    </div>
  )
}

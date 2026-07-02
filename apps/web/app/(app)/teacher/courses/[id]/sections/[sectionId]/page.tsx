'use client'

/**
 * Teacher single section detail — /teacher/courses/[courseId]/sections/[sectionId]
 * G-web-ux.md §3.2 (第二级: 单班详情)
 * 4 tabs: 学生名单 | 出勤设置 | 学习小组 | 班级设置
 */

import { useEffect, useState, useCallback } from 'react'
import { useRouter, useParams, useSearchParams } from 'next/navigation'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import {
  Users, Shield, Group, Settings, ChevronRight, Search,
  Download, AlertTriangle, Ban, X, CheckCircle2, Trash2,
  ChevronDown, Save
} from 'lucide-react'
import { lmsApi } from '@/lib/api/lms'
import type { Section, SectionStudent } from '@/lib/types/lms'

// ── Motion tokens ─────────────────────────────────────────────────────────────
const TWEEN = { type: 'tween', ease: [0, 0, 0.2, 1], duration: 0.22 } as const
const SPRING = { type: 'spring', stiffness: 360, damping: 30 } as const

// ── Helpers ───────────────────────────────────────────────────────────────────
const WEEKDAY_NAMES = ['', '周一', '周二', '周三', '周四', '周五', '周六', '周日']

function formatSchedule(schedule: import('@/lib/types/lms').ScheduleSlot[]): string {
  if (!schedule.length) return '时间待定'
  return schedule.map((s) => `${WEEKDAY_NAMES[s.day_of_week] ?? ''} ${s.start_time}–${s.end_time}`).join(' / ')
}

function attendanceColor(rate: number, threshold: number) {
  if (rate < threshold) return 'text-red-600 bg-red-50'
  if (rate < threshold + 0.05) return 'text-amber-600'
  return 'text-gray-700'
}

// ── Tab types ─────────────────────────────────────────────────────────────────
type Tab = 'students' | 'attendance' | 'groups' | 'settings'

const TABS: { id: Tab; label: string; Icon: React.ComponentType<{ size: number }> }[] = [
  { id: 'students', label: '学生名单', Icon: Users },
  { id: 'attendance', label: '出勤设置', Icon: Shield },
  { id: 'groups', label: '学习小组', Icon: Group },
  { id: 'settings', label: '班级设置', Icon: Settings },
]

// ── Lift-ban modal ────────────────────────────────────────────────────────────
interface LiftBanModalProps {
  student: SectionStudent
  onClose: () => void
  onLifted: (studentId: string) => void
}

function LiftBanModal({ student, onClose, onLifted }: LiftBanModalProps) {
  const reduced = useReducedMotion()
  const [reason, setReason] = useState('')
  const [isPending, setIsPending] = useState(false)
  const canSubmit = reason.trim().length >= 10

  async function handleSubmit() {
    if (!canSubmit) return
    setIsPending(true)
    try {
      // PATCH enrollment exam-ban: would call backend when endpoint available
      // For now simulate optimistic update
      await new Promise((r) => setTimeout(r, 600))
      onLifted(student.student_id)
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
        className="relative bg-white rounded-lg shadow-xl w-full max-w-[480px] mx-4 p-6"
        initial={reduced ? {} : { opacity: 0, scale: 0.96, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={reduced ? {} : { opacity: 0, scale: 0.96 }}
        transition={reduced ? { duration: 0 } : TWEEN}
      >
        <h2 className="text-base font-semibold text-gray-900 mb-2">
          解除 {student.real_name} 的禁考限制
        </h2>
        <p className="text-sm text-gray-500 mb-4">
          该学生当前出勤率 {Math.round(student.attendance_rate * 100)}%，低于禁考线。
          解除禁考后，如出勤率仍低于阈值，下次记录出勤时系统将重新触发禁考。
        </p>
        <label className="block text-sm font-medium text-gray-700 mb-1">
          解除原因 <span className="text-red-500">*</span>
        </label>
        <textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={3}
          maxLength={200}
          placeholder="例如：学生已提供病假证明，或出勤记录有误"
          className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm resize-none focus:outline-none focus:border-blue-500"
        />
        <p className="text-xs text-gray-400 mt-1">
          {reason.trim().length < 10
            ? `请输入至少 10 个字（已输入 ${reason.trim().length} 字）`
            : `已输入 ${reason.trim().length} / 200 字`}
        </p>
        <div className="flex justify-end gap-3 mt-4">
          <button onClick={onClose} className="px-4 py-2 text-sm text-gray-600 hover:text-gray-800 transition-colors">
            取消
          </button>
          <button
            onClick={handleSubmit}
            disabled={!canSubmit || isPending}
            aria-busy={isPending}
            className="flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-medium rounded-md transition-colors"
          >
            {isPending ? '保存中…' : '确认解除禁考'}
          </button>
        </div>
      </motion.div>
    </motion.div>
  )
}

// ── Students tab ──────────────────────────────────────────────────────────────
interface StudentsTabProps {
  sectionId: string
  threshold: number
  students: SectionStudent[]
  loading: boolean
  page: number
  total: number
  onPageChange: (p: number) => void
  onLiftBan: (student: SectionStudent) => void
}

function StudentsTab({ sectionId, threshold, students, loading, page, total, onPageChange, onLiftBan }: StudentsTabProps) {
  const router = useRouter()
  const [search, setSearch] = useState('')

  const filtered = search.trim()
    ? students.filter(
        (s) =>
          (s.real_name ?? '').includes(search.trim()) ||
          (s.student_number ?? '').includes(search.trim())
      )
    : students

  function exportCsv() {
    const header = '姓名,学号,出勤率,禁考状态'
    const rows = students.map(
      (s) =>
        `${s.real_name ?? ''},${s.student_number ?? ''},${Math.round(s.attendance_rate * 100)}%,${s.is_exam_banned ? '是' : '否'}`
    )
    const csv = [header, ...rows].join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `students-${sectionId}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const PAGE_SIZE = 25
  const pageCount = Math.ceil(total / PAGE_SIZE)

  return (
    <div>
      <div className="flex items-center gap-3 mb-4">
        <div className="relative flex-1 max-w-xs">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜索姓名或学号"
            className="w-full pl-8 pr-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:border-blue-500"
          />
        </div>
        <button
          onClick={exportCsv}
          className="flex items-center gap-1.5 px-3 py-2 border border-gray-300 rounded-md text-sm text-gray-600 hover:bg-gray-50 transition-colors"
        >
          <Download size={14} />
          导出 CSV
        </button>
      </div>

      {loading ? (
        <div className="space-y-2">
          {[0, 1, 2, 3, 4].map((i) => (
            <motion.div
              key={i}
              className="h-12 bg-gray-100 rounded"
              animate={{ opacity: [0.4, 1, 0.4] }}
              transition={{ duration: 1.5, repeat: Infinity, ease: 'easeInOut', delay: i * 0.1 }}
              aria-hidden
            />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <p className="text-sm text-gray-500 py-8 text-center">
          {search.trim() ? '没有匹配的学生' : '暂无学生数据'}
        </p>
      ) : (
        <div className="border border-gray-200 rounded-lg overflow-hidden">
          <table className="w-full text-sm table-fixed">
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th className="text-left px-4 py-2.5 font-medium text-gray-600 w-32">姓名</th>
                <th className="text-left px-4 py-2.5 font-medium text-gray-600 w-28">学号</th>
                <th className="text-left px-4 py-2.5 font-medium text-gray-600 w-24">出勤率</th>
                <th className="text-left px-4 py-2.5 font-medium text-gray-600">成绩状态</th>
                <th className="text-right px-4 py-2.5 font-medium text-gray-600 w-20">操作</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((student) => (
                <tr
                  key={student.student_id}
                  className={`border-b border-gray-100 last:border-0 hover:bg-gray-50 transition-colors ${
                    student.attendance_rate < threshold ? 'bg-orange-50 hover:bg-orange-50' : ''
                  }`}
                >
                  <td className="px-4 py-3 font-medium text-gray-900 truncate">{student.real_name}</td>
                  <td className="px-4 py-3 text-gray-500 text-xs">{student.student_number}</td>
                  <td className="px-4 py-3">
                    <span className={`font-medium ${attendanceColor(student.attendance_rate, threshold)}`}>
                      {Math.round(student.attendance_rate * 100)}%
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    {student.is_exam_banned ? (
                      <button
                        onClick={() => onLiftBan(student)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 bg-red-50 border border-red-200 rounded text-xs text-red-600 font-medium hover:bg-red-100 transition-colors cursor-pointer"
                      >
                        <Ban size={10} />
                        禁考
                      </button>
                    ) : student.final_score != null ? (
                      <span className="text-gray-700">{student.final_score} 分</span>
                    ) : (
                      <span className="text-gray-400 text-xs">暂无成绩</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      onClick={() => router.push(`/teacher/students/${student.student_id}`)}
                      className="text-blue-600 hover:text-blue-700 text-xs transition-colors flex items-center gap-0.5 ml-auto"
                    >
                      查看详情
                      <ChevronRight size={12} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pageCount > 1 && (
        <div className="flex items-center justify-between mt-4 text-sm text-gray-500">
          <span>第 {page} / {pageCount} 页 · 共 {total} 名学生</span>
          <div className="flex items-center gap-2">
            <button
              disabled={page <= 1}
              onClick={() => onPageChange(page - 1)}
              className="px-2.5 py-1 border border-gray-300 rounded-md disabled:opacity-40 hover:bg-gray-50 transition-colors"
            >
              上一页
            </button>
            <button
              disabled={page >= pageCount}
              onClick={() => onPageChange(page + 1)}
              className="px-2.5 py-1 border border-gray-300 rounded-md disabled:opacity-40 hover:bg-gray-50 transition-colors"
            >
              下一页
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

// ── Attendance settings tab ───────────────────────────────────────────────────
interface AttendanceTabProps {
  section: Section
  bannedStudents: SectionStudent[]
  onThresholdSave: (newThreshold: number) => void
  onLiftBan: (student: SectionStudent) => void
}

function AttendanceTab({ section, bannedStudents, onThresholdSave, onLiftBan }: AttendanceTabProps) {
  const [threshold, setThreshold] = useState(Math.round((section.attendance_threshold ?? 0.75) * 100))
  const [saved, setSaved] = useState(false)

  async function handleSave() {
    await lmsApi.updateSection(section.section_id, { attendance_threshold: threshold / 100 })
    onThresholdSave(threshold / 100)
    setSaved(true)
    setTimeout(() => setSaved(false), 2500)
  }

  return (
    <div className="space-y-6 max-w-lg">
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-2">
          禁考阈值（当前：{threshold}%）
        </label>
        <div className="flex items-center gap-4">
          <input
            type="range"
            min={0}
            max={100}
            value={threshold}
            onChange={(e) => setThreshold(Number(e.target.value))}
            className="flex-1 accent-blue-600"
            aria-label="禁考出勤率阈值"
          />
          <span className="w-12 text-sm font-medium text-gray-700 text-right">{threshold}%</span>
        </div>
        <p className="text-xs text-gray-400 mt-1">
          出勤率低于此值的学生将被自动标记为禁考。
        </p>
        <button
          onClick={handleSave}
          className="mt-3 flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-sm rounded-md transition-colors"
        >
          {saved ? <CheckCircle2 size={14} /> : <Save size={14} />}
          {saved ? '已保存' : '保存阈值'}
        </button>
      </div>

      <div>
        <h3 className="text-sm font-medium text-gray-700 mb-3">
          当前触发禁考学生（{bannedStudents.length} 人）
        </h3>
        {bannedStudents.length === 0 ? (
          <p className="text-sm text-gray-400">暂无学生触发禁考。</p>
        ) : (
          <div className="space-y-2">
            {bannedStudents.map((s) => (
              <div
                key={s.student_id}
                className="flex items-center justify-between px-3 py-2 bg-red-50 border border-red-100 rounded-lg"
              >
                <div>
                  <span className="text-sm font-medium text-gray-900">{s.real_name}</span>
                  <span className="ml-2 text-xs text-gray-500">{s.student_number}</span>
                  <span className="ml-2 text-xs text-red-600 font-medium">
                    出勤率 {Math.round(s.attendance_rate * 100)}%
                  </span>
                </div>
                <button
                  onClick={() => onLiftBan(s)}
                  className="text-xs text-blue-600 hover:text-blue-700 transition-colors"
                >
                  解除禁考
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

// ── Groups tab ────────────────────────────────────────────────────────────────
interface Group { id: string; name: string; member_count: number }

function GroupsTab({ sectionId }: { sectionId: string }) {
  const [groups, setGroups] = useState<Group[]>([])
  const [newName, setNewName] = useState('')
  const [creating, setCreating] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)

  async function handleCreate() {
    if (!newName.trim()) return
    setCreating(true)
    // Optimistic local add; backend endpoint would be POST /sections/{id}/groups
    const fakeGroup: Group = { id: `g-${Date.now()}`, name: newName.trim(), member_count: 0 }
    setGroups((g) => [...g, fakeGroup])
    setNewName('')
    setCreating(false)
  }

  function handleDisband(id: string) {
    setGroups((g) => g.filter((gr) => gr.id !== id))
    setConfirmDelete(null)
  }

  return (
    <div className="max-w-lg space-y-4">
      <div className="flex items-center gap-2">
        <input
          type="text"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="新小组名称"
          className="flex-1 border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
          onKeyDown={(e) => e.key === 'Enter' && handleCreate()}
        />
        <button
          onClick={handleCreate}
          disabled={creating || !newName.trim()}
          className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm rounded-md transition-colors"
        >
          创建小组
        </button>
      </div>

      {groups.length === 0 ? (
        <p className="text-sm text-gray-400">暂无学习小组。创建后可分配学生。</p>
      ) : (
        <div className="space-y-2">
          {groups.map((gr) => (
            <div
              key={gr.id}
              className="flex items-center justify-between px-4 py-3 border border-gray-200 rounded-lg"
            >
              <div>
                <span className="text-sm font-medium text-gray-900">{gr.name}</span>
                <span className="ml-2 text-xs text-gray-500">{gr.member_count} 人</span>
              </div>
              <button
                onClick={() => setConfirmDelete(gr.id)}
                className="flex items-center gap-1 text-xs text-gray-400 hover:text-red-600 transition-colors"
              >
                <Trash2 size={12} />
                解散
              </button>
            </div>
          ))}
        </div>
      )}

      <AnimatePresence>
        {confirmDelete && (
          <motion.div
            className="fixed inset-0 z-50 flex items-center justify-center"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <div className="absolute inset-0 bg-black/40" onClick={() => setConfirmDelete(null)} />
            <motion.div
              className="relative bg-white rounded-lg p-6 w-full max-w-[360px] mx-4 shadow-xl"
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
            >
              <p className="text-sm text-gray-700 mb-4">确认解散该小组？解散后不可恢复。</p>
              <div className="flex justify-end gap-3">
                <button
                  onClick={() => setConfirmDelete(null)}
                  className="px-3 py-1.5 text-sm text-gray-600 hover:text-gray-800 transition-colors"
                >
                  取消操作
                </button>
                <button
                  onClick={() => handleDisband(confirmDelete)}
                  className="px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white text-sm rounded-md transition-colors"
                >
                  确认解散
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

// ── Settings tab ──────────────────────────────────────────────────────────────
interface SettingsTabProps {
  section: Section
  onUpdated: (s: Section) => void
}

function SettingsTab({ section, onUpdated }: SettingsTabProps) {
  const [location, setLocation] = useState(section.location ?? section.classroom ?? '')
  const [maxCapacity, setMaxCapacity] = useState(section.max_enrollment)
  const [sectionCode, setSectionCode] = useState(section.section_code)
  const [slots, setSlots] = useState(
    (section.schedule ?? []).length
      ? (section.schedule ?? []).map((s) => ({ weekday: String(s.day_of_week), start: s.start_time, end: s.end_time }))
      : [{ weekday: '1', start: '08:00', end: '09:40' }]
  )
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [showCloseConfirm, setShowCloseConfirm] = useState(false)
  const [showCancelConfirm, setShowCancelConfirm] = useState(false)

  function updateSlot(idx: number, field: string, value: string) {
    setSlots((prev) => prev.map((s, i) => (i === idx ? { ...s, [field]: value } : s)))
  }

  async function handleSave() {
    setSaving(true)
    try {
      const locationVal = location.trim()
      const updated = await lmsApi.updateSection(section.section_id, {
        ...(locationVal ? { location: locationVal } : {}),
        max_enrollment: maxCapacity,
        schedule_json: slots.map((s) => ({
          day_of_week: Number(s.weekday),
          start_time: s.start,
          end_time: s.end,
        })),
      })
      onUpdated(updated)
      setSaved(true)
      setTimeout(() => setSaved(false), 2500)
    } finally {
      setSaving(false)
    }
  }

  async function handleClose() {
    await lmsApi.updateSection(section.section_id, { status: 'closed' })
    onUpdated({ ...section, status: 'closed' })
    setShowCloseConfirm(false)
  }

  async function handleCancel() {
    await lmsApi.updateSection(section.section_id, { status: 'cancelled' })
    onUpdated({ ...section, status: 'cancelled' })
    setShowCancelConfirm(false)
  }

  return (
    <div className="space-y-5 max-w-lg">
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">班级代码</label>
        <input
          type="text"
          value={sectionCode}
          onChange={(e) => setSectionCode(e.target.value)}
          className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
          readOnly
        />
        <p className="text-xs text-gray-400 mt-0.5">班级代码创建后不可修改</p>
      </div>

      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">教室</label>
        <input
          type="text"
          value={location}
          onChange={(e) => setLocation(e.target.value)}
          placeholder="如 理工楼 301"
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
                {['周一','周二','周三','周四','周五','周六','周日'].map((n, wi) => (
                  <option key={wi + 1} value={wi + 1}>{n}</option>
                ))}
              </select>
              <input type="time" value={slot.start} onChange={(e) => updateSlot(idx, 'start', e.target.value)}
                className="border border-gray-300 rounded-md px-2 py-1.5 text-sm focus:outline-none focus:border-blue-500 w-28" />
              <span className="text-gray-400 text-sm">–</span>
              <input type="time" value={slot.end} onChange={(e) => updateSlot(idx, 'end', e.target.value)}
                className="border border-gray-300 rounded-md px-2 py-1.5 text-sm focus:outline-none focus:border-blue-500 w-28" />
              {slots.length > 1 && (
                <button type="button" onClick={() => setSlots((p) => p.filter((_, i) => i !== idx))}
                  className="p-1 text-gray-400 hover:text-red-500 transition-colors" aria-label="删除">
                  <X size={14} />
                </button>
              )}
            </div>
          ))}
          <button type="button"
            onClick={() => setSlots((p) => [...p, { weekday: '1', start: '08:00', end: '09:40' }])}
            className="text-sm text-blue-600 hover:text-blue-700 transition-colors">
            + 添加时间段
          </button>
        </div>
      </div>

      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">人数上限</label>
        <input type="number" value={maxCapacity} onChange={(e) => setMaxCapacity(Number(e.target.value))}
          min={1} max={500}
          className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500" />
      </div>

      <div className="pt-2">
        <button
          onClick={handleSave}
          disabled={saving}
          aria-busy={saving}
          className="flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-medium rounded-md transition-colors"
        >
          {saved ? <CheckCircle2 size={14} /> : <Save size={14} />}
          {saving ? '保存中…' : saved ? '已保存' : '保存'}
        </button>
      </div>

      <div className="border-t border-gray-100 pt-4 space-y-3">
        <button
          onClick={() => setShowCloseConfirm(true)}
          className="block w-full text-left px-4 py-2.5 border border-orange-300 rounded-md text-sm text-orange-700 hover:bg-orange-50 transition-colors"
        >
          关闭班级（停止选班）
        </button>
        <button
          onClick={() => setShowCancelConfirm(true)}
          className="block w-full text-left px-4 py-2.5 border border-red-300 rounded-md text-sm text-red-600 hover:bg-red-50 transition-colors"
        >
          取消班级（不再开班）
        </button>
      </div>

      {/* Close confirm */}
      <AnimatePresence>
        {showCloseConfirm && (
          <motion.div className="fixed inset-0 z-50 flex items-center justify-center"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <div className="absolute inset-0 bg-black/40" onClick={() => setShowCloseConfirm(false)} />
            <motion.div className="relative bg-white rounded-lg p-6 w-full max-w-[400px] mx-4 shadow-xl"
              initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.96 }}>
              <p className="text-sm text-gray-700 mb-4">关闭班级后，选课窗口将关闭，已选课学生不受影响。</p>
              <div className="flex justify-end gap-3">
                <button onClick={() => setShowCloseConfirm(false)} className="px-3 py-1.5 text-sm text-gray-600 hover:text-gray-800">取消</button>
                <button onClick={handleClose} className="px-3 py-1.5 bg-orange-600 hover:bg-orange-700 text-white text-sm rounded-md">确认关闭</button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Cancel confirm */}
      <AnimatePresence>
        {showCancelConfirm && (
          <motion.div className="fixed inset-0 z-50 flex items-center justify-center"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <div className="absolute inset-0 bg-black/40" onClick={() => setShowCancelConfirm(false)} />
            <motion.div className="relative bg-white rounded-lg p-6 w-full max-w-[400px] mx-4 shadow-xl"
              initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.96 }}>
              <p className="text-sm text-gray-700 mb-1">取消班级是不可逆操作：</p>
              <ul className="text-sm text-gray-600 list-disc pl-4 mb-4 space-y-0.5">
                <li>所有已选课学生将收到取消通知</li>
                <li>出勤记录和提交记录保留，但班级不再运行</li>
              </ul>
              <div className="flex justify-end gap-3">
                <button onClick={() => setShowCancelConfirm(false)} className="px-3 py-1.5 text-sm text-gray-600 hover:text-gray-800">取消</button>
                <button onClick={handleCancel} className="px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white text-sm rounded-md">确认取消班级</button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

// ── Page ──────────────────────────────────────────────────────────────────────
export default function TeacherSectionDetailPage() {
  const params = useParams<{ courseId: string; sectionId: string }>()
  const { courseId, sectionId } = params
  const searchParams = useSearchParams()
  const router = useRouter()
  const reduced = useReducedMotion()

  const tabParam = (searchParams.get('tab') as Tab | null) ?? 'students'
  const [activeTab, setActiveTab] = useState<Tab>(tabParam)

  const [section, setSection] = useState<Section | null>(null)
  const [students, setStudents] = useState<SectionStudent[]>([])
  const [studentsLoading, setStudentsLoading] = useState(false)
  const [studentsPage, setStudentsPage] = useState(1)
  const [studentsTotal, setStudentsTotal] = useState(0)
  const [liftBanTarget, setLiftBanTarget] = useState<SectionStudent | null>(null)

  // Load section metadata
  const loadSection = useCallback(async () => {
    try {
      const s = await lmsApi.getSection(sectionId)
      setSection(s)
    } catch { /* empty */ }
  }, [sectionId])

  // Load students for current page
  const loadStudents = useCallback(async (page: number) => {
    setStudentsLoading(true)
    try {
      const res = await lmsApi.getSectionStudents(sectionId, { page, page_size: 25 })
      setStudents(res.data)
      setStudentsTotal(res.total)
    } catch { /* empty */ } finally {
      setStudentsLoading(false)
    }
  }, [sectionId])

  useEffect(() => { loadSection() }, [loadSection])
  useEffect(() => {
    if (activeTab === 'students') loadStudents(studentsPage)
  }, [activeTab, studentsPage, loadStudents])

  function handleTabChange(tab: Tab) {
    setActiveTab(tab)
    router.replace(`/teacher/courses/${courseId}/sections/${sectionId}?tab=${tab}`, { scroll: false })
  }

  function handleLiftBanConfirm(studentId: string) {
    setStudents((prev) =>
      prev.map((s) => s.student_id === studentId ? { ...s, is_exam_banned: false } : s)
    )
    setLiftBanTarget(null)
  }

  const bannedStudents = students.filter((s) => s.is_exam_banned)
  const threshold = section?.attendance_threshold ?? 0.75

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="max-w-5xl mx-auto px-6 py-8">
        {/* Breadcrumb */}
        <div className="text-sm text-gray-500 mb-1">
          <button onClick={() => router.push('/teacher/courses')} className="hover:text-gray-700 transition-colors">课程管理</button>
          <span className="mx-1.5">/</span>
          <button onClick={() => router.push(`/teacher/courses/${courseId}/sections`)} className="hover:text-gray-700 transition-colors">
            {section?.course_name ?? '班级管理'}
          </button>
          <span className="mx-1.5">/</span>
          <span className="text-gray-700">{section?.section_code ?? '班级详情'}</span>
        </div>

        <div className="flex items-start justify-between mb-6">
          <div>
            <h1 className="text-xl font-semibold text-gray-900">{section?.section_code ?? '...'}</h1>
            {section && (
              <p className="text-sm text-gray-500 mt-0.5">
                {formatSchedule(section.schedule ?? [])}
                {section.location ? ` · ${section.location}` : ''}
                {' · '}
                {section.current_enrollment} / {section.max_enrollment} 人
              </p>
            )}
          </div>
          <button
            onClick={() => router.push(`/teacher/courses/${courseId}/sections/${sectionId}/attendance`)}
            className="flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-md transition-colors"
          >
            记录出勤
          </button>
        </div>

        {/* Tab bar */}
        <div className="flex border-b border-gray-200 mb-6 gap-0">
          {TABS.map(({ id, label, Icon }) => (
            <button
              key={id}
              onClick={() => handleTabChange(id)}
              className={`flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
                activeTab === id
                  ? 'border-blue-600 text-blue-600'
                  : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
              }`}
            >
              <Icon size={14} />
              {label}
            </button>
          ))}
        </div>

        {/* Tab content */}
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={activeTab}
            initial={reduced ? {} : { opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduced ? {} : { opacity: 0, y: -4 }}
            transition={reduced ? { duration: 0 } : TWEEN}
          >
            {activeTab === 'students' && (
              <StudentsTab
                sectionId={sectionId}
                threshold={threshold}
                students={students}
                loading={studentsLoading}
                page={studentsPage}
                total={studentsTotal}
                onPageChange={(p) => setStudentsPage(p)}
                onLiftBan={(s) => setLiftBanTarget(s)}
              />
            )}
            {activeTab === 'attendance' && section && (
              <AttendanceTab
                section={section}
                bannedStudents={bannedStudents}
                onThresholdSave={(t) => setSection((prev) => prev ? { ...prev, attendance_threshold: t } : prev)}
                onLiftBan={(s) => setLiftBanTarget(s)}
              />
            )}
            {activeTab === 'groups' && (
              <GroupsTab sectionId={sectionId} />
            )}
            {activeTab === 'settings' && section && (
              <SettingsTab
                section={section}
                onUpdated={(s) => setSection(s)}
              />
            )}
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Lift-ban modal */}
      <AnimatePresence>
        {liftBanTarget && (
          <LiftBanModal
            student={liftBanTarget}
            onClose={() => setLiftBanTarget(null)}
            onLifted={handleLiftBanConfirm}
          />
        )}
      </AnimatePresence>
    </div>
  )
}

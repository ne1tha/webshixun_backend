'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { useUserStore } from '@/lib/store/userStore'
import { lmsApi } from '@/lib/api/lms'
import type { Course } from '@/lib/types/lms'
import Link from 'next/link'
import { formatDateShort, formatAbsolute } from '@/lib/utils/date'
import { StudentAvatar } from '@/components/ui/StudentAvatar'

// ─── Types ────────────────────────────────────────────────────────────────────

interface AdminStats {
  user_count: number
  course_count: number
  resource_count: number
  weekly_active: number
  weekly_xapi_events?: number
}

type ServiceStatus = 'up' | 'down' | 'checking'

type UserRole = 'student' | 'teacher' | 'admin'
type UserAccountStatus = 'active' | 'locked' | 'deleted'

interface AdminUser {
  id: string
  name: string
  email: string
  role: UserRole
  status: UserAccountStatus
  registered_at: string
  last_active_at: string | null
  locked_reason?: string | null
}

interface AuditEntry {
  id: string
  timestamp: string
  action: string
  admin_name: string
  detail: string
}

type TabKey = 'overview' | 'users'

const HEALTH_ENDPOINTS = [
  { name: 'lms-core', url: '/api/lms/health' },
  { name: 'ai-tutor', url: '/api/ai-tutor/health' },
  { name: 'community', url: '/api/community/health' },
  { name: 'kg-service', url: '/api/kg/health' },
] as const

const ROLE_LABEL: Record<UserRole, string> = {
  student: '学生',
  teacher: '教师',
  admin: '管理员',
}

const ROLE_BADGE_CLASS: Record<UserRole, string> = {
  student: 'bg-blue-50 text-blue-700 border border-blue-200',
  teacher: 'bg-purple-50 text-purple-700 border border-purple-200',
  admin: 'bg-orange-50 text-orange-700 border border-orange-200',
}

const STATUS_BADGE_CLASS: Record<UserAccountStatus, string> = {
  active: 'bg-green-50 text-green-700 border border-green-200',
  locked: 'bg-red-50 text-red-700 border border-red-200',
  deleted: 'bg-gray-100 text-gray-400 border border-gray-200',
}

const STATUS_LABEL: Record<UserAccountStatus, string> = {
  active: '正常',
  locked: '已禁用',
  deleted: '已删除',
}

const PAGE_SIZE = 20

// ─── Batch import panel ───────────────────────────────────────────────────────

function BatchImportPanel({ courses }: { courses: Course[] }) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [selectedCourse, setSelectedCourse] = useState<string>('')
  const [file, setFile] = useState<File | null>(null)
  const [state, setState] = useState<'idle' | 'loading' | 'success' | 'error'>('idle')
  const [result, setResult] = useState<{ imported_count: number; failed_rows: Array<{ row: number; reason: string }> } | null>(null)
  const [errMsg, setErrMsg] = useState<string | null>(null)

  useEffect(() => {
    if (courses[0] && !selectedCourse) setSelectedCourse(courses[0].id)
  }, [courses, selectedCourse])

  const handleSubmit = useCallback(async (e: React.FormEvent) => {
    e.preventDefault()
    if (!file || !selectedCourse) return
    setState('loading')
    setResult(null)
    setErrMsg(null)
    try {
      const data = await lmsApi.batchImportStudents(selectedCourse, file)
      setResult(data)
      setState('success')
      if (fileRef.current) fileRef.current.value = ''
      setFile(null)
    } catch (err) {
      const e = err as { status?: number }
      if (e?.status === 422) setErrMsg('文件格式不支持，仅接受 CSV（.csv）')
      else if (e?.status === 400) setErrMsg('CSV 格式错误或缺少必填列（student_id / name / email / grade）')
      else setErrMsg('导入失败，请稍后重试')
      setState('error')
    }
  }, [file, selectedCourse])

  return (
    <div className="rounded-lg border bg-white shadow-sm overflow-hidden">
      <div className="border-b px-4 py-3 flex items-center justify-between gap-3">
        <h2 className="text-sm font-medium text-gray-700">批量导入学生（CSV）</h2>
        <a
          href="data:text/csv;charset=utf-8,%EF%BB%BFstudent_id%2Cname%2Cemail%2Cgrade%0A"
          download="batch_import_template.csv"
          className="text-xs text-orange-600 hover:underline"
        >
          下载模板
        </a>
      </div>
      <form onSubmit={handleSubmit} className="p-4 flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="import-course" className="mb-1 block text-xs text-gray-600">
              目标课程 <span aria-hidden="true" className="text-red-500">*</span>
            </label>
            <select
              id="import-course"
              value={selectedCourse}
              onChange={(e) => setSelectedCourse(e.target.value)}
              required
              className="w-full rounded-md border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
            >
              <option value="" disabled>选择课程</option>
              {courses.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="import-file" className="mb-1 block text-xs text-gray-600">
              CSV 文件 <span aria-hidden="true" className="text-red-500">*</span>
              <span className="ml-1 text-gray-400">（字段：student_id, name, email, grade）</span>
            </label>
            <input
              id="import-file"
              ref={fileRef}
              type="file"
              accept=".csv,text/csv"
              required
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="w-full rounded-md border px-3 py-2 text-sm file:mr-3 file:rounded file:border-0 file:bg-orange-50 file:px-2 file:py-1 file:text-xs file:font-medium file:text-orange-700 focus:outline-none focus:ring-2 focus:ring-orange-500"
            />
          </div>
        </div>
        {errMsg && (
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{errMsg}</p>
        )}
        {state === 'success' && result && (
          <div className="rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-xs text-green-700">
            <p>成功导入 <strong>{result.imported_count}</strong> 名学生。</p>
            {result.failed_rows.length > 0 && (
              <details className="mt-1">
                <summary className="cursor-pointer text-amber-700 hover:underline">
                  {result.failed_rows.length} 行导入失败（点击展开）
                </summary>
                <ul className="mt-1 list-disc pl-4">
                  {result.failed_rows.map((r) => (
                    <li key={r.row} className="text-amber-700">第 {r.row} 行：{r.reason}</li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}
        <button
          type="submit"
          disabled={state === 'loading' || !file || !selectedCourse}
          className="self-start flex items-center gap-2 rounded-lg bg-orange-500 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-600 disabled:cursor-not-allowed disabled:opacity-60 transition-colors"
        >
          {state === 'loading' && (
            <span className="h-3.5 w-3.5 rounded-full border-2 border-white border-t-transparent animate-spin" aria-hidden="true" />
          )}
          {state === 'loading' ? '导入中…' : '开始导入'}
        </button>
      </form>
    </div>
  )
}

// ─── Edit role modal ─────────────────────────────────────────────────────────

interface EditRoleModalProps {
  user: AdminUser
  onClose: () => void
  onUpdated: () => void
}

function EditRoleModal({ user, onClose, onUpdated }: EditRoleModalProps) {
  const [role, setRole] = useState<UserRole>(user.role)
  const [state, setState] = useState<'idle' | 'loading' | 'error'>('idle')
  const [errMsg, setErrMsg] = useState<string | null>(null)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setState('loading')
    setErrMsg(null)
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(user.id)}/role`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ role }),
      })
      if (!res.ok) {
        await res.json().catch(() => ({}))
        const ROLE_ERROR_MAP: Record<number, string> = {
          403: '权限不足，无法修改该用户角色',
          404: '用户不存在，请刷新后重试',
          422: '角色值无效，请检查输入',
        }
        throw new Error(ROLE_ERROR_MAP[res.status] ?? '角色修改失败，请稍后重试')
      }
      onUpdated()
      onClose()
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : '操作失败')
      setState('error')
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onClick={onClose}>
      <div className="w-full max-w-sm rounded-xl bg-white shadow-xl p-6" onClick={(e) => e.stopPropagation()}>
        <h3 className="mb-4 text-base font-semibold text-gray-900">编辑角色</h3>
        <p className="mb-3 text-sm text-gray-500">{user.name}（{user.email}）</p>
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as UserRole)}
            className="w-full rounded-md border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
          >
            <option value="student">学生</option>
            <option value="teacher">教师</option>
            <option value="admin">管理员</option>
          </select>
          {errMsg && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{errMsg}</p>}
          <div className="flex gap-2 justify-end">
            <button type="button" onClick={onClose} className="rounded-lg border border-gray-300 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50">取消</button>
            <button type="submit" disabled={state === 'loading'} className="flex items-center gap-2 rounded-lg bg-orange-500 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-600 disabled:opacity-60">
              {state === 'loading' && <span className="h-3.5 w-3.5 rounded-full border-2 border-white border-t-transparent animate-spin" aria-hidden="true" />}
              确认
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

// ─── Audit log side panel ────────────────────────────────────────────────────

interface AuditLogPanelProps {
  user: AdminUser
  onClose: () => void
}

function AuditLogPanel({ user, onClose }: AuditLogPanelProps) {
  const [entries, setEntries] = useState<AuditEntry[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    async function load() {
      try {
        const res = await fetch(`/api/admin/audit-log?user_id=${encodeURIComponent(user.id)}&limit=20`, { credentials: 'include' })
        if (res.ok) {
          const data = await res.json() as { entries?: AuditEntry[] }
          setEntries(data.entries ?? [])
        }
      } finally {
        setLoading(false)
      }
    }
    void load()
  }, [user.id])

  return (
    <motion.div
      className="fixed inset-0 z-40"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
    >
      <div className="absolute inset-0 bg-black/20" onClick={onClose} />
      <motion.aside
        className="absolute right-0 top-0 h-full w-full max-w-sm bg-white shadow-2xl flex flex-col"
        initial={{ x: 400 }}
        animate={{ x: 0 }}
        exit={{ x: 400 }}
        transition={{ type: 'tween', duration: 0.22, ease: 'easeOut' }}
      >
        <div className="border-b px-4 py-4 flex items-center justify-between">
          <div>
            <p className="text-sm font-semibold text-gray-900">审计日志</p>
            <p className="text-xs text-gray-500 mt-0.5">{user.name}（{user.email}）</p>
          </div>
          <button
            onClick={onClose}
            className="rounded-md p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-600 transition-colors"
            aria-label="关闭审计日志"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
        <div className="flex-1 overflow-y-auto">
          {loading && (
            <div className="flex items-center justify-center py-12">
              <span className="h-5 w-5 rounded-full border-2 border-orange-400 border-t-transparent animate-spin" aria-label="加载中" />
            </div>
          )}
          {!loading && entries.length === 0 && (
            <div className="px-4 py-12 text-center text-sm text-gray-400">
              <p className="font-medium">暂无操作记录</p>
              <p className="mt-1 text-xs">该用户尚无管理员操作历史</p>
            </div>
          )}
          {!loading && entries.length > 0 && (
            <ul className="divide-y">
              {entries.map((entry) => (
                <li key={entry.id} className="px-4 py-3">
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-xs font-medium text-gray-800">{entry.action}</span>
                    <time className="shrink-0 text-xs text-gray-400">{formatDateShort(entry.timestamp, true)}</time>
                  </div>
                  <p className="mt-0.5 text-xs text-gray-500">{entry.detail}</p>
                  <p className="mt-0.5 text-xs text-gray-400">由 {entry.admin_name} 操作</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </motion.aside>
    </motion.div>
  )
}

// ─── Confirm modal ────────────────────────────────────────────────────────────

interface ConfirmModalProps {
  title: string
  description: React.ReactNode
  confirmLabel?: string
  confirmClass?: string
  confirmDisabled?: boolean
  onConfirm: () => void
  onCancel: () => void
  children?: React.ReactNode
}

function ConfirmModal({ title, description, confirmLabel = '确认', confirmClass, confirmDisabled, onConfirm, onCancel, children }: ConfirmModalProps) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onClick={onCancel}>
      <div
        className="w-full max-w-sm rounded-xl bg-white shadow-xl p-6 flex flex-col gap-4"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="text-base font-semibold text-gray-900">{title}</h3>
        <div className="text-sm text-gray-600">{description}</div>
        {children}
        <div className="flex gap-2 justify-end">
          <button
            onClick={onCancel}
            className="rounded-lg border border-gray-300 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50 transition-colors"
          >
            取消
          </button>
          <button
            onClick={onConfirm}
            disabled={confirmDisabled}
            className={[
              confirmClass ?? 'rounded-lg bg-orange-500 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-600 transition-colors',
              confirmDisabled ? 'opacity-40 cursor-not-allowed' : '',
            ].join(' ').trim()}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Add user modal ───────────────────────────────────────────────────────────

interface AddUserModalProps {
  onClose: () => void
  onCreated: () => void
}

function AddUserModal({ onClose, onCreated }: AddUserModalProps) {
  const [form, setForm] = useState({ name: '', email: '', role: 'student' as UserRole, password: '' })
  const [sendEmail, setSendEmail] = useState(false)
  const [state, setState] = useState<'idle' | 'loading' | 'error'>('idle')
  const [errMsg, setErrMsg] = useState<string | null>(null)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setState('loading')
    setErrMsg(null)
    try {
      const res = await fetch('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ ...form, send_verification_email: sendEmail }),
      })
      if (!res.ok) {
        await res.json().catch(() => ({}))
        const CREATE_ERROR_MAP: Record<number, string> = {
          400: '输入信息有误，请检查后重试',
          409: '该邮箱已被注册，请使用其他邮箱',
          422: '请求格式有误，请检查所填信息是否完整',
        }
        throw new Error(CREATE_ERROR_MAP[res.status] ?? '用户创建失败，请稍后重试')
      }
      onCreated()
      onClose()
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : '创建失败，请稍后重试')
      setState('error')
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onClick={onClose}>
      <div
        className="w-full max-w-md rounded-xl bg-white shadow-xl p-6 flex flex-col gap-4"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="text-base font-semibold text-gray-900">添加用户</h3>
        <form onSubmit={handleSubmit} className="flex flex-col gap-3">
          <div>
            <label className="mb-1 block text-xs text-gray-600">姓名 <span className="text-red-500">*</span></label>
            <input
              required
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              className="w-full rounded-md border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
              placeholder="请输入姓名"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-gray-600">邮箱 <span className="text-red-500">*</span></label>
            <input
              required
              type="email"
              value={form.email}
              onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
              className="w-full rounded-md border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
              placeholder="user@example.com"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-gray-600">角色 <span className="text-red-500">*</span></label>
            <select
              value={form.role}
              onChange={(e) => setForm((f) => ({ ...f, role: e.target.value as UserRole }))}
              className="w-full rounded-md border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
            >
              <option value="student">学生</option>
              <option value="teacher">教师</option>
              <option value="admin">管理员</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs text-gray-600">初始密码 <span className="text-red-500">*</span></label>
            <input
              required
              type="password"
              value={form.password}
              onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
              className="w-full rounded-md border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
              minLength={8}
            />
            <p className="mt-0.5 text-xs text-gray-400">至少 8 位字符</p>
          </div>
          <label className="flex items-center gap-2 text-sm text-gray-600 cursor-pointer">
            <input
              type="checkbox"
              checked={sendEmail}
              onChange={(e) => setSendEmail(e.target.checked)}
              className="h-4 w-4 rounded border-gray-300 text-orange-500 focus:ring-orange-500"
            />
            发送验证邮件
          </label>
          {errMsg && (
            <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{errMsg}</p>
          )}
          <div className="flex gap-2 justify-end pt-1">
            <button type="button" onClick={onClose} className="rounded-lg border border-gray-300 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50 transition-colors">
              取消
            </button>
            <button
              type="submit"
              disabled={state === 'loading'}
              className="flex items-center gap-2 rounded-lg bg-orange-500 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-600 disabled:opacity-60 transition-colors"
            >
              {state === 'loading' && (
                <span className="h-3.5 w-3.5 rounded-full border-2 border-white border-t-transparent animate-spin" aria-hidden="true" />
              )}
              创建
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

// ─── Row actions kebab menu ───────────────────────────────────────────────────

type ModalState =
  | { type: 'none' }
  | { type: 'editRole'; user: AdminUser }
  | { type: 'lockConfirm'; user: AdminUser }
  | { type: 'unlockConfirm'; user: AdminUser }
  | { type: 'resetPassword'; user: AdminUser }
  | { type: 'deleteConfirm'; user: AdminUser }
  | { type: 'auditLog'; user: AdminUser }
  | { type: 'addUser' }
  | { type: 'bulkLock'; count: number }
  | { type: 'bulkDelete'; count: number }
  | { type: 'resetPasswordResult'; tempPassword: string }

interface KebabMenuProps {
  user: AdminUser
  onAction: (action: string, user: AdminUser) => void
}

function KebabMenu({ user, onAction }: KebabMenuProps) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    if (open) document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [open])

  if (user.status === 'deleted') return null

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((v) => !v)}
        className="rounded-md p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600 transition-colors"
        aria-label="操作菜单"
      >
        <svg className="h-4 w-4" fill="currentColor" viewBox="0 0 24 24">
          <circle cx="5" cy="12" r="1.5" /><circle cx="12" cy="12" r="1.5" /><circle cx="19" cy="12" r="1.5" />
        </svg>
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.12 }}
            className="absolute right-0 z-30 mt-1 w-40 rounded-lg border bg-white shadow-lg py-1"
          >
            {[
              { action: 'editRole', label: '编辑角色' },
              { action: user.status === 'locked' ? 'unlockConfirm' : 'lockConfirm', label: user.status === 'locked' ? '启用账号' : '禁用账号' },
              { action: 'resetPassword', label: '重置密码' },
              { action: 'deleteConfirm', label: '删除' },
              { action: 'auditLog', label: '查看审计日志' },
            ].map(({ action, label }) => (
              <button
                key={action}
                onClick={() => { setOpen(false); onAction(action, user) }}
                className={`w-full px-4 py-2 text-left text-sm hover:bg-gray-50 transition-colors ${
                  action === 'deleteConfirm' ? 'text-red-600 hover:bg-red-50' : 'text-gray-700'
                }`}
              >
                {label}
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

// ─── Sort helpers ─────────────────────────────────────────────────────────────

type SortKey = 'name' | 'email' | 'role' | 'status' | 'registered_at' | 'last_active_at'
type SortDir = 'asc' | 'desc'

function sortUsers(users: AdminUser[], key: SortKey, dir: SortDir): AdminUser[] {
  const sorted = [...users].sort((a, b) => {
    let cmp = 0
    switch (key) {
      case 'name':
        cmp = a.name.localeCompare(b.name, 'zh-CN')
        break
      case 'email':
        cmp = a.email.localeCompare(b.email)
        break
      case 'role': {
        const roleOrder: Record<UserRole, number> = { admin: 3, teacher: 2, student: 1 }
        cmp = roleOrder[a.role] - roleOrder[b.role]
        break
      }
      case 'status': {
        const statusOrder: Record<UserAccountStatus, number> = { active: 3, locked: 2, deleted: 1 }
        cmp = statusOrder[a.status] - statusOrder[b.status]
        break
      }
      case 'registered_at':
        cmp = new Date(a.registered_at).getTime() - new Date(b.registered_at).getTime()
        break
      case 'last_active_at':
        cmp = (a.last_active_at ? new Date(a.last_active_at).getTime() : 0)
          - (b.last_active_at ? new Date(b.last_active_at).getTime() : 0)
        break
    }
    return dir === 'asc' ? cmp : -cmp
  })
  return sorted
}

// ─── Sortable header button ────────────────────────────────────────────────────
function SortableHeader({
  label,
  sortKey,
  current,
  dir,
  onSort,
}: {
  label: string
  sortKey: SortKey
  current: SortKey
  dir: SortDir
  onSort: (k: SortKey) => void
}) {
  const active = sortKey === current
  return (
    <button
      type="button"
      onClick={() => onSort(sortKey)}
      className={`flex items-center gap-1 text-xs font-medium transition-colors ${
        active ? 'text-orange-600' : 'text-gray-500 hover:text-gray-700'
      }`}
      aria-sort={active ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'}
    >
      {label}
      {active && (
        <span aria-hidden="true" className="text-orange-400">
          {dir === 'asc' ? '↑' : '↓'}
        </span>
      )}
    </button>
  )
}

// ─── User management tab ──────────────────────────────────────────────────────

function UserManagementTab() {
  const [users, setUsers] = useState<AdminUser[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [roleFilter, setRoleFilter] = useState<'' | UserRole>('')
  const [statusFilter, setStatusFilter] = useState<'' | UserAccountStatus>('')
  const [sortKey, setSortKey] = useState<SortKey>('registered_at')
  const [sortDir, setSortDir] = useState<SortDir>('desc')
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [modal, setModal] = useState<ModalState>({ type: 'none' })
  const [lockReason, setLockReason] = useState('')
  const [deleteEmailInput, setDeleteEmailInput] = useState('')
  const [adminToast, setAdminToast] = useState<{ msg: string; variant: 'success' | 'error' } | null>(null)
  const adminToastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const showAdminToast = useCallback((msg: string, variant: 'success' | 'error' = 'success') => {
    if (adminToastTimer.current) clearTimeout(adminToastTimer.current)
    setAdminToast({ msg, variant })
    adminToastTimer.current = setTimeout(() => setAdminToast(null), 3500)
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/admin/users', { credentials: 'include' })
      if (res.ok) {
        const data = await res.json() as { users?: AdminUser[] }
        setUsers(data.users ?? [])
      }
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void load() }, [load])

  const handleSort = useCallback((key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => d === 'asc' ? 'desc' : 'asc')
    } else {
      setSortKey(key)
      // Default sort direction: desc for dates, asc for text
      setSortDir(key === 'registered_at' || key === 'last_active_at' ? 'desc' : 'asc')
    }
  }, [sortKey])

  const filtered = users.filter((u) => {
    const q = search.toLowerCase()
    const matchSearch = !q || u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q)
    const matchRole = !roleFilter || u.role === roleFilter
    const matchStatus = !statusFilter || u.status === statusFilter
    return matchSearch && matchRole && matchStatus
  })

  const sorted = sortUsers(filtered, sortKey, sortDir)

  const totalPages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE))
  const paginated = sorted.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)

  const allPageSelected = paginated.length > 0 && paginated.every((u) => selected.has(u.id))

  function toggleSelectAll() {
    if (allPageSelected) {
      setSelected((prev) => {
        const next = new Set(prev)
        paginated.forEach((u) => next.delete(u.id))
        return next
      })
    } else {
      setSelected((prev) => {
        const next = new Set(prev)
        paginated.forEach((u) => next.add(u.id))
        return next
      })
    }
  }

  function handleAction(action: string, user: AdminUser) {
    if (action === 'editRole') setModal({ type: 'editRole', user })
    else if (action === 'lockConfirm') setModal({ type: 'lockConfirm', user })
    else if (action === 'unlockConfirm') setModal({ type: 'unlockConfirm', user })
    else if (action === 'resetPassword') setModal({ type: 'resetPassword', user })
    else if (action === 'deleteConfirm') setModal({ type: 'deleteConfirm', user })
    else if (action === 'auditLog') setModal({ type: 'auditLog', user })
  }

  async function handleLock(user: AdminUser, reason: string) {
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(user.id)}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ action: 'lock', reason }),
      })
      if (!res.ok) throw new Error(res.statusText)
      showAdminToast(`已禁用账号：${user.name}`, 'success')
    } catch {
      showAdminToast('禁用失败，请重试', 'error')
    }
    setModal({ type: 'none' })
    setLockReason('')
    void load()
  }

  async function handleUnlock(user: AdminUser) {
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(user.id)}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ action: 'unlock' }),
      })
      if (!res.ok) throw new Error(res.statusText)
      showAdminToast(`已启用账号：${user.name}`, 'success')
    } catch {
      showAdminToast('启用失败，请重试', 'error')
    }
    setModal({ type: 'none' })
    void load()
  }

  async function handleResetPassword(user: AdminUser) {
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(user.id)}/reset-password`, {
        method: 'POST',
        credentials: 'include',
      })
      if (res.ok) {
        const data = await res.json() as { temp_password?: string }
        setModal({ type: 'resetPasswordResult', tempPassword: data.temp_password ?? '（请查看后台日志）' })
      } else {
        showAdminToast('密码重置失败，请重试', 'error')
        setModal({ type: 'none' })
      }
    } catch {
      showAdminToast('密码重置失败，请重试', 'error')
      setModal({ type: 'none' })
    }
    void load()
  }

  async function handleDelete(user: AdminUser) {
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(user.id)}`, {
        method: 'DELETE',
        credentials: 'include',
      })
      if (!res.ok) throw new Error(res.statusText)
      showAdminToast(`已删除账号：${user.email}`, 'success')
    } catch {
      showAdminToast('删除失败，请重试', 'error')
    }
    setModal({ type: 'none' })
    setDeleteEmailInput('')
    void load()
  }

  async function handleBulkLock() {
    const ids = [...selected]
    const results = await Promise.allSettled(ids.map((id) =>
      fetch(`/api/admin/users/${encodeURIComponent(id)}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ action: 'lock', reason: '批量禁用' }),
      })
    ))
    const failed = results.filter((r) => r.status === 'rejected' || (r.status === 'fulfilled' && !r.value.ok)).length
    if (failed === 0) {
      showAdminToast(`已禁用 ${ids.length} 名用户`, 'success')
    } else {
      showAdminToast(`完成，${failed} 个操作失败，请刷新检查`, 'error')
    }
    setSelected(new Set())
    setModal({ type: 'none' })
    void load()
  }

  async function handleBulkDelete() {
    const ids = [...selected]
    const results = await Promise.allSettled(ids.map((id) =>
      fetch(`/api/admin/users/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        credentials: 'include',
      })
    ))
    const failed = results.filter((r) => r.status === 'rejected' || (r.status === 'fulfilled' && !r.value.ok)).length
    if (failed === 0) {
      showAdminToast(`已删除 ${ids.length} 名用户`, 'success')
    } else {
      showAdminToast(`完成，${failed} 个操作失败，请刷新检查`, 'error')
    }
    setSelected(new Set())
    setModal({ type: 'none' })
    void load()
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-3">
        <input
          type="search"
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1) }}
          placeholder="搜索姓名或邮箱…"
          className="flex-1 min-w-[200px] rounded-md border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
        />
        <button
          onClick={() => setModal({ type: 'addUser' })}
          className="ml-auto flex items-center gap-1.5 rounded-lg bg-orange-500 px-3 py-2 text-sm font-semibold text-white hover:bg-orange-600 transition-colors"
        >
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
          </svg>
          添加用户
        </button>
      </div>

      {/* Filter chips */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-gray-500">筛选：</span>
        {/* Role filter chips */}
        {(['student', 'teacher', 'admin'] as const).map((role) => (
          <button
            key={role}
            type="button"
            onClick={() => {
              setRoleFilter((prev) => prev === role ? '' : role)
              setPage(1)
            }}
            className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
              roleFilter === role
                ? 'border-orange-500 bg-orange-50 text-orange-700'
                : 'border-gray-300 bg-white text-gray-600 hover:border-gray-400'
            }`}
          >
            {ROLE_LABEL[role]}
            {roleFilter === role && (
              <span className="ml-1" aria-hidden="true">×</span>
            )}
          </button>
        ))}
        <span className="text-gray-300" aria-hidden="true">|</span>
        {/* Status filter chips */}
        {(['active', 'locked', 'deleted'] as const).map((status) => (
          <button
            key={status}
            type="button"
            onClick={() => {
              setStatusFilter((prev) => prev === status ? '' : status)
              setPage(1)
            }}
            className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
              statusFilter === status
                ? 'border-orange-500 bg-orange-50 text-orange-700'
                : 'border-gray-300 bg-white text-gray-600 hover:border-gray-400'
            }`}
          >
            {STATUS_LABEL[status]}
            {statusFilter === status && (
              <span className="ml-1" aria-hidden="true">×</span>
            )}
          </button>
        ))}
        {(roleFilter || statusFilter) && (
          <>
            <span className="text-gray-300" aria-hidden="true">|</span>
            <button
              type="button"
              onClick={() => {
                setRoleFilter('')
                setStatusFilter('')
                setPage(1)
              }}
              className="text-xs text-gray-500 hover:text-gray-700 underline"
            >
              清除筛选
            </button>
          </>
        )}
      </div>

      {/* Bulk action bar */}
      <AnimatePresence>
        {selected.size > 0 && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.15 }}
            className="flex items-center gap-3 rounded-lg border border-orange-200 bg-orange-50 px-4 py-2.5"
          >
            <span className="text-sm text-orange-700">已选 <strong>{selected.size}</strong> 名用户</span>
            <button
              onClick={() => setModal({ type: 'bulkLock', count: selected.size })}
              className="rounded-md border border-orange-300 px-3 py-1.5 text-xs font-medium text-orange-700 hover:bg-orange-100 transition-colors"
            >
              批量禁用
            </button>
            <button
              onClick={() => setModal({ type: 'bulkDelete', count: selected.size })}
              className="rounded-md border border-red-300 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 transition-colors"
            >
              批量删除
            </button>
            <button
              onClick={() => setSelected(new Set())}
              className="ml-auto text-xs text-gray-500 hover:text-gray-700"
            >
              取消选择
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Table */}
      <div className="rounded-lg border bg-white shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b bg-gray-50 text-gray-500">
              <tr>
                <th className="w-10 px-4 py-3">
                  <input
                    type="checkbox"
                    checked={allPageSelected}
                    onChange={toggleSelectAll}
                    className="h-4 w-4 rounded border-gray-300 text-orange-500 focus:ring-orange-500"
                    aria-label="全选本页"
                  />
                </th>
                <th className="px-4 py-3 text-left">
                  <SortableHeader label="姓名" sortKey="name" current={sortKey} dir={sortDir} onSort={handleSort} />
                </th>
                <th className="px-4 py-3 text-left">
                  <SortableHeader label="角色" sortKey="role" current={sortKey} dir={sortDir} onSort={handleSort} />
                </th>
                <th className="px-4 py-3 text-left">
                  <SortableHeader label="状态" sortKey="status" current={sortKey} dir={sortDir} onSort={handleSort} />
                </th>
                <th className="px-4 py-3 text-left">
                  <SortableHeader label="注册时间" sortKey="registered_at" current={sortKey} dir={sortDir} onSort={handleSort} />
                </th>
                <th className="px-4 py-3 text-left hidden lg:table-cell">
                  <SortableHeader label="最近活跃" sortKey="last_active_at" current={sortKey} dir={sortDir} onSort={handleSort} />
                </th>
                <th className="px-4 py-3 text-right font-medium text-xs">操作</th>
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-gray-400 text-xs">
                    <span className="inline-block h-4 w-4 rounded-full border-2 border-orange-400 border-t-transparent animate-spin" aria-label="加载中" />
                  </td>
                </tr>
              )}
              {!loading && paginated.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-sm text-gray-400">
                    {sorted.length === 0 && users.length > 0 ? '没有符合筛选条件的用户' : '暂无用户数据'}
                  </td>
                </tr>
              )}
              {!loading && paginated.map((u) => (
                <tr
                  key={u.id}
                  className={`border-b last:border-0 transition-colors ${
                    u.status === 'deleted'
                      ? 'opacity-50 bg-gray-50'
                      : u.status === 'locked'
                      ? 'bg-red-50/30'
                      : 'hover:bg-gray-50/50'
                  }`}
                >
                  <td className="px-4 py-3">
                    {u.status !== 'deleted' && (
                      <input
                        type="checkbox"
                        checked={selected.has(u.id)}
                        onChange={() => setSelected((prev) => {
                          const next = new Set(prev)
                          next.has(u.id) ? next.delete(u.id) : next.add(u.id)
                          return next
                        })}
                        className="h-4 w-4 rounded border-gray-300 text-orange-500 focus:ring-orange-500"
                        aria-label={`选择 ${u.name}`}
                      />
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <StudentAvatar studentId={u.id} name={u.name} size={32} />
                      <div className="min-w-0">
                        <p className={`font-medium text-gray-900 ${u.status === 'deleted' ? 'line-through' : ''}`}>{u.name}</p>
                        <p className="text-xs text-gray-500 truncate">{u.email}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${ROLE_BADGE_CLASS[u.role]}`}>
                      {ROLE_LABEL[u.role]}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1.5">
                      <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_BADGE_CLASS[u.status]}`}>
                        <span className={`h-1.5 w-1.5 rounded-full ${u.status === 'active' ? 'bg-green-500' : u.status === 'locked' ? 'bg-red-500' : 'bg-gray-400'}`} />
                        {STATUS_LABEL[u.status]}
                      </span>
                      {u.status === 'locked' && u.locked_reason && (
                        <span
                          title={u.locked_reason}
                          className="cursor-help text-red-400"
                          aria-label={`禁用原因：${u.locked_reason}`}
                        >
                          <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
                          </svg>
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs text-gray-500">
                    {formatAbsolute(u.registered_at)}
                  </td>
                  <td className="px-4 py-3 text-xs text-gray-500 hidden lg:table-cell">
                    {u.last_active_at ? formatAbsolute(u.last_active_at) : <span className="text-gray-300">—</span>}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <KebabMenu user={u} onAction={handleAction} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {!loading && sorted.length > PAGE_SIZE && (
          <div className="border-t px-4 py-3 flex items-center justify-between text-sm text-gray-600">
            <span className="text-xs">第 {page} 页 / 共 {totalPages} 页（{sorted.length} 条）</span>
            <div className="flex gap-1">
              <button
                disabled={page === 1}
                onClick={() => setPage((p) => p - 1)}
                className="rounded-md border px-3 py-1.5 text-xs hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                上一页
              </button>
              <button
                disabled={page === totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="rounded-md border px-3 py-1.5 text-xs hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                下一页
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Modals */}
      <AnimatePresence>
        {modal.type === 'addUser' && (
          <AddUserModal onClose={() => setModal({ type: 'none' })} onCreated={() => void load()} />
        )}
        {modal.type === 'editRole' && (
          <EditRoleModal user={modal.user} onClose={() => setModal({ type: 'none' })} onUpdated={() => void load()} />
        )}
        {modal.type === 'lockConfirm' && (
          <ConfirmModal
            title="禁用账号"
            description={`确定要禁用 ${modal.user.name}（${modal.user.email}）的账号吗？`}
            confirmLabel="确认禁用"
            confirmClass="rounded-lg bg-red-500 px-4 py-2 text-sm font-semibold text-white hover:bg-red-600 transition-colors"
            onConfirm={() => handleLock(modal.user, lockReason)}
            onCancel={() => { setModal({ type: 'none' }); setLockReason('') }}
          >
            <input
              value={lockReason}
              onChange={(e) => setLockReason(e.target.value)}
              placeholder="禁用原因（可选）"
              className="w-full rounded-md border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-red-400"
            />
          </ConfirmModal>
        )}
        {modal.type === 'unlockConfirm' && (
          <ConfirmModal
            title="启用账号"
            description={`确定要启用 ${modal.user.name}（${modal.user.email}）的账号吗？`}
            confirmLabel="确认启用"
            onConfirm={() => handleUnlock(modal.user)}
            onCancel={() => setModal({ type: 'none' })}
          />
        )}
        {modal.type === 'resetPassword' && (
          <ConfirmModal
            title="重置密码"
            description={`将为 ${modal.user.name}（${modal.user.email}）生成一个临时密码。用户下次登录后须自行修改。`}
            confirmLabel="确认重置"
            onConfirm={() => handleResetPassword(modal.user)}
            onCancel={() => setModal({ type: 'none' })}
          />
        )}
        {modal.type === 'resetPasswordResult' && (
          <ConfirmModal
            title="密码已重置"
            description={
              <div>
                <p className="mb-2 text-gray-600">请将以下临时密码告知用户：</p>
                <code className="block rounded bg-gray-100 px-3 py-2 font-mono text-sm text-gray-900 select-all">{modal.tempPassword}</code>
              </div>
            }
            confirmLabel="确认"
            onConfirm={() => setModal({ type: 'none' })}
            onCancel={() => setModal({ type: 'none' })}
          />
        )}
        {modal.type === 'deleteConfirm' && (
          <ConfirmModal
            title="删除账号"
            description={
              <div>
                <p className="mb-2">确定要删除以下账号吗？此操作不可恢复。</p>
                <p className="text-gray-800 font-medium">{modal.user.email}</p>
                <p className="mt-2 text-xs text-red-600">请在下方输入该用户邮箱以确认：</p>
              </div>
            }
            confirmLabel="确认删除"
            confirmClass="rounded-lg bg-red-500 px-4 py-2 text-sm font-semibold text-white hover:bg-red-600 transition-colors"
            confirmDisabled={deleteEmailInput !== modal.user.email}
            onConfirm={() => handleDelete(modal.user)}
            onCancel={() => { setModal({ type: 'none' }); setDeleteEmailInput('') }}
          >
            <input
              value={deleteEmailInput}
              onChange={(e) => setDeleteEmailInput(e.target.value)}
              placeholder={modal.user.email}
              aria-label="输入邮箱以确认删除"
              className="w-full rounded-md border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-red-400"
            />
          </ConfirmModal>
        )}
        {modal.type === 'bulkLock' && (
          <ConfirmModal
            title="批量禁用"
            description={`将对 ${modal.count} 名用户执行禁用操作。`}
            confirmLabel="确认批量禁用"
            confirmClass="rounded-lg bg-red-500 px-4 py-2 text-sm font-semibold text-white hover:bg-red-600 transition-colors"
            onConfirm={handleBulkLock}
            onCancel={() => setModal({ type: 'none' })}
          />
        )}
        {modal.type === 'bulkDelete' && (
          <ConfirmModal
            title="批量删除"
            description={`将对 ${modal.count} 名用户执行软删除操作，此操作不可恢复。`}
            confirmLabel="确认批量删除"
            confirmClass="rounded-lg bg-red-500 px-4 py-2 text-sm font-semibold text-white hover:bg-red-600 transition-colors"
            onConfirm={handleBulkDelete}
            onCancel={() => setModal({ type: 'none' })}
          />
        )}
        {modal.type === 'auditLog' && (
          <AuditLogPanel user={modal.user} onClose={() => setModal({ type: 'none' })} />
        )}
      </AnimatePresence>

      {/* Admin action toast */}
      {adminToast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-lg px-4 py-2.5 text-sm font-medium text-white shadow-lg ${
            adminToast.variant === 'success' ? 'bg-green-700' : 'bg-red-700'
          }`}
        >
          {adminToast.msg}
        </div>
      )}
    </div>
  )
}

// ─── Overview tab ─────────────────────────────────────────────────────────────

interface OverviewTabProps {
  stats: AdminStats | null
  serviceHealth: Record<string, ServiceStatus>
  courses: Course[]
}

function OverviewTab({ stats, serviceHealth, courses }: OverviewTabProps) {
  return (
    <div className="flex flex-col gap-8">
      {stats && (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
          {([
            ['用户总数', stats.user_count],
            ['课程总数', stats.course_count],
            ['资源总数', stats.resource_count],
            ['本周活跃', stats.weekly_active],
            ['本周学习事件', stats.weekly_xapi_events ?? '—'],
          ] as [string, number | string][]).map(([label, value]) => (
            <div key={label} className="rounded-lg border bg-white p-4 shadow-sm text-center">
              <p className="text-2xl font-bold text-gray-900">{value}</p>
              <p className="mt-1 text-xs text-gray-500">{label}</p>
            </div>
          ))}
        </div>
      )}
      <div className="rounded-lg border bg-white shadow-sm overflow-hidden">
        <div className="border-b px-4 py-3">
          <h2 className="text-sm font-medium text-gray-700">服务状态</h2>
        </div>
        <ul>
          {HEALTH_ENDPOINTS.map((svc) => {
            const status = serviceHealth[svc.name] ?? 'checking'
            return (
              <li key={svc.name} className="flex items-center justify-between border-b last:border-0 px-4 py-3 text-sm">
                <span className="font-mono text-gray-700">{svc.name}</span>
                <span className={`flex items-center gap-1.5 text-xs font-medium ${
                  status === 'up' ? 'text-green-600' : status === 'down' ? 'text-red-600' : 'text-gray-400'
                }`}>
                  <span className={`h-2 w-2 rounded-full ${
                    status === 'up' ? 'bg-green-500' : status === 'down' ? 'bg-red-500' : 'bg-gray-300 animate-pulse'
                  }`} aria-hidden="true" />
                  {status === 'up' ? '正常' : status === 'down' ? '不可用' : '检测中'}
                </span>
              </li>
            )
          })}
        </ul>
      </div>
      <BatchImportPanel courses={courses} />
    </div>
  )
}

// ─── Main AdminPage ───────────────────────────────────────────────────────────

export default function AdminPage() {
  const user = useUserStore((s) => s.user)
  const isAdmin = useUserStore((s) => s.isAdmin)

  const [stats, setStats] = useState<AdminStats | null>(null)
  const [courses, setCourses] = useState<Course[]>([])
  const [serviceHealth, setServiceHealth] = useState<Record<string, ServiceStatus>>(
    Object.fromEntries(HEALTH_ENDPOINTS.map((s) => [s.name, 'checking' as ServiceStatus]))
  )
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [activeTab, setActiveTab] = useState<TabKey>('overview')

  useEffect(() => {
    if (!isAdmin()) return
    async function load() {
      try {
        const statsRes = await fetch('/api/admin/stats', { credentials: 'include' })
        if (statsRes.ok) setStats((await statsRes.json()) as AdminStats)
        lmsApi.getCourses().then(setCourses).catch(() => {})
      } catch (e) {
        setError(e instanceof Error ? e.message : '加载失败')
      } finally {
        setLoading(false)
      }
    }
    void load()

    void Promise.all(
      HEALTH_ENDPOINTS.map(async (svc) => {
        try {
          const r = await fetch(svc.url, { credentials: 'include' })
          setServiceHealth((prev) => ({ ...prev, [svc.name]: r.ok ? 'up' : 'down' }))
        } catch {
          setServiceHealth((prev) => ({ ...prev, [svc.name]: 'down' }))
        }
      })
    )
  }, [isAdmin])

  if (!user || !isAdmin()) {
    return (
      <section className="flex flex-col items-center justify-center gap-4 py-24">
        <p className="text-lg font-medium text-gray-700">无权限访问</p>
        <p className="text-sm text-gray-500">此页面仅限管理员访问。如需权限，请联系系统管理员。</p>
        <button
          onClick={() => window.history.back()}
          className="rounded border border-gray-300 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50"
        >
          返回
        </button>
      </section>
    )
  }

  if (error) {
    return (
      <section>
        <nav aria-label="breadcrumb" className="mb-4 flex items-center gap-1.5 text-xs text-gray-500">
          <Link href="/dashboard" className="hover:text-orange-600 transition-colors">首页</Link>
          <span aria-hidden="true">/</span>
          <span className="text-gray-700 font-medium">管理面板</span>
        </nav>
        <h1 className="mb-6 text-2xl font-bold text-gray-900">系统管理</h1>
        <p role="alert" className="text-sm text-red-600">{error}</p>
      </section>
    )
  }

  const TABS: { key: TabKey; label: string }[] = [
    { key: 'overview', label: '系统概览' },
    { key: 'users', label: '用户管理' },
  ]

  return (
    <section>
      {/* Breadcrumb */}
      <nav aria-label="breadcrumb" className="mb-4 flex items-center gap-1.5 text-xs text-gray-500">
        <Link href="/dashboard" className="hover:text-orange-600 transition-colors">首页</Link>
        <span aria-hidden="true">/</span>
        <span className="text-gray-700 font-medium">管理面板</span>
      </nav>

      <h1 className="mb-6 text-2xl font-bold text-gray-900">系统管理</h1>

      {/* Tab bar */}
      <div className="mb-6 flex border-b">
        {TABS.map((tab) => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key)}
            className={`px-4 py-2.5 text-sm font-medium transition-colors border-b-2 -mb-px ${
              activeTab === tab.key
                ? 'border-orange-500 text-orange-600'
                : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="flex items-center gap-2 py-8 text-sm text-gray-400">
          <span className="h-4 w-4 rounded-full border-2 border-orange-400 border-t-transparent animate-spin" aria-label="加载中" />
          加载中…
        </div>
      ) : (
        <>
          {activeTab === 'overview' && (
            <OverviewTab stats={stats} serviceHealth={serviceHealth} courses={courses} />
          )}
          {activeTab === 'users' && <UserManagementTab />}
        </>
      )}
    </section>
  )
}

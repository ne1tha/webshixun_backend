'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { motion, AnimatePresence } from 'framer-motion'
import { useUserStore } from '@/lib/store'
import { ToggleSwitch } from '@/lib/components/ToggleSwitch'
import PasswordStrengthMeter from '@/lib/components/PasswordStrengthMeter'
import { formatDateShort, formatAbsolute } from '@/lib/utils/date'
import { Check } from 'lucide-react'
import { Banner } from '@/components/ui/Banner'
// ─── Types ─────────────────────────────────────────────────────────────────────
interface ProfileSettings {
  name: string
  email: string
  email_verified: boolean
  role: string
  created_at: string
  totp_enabled: boolean
}

interface TwoFASetupData {
  secret: string
  qr_uri: string
  backup_codes: string[]
}

// ─── Session types ──────────────────────────────────────────────────────────────
interface ActiveSession {
  id: string
  device_info: string | null
  ip_address: string | null
  last_active_at: string | null
  created_at: string | null
  is_current: boolean
}

type EmailFrequency = 'realtime' | 'daily' | 'weekly'

interface NotifPrefs {
  // email channel
  email_grade: boolean
  email_deadline: boolean
  email_review_result: boolean
  email_announcement: boolean
  // in-app channel
  inapp_grade: boolean
  inapp_deadline: boolean
  inapp_review_result: boolean
  inapp_announcement: boolean
  // quiet hours
  quiet_hours_enabled: boolean
  quiet_start: string
  quiet_end: string
  // email cadence
  email_frequency: EmailFrequency
}

const DEFAULT_NOTIF_PREFS: NotifPrefs = {
  email_grade: true,
  email_deadline: true,
  email_review_result: true,
  email_announcement: true,
  inapp_grade: true,
  inapp_deadline: true,
  inapp_review_result: true,
  inapp_announcement: true,
  quiet_hours_enabled: false,
  quiet_start: '22:00',
  quiet_end: '08:00',
  email_frequency: 'realtime',
}

// ─── Notification categories ─────────────────────────────────────────────────
interface NotifCategory {
  key: 'grade' | 'deadline' | 'review_result' | 'announcement'
  label: string
  description: string
}

const NOTIF_CATEGORIES: NotifCategory[] = [
  { key: 'grade', label: '成绩发布', description: '作业或考试评分完成后通知' },
  { key: 'deadline', label: '作业截止提醒', description: '作业截止前24小时提醒' },
  { key: 'review_result', label: '资源审核结果', description: '您上传的资源审核通过或驳回后通知' },
  { key: 'announcement', label: '教师公告', description: '课程教师发布新公告时通知' },
]

const EMAIL_FREQUENCY_OPTIONS: { value: EmailFrequency; label: string }[] = [
  { value: 'realtime', label: '实时' },
  { value: 'daily', label: '每日摘要' },
  { value: 'weekly', label: '每周摘要' },
]

// ─── Session helpers ────────────────────────────────────────────────────────────

/** Infer a short browser letter from a User-Agent string. */
function deviceIcon(info: string | null): string {
  if (!info) return '?'
  const s = info.toLowerCase()
  if (s.includes('chrome') && !s.includes('chromium') && !s.includes('edg')) return 'C'
  if (s.includes('safari') && !s.includes('chrome')) return 'S'
  if (s.includes('firefox')) return 'F'
  if (s.includes('edg')) return 'E'
  if (s.includes('opera') || s.includes('opr')) return 'O'
  return 'B'
}

/** Format a date relative to now in Chinese. */
function relativeTime(iso: string | null): string {
  if (!iso) return '未知'
  const diff = Date.now() - new Date(iso).getTime()
  const mins = Math.floor(diff / 60_000)
  if (mins < 1) return '刚刚'
  if (mins < 60) return `${mins}分钟前`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}小时前`
  const days = Math.floor(hours / 24)
  if (days < 30) return `${days}天前`
  return formatDateShort(iso)
}

/** Format an ISO date string as a readable datetime. */
function formatDate(iso: string | null): string {
  if (!iso) return '未知'
  return formatAbsolute(iso, true)
}

// ─── Active Sessions Section ────────────────────────────────────────────────────

function ActiveSessionsSection({ showToast }: { showToast: (msg: string, v: 'success' | 'error') => void }) {
  const [sessions, setSessions] = useState<ActiveSession[]>([])
  const [loading, setLoading] = useState(true)
  const [revoking, setRevoking] = useState<string | null>(null)
  const [revokingAll, setRevokingAll] = useState(false)
  const [removedIds, setRemovedIds] = useState<Set<string>>(new Set())

  useEffect(() => {
    fetch('/api/auth/profile/sessions')
      .then((r) => r.json() as Promise<ActiveSession[]>)
      .then(setSessions)
      .catch(() => setSessions([]))
      .finally(() => setLoading(false))
  }, [])

  const revokeSession = async (id: string) => {
    setRevoking(id)
    try {
      const res = await fetch(`/api/auth/profile/sessions/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      })
      if (!res.ok) {
        const d = await res.json().catch(() => ({}))
        throw new Error((d as { detail?: string }).detail ?? '注销失败')
      }
      setRemovedIds((prev) => new Set([...prev, id]))
      showToast('设备已注销', 'success')
    } catch (e) {
      showToast(e instanceof Error ? e.message : '注销失败', 'error')
    } finally {
      setRevoking(null)
    }
  }

  const revokeAllOthers = async () => {
    setRevokingAll(true)
    try {
      const res = await fetch('/api/auth/profile/sessions/all-others', { method: 'DELETE' })
      if (!res.ok) {
        const d = await res.json().catch(() => ({}))
        throw new Error((d as { detail?: string }).detail ?? '注销失败')
      }
      const toRemove = sessions.filter((s) => !s.is_current).map((s) => s.id)
      setRemovedIds((prev) => new Set([...prev, ...toRemove]))
      showToast('所有其他设备已注销', 'success')
    } catch (e) {
      showToast(e instanceof Error ? e.message : '注销失败', 'error')
    } finally {
      setRevokingAll(false)
    }
  }

  const visible = sessions.filter((s) => !removedIds.has(s.id))
  const otherCount = visible.filter((s) => !s.is_current).length

  if (loading) {
    return (
      <div className="space-y-3" aria-label="活跃会话加载中" aria-busy="true">
        {[0, 1].map((i) => (
          <div key={i} className="flex items-center gap-3 rounded-lg border p-3 animate-pulse">
            <div className="h-9 w-9 rounded-full bg-gray-200 shrink-0" />
            <div className="flex-1 space-y-1.5">
              <div className="h-3 w-2/3 rounded bg-gray-200" />
              <div className="h-3 w-1/3 rounded bg-gray-100" />
            </div>
          </div>
        ))}
      </div>
    )
  }

  if (visible.length === 0) {
    return <p className="text-sm text-gray-400">暂无活跃会话</p>
  }

  return (
    <div className="space-y-3">
      <ul className="space-y-2" aria-label="活跃会话列表">
        <AnimatePresence initial={false}>
          {visible.map((session) => (
            <motion.li
              key={session.id}
              layout
              initial={{ opacity: 1 }}
              exit={{ opacity: 0, height: 0, marginBottom: 0 }}
              transition={{ type: 'tween', duration: 0.18, ease: 'easeOut' }}
              className="flex items-center gap-3 rounded-lg border bg-gray-50 px-3 py-2.5"
            >
              {/* Device icon */}
              <span
                aria-hidden
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold ${
                  session.is_current
                    ? 'bg-[#D97000] text-white'
                    : 'bg-gray-200 text-gray-600'
                }`}
              >
                {deviceIcon(session.device_info)}
              </span>

              {/* Info */}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm text-gray-900 truncate">
                    {session.device_info ?? '未知设备'}
                  </span>
                  {session.is_current && (
                    <span className="inline-flex items-center rounded-full bg-[#D97000]/10 px-2 py-0.5 text-xs font-medium text-[#D97000]">
                      当前设备
                    </span>
                  )}
                </div>
                <p className="text-xs text-gray-400 mt-0.5">
                  {session.ip_address ? `IP ${session.ip_address} · ` : ''}
                  登录于 {formatDate(session.created_at)}
                  {session.last_active_at
                    ? ` · 最近活跃 ${relativeTime(session.last_active_at)}`
                    : ''}
                </p>
              </div>

              {/* Revoke button */}
              <button
                type="button"
                disabled={session.is_current || revoking === session.id}
                onClick={() => void revokeSession(session.id)}
                aria-label={
                  session.is_current
                    ? '不能注销当前设备'
                    : `注销设备 ${session.device_info ?? ''}`
                }
                className="shrink-0 rounded-lg border px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                {revoking === session.id ? '…' : '注销'}
              </button>
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>

      {otherCount > 0 && (
        <button
          type="button"
          disabled={revokingAll}
          onClick={() => void revokeAllOthers()}
          className="w-full rounded-lg border border-red-200 px-4 py-2 text-sm font-medium text-red-600 hover:bg-red-50 disabled:opacity-50 transition-colors"
        >
          {revokingAll ? '注销中…' : `注销所有其他设备（${otherCount} 台）`}
        </button>
      )}
    </div>
  )
}

// ─── Helpers ───────────────────────────────────────────────────────────────────
const TWEEN = { type: 'tween', duration: 0.18, ease: 'easeOut' } as const

function roleLabel(role: string): string {
  if (role === 'teacher') return '教师'
  if (role === 'admin') return '管理员'
  return '学生'
}

function roleBadgeCls(role: string): string {
  if (role === 'teacher') return 'bg-blue-100 text-blue-700'
  if (role === 'admin') return 'bg-purple-100 text-purple-700'
  return 'bg-green-100 text-green-700'
}

// ─── Toast ──────────────────────────────────────────────────────────────────────
type ToastVariant = 'success' | 'error'

interface ToastState {
  message: string
  variant: ToastVariant
}

function Toast({ message, variant, onClose }: ToastState & { onClose: () => void }) {
  useEffect(() => {
    const t = setTimeout(onClose, 3500)
    return () => clearTimeout(t)
  }, [onClose])

  return (
    <motion.div
      role="status"
      aria-live="polite"
      initial={{ opacity: 0, y: -12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -12 }}
      transition={TWEEN}
      className={`fixed top-4 right-4 z-50 max-w-sm rounded-lg px-4 py-3 shadow-lg text-sm font-medium ${
        variant === 'success' ? 'bg-green-600 text-white' : 'bg-red-600 text-white'
      }`}
    >
      {message}
    </motion.div>
  )
}

// ─── Breadcrumb ─────────────────────────────────────────────────────────────────
function Breadcrumb() {
  return (
    <nav aria-label="面包屑" className="mb-6 flex items-center gap-1.5 text-sm text-gray-500">
      <Link href="/dashboard" className="hover:text-gray-700 transition-colors">首页</Link>
      <span aria-hidden>›</span>
      <Link href="/profile" className="hover:text-gray-700 transition-colors">个人主页</Link>
      <span aria-hidden>›</span>
      <span className="text-gray-900 font-medium">账号设置</span>
    </nav>
  )
}

// ─── Section wrapper ────────────────────────────────────────────────────────────
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border bg-white shadow-sm">
      <div className="border-b px-5 py-4">
        <h2 className="text-base font-semibold text-gray-900">{title}</h2>
      </div>
      <div className="px-5 py-5 space-y-4">{children}</div>
    </div>
  )
}

// ─── Delete Account Modal ──────────────────────────────────────────────────────
function DeleteAccountModal({ onClose, onConfirm }: { onClose: () => void; onConfirm: () => void }) {
  const [confirmText, setConfirmText] = useState('')
  const [deleting, setDeleting] = useState(false)
  const router = useRouter()
  const clearUser = useUserStore((s) => s.clearUser)

  const handleDelete = async () => {
    if (confirmText !== '删除') return
    setDeleting(true)
    try {
      const res = await fetch('/api/auth/profile/account', { method: 'DELETE' })
      if (!res.ok) {
        const d = await res.json().catch(() => ({}))
        throw new Error((d as { detail?: string }).detail ?? '删除失败')
      }
      onConfirm()
      // Clear user and redirect to login
      clearUser()
      router.push('/auth/login')
    } catch (_e) {
      setDeleting(false)
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.95 }}
        transition={TWEEN}
        className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl"
      >
        <div className="flex items-center gap-3 mb-4">
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-red-100" aria-hidden>
            <svg className="h-5 w-5 text-red-600" viewBox="0 0 20 20" fill="currentColor">
              <path fillRule="evenodd" d="M8.485 2.495c.673-1.167 2.357-1.167 3.03 0l6.28 10.875c.673 1.167-.17 2.625-1.516 2.625H3.72c-1.347 0-2.189-1.458-1.515-2.625L8.485 2.495zM10 5a.75.75 0 01.75.75v3.5a.75.75 0 01-1.5 0v-3.5A.75.75 0 0110 5zm0 9a1 1 0 100-2 1 1 0 000 2z" clipRule="evenodd" />
            </svg>
          </span>
          <h3 id="delete-modal-title" className="text-base font-semibold text-gray-900">确认删除账号</h3>
        </div>
        <p className="text-sm text-gray-600 mb-4">
          此操作不可逆。您的所有数据将在 <strong>30天</strong> 后永久删除。删除前您仍可登录并撤销此请求。
        </p>
        <div className="mb-4">
          <label htmlFor="confirm-delete-input" className="block text-sm font-medium text-gray-700 mb-1">
            在下方输入 <strong>删除</strong> 以启用按钮
          </label>
          <input
            id="confirm-delete-input"
            type="text"
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            placeholder="删除"
            className="w-full rounded-lg border border-red-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-red-400"
          />
        </div>
        <div className="flex gap-3">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 rounded-lg border px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors"
          >
            取消
          </button>
          <button
            type="button"
            disabled={confirmText !== '删除' || deleting}
            onClick={handleDelete}
            className="flex-1 rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-40 transition-colors"
          >
            {deleting ? '处理中…' : '删除我的账号'}
          </button>
        </div>
      </motion.div>
    </div>
  )
}

// ─── Email Change Modal ─────────────────────────────────────────────────────────
function EmailChangeModal({ onClose, onSuccess }: { onClose: () => void; onSuccess: () => void }) {
  const [step, setStep] = useState<'input' | 'otp'>('input')
  const [newEmail, setNewEmail] = useState('')
  const [otp, setOtp] = useState(['', '', '', '', '', ''])
  const [sending, setSending] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const otpRefs = useRef<(HTMLInputElement | null)[]>([])

  const sendCode = useCallback(async () => {
    if (!newEmail.includes('@')) { setError('请输入有效邮箱'); return }
    setSending(true)
    setError(null)
    try {
      const res = await fetch('/api/auth/profile/change-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ new_email: newEmail }),
      })
      if (!res.ok) {
        const d = await res.json().catch(() => ({}))
        throw new Error((d as { detail?: string }).detail ?? '发送失败')
      }
      setStep('otp')
    } catch (e) {
      setError(e instanceof Error ? e.message : '发送失败')
    } finally {
      setSending(false)
    }
  }, [newEmail])

  const confirmChange = useCallback(async () => {
    const code = otp.join('')
    if (code.length !== 6) { setError('请输入6位验证码'); return }
    setConfirming(true)
    setError(null)
    try {
      const res = await fetch('/api/auth/profile/confirm-email-change', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ new_email: newEmail, code }),
      })
      if (!res.ok) {
        const d = await res.json().catch(() => ({}))
        throw new Error((d as { detail?: string }).detail ?? '验证失败')
      }
      onSuccess()
    } catch (e) {
      setError(e instanceof Error ? e.message : '验证失败')
    } finally {
      setConfirming(false)
    }
  }, [newEmail, otp, onSuccess])

  const handleOtpInput = (i: number, v: string) => {
    const digit = v.replace(/\D/g, '').slice(-1)
    const next = [...otp]
    next[i] = digit
    setOtp(next)
    if (digit && i < 5) otpRefs.current[i + 1]?.focus()
  }

  const handleOtpKeyDown = (i: number, e: React.KeyboardEvent) => {
    if (e.key === 'Backspace' && !otp[i] && i > 0) {
      otpRefs.current[i - 1]?.focus()
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="email-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.95 }}
        transition={TWEEN}
        className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl"
      >
        <div className="flex items-center justify-between mb-5">
          <h3 id="email-modal-title" className="text-base font-semibold text-gray-900">
            {step === 'input' ? '更改邮箱' : '输入验证码'}
          </h3>
          <button
            type="button"
            aria-label="关闭"
            onClick={onClose}
            className="rounded-lg p-1 text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors"
          >
            <svg className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
              <path d="M6.28 5.22a.75.75 0 00-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 101.06 1.06L10 11.06l3.72 3.72a.75.75 0 101.06-1.06L11.06 10l3.72-3.72a.75.75 0 00-1.06-1.06L10 8.94 6.28 5.22z" />
            </svg>
          </button>
        </div>

        {step === 'input' ? (
          <div className="space-y-4">
            <p className="text-sm text-gray-500">输入新邮箱地址，我们将向该地址发送验证码。</p>
            <div>
              <label htmlFor="new-email" className="block text-sm font-medium text-gray-700 mb-1">
                新邮箱
              </label>
              <input
                id="new-email"
                type="email"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                autoComplete="email"
                placeholder="your@email.com"
                className="w-full rounded-lg border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#D97000] focus:border-[#D97000]"
              />
            </div>
            {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
            <button
              type="button"
              disabled={sending}
              onClick={sendCode}
              className="w-full rounded-lg bg-[#D97000] px-4 py-2 text-sm font-medium text-white hover:bg-orange-700 disabled:opacity-50 transition-colors"
            >
              {sending ? '发送中…' : '发送验证码'}
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-sm text-gray-500">
              验证码已发送至 <strong>{newEmail}</strong>，请在10分钟内输入。
            </p>
            <div>
              <p className="text-sm font-medium text-gray-700 mb-2">验证码</p>
              <div className="flex gap-2" role="group" aria-label="6位验证码输入">
                {otp.map((digit, i) => (
                  <input
                    key={i}
                    ref={(el) => { otpRefs.current[i] = el }}
                    type="text"
                    inputMode="numeric"
                    maxLength={1}
                    value={digit}
                    aria-label={`第${i + 1}位`}
                    onChange={(e) => handleOtpInput(i, e.target.value)}
                    onKeyDown={(e) => handleOtpKeyDown(i, e)}
                    className="h-12 w-10 rounded-lg border text-center text-lg font-semibold focus:outline-none focus:ring-2 focus:ring-[#D97000] focus:border-[#D97000]"
                  />
                ))}
              </div>
            </div>
            {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
            <button
              type="button"
              disabled={confirming || otp.join('').length !== 6}
              onClick={confirmChange}
              className="w-full rounded-lg bg-[#D97000] px-4 py-2 text-sm font-medium text-white hover:bg-orange-700 disabled:opacity-50 transition-colors"
            >
              {confirming ? '验证中…' : '确认更改'}
            </button>
            <button
              type="button"
              onClick={() => setStep('input')}
              className="w-full rounded-lg border px-4 py-2 text-sm text-gray-700 hover:bg-gray-50 transition-colors"
            >
              重新输入邮箱
            </button>
          </div>
        )}
      </motion.div>
    </div>
  )
}

// ─── Notification Settings Section ───────────────────────────────────────────
function NotificationSettings() {
  const [prefs, setPrefs] = useState<NotifPrefs>(DEFAULT_NOTIF_PREFS)
  const [loading, setLoading] = useState(true)
  const [savedToast, setSavedToast] = useState(false)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const savedToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    fetch('/api/auth/profile/notification-preferences')
      .then(async (res) => {
        if (!res.ok) return
        const data = await res.json() as Partial<NotifPrefs>
        setPrefs((prev) => ({ ...prev, ...data }))
      })
      .catch(() => { /* keep defaults on network error */ })
      .finally(() => setLoading(false))
  }, [])

  const scheduleSave = useCallback((next: NotifPrefs) => {
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(async () => {
      try {
        const res = await fetch('/api/auth/profile/notification-preferences', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(next),
        })
        if (!res.ok) return
        setSavedToast(true)
        if (savedToastTimerRef.current) clearTimeout(savedToastTimerRef.current)
        savedToastTimerRef.current = setTimeout(() => setSavedToast(false), 2000)
      } catch {
        // silent — don't surface errors for background auto-saves
      }
    }, 500)
  }, [])

  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current)
      if (savedToastTimerRef.current) clearTimeout(savedToastTimerRef.current)
    }
  }, [])

  const update = useCallback(
    <K extends keyof NotifPrefs>(key: K, value: NotifPrefs[K]) => {
      setPrefs((prev) => {
        const next = { ...prev, [key]: value }
        scheduleSave(next)
        return next
      })
    },
    [scheduleSave],
  )

  if (loading) {
    return (
      <div className="space-y-3 animate-pulse">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-10 rounded-lg bg-gray-100" />
        ))}
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* ── 已保存 micro-toast */}
      <AnimatePresence>
        {savedToast && (
          <motion.div
            key="notif-saved"
            role="status"
            aria-live="polite"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ type: 'tween', duration: 0.15, ease: 'easeOut' }}
            className="inline-flex items-center gap-1.5 rounded-full bg-green-100 px-3 py-1 text-xs font-medium text-green-700"
          >
            <svg className="h-3.5 w-3.5" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
              <path fillRule="evenodd" d="M16.704 4.153a.75.75 0 01.143 1.052l-8 10.5a.75.75 0 01-1.127.075l-4.5-4.5a.75.75 0 011.06-1.06l3.894 3.893 7.48-9.817a.75.75 0 011.05-.143z" clipRule="evenodd" />
            </svg>
            已保存
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── Two-column channel toggles */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <fieldset className="rounded-xl border bg-gray-50 px-4 py-4 space-y-3">
          <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-gray-500">
            邮件通知
          </legend>
          {NOTIF_CATEGORIES.map((cat) => {
            const fieldKey = `email_${cat.key}` as keyof NotifPrefs
            const val = prefs[fieldKey] as boolean
            return (
              <div key={`email-${cat.key}`} className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-gray-800 leading-snug">{cat.label}</p>
                  <p className="text-xs text-gray-500 mt-0.5 leading-snug">{cat.description}</p>
                </div>
                <ToggleSwitch
                  checked={val}
                  onChange={(next) => update(fieldKey, next)}
                  label={`邮件通知：${cat.label}`}
                />
              </div>
            )
          })}
        </fieldset>

        <fieldset className="rounded-xl border bg-gray-50 px-4 py-4 space-y-3">
          <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-gray-500">
            站内通知
          </legend>
          {NOTIF_CATEGORIES.map((cat) => {
            const fieldKey = `inapp_${cat.key}` as keyof NotifPrefs
            const val = prefs[fieldKey] as boolean
            return (
              <div key={`inapp-${cat.key}`} className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-gray-800 leading-snug">{cat.label}</p>
                  <p className="text-xs text-gray-500 mt-0.5 leading-snug">{cat.description}</p>
                </div>
                <ToggleSwitch
                  checked={val}
                  onChange={(next) => update(fieldKey, next)}
                  label={`站内通知：${cat.label}`}
                />
              </div>
            )
          })}
        </fieldset>
      </div>

      {/* ── Quiet hours */}
      <div className="rounded-xl border bg-gray-50 px-4 py-4 space-y-3">
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-gray-800">免打扰时段</p>
            <p className="text-xs text-gray-500 mt-0.5">此时段内不发送任何通知</p>
          </div>
          <ToggleSwitch
            checked={prefs.quiet_hours_enabled}
            onChange={(next) => update('quiet_hours_enabled', next)}
            label="启用免打扰时段"
          />
        </div>

        <AnimatePresence initial={false}>
          {prefs.quiet_hours_enabled && (
            <motion.div
              key="quiet-range"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ type: 'tween', duration: 0.18, ease: 'easeOut' }}
              className="overflow-hidden"
            >
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <div className="flex items-center gap-2">
                  <label
                    htmlFor="quiet-start"
                    className="text-xs font-medium text-gray-600 whitespace-nowrap"
                  >
                    开始时间
                  </label>
                  <input
                    id="quiet-start"
                    type="time"
                    value={prefs.quiet_start}
                    onChange={(e) => update('quiet_start', e.target.value)}
                    className="rounded-lg border px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#D97000] focus:border-[#D97000]"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <label
                    htmlFor="quiet-end"
                    className="text-xs font-medium text-gray-600 whitespace-nowrap"
                  >
                    结束时间
                  </label>
                  <input
                    id="quiet-end"
                    type="time"
                    value={prefs.quiet_end}
                    onChange={(e) => update('quiet_end', e.target.value)}
                    className="rounded-lg border px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#D97000] focus:border-[#D97000]"
                  />
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* ── Email frequency */}
      <div className="flex flex-wrap items-center gap-3">
        <label
          htmlFor="email-frequency"
          className="text-sm font-medium text-gray-800 whitespace-nowrap"
        >
          邮件推送频率
        </label>
        <select
          id="email-frequency"
          value={prefs.email_frequency}
          onChange={(e) => update('email_frequency', e.target.value as EmailFrequency)}
          className="rounded-lg border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#D97000] focus:border-[#D97000] bg-white"
        >
          {EMAIL_FREQUENCY_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        <p className="text-xs text-gray-500">
          {prefs.email_frequency === 'realtime' && '每条通知立即发送邮件'}
          {prefs.email_frequency === 'daily' && '每日发送一封汇总邮件'}
          {prefs.email_frequency === 'weekly' && '每周一发送一封汇总邮件'}
        </p>
      </div>
    </div>
  )
}

// ─── Disable 2FA Modal ─────────────────────────────────────────────────────────
function Disable2FAModal({ onClose, onSuccess }: { onClose: () => void; onSuccess: () => void }) {
  const [totpDigits, setTotpDigits] = useState<string[]>(Array(6).fill(''))
  const [password, setPassword] = useState('')
  const [disabling, setDisabling] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleDisable = async () => {
    const token = totpDigits.join('')
    if (token.length < 6) { setError('请输入6位验证码'); return }
    if (!password) { setError('请输入账号密码'); return }
    setDisabling(true)
    setError(null)
    try {
      const res = await fetch('/api/auth/profile/2fa/disable', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password }),
      })
      if (!res.ok) {
        const d = await res.json().catch(() => ({}))
        throw new Error((d as { detail?: string }).detail ?? '禁用失败')
      }
      onSuccess()
    } catch (e) {
      setError(e instanceof Error ? e.message : '禁用失败')
      setTotpDigits(Array(6).fill(''))
    } finally {
      setDisabling(false)
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="disable-2fa-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.95 }}
        transition={TWEEN}
        className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl"
      >
        <div className="flex items-center justify-between mb-5">
          <h3 id="disable-2fa-title" className="text-base font-semibold text-gray-900">禁用双因素认证</h3>
          <button type="button" aria-label="关闭" onClick={onClose}
            className="rounded-lg p-1 text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors">
            <svg className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
              <path d="M6.28 5.22a.75.75 0 00-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 101.06 1.06L10 11.06l3.72 3.72a.75.75 0 101.06-1.06L11.06 10l3.72-3.72a.75.75 0 00-1.06-1.06L10 8.94 6.28 5.22z" />
            </svg>
          </button>
        </div>
        <div className="space-y-4">
          <p className="text-sm text-gray-500">请输入身份验证器中的当前验证码和您的账号密码来确认禁用。</p>
          <div>
            <p className="text-sm font-medium text-gray-700 mb-2">验证码</p>
            <div className="flex gap-2" role="group" aria-label="6位验证码">
              {totpDigits.map((digit, i) => (
                <input key={i} type="text" inputMode="numeric" maxLength={1} value={digit}
                  aria-label={`第${i + 1}位`}
                  onChange={(e) => {
                    const d = e.target.value.replace(/\D/g, '').slice(-1)
                    if (!d) return
                    const next = [...totpDigits]; next[i] = d; setTotpDigits(next); setError(null)
                    const el = document.getElementById(`disable-totp-${i + 1}`)
                    if (el) (el as HTMLInputElement).focus()
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Backspace') {
                      e.preventDefault()
                      const next = [...totpDigits]
                      if (next[i]) { next[i] = ''; setTotpDigits(next) }
                      else if (i > 0) {
                        next[i - 1] = ''; setTotpDigits(next)
                        const el = document.getElementById(`disable-totp-${i - 1}`)
                        if (el) (el as HTMLInputElement).focus()
                      }
                    }
                  }}
                  id={`disable-totp-${i}`}
                  className="h-12 w-10 rounded-lg border text-center text-lg font-semibold focus:outline-none focus:ring-2 focus:ring-[#D97000] focus:border-[#D97000]"
                />
              ))}
            </div>
          </div>
          <div>
            <label htmlFor="disable-2fa-pw" className="block text-sm font-medium text-gray-700 mb-1">账号密码</label>
            <input id="disable-2fa-pw" type="password" value={password}
              onChange={(e) => { setPassword(e.target.value); setError(null) }}
              autoComplete="current-password"
              className="w-full rounded-lg border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#D97000] focus:border-[#D97000]"
            />
          </div>
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
          <div className="flex gap-3">
            <button type="button" onClick={onClose}
              className="flex-1 rounded-lg border px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors">
              取消
            </button>
            <button type="button" disabled={disabling} onClick={handleDisable}
              className="flex-1 rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50 transition-colors">
              {disabling ? '处理中…' : '确认禁用'}
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  )
}

// ─── Main Page ─────────────────────────────────────────────────────────────────
export default function AccountSettingsPage() {
  const user = useUserStore((s) => s.user)
  const setUser = useUserStore((s) => s.setUser)
  const clearUser = useUserStore((s) => s.clearUser)
  const router = useRouter()

  const [settings, setSettings] = useState<ProfileSettings | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [toast, setToast] = useState<ToastState | null>(null)

  // Email modal state
  const [showEmailModal, setShowEmailModal] = useState(false)
  // Delete account modal state
  const [showDeleteModal, setShowDeleteModal] = useState(false)
  // ── Inline name edit
  const [editingName, setEditingName] = useState(false)
  const [draftName, setDraftName] = useState('')
  const [savingName, setSavingName] = useState(false)
  const nameInputRef = useRef<HTMLInputElement>(null)

  // ── Name completion banner
  const [showNameBanner, setShowNameBanner] = useState(false)

  // ── Password change
  const [currentPw, setCurrentPw] = useState('')
  const [newPw, setNewPw] = useState('')
  const [confirmPw, setConfirmPw] = useState('')
  const [pwError, setPwError] = useState<string | null>(null)
  const [savingPw, setSavingPw] = useState(false)

  // ── 2FA state
  const [twoFAStep, setTwoFAStep] = useState<'idle' | 'step1' | 'step2' | 'step3'>('idle')
  const [twoFASetupData, setTwoFASetupData] = useState<TwoFASetupData | null>(null)
  const [twoFAConfirmDigits, setTwoFAConfirmDigits] = useState<string[]>(Array(6).fill(''))
  const [twoFAConfirmError, setTwoFAConfirmError] = useState<string | null>(null)
  const [twoFAConfirming, setTwoFAConfirming] = useState(false)
  const [twoFABackupCopied, setTwoFABackupCopied] = useState(false)
  const [showDisable2FAModal, setShowDisable2FAModal] = useState(false)

  const showToast = useCallback((message: string, variant: ToastVariant) => {
    setToast({ message, variant })
  }, [])

  // Load profile settings
  useEffect(() => {
    fetch('/api/auth/profile/settings')
      .then(async (res) => {
        if (!res.ok) throw new Error('加载失败')
        return res.json() as Promise<ProfileSettings>
      })
      .then((data) => {
        setSettings(data)
        // Check if name is null or empty and not dismissed
        const dismissed = localStorage.getItem('name-banner-dismissed')
        if ((!data.name || data.name.trim() === '') && !dismissed) {
          setShowNameBanner(true)
        }
      })
      .catch((e: unknown) => setLoadError(e instanceof Error ? e.message : '加载失败'))
  }, [])

  // Focus name input when editing starts
  useEffect(() => {
    if (editingName) {
      nameInputRef.current?.focus()
      nameInputRef.current?.select()
    }
  }, [editingName])

  const startEditName = () => {
    setDraftName(settings?.name ?? user?.name ?? '')
    setEditingName(true)
  }

  const saveName = async () => {
    const trimmed = draftName.trim()
    if (!trimmed || trimmed === settings?.name) { setEditingName(false); return }
    if (trimmed.length > 20) { return }
    setSavingName(true)
    try {
      const res = await fetch('/api/auth/profile/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: trimmed }),
      })
      if (!res.ok) throw new Error('保存失败')
      setSettings((s) => s ? { ...s, name: trimmed } : s)
      if (user) setUser({ ...user, name: trimmed })
      showToast('姓名已更新', 'success')
      setEditingName(false)
      setShowNameBanner(false)
      localStorage.removeItem('name-banner-dismissed')
    } catch (e) {
      showToast(e instanceof Error ? e.message : '保存失败', 'error')
    } finally {
      setSavingName(false)
    }
  }

  const handleDismissBanner = () => {
    setShowNameBanner(false)
    localStorage.setItem('name-banner-dismissed', 'true')
  }

  const handleNameKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') { void saveName() }
    if (e.key === 'Escape') { setEditingName(false) }
  }

  const savePassword = async (e: React.FormEvent) => {
    e.preventDefault()
    setPwError(null)
    if (!currentPw) { setPwError('请输入当前密码'); return }
    if (newPw.length < 8) { setPwError('新密码至少8位'); return }
    if (newPw !== confirmPw) { setPwError('两次密码不一致'); return }
    setSavingPw(true)
    try {
      const res = await fetch('/api/auth/profile/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ current_password: currentPw, new_password: newPw }),
      })
      if (!res.ok) {
        const d = await res.json().catch(() => ({}))
        throw new Error((d as { detail?: string }).detail ?? '修改失败')
      }
      showToast('密码已更新，其他设备已注销', 'success')
      setCurrentPw('')
      setNewPw('')
      setConfirmPw('')
    } catch (e) {
      setPwError(e instanceof Error ? e.message : '修改失败')
    } finally {
      setSavingPw(false)
    }
  }

  if (loadError) {
    return (
      <section className="max-w-2xl mx-auto">
        <Breadcrumb />
        <p role="alert" className="text-sm text-red-600">{loadError}</p>
      </section>
    )
  }

  if (!settings) {
    return (
      <section className="max-w-2xl mx-auto space-y-4">
        <Breadcrumb />
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="rounded-xl border bg-white p-5 shadow-sm animate-pulse space-y-3">
            <div className="h-4 w-1/4 rounded bg-gray-200" />
            <div className="h-10 rounded bg-gray-100" />
            <div className="h-10 rounded bg-gray-100" />
          </div>
        ))}
      </section>
    )
  }

  const registered = settings.created_at
    ? formatAbsolute(settings.created_at)
    : '未知'

  return (
    <>
      {/* Toast */}
      <AnimatePresence>
        {toast && (
          <Toast
            key="toast"
            message={toast.message}
            variant={toast.variant}
            onClose={() => setToast(null)}
          />
        )}
      </AnimatePresence>

      {/* Email change modal */}
      <AnimatePresence>
        {showEmailModal && (
          <EmailChangeModal
            onClose={() => setShowEmailModal(false)}
            onSuccess={async () => {
              setShowEmailModal(false)
              showToast('邮箱已更新，请重新登录', 'success')
              // Email change invalidates the session — log out after a brief delay
              // so the user can see the toast before being redirected.
              await fetch('/api/auth/logout', { method: 'POST' })
              clearUser()
              setTimeout(() => router.push('/auth/login'), 1200)
            }}
          />
        )}
      </AnimatePresence>

      {/* Delete account modal */}
      <AnimatePresence>
        {showDeleteModal && (
          <DeleteAccountModal
            onClose={() => setShowDeleteModal(false)}
            onConfirm={() => showToast('账号已标记为删除', 'success')}
          />
        )}
      </AnimatePresence>

      {/* Disable 2FA modal */}
      <AnimatePresence>
        {showDisable2FAModal && (
          <Disable2FAModal
            onClose={() => setShowDisable2FAModal(false)}
            onSuccess={() => {
              setShowDisable2FAModal(false)
              setSettings((s) => s ? { ...s, totp_enabled: false } : s)
              showToast('2FA 已禁用', 'success')
            }}
          />
        )}
      </AnimatePresence>

      <section className="max-w-2xl mx-auto space-y-6">
        <Breadcrumb />

        <div>
          <h1 className="text-2xl font-bold text-gray-900">账号设置</h1>
          <p className="text-sm text-gray-500 mt-0.5">管理您的个人信息、安全设置和数据</p>
        </div>

        {/* Name completion banner */}
        <AnimatePresence>
          {showNameBanner && (
            <Banner
              message="您还没有设置姓名。完善姓名后，教师和同学可以更好地识别您。"
              actionLabel="立即填写"
              onAction={startEditName}
              onDismiss={handleDismissBanner}
              variant="info"
            />
          )}
        </AnimatePresence>

        {/* ── Section 1: 基本信息 ─────────────────────────────── */}
        <Section title="基本信息">
          {/* Name row */}
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium uppercase tracking-wide text-gray-400 mb-0.5">姓名</p>
              {editingName ? (
                <div className="space-y-1">
                  <input
                    ref={nameInputRef}
                    type="text"
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value.slice(0, 20))}
                    onBlur={() => void saveName()}
                    onKeyDown={handleNameKeyDown}
                    maxLength={20}
                    aria-label="姓名"
                    className="w-full rounded-lg border px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#D97000]"
                  />
                  <p className={`text-xs ${draftName.length >= 20 ? 'text-red-500' : 'text-gray-400'}`}>
                    {draftName.length} / 20
                  </p>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={startEditName}
                  aria-label="点击编辑姓名"
                  title="点击编辑"
                  className="group flex items-center gap-2 rounded px-1 py-0.5 text-sm text-gray-900 hover:bg-orange-50 transition-colors"
                >
                  {settings.name}
                  <svg className="h-3.5 w-3.5 text-gray-400 group-hover:text-[#D97000] transition-colors" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                  </svg>
                  {savingName && <span className="text-xs text-gray-400">保存中…</span>}
                </button>
              )}
            </div>
          </div>

          {/* Email row */}
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium uppercase tracking-wide text-gray-400 mb-0.5">邮箱</p>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-sm text-gray-900">{settings.email}</span>
                {settings.email_verified ? (
                  <span
                    title="已验证"
                    className="inline-flex items-center gap-1 rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-700"
                  >
                    <svg className="h-3 w-3" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
                      <path fillRule="evenodd" d="M16.704 4.153a.75.75 0 01.143 1.052l-8 10.5a.75.75 0 01-1.127.075l-4.5-4.5a.75.75 0 011.06-1.06l3.894 3.893 7.48-9.817a.75.75 0 011.05-.143z" clipRule="evenodd" />
                    </svg>
                    已验证
                  </span>
                ) : (
                  <span
                    title="未验证"
                    className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-700"
                  >
                    <svg className="h-3 w-3" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
                      <path fillRule="evenodd" d="M8.485 2.495c.673-1.167 2.357-1.167 3.03 0l6.28 10.875c.673 1.167-.17 2.625-1.516 2.625H3.72c-1.347 0-2.189-1.458-1.515-2.625L8.485 2.495zM10 5a.75.75 0 01.75.75v3.5a.75.75 0 01-1.5 0v-3.5A.75.75 0 0110 5zm0 9a1 1 0 100-2 1 1 0 000 2z" clipRule="evenodd" />
                    </svg>
                    未验证
                  </span>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowEmailModal(true)}
              className="shrink-0 rounded-lg border px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 transition-colors"
            >
              更改邮箱
            </button>
          </div>

          {/* Role row */}
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-gray-400 mb-0.5">角色</p>
            <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${roleBadgeCls(settings.role)}`}>
              {roleLabel(settings.role)}
            </span>
          </div>

          {/* Registered row */}
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-gray-400 mb-0.5">注册时间</p>
            <p className="text-sm text-gray-900">{registered}</p>
          </div>
        </Section>

        {/* ── Section 2: 账号安全 ─────────────────────────────── */}
        <Section title="账号安全">
          {/* Change password */}
          <form onSubmit={(e) => void savePassword(e)} className="space-y-3" noValidate>
            <p className="text-sm font-medium text-gray-700">修改密码</p>
            <div>
              <label htmlFor="current-pw" className="block text-xs font-medium text-gray-600 mb-1">当前密码</label>
              <input
                id="current-pw"
                type="password"
                autoComplete="current-password"
                value={currentPw}
                onChange={(e) => setCurrentPw(e.target.value)}
                className="w-full rounded-lg border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#D97000] focus:border-[#D97000]"
              />
            </div>
            <div>
              <label htmlFor="new-pw" className="block text-xs font-medium text-gray-600 mb-1">新密码</label>
              <input
                id="new-pw"
                type="password"
                autoComplete="new-password"
                value={newPw}
                onChange={(e) => setNewPw(e.target.value)}
                className="w-full rounded-lg border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#D97000] focus:border-[#D97000]"
              />
              <PasswordStrengthMeter password={newPw} />
            </div>
            <div>
              <label htmlFor="confirm-pw" className="block text-xs font-medium text-gray-600 mb-1">确认新密码</label>
              <input
                id="confirm-pw"
                type="password"
                autoComplete="new-password"
                value={confirmPw}
                onChange={(e) => setConfirmPw(e.target.value)}
                className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none focus:ring-2 ${
                  confirmPw && newPw !== confirmPw
                    ? 'border-red-400 focus:ring-red-400'
                    : 'focus:ring-[#D97000] focus:border-[#D97000]'
                }`}
              />
              {confirmPw && newPw !== confirmPw && (
                <p className="mt-1 text-xs text-red-600">两次密码不一致</p>
              )}
            </div>
            {pwError && <p role="alert" className="text-sm text-red-600">{pwError}</p>}
            <button
              type="submit"
              disabled={savingPw || !currentPw || !newPw || newPw !== confirmPw}
              className="rounded-lg bg-[#D97000] px-4 py-2 text-sm font-medium text-white hover:bg-orange-700 disabled:opacity-50 transition-colors"
            >
              {savingPw ? '更新中…' : '更新密码'}
            </button>
          </form>

          {/* 2FA section */}
          <div className="border-t pt-4">
            <div className="flex items-center justify-between gap-4 mb-3">
              <div>
                <p className="text-sm font-medium text-gray-700">双因素认证</p>
                <p className="text-xs text-gray-400 mt-0.5">使用身份验证器应用为账号添加第二层保护</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {settings.totp_enabled ? (
                  <>
                    <span className="inline-flex items-center gap-1 rounded-full bg-green-100 px-2.5 py-0.5 text-xs font-medium text-green-700">
                      <svg className="h-3 w-3" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
                        <path fillRule="evenodd" d="M16.704 4.153a.75.75 0 01.143 1.052l-8 10.5a.75.75 0 01-1.127.075l-4.5-4.5a.75.75 0 011.06-1.06l3.894 3.893 7.48-9.817a.75.75 0 011.05-.143z" clipRule="evenodd" />
                      </svg>
                      已启用
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowDisable2FAModal(true)}
                      className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 transition-colors"
                    >
                      禁用2FA
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={async () => {
                      if (twoFAStep !== 'idle') { setTwoFAStep('idle'); return }
                      // Kick off setup
                      try {
                        const res = await fetch('/api/auth/profile/2fa/setup', { method: 'POST' })
                        if (!res.ok) throw new Error('启动失败')
                        const data = await res.json() as TwoFASetupData
                        setTwoFASetupData(data)
                        setTwoFAStep('step1')
                      } catch (e) {
                        showToast(e instanceof Error ? e.message : '启动失败', 'error')
                      }
                    }}
                    className="rounded-lg border px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 transition-colors"
                  >
                    {twoFAStep !== 'idle' ? '取消' : '启用2FA'}
                  </button>
                )}
              </div>
            </div>

            {/* 3-step inline accordion */}
            <AnimatePresence initial={false}>
              {twoFAStep !== 'idle' && !settings.totp_enabled && twoFASetupData && (
                <motion.div
                  key="2fa-setup"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={TWEEN}
                  className="overflow-hidden"
                >
                  <div className="rounded-xl border bg-gray-50 p-4 space-y-4 mt-2">
                    {/* Step indicators */}
                    <div className="flex items-center gap-2 text-xs font-medium">
                      {(['step1', 'step2', 'step3'] as const).map((s, i) => (
                        <div key={s} className="flex items-center gap-1">
                          <span className={`flex h-5 w-5 items-center justify-center rounded-full text-xs font-bold ${
                            twoFAStep === s ? 'bg-[#D97000] text-white' :
                            (['step2', 'step3'].includes(twoFAStep) && i === 0) ||
                            (twoFAStep === 'step3' && i === 1)
                              ? 'bg-green-600 text-white' : 'bg-gray-200 text-gray-500'
                          }`}>
                            {((['step2', 'step3'].includes(twoFAStep) && i === 0) ||
                              (twoFAStep === 'step3' && i === 1))
                              ? <Check className="h-3 w-3" aria-hidden="true" />
                              : i + 1}
                          </span>
                          <span className={twoFAStep === s ? 'text-gray-900' : 'text-gray-400'}>
                            {['扫描二维码', '验证', '保存备用码'][i]}
                          </span>
                          {i < 2 && <span className="text-gray-300 mx-1">›</span>}
                        </div>
                      ))}
                    </div>

                    {/* Step 1: QR code + secret */}
                    {twoFAStep === 'step1' && (
                      <div className="space-y-3">
                        <p className="text-sm text-gray-600">
                          使用 Google Authenticator、Authy 或其他 TOTP 应用扫描以下二维码。
                        </p>
                        <div className="flex flex-col items-center gap-3">
                          {/* QR code rendered via Google Charts API — no tracking, just encoding */}
                          <img
                            src={`https://chart.googleapis.com/chart?chs=200x200&cht=qr&chl=${encodeURIComponent(twoFASetupData.qr_uri)}&choe=UTF-8`}
                            alt="TOTP 二维码"
                            width={200}
                            height={200}
                            className="rounded border border-gray-200"
                          />
                          <div className="w-full">
                            <p className="text-xs text-gray-500 mb-1">或手动输入密钥：</p>
                            <code className="block rounded bg-gray-100 px-3 py-1.5 text-xs font-mono text-gray-700 break-all select-all">
                              {twoFASetupData.secret}
                            </code>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setTwoFAStep('step2')}
                          className="w-full rounded-lg bg-[#D97000] px-4 py-2 text-sm font-medium text-white hover:bg-orange-700 transition-colors"
                        >
                          我已扫码，继续
                        </button>
                      </div>
                    )}

                    {/* Step 2: Confirm TOTP token */}
                    {twoFAStep === 'step2' && (
                      <div className="space-y-3">
                        <p className="text-sm text-gray-600">
                          在身份验证器应用中查看当前验证码，输入以完成绑定。
                        </p>
                        <div
                          role="group"
                          aria-label="验证码输入"
                          className="flex justify-center gap-2"
                        >
                          {twoFAConfirmDigits.map((digit, i) => (
                            <input
                              key={i}
                              type="text"
                              inputMode="numeric"
                              maxLength={1}
                              value={digit}
                              aria-label={`第${i + 1}位`}
                              autoComplete={i === 0 ? 'one-time-code' : 'off'}
                              onChange={(e) => {
                                const d = e.target.value.replace(/\D/g, '').slice(-1)
                                if (!d) return
                                const next = [...twoFAConfirmDigits]
                                next[i] = d
                                setTwoFAConfirmDigits(next)
                                setTwoFAConfirmError(null)
                                const nextEl = document.getElementById(`totp-confirm-${i + 1}`)
                                if (nextEl) (nextEl as HTMLInputElement).focus()
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Backspace') {
                                  e.preventDefault()
                                  const next = [...twoFAConfirmDigits]
                                  if (next[i]) { next[i] = ''; setTwoFAConfirmDigits(next) }
                                  else if (i > 0) {
                                    next[i - 1] = ''
                                    setTwoFAConfirmDigits(next)
                                    const prev = document.getElementById(`totp-confirm-${i - 1}`)
                                    if (prev) (prev as HTMLInputElement).focus()
                                  }
                                }
                              }}
                              id={`totp-confirm-${i}`}
                              className={[
                                'h-12 w-10 rounded border text-center text-lg font-semibold',
                                'focus:outline-none focus:ring-2 focus:ring-orange-500 transition-colors',
                                twoFAConfirmError ? 'border-red-500 bg-red-50' : 'border-gray-300 bg-white',
                              ].join(' ')}
                            />
                          ))}
                        </div>
                        {twoFAConfirmError && (
                          <p role="alert" className="text-center text-sm text-red-600">{twoFAConfirmError}</p>
                        )}
                        <button
                          type="button"
                          disabled={twoFAConfirming || twoFAConfirmDigits.join('').length < 6}
                          onClick={async () => {
                            setTwoFAConfirming(true)
                            setTwoFAConfirmError(null)
                            try {
                              const res = await fetch('/api/auth/profile/2fa/confirm', {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ token: twoFAConfirmDigits.join('') }),
                              })
                              if (!res.ok) {
                                const d = await res.json().catch(() => ({}))
                                throw new Error((d as { detail?: string }).detail ?? '验证失败')
                              }
                              setTwoFAStep('step3')
                            } catch (e) {
                              setTwoFAConfirmError(e instanceof Error ? e.message : '验证失败')
                              setTwoFAConfirmDigits(Array(6).fill(''))
                            } finally {
                              setTwoFAConfirming(false)
                            }
                          }}
                          className="w-full rounded-lg bg-[#D97000] px-4 py-2 text-sm font-medium text-white hover:bg-orange-700 disabled:opacity-50 transition-colors"
                        >
                          {twoFAConfirming ? '验证中…' : '确认绑定'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setTwoFAStep('step1')}
                          className="w-full rounded-lg border px-4 py-1.5 text-xs text-gray-600 hover:bg-gray-100 transition-colors"
                        >
                          返回上一步
                        </button>
                      </div>
                    )}

                    {/* Step 3: Backup codes */}
                    {twoFAStep === 'step3' && (
                      <div className="space-y-3">
                        <p className="text-sm font-medium text-green-700">2FA 已成功启用！</p>
                        <p className="text-xs text-gray-500">
                          请妥善保存以下备用码。每个备用码只能使用一次，当身份验证器不可用时使用。
                        </p>
                        <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-gray-100 p-3">
                          {twoFASetupData.backup_codes.map((code, i) => (
                            <code key={i} className="rounded bg-white px-2 py-1 text-xs font-mono text-gray-800 shadow-sm">
                              {code}
                            </code>
                          ))}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard.writeText(twoFASetupData!.backup_codes.join('\n'))
                            setTwoFABackupCopied(true)
                            setTimeout(() => setTwoFABackupCopied(false), 2000)
                          }}
                          className="w-full rounded-lg border px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors flex items-center justify-center gap-2"
                        >
                          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M15.666 3.888A2.25 2.25 0 0013.5 2.25h-3c-1.03 0-1.9.693-2.166 1.638m7.332 0c.055.194.084.4.084.612v0a.75.75 0 01-.75.75H9a.75.75 0 01-.75-.75v0c0-.212.03-.418.084-.612m7.332 0c.646.049 1.288.11 1.927.184 1.1.128 1.907 1.077 1.907 2.185V19.5a2.25 2.25 0 01-2.25 2.25H6.75A2.25 2.25 0 014.5 19.5V6.257c0-1.108.806-2.057 1.907-2.185a48.208 48.208 0 011.927-.184" />
                          </svg>
                          {twoFABackupCopied ? '已复制！' : '下载备用码'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSettings((s) => s ? { ...s, totp_enabled: true } : s)
                            setTwoFAStep('idle')
                            setTwoFASetupData(null)
                            showToast('2FA 已启用', 'success')
                          }}
                          className="w-full rounded-lg bg-green-600 px-4 py-2 text-sm font-medium text-white hover:bg-green-700 transition-colors"
                        >
                          完成
                        </button>
                      </div>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </Section>

        {/* ── Section 3: 活跃会话 ─────────────────────────────── */}
        <Section title="活跃会话">
          <p className="text-xs text-gray-500">
            以下是您账号当前的所有登录会话。如发现陌生设备，请立即注销并修改密码。
          </p>
          <ActiveSessionsSection showToast={showToast} />
        </Section>

        {/* ── Section 3: 通知设置 ─────────────────────────────── */}
        <Section title="通知设置">
          <NotificationSettings />
        </Section>

        {/* ── Section 4: 数据与隐私 ─────────────────────────────── */}
        <Section title="数据与隐私">
          {/* GDPR export */}
          <div>
            <p className="text-sm font-medium text-gray-700 mb-1">导出我的数据</p>
            <p className="text-xs text-gray-500 mb-3">
              根据 GDPR 规定，您可以申请导出您在平台的全部个人数据，包括学习记录、提交内容和消息。导出包将在24小时内发送至您的邮箱。
            </p>
            <Link
              href="/settings/privacy"
              className="inline-flex items-center gap-2 rounded-lg border px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors"
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" />
              </svg>
              申请数据导出
            </Link>
          </div>

          {/* Delete account danger zone */}
          <div className="border-2 border-red-200 rounded-xl p-4 mt-2 bg-red-50/40">
            <p className="text-sm font-semibold text-red-700 mb-1">危险区域</p>
            <p className="text-xs text-red-500 mb-3">
              删除账号是不可逆操作。您的所有数据将在30天保留期后永久销毁。
            </p>
            <button
              type="button"
              onClick={() => setShowDeleteModal(true)}
              className="rounded-lg border border-red-300 bg-white px-4 py-2 text-sm font-medium text-red-600 hover:bg-red-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
            >
              删除我的账号
            </button>
          </div>
        </Section>
      </section>
    </>
  )
}

'use client'

import Link from 'next/link'
import Image from 'next/image'
import { usePathname, useRouter } from 'next/navigation'
import { useState, useEffect, useCallback, useRef } from 'react'
import { AnimatePresence, motion, useReducedMotion, type Variants } from 'framer-motion'
import { useUserStore } from '@/lib/store'
import { useOnline } from '@/hooks/useOnline'
import { lmsApi } from '@/lib/api/lms'
import { communityApi } from '@/lib/api/community'
import { GlobalSearchModal } from './GlobalSearchModal'
import { HelpModal } from './HelpModal'
import { POLL_NOTIF_STORAGE_KEY, type PollNotifRecord } from '@/lib/types/poll-notif'
import ThemeToggle from '@/lib/components/ThemeToggle'

// ─── Types ────────────────────────────────────────────────────────────────────

type NotificationType =
  | 'grade'
  | 'at_risk'
  | 'deadline'
  | 'teacher_intervention'
  | 'resource_review'
  | 'new_poll'

interface NotificationItem {
  id: string
  type: NotificationType
  title: string
  description: string
  href: string
  read: boolean
  timestamp: string
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

const STORAGE_KEY = 'notif_read_ids'

function getReadIds(): Set<string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return new Set(raw ? (JSON.parse(raw) as string[]) : [])
  } catch {
    return new Set()
  }
}

function saveReadIds(ids: Set<string>): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...ids]))
  } catch {
    // storage full or unavailable — silently ignore
  }
}

function relativeTime(isoStr: string): string {
  const diff = Date.now() - new Date(isoStr).getTime()
  const mins = Math.floor(diff / 60_000)
  if (mins < 1) return '刚刚'
  if (mins < 60) return `${mins}分钟前`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `${hrs}小时前`
  return `${Math.floor(hrs / 24)}天前`
}

function hoursUntil(isoStr: string): number {
  return Math.max(0, Math.floor((new Date(isoStr).getTime() - Date.now()) / 3_600_000))
}

function isWithin7Days(isoStr: string): boolean {
  return Date.now() - new Date(isoStr).getTime() < 7 * 24 * 3_600_000
}

// ─── Notification icon by type ────────────────────────────────────────────────

function NotifIcon({ type }: { type: NotificationType }) {
  if (type === 'grade') {
    return (
      <svg className="h-4 w-4 shrink-0 text-green-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
      </svg>
    )
  }
  if (type === 'new_poll') return <PollNotifIcon />
  if (type === 'at_risk') {
    return (
      <svg className="h-4 w-4 shrink-0 text-red-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
      </svg>
    )
  }
  if (type === 'teacher_intervention') {
    return (
      <svg className="h-4 w-4 shrink-0 text-blue-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z" />
      </svg>
    )
  }
  if (type === 'resource_review') {
    return (
      <svg className="h-4 w-4 shrink-0 text-purple-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
      </svg>
    )
  }
  // deadline (default)
  return (
    <svg className="h-4 w-4 shrink-0 text-orange-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
    </svg>
  )
}

// ─── Poll icon (bar chart) ─────────────────────────────────────────────────────

function PollNotifIcon() {
  return (
    <svg className="h-4 w-4 shrink-0 text-amber-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
    </svg>
  )
}

// ─── Bell icon SVG ─────────────────────────────────────────────────────────────

function BellIcon() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" fill="none" viewBox="0 0 24 24">
      <path stroke="currentColor" strokeWidth="2" d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6 6 0 10-12 0v3.159c0 .538-.214 1.055-.595 1.437L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9"/>
    </svg>
  )
}

// ─── Notification Center hook ─────────────────────────────────────────────────

function useNotifications(role: string | undefined) {
  const [notifications, setNotifications] = useState<NotificationItem[]>([])
  const [readIds, setReadIdsState] = useState<Set<string>>(new Set())

  const load = useCallback(async () => {
    if (!role) return
    const items: NotificationItem[] = []

    try {
      if (role === 'student') {
        const courses = await lmsApi.getCourses()
        const firstCourse = courses[0]
        if (firstCourse) {
          const tasks = await lmsApi.getTasks(firstCourse.id)

          // ① Grade notifications: task graded/returned
          for (const task of tasks.slice(0, 5)) {
            try {
              const { submissions } = await lmsApi.getSubmissions(task.id)
              for (const sub of submissions) {
                if (
                  (sub.status === 'graded' || sub.status === 'returned') &&
                  isWithin7Days(sub.submitted_at)
                ) {
                  items.push({
                    id: sub.submission_id,
                    type: 'grade',
                    title: '任务已批改',
                    description:
                      sub.ai_score != null
                        ? `${task.title} · 得分: ${sub.ai_score}`
                        : `${task.title} · 批改结果已出`,
                    href: `/tasks/${task.id}`,
                    read: false,
                    timestamp: sub.submitted_at,
                  })
                }
              }
            } catch {
              // single task fetch failure — skip, don't break all
            }
          }

          // ② Teacher intervention notifications: submitted tasks awaiting review
          // We model this as: tasks with a submission in 'submitted' status for more than 24h
          // — indicates the teacher has likely looked at it.
          // True teacher comment events require a dedicated API endpoint (not yet implemented),
          // so we surface deadline-approaching submitted tasks as pending teacher review.
          for (const task of tasks.slice(0, 5)) {
            try {
              const { submissions } = await lmsApi.getSubmissions(task.id)
              for (const sub of submissions) {
                if (
                  sub.status === 'submitted' &&
                  Date.now() - new Date(sub.submitted_at).getTime() > 24 * 3_600_000 &&
                  isWithin7Days(sub.submitted_at)
                ) {
                  items.push({
                    id: `intervention_${sub.submission_id}`,
                    type: 'teacher_intervention',
                    title: '教师正在审阅',
                    description: `${task.title} · 已提交等待批改`,
                    href: `/tasks/${task.id}`,
                    read: false,
                    timestamp: sub.submitted_at,
                  })
                }
              }
            } catch {
              // skip
            }
          }

          // ③ Deadline reminders for student (tasks not yet submitted, due within 48h)
          const now = Date.now()
          for (const task of tasks) {
            if (!task.deadline) continue
            const deadlineMs = new Date(task.deadline).getTime()
            const diffHours = (deadlineMs - now) / 3_600_000
            if (diffHours > 0 && diffHours <= 48) {
              items.push({
                id: `student_deadline_${task.id}`,
                type: 'deadline',
                title: `截止临近: ${task.title}`,
                description: `还有 ${hoursUntil(task.deadline)} 小时截止`,
                href: `/tasks/${task.id}`,
                read: false,
                timestamp: task.deadline,
              })
            }
          }

          // ④ Poll notifications pushed from WebSocket (stored in localStorage by
          //    PollNotificationListener in layout.tsx). Show only recent ones (≤24h).
          try {
            const raw = typeof window !== 'undefined'
              ? localStorage.getItem(POLL_NOTIF_STORAGE_KEY)
              : null
            if (raw) {
              const parsed: unknown = JSON.parse(raw)
              const pollNotifs = Array.isArray(parsed) ? (parsed as PollNotifRecord[]) : []
              for (const pn of pollNotifs.slice(0, 5)) {
                if (Date.now() - pn.receivedAt < 24 * 3_600_000) {
                  items.push({
                    id: `poll_${pn.poll_id}`,
                    type: 'new_poll',
                    title: `新投票：${pn.title}`,
                    description: '点击参与投票',
                    href: `/poll/${encodeURIComponent(pn.poll_id)}`,
                    read: pn.read,
                    timestamp: new Date(pn.receivedAt).toISOString(),
                  })
                }
              }
            }
          } catch {
            // localStorage unavailable — skip
          }
        }
      } else if (role === 'teacher' || role === 'admin') {
        const courses = await lmsApi.getCourses()
        const firstCourse = courses[0]
        if (firstCourse) {
          // ① At-risk student notifications
          try {
            const analytics = await lmsApi.getCourseAnalytics(firstCourse.id)
            for (const s of analytics.at_risk_students.slice(0, 5)) {
              items.push({
                id: `at_risk_${s.student_id}`,
                type: 'at_risk',
                title: '学生预警',
                description: s.warning_reasons[0] ?? `风险等级: ${s.risk_level}`,
                href: `/teacher/dashboard?highlight=${s.student_id}`,
                read: false,
                timestamp: new Date().toISOString(),
              })
            }
          } catch {
            // analytics unavailable — skip
          }

          // ② Deadline reminder: ungraded submissions near deadline
          try {
            const tasks = await lmsApi.getTasks(firstCourse.id)
            const now = Date.now()
            for (const task of tasks) {
              if (!task.deadline) continue
              const deadlineMs = new Date(task.deadline).getTime()
              const diffHours = (deadlineMs - now) / 3_600_000
              if (diffHours > 0 && diffHours <= 48) {
                try {
                  const { submissions } = await lmsApi.getSubmissions(task.id)
                  const ungradedCount = submissions.filter(
                    (s) => s.status !== 'graded' && s.status !== 'returned'
                  ).length
                  if (ungradedCount > 0) {
                    items.push({
                      id: `deadline_${task.id}`,
                      type: 'deadline',
                      title: `截止临近: ${task.title}`,
                      description: `${ungradedCount} 份未批改，还有 ${hoursUntil(task.deadline)} 小时`,
                      href: `/teacher/tasks/${task.id}/grade`,
                      read: false,
                      timestamp: task.deadline,
                    })
                  }
                } catch {
                  // skip this task
                }
              }
            }
          } catch {
            // task fetch failed — skip deadline notifications
          }

          // ③ Resource review queue: pending resources awaiting review
          try {
            const { resources } = await communityApi.getReviewQueue(firstCourse.id)
            for (const r of resources.slice(0, 3)) {
              items.push({
                id: `resource_review_${r.resource_id}`,
                type: 'resource_review',
                title: '待审核资源',
                description: `${r.title} · 质量评分: ${Math.round(r.auto_quality_score * 100)}%`,
                href: '/teacher/resources/review',
                read: false,
                timestamp: new Date().toISOString(),
              })
            }
          } catch {
            // community API unavailable — skip
          }
        }
      }
    } catch {
      // top-level failure — return empty rather than crash
    }

    const persisted = getReadIds()
    setReadIdsState(persisted)
    setNotifications(
      items.map((n) => ({ ...n, read: persisted.has(n.id) }))
    )
  }, [role])

  // Initial load + 5-minute polling
  useEffect(() => {
    load()
    const interval = setInterval(load, 5 * 60_000)
    return () => clearInterval(interval)
  }, [load])

  // Reload when PollNotificationListener writes a new poll to localStorage so
  // the notification center picks it up immediately without waiting 5 minutes.
  useEffect(() => {
    function handleStorage(e: StorageEvent) {
      if (e.key === POLL_NOTIF_STORAGE_KEY) void load()
    }
    window.addEventListener('storage', handleStorage)
    return () => window.removeEventListener('storage', handleStorage)
  }, [load])

  const markRead = useCallback((id: string) => {
    setReadIdsState((prev) => {
      const next = new Set(prev)
      next.add(id)
      saveReadIds(next)
      return next
    })
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, read: true } : n))
    )
  }, [])

  const markAllRead = useCallback(() => {
    setNotifications((prev) => {
      const next = prev.map((n) => ({ ...n, read: true }))
      const ids = new Set(next.map((n) => n.id))
      saveReadIds(ids)
      setReadIdsState(ids)
      return next
    })
  }, [])

  const unreadCount = notifications.filter(
    (n) => !readIds.has(n.id)
  ).length

  return { notifications, unreadCount, markRead, markAllRead }
}

// ─── Breadcrumbs ──────────────────────────────────────────────────────────────
// Human-readable labels for well-known path segments.
// Dynamic segments like UUIDs are shown as "…" until resolved.

const SEGMENT_LABELS: Record<string, string> = {
  dashboard: '首页',
  courses: '课程',
  tasks: '任务',
  'knowledge-graph': '知识图谱',
  qa: '问答',
  teacher: '教师',
  resources: '资源',
  review: '审核',
  analytics: '班级分析',
  admin: '系统管理',
  profile: '个人资料',
  socratic: 'AI 调试助手',
  grade: '批改',
  progress: '学习进度',
  community: '社区',
}

function segmentLabel(seg: string): string {
  // Named segment
  if (SEGMENT_LABELS[seg]) return SEGMENT_LABELS[seg]
  // UUID / numeric id — keep short
  if (/^[0-9a-f-]{8,}$/i.test(seg) || /^\d+$/.test(seg)) return '详情'
  // Fallback: capitalise
  return seg.charAt(0).toUpperCase() + seg.slice(1)
}

interface Crumb {
  label: string
  href: string
}

function useBreadcrumbs(): Crumb[] | null {
  const pathname = usePathname()
  const segments = pathname.split('/').filter(Boolean)
  // Only show breadcrumbs when depth >= 3 (per CLAUDE.md rule)
  if (segments.length < 3) return null
  return segments.map((seg, i) => ({
    label: segmentLabel(seg),
    href: '/' + segments.slice(0, i + 1).join('/'),
  }))
}

// ─── TopBar ────────────────────────────────────────────────────────────────────

export default function TopBar() {
  const breadcrumbs = useBreadcrumbs()
  const isOnline = useOnline()
  const { user, clearUser } = useUserStore()
  const router = useRouter()

  // User dropdown
  const [open, setOpen] = useState(false)

  // Notification panel
  const [notifOpen, setNotifOpen] = useState(false)
  const notifRef = useRef<HTMLDivElement>(null)

  // Global search
  const [searchOpen, setSearchOpen] = useState(false)

  // Help modal
  const [helpOpen, setHelpOpen] = useState(false)

  const { notifications, unreadCount, markRead, markAllRead } =
    useNotifications(user?.role)

  // Close notification dropdown on outside click
  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false)
      }
    }
    if (notifOpen) {
      document.addEventListener('mousedown', handleClick)
    }
    return () => document.removeEventListener('mousedown', handleClick)
  }, [notifOpen])

  // Global keyboard shortcuts: Ctrl+K → search, ? → help
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      // Ignore when typing in inputs/textareas
      const tag = (e.target as HTMLElement).tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || (e.target as HTMLElement).isContentEditable) return

      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault()
        setSearchOpen(true)
        return
      }
      if (e.key === '?' && !e.ctrlKey && !e.metaKey) {
        setHelpOpen(true)
        return
      }
      // G-chord navigation shortcuts
      if (e.key === 'g') {
        // We'd need a two-key sequence; skip for now unless we add chord state
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [])

  async function handleLogout() {
    await fetch('/api/lms/auth/logout', { method: 'POST' })
    clearUser()
    router.push('/auth/login')
  }

  // System-initiated animation: tween (not spring)
  const dropdownVariants: Variants = {
    hidden: { opacity: 0, y: -10, scale: 0.97 },
    visible: {
      opacity: 1,
      y: 0,
      scale: 1,
      transition: { duration: 0.18, ease: 'easeOut' as const },
    },
    exit: { opacity: 0, y: -8, scale: 0.97, transition: { duration: 0.13, ease: 'easeIn' as const } },
  }

  // Split notifications into unread / read for section display
  const unreadNotifs = notifications.filter((n) => !n.read)
  const readNotifs = notifications.filter((n) => n.read)

  return (
    <>
      <GlobalSearchModal open={searchOpen} onClose={() => setSearchOpen(false)} />
      <HelpModal open={helpOpen} onClose={() => setHelpOpen(false)} />
      <EmailVerificationBanner />

      <div className="flex h-12 shrink-0 items-center justify-between border-b bg-white px-4">
        {/* Left: breadcrumbs or title */}
        <nav aria-label="面包屑" className="text-sm text-gray-600 min-w-0">
          {breadcrumbs ? (
            <ol className="flex items-center gap-1 truncate">
              {breadcrumbs.map((crumb, i) => (
                <li key={crumb.href} className="flex items-center gap-1 min-w-0">
                  {i > 0 && <span aria-hidden="true" className="text-gray-400 shrink-0">›</span>}
                  {i < breadcrumbs.length - 1 ? (
                    <Link href={crumb.href} className="hover:text-orange-700 truncate">{crumb.label}</Link>
                  ) : (
                    <span className="font-medium text-gray-800 truncate">{crumb.label}</span>
                  )}
                </li>
              ))}
            </ol>
          ) : (
            <span className="font-medium text-gray-800">Python Data Nexus</span>
          )}
        </nav>

        {/* Right: actions */}
        <div className="flex items-center gap-2 shrink-0 ml-3">
          {!isOnline && (
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-800">
              离线
            </span>
          )}

          {/* Global search trigger */}
          <button
            onClick={() => setSearchOpen(true)}
            aria-label="全局搜索 (Ctrl+K)"
            title="全局搜索 (Ctrl+K)"
            className="hidden sm:flex items-center gap-1.5 rounded-md border border-gray-200 bg-gray-50 px-2.5 py-1 text-xs text-gray-500 hover:border-gray-300 hover:bg-white"
          >
            <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <circle cx="11" cy="11" r="8" />
              <path strokeLinecap="round" d="m21 21-4.35-4.35" />
            </svg>
            <span>搜索</span>
            <kbd className="rounded border border-gray-200 bg-white px-1 text-[10px] text-gray-400">⌘K</kbd>
          </button>

          {/* Help button */}
          <button
            onClick={() => setHelpOpen(true)}
            aria-label="键盘快捷键帮助 (?)"
            title="键盘快捷键帮助 (?)"
            className="flex h-8 w-8 items-center justify-center rounded-full text-gray-400 hover:bg-gray-100 hover:text-gray-600"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M8.228 9c.549-1.165 2.03-2 3.772-2 2.21 0 4 1.343 4 3 0 1.4-1.278 2.575-3.006 2.907-.542.104-.994.54-.994 1.093m0 3h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          </button>

          {/* Notification bell */}
          {user && (
            <div className="relative" ref={notifRef}>
              <button
                aria-label={`通知${unreadCount > 0 ? `，${unreadCount}条未读` : ''}`}
                aria-expanded={notifOpen}
                aria-haspopup="true"
                onClick={() => setNotifOpen((v) => !v)}
                className="relative flex h-8 w-8 items-center justify-center rounded-full text-gray-600 hover:bg-gray-100"
              >
                <BellIcon />
                {unreadCount > 0 && (
                  <span
                    aria-hidden="true"
                    className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-orange-500 px-1 text-[10px] font-bold text-white leading-none"
                  >
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>

              <AnimatePresence>
                {notifOpen && (
                  <motion.div
                    key="notif-panel"
                    role="dialog"
                    aria-label="通知中心"
                    variants={dropdownVariants}
                    initial="hidden"
                    animate="visible"
                    exit="exit"
                    className="absolute right-0 top-10 z-50 w-80 max-h-96 overflow-y-auto rounded-lg border bg-white shadow-lg"
                  >
                    {/* Header */}
                    <div className="sticky top-0 flex items-center justify-between border-b bg-white px-4 py-2.5">
                      <span className="text-sm font-semibold text-gray-800">
                        通知
                        {unreadCount > 0 && (
                          <span className="ml-1.5 inline-flex items-center justify-center rounded-full bg-orange-100 px-1.5 py-0.5 text-xs font-medium text-orange-700">
                            {unreadCount}
                          </span>
                        )}
                      </span>
                      {unreadNotifs.length > 0 && (
                        <button
                          onClick={markAllRead}
                          className="text-xs text-orange-600 hover:text-orange-700"
                        >
                          全部已读
                        </button>
                      )}
                    </div>

                    {/* Empty state */}
                    {notifications.length === 0 && (
                      <div className="flex flex-col items-center gap-2 px-4 py-8 text-center text-sm text-gray-500">
                        <BellIcon />
                        <span>暂无通知</span>
                        <span className="text-xs text-gray-400">任务批改、截止提醒、教师消息将在此显示</span>
                      </div>
                    )}

                    {/* Unread section */}
                    {unreadNotifs.length > 0 && (
                      <>
                        <div className="px-4 py-1.5 text-xs font-semibold uppercase tracking-wide text-gray-400">
                          未读
                        </div>
                        <ul>
                          {unreadNotifs.map((n) => (
                            <NotifRow
                              key={n.id}
                              n={n}
                              onRead={() => { markRead(n.id); setNotifOpen(false) }}
                            />
                          ))}
                        </ul>
                      </>
                    )}

                    {/* Read section */}
                    {readNotifs.length > 0 && (
                      <>
                        <div className="px-4 py-1.5 text-xs font-semibold uppercase tracking-wide text-gray-400 border-t mt-1">
                          已读
                        </div>
                        <ul>
                          {readNotifs.slice(0, 5).map((n) => (
                            <NotifRow
                              key={n.id}
                              n={n}
                              onRead={() => setNotifOpen(false)}
                            />
                          ))}
                        </ul>
                      </>
                    )}

                    {/* Footer link to full inbox */}
                    <div className="sticky bottom-0 border-t bg-gray-50 px-4 py-2 text-center">
                      <Link
                        href="/notifications"
                        onClick={() => setNotifOpen(false)}
                        className="text-xs text-orange-600 hover:text-orange-700 hover:underline font-medium"
                      >
                        查看全部通知 →
                      </Link>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}

          {/* Theme toggle */}
          <ThemeToggle />

          {/* User avatar menu */}
          {user && (
            <div className="relative">
              <button
                aria-label="用户菜单"
                aria-expanded={open}
                onClick={() => setOpen((v) => !v)}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-orange-100 text-sm font-medium text-orange-700"
              >
                {user.avatar ? (
                  <Image src={user.avatar} alt={user.name} width={32} height={32} className="rounded-full object-cover" />
                ) : (
                  user.name.charAt(0).toUpperCase()
                )}
              </button>

              {open && (
                <div
                  role="menu"
                  className="absolute right-0 top-10 z-50 w-40 rounded-md border bg-white py-1 shadow-md"
                >
                  <Link
                    href="/profile"
                    role="menuitem"
                    onClick={() => setOpen(false)}
                    className="block px-4 py-2 text-sm text-gray-700 hover:bg-gray-50"
                  >
                    个人资料
                  </Link>
                  <Link
                    href="/settings"
                    role="menuitem"
                    onClick={() => setOpen(false)}
                    className="block px-4 py-2 text-sm text-gray-700 hover:bg-gray-50"
                  >
                    账号设置
                  </Link>
                  <button
                    role="menuitem"
                    onClick={handleLogout}
                    className="block w-full px-4 py-2 text-left text-sm text-gray-700 hover:bg-gray-50"
                  >
                    退出登录
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </>
  )
}

// ─── EmailVerificationBanner ──────────────────────────────────────────────────

const EMAIL_VERIFY_DISMISS_KEY = "email_verify_banner_dismissed"

function EmailVerificationBanner() {
  const { user } = useUserStore()
  const [dismissed, setDismissed] = useState(false)
  const prefersReduced = useReducedMotion()

  useEffect(() => {
    try {
      if (sessionStorage.getItem(EMAIL_VERIFY_DISMISS_KEY) === "1") {
        setDismissed(true)
      }
    } catch {
      // sessionStorage unavailable (e.g., private mode with restrictions)
    }
  }, [])

  // Only show for students with email_verified explicitly false
  const shouldShow =
    !dismissed &&
    user?.role === "student" &&
    user?.email_verified === false

  if (!shouldShow) return null

  function handleDismiss() {
    setDismissed(true)
    try {
      sessionStorage.setItem(EMAIL_VERIFY_DISMISS_KEY, "1")
    } catch {
      // silent
    }
  }

  return (
    <motion.div
      initial={prefersReduced ? false : { height: 0, opacity: 0 }}
      animate={{ height: "auto", opacity: prefersReduced ? 1 : 1 }}
      exit={{ height: 0, opacity: 0 }}
      transition={{ type: "tween", ease: "easeOut", duration: prefersReduced ? 0 : 0.2 }}
      style={{ overflow: "hidden" }}
      role="alert"
      aria-live="polite"
    >
      <div className="flex items-center justify-between bg-amber-50 px-4 py-2 text-sm text-amber-800 border-b border-amber-200">
        <span>
          您的邮箱尚未验证，部分功能受限。
          {" "}
          <Link
            href="/auth/verify-email"
            className="font-medium underline hover:text-amber-900"
          >
            立即验证
          </Link>
        </span>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="关闭验证提醒"
          className="ml-4 shrink-0 text-amber-600 hover:text-amber-900"
        >
          ×
        </button>
      </div>
    </motion.div>
  )
}

// ─── NotifRow sub-component ───────────────────────────────────────────────────

function NotifRow({
  n,
  onRead,
}: {
  n: NotificationItem
  onRead: () => void
}) {
  return (
    <li>
      <Link
        href={n.href}
        onClick={onRead}
        className={`flex gap-3 px-4 py-3 text-left transition-colors hover:bg-gray-50 ${
          !n.read
            ? 'border-l-2 border-orange-500'
            : 'border-l-2 border-transparent'
        }`}
      >
        <span className="mt-0.5 shrink-0">
          <NotifIcon type={n.type} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm text-gray-800">{n.title}</p>
          <p className="mt-0.5 truncate text-xs text-gray-500">{n.description}</p>
          <p className="mt-1 text-xs text-gray-400">{relativeTime(n.timestamp)}</p>
        </div>
        {!n.read && (
          <span
            aria-hidden="true"
            className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-orange-500"
          />
        )}
      </Link>
    </li>
  )
}

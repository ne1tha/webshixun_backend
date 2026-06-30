'use client'

import { Component, type ReactNode, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import SideNav from '@/app/(app)/components/SideNav'
import TopBar from '@/app/(app)/components/TopBar'
import SyncStatusBanner from '@/app/(app)/components/SyncStatusBanner'
import OfflineBanner from '@/components/pwa/OfflineBanner'
import { useUserStore, useSyncStore } from '@/lib/store'
import { lmsApi } from '@/lib/api/lms'
import { platformApi } from '@/lib/api/platform'
import { pollWebSocket, type PollEvent } from '@/lib/ws/PollWebSocket'
import type { PollNotifRecord } from '@/lib/types/poll-notif'
import { POLL_NOTIF_STORAGE_KEY } from '@/lib/types/poll-notif'

// ── JWT refresh ───────────────────────────────────────────────────────────────
const REFRESH_INTERVAL = 14 * 60 * 1000 // 14 min (token TTL 15 min)

function JwtRefresher() {
  useEffect(() => {
    const id = setInterval(async () => {
      await fetch('/api/lms/auth/refresh', { method: 'POST' })
    }, REFRESH_INTERVAL)
    return () => clearInterval(id)
  }, [])
  return null
}

// ── Store mount ───────────────────────────────────────────────────────────────
function StoreMounter() {
  const refreshUser = useUserStore((s) => s.refreshUser)
  const user = useUserStore((s) => s.user)
  const setPrimaryCourseId = useUserStore((s) => s.setPrimaryCourseId)

  // Bootstrap user identity
  useEffect(() => { void refreshUser() }, [refreshUser])

  // After user loads, fetch the first enrolled course so SideNav can link
  // directly to /knowledge-graph/:courseId instead of going via the redirect
  // index. Runs only once per user session. Silently swallowed on error —
  // the /knowledge-graph index page is the authoritative fallback.
  useEffect(() => {
    if (!user) return
    let cancelled = false
    lmsApi.getCourses().then((courses) => {
      if (!cancelled) setPrimaryCourseId(courses[0]?.id ?? null)
    }).catch(() => { /* non-critical */ })
    return () => { cancelled = true }
  }, [user, setPrimaryCourseId])

  return null
}

// ── Global ErrorBoundary ──────────────────────────────────────────────────────
interface EBState { error: Error | null }

class ErrorBoundary extends Component<{ children: ReactNode }, EBState> {
  state: EBState = { error: null }

  static getDerivedStateFromError(error: Error): EBState {
    return { error }
  }

  render() {
    const { error } = this.state
    if (error) {
      if (process.env.NODE_ENV === 'development') {
        console.error('[ErrorBoundary]', error)
      }
      return (
        <div role="alert" className="flex flex-col items-center justify-center h-full gap-4 p-8">
          <p className="text-red-700 font-medium">页面暂时出现问题，请刷新重试</p>
          <button
            onClick={() => this.setState({ error: null })}
            className="rounded-md bg-orange-600 px-4 py-2 text-sm text-white hover:bg-orange-700"
          >
            重试
          </button>
        </div>
      )
    }
    return this.props.children
  }
}

// ── Cross-device sync visual indicator ───────────────────────────────────────
// Shows a dismissible banner when learner state was updated on another device
// (i.e. server `updated_at` is newer than the locally-cached last-activity ts).
// Design basis: design/platforms/ux/student-flow.md §7.3–7.4 — the layout-level
// indicator is deliberately lighter than the full "继续上次" dashboard card;
// it simply signals "your progress is up to date from another device" without
// requiring the user to act.
//
// Mechanism: on mount, compare `learner_state.updated_at` from the server against
// `ndx_last_local_at` stored in localStorage. If the server timestamp is >60s
// newer, another device was active — show the banner. Dismissed per-session via
// in-memory state (not localStorage) so it can reappear on next tab/reload if
// still relevant.

const LOCAL_ACTIVITY_KEY = 'ndx_last_local_at'
const CROSS_DEVICE_THRESHOLD_MS = 60_000 // 1 minute

function useCrossDeviceActivity(userId: string | null, courseId: string | null) {
  const [show, setShow] = useState(false)
  const [dismissed, setDismissed] = useState(false)

  useEffect(() => {
    if (!userId || !courseId) return
    let cancelled = false

    platformApi.getLearnerState(userId, courseId)
      .then((state) => {
        if (cancelled) return
        const serverTs = new Date(state.updated_at).getTime()
        const localRaw = typeof window !== 'undefined'
          ? localStorage.getItem(LOCAL_ACTIVITY_KEY)
          : null
        const localTs = localRaw ? parseInt(localRaw, 10) : 0

        // Show banner only if the server has activity more recent than local
        // AND the local value exists (meaning this isn't a brand-new session)
        if (localTs > 0 && serverTs - localTs > CROSS_DEVICE_THRESHOLD_MS) {
          setShow(true)
        }
      })
      .catch(() => { /* non-critical — silently swallow */ })

    return () => { cancelled = true }
  }, [userId, courseId])

  return {
    show: show && !dismissed,
    dismiss: () => setDismissed(true),
  }
}

// Records the current device's last local activity timestamp (called by the
// layout so every page navigation updates the local marker).
function useLocalActivityStamp() {
  useEffect(() => {
    try {
      localStorage.setItem(LOCAL_ACTIVITY_KEY, String(Date.now()))
    } catch {
      // storage unavailable — non-critical
    }
  }, [])
}

function CrossDeviceSyncBanner() {
  const user = useUserStore((s) => s.user)
  const primaryCourseId = useUserStore((s) => s.primaryCourseId)
  useLocalActivityStamp()

  const { show, dismiss } = useCrossDeviceActivity(
    user?.role === 'student' ? (user.id) : null,
    primaryCourseId,
  )

  if (!show) return null

  return (
    <div
      role="status"
      aria-live="polite"
      className="w-full bg-sky-50 border-b border-sky-200 px-4 py-2 text-sm text-sky-800 flex items-center justify-between"
    >
      <span className="flex items-center gap-2">
        {/* Device relay icon — two overlapping device outlines */}
        <svg
          aria-hidden="true"
          className="h-4 w-4 shrink-0 text-sky-600"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={1.8}
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
        </svg>
        进度已从其他设备同步
      </span>
      <button
        onClick={dismiss}
        aria-label="关闭跨设备同步提示"
        className="text-sky-600 hover:text-sky-800 text-xs underline shrink-0 ml-3"
      >
        知道了
      </button>
    </div>
  )
}

// ── Poll notification store (localStorage, survives page nav) ─────────────────
function readPollNotifs(): PollNotifRecord[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = localStorage.getItem(POLL_NOTIF_STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as PollNotifRecord[]) : []
  } catch {
    return []
  }
}

function appendPollNotif(record: PollNotifRecord): void {
  try {
    const existing = readPollNotifs()
    // Deduplicate by poll_id
    const filtered = existing.filter((r) => r.poll_id !== record.poll_id)
    localStorage.setItem(POLL_NOTIF_STORAGE_KEY, JSON.stringify([record, ...filtered].slice(0, 50)))
  } catch {
    // localStorage unavailable
  }
}

// ── Poll notification banner ───────────────────────────────────────────────────
const BANNER_TWEEN = { type: 'tween', ease: 'easeOut', duration: 0.2 } as const
const BANNER_DISMISS_MS = 10_000

function PollNotificationBanner({
  event,
  onDismiss,
}: {
  event: PollEvent
  onDismiss: () => void
}) {
  const router = useRouter()
  const prefersReduced = useReducedMotion()
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    timerRef.current = setTimeout(onDismiss, BANNER_DISMISS_MS)
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [onDismiss])

  function handleClick() {
    if (timerRef.current) clearTimeout(timerRef.current)
    router.push(`/poll/${encodeURIComponent(event.poll_id)}`)
    onDismiss()
  }

  return (
    <motion.div
      role="status"
      aria-live="polite"
      aria-label={`新投票开始：${event.title}`}
      initial={prefersReduced ? { opacity: 0 } : { opacity: 0, y: -48 }}
      animate={prefersReduced ? { opacity: 1 } : { opacity: 1, y: 0 }}
      exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: -48 }}
      transition={BANNER_TWEEN}
      className="w-full bg-amber-500 px-4 py-2 text-sm text-white flex items-center justify-between gap-3 shadow-sm"
    >
      <button
        type="button"
        onClick={handleClick}
        className="flex items-center gap-2 flex-1 min-w-0 text-left hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-white rounded"
      >
        {/* Poll icon */}
        <svg
          aria-hidden="true"
          className="h-4 w-4 shrink-0"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
        </svg>
        <span className="truncate font-medium">
          新投票开始：{event.title} — 点击参与
        </span>
      </button>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="关闭投票提醒"
        className="shrink-0 text-white/80 hover:text-white ml-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-white rounded"
      >
        <svg aria-hidden="true" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
        </svg>
      </button>
    </motion.div>
  )
}

// ── PollNotificationListener ───────────────────────────────────────────────────
// Single instance per layout. Connects the singleton PollWebSocket and manages
// the transient banner state. Only shows to students (teachers are the senders).
function PollNotificationListener() {
  const user = useUserStore((s) => s.user)
  const [activeBanner, setActiveBanner] = useState<PollEvent | null>(null)
  const dismissRef = useRef<() => void>(() => setActiveBanner(null))
  dismissRef.current = () => setActiveBanner(null)

  // Connect WebSocket when user is a student; disconnect on unmount / role change
  useEffect(() => {
    if (user?.role !== 'student') return

    pollWebSocket.connect()

    const unsub = pollWebSocket.onPollEvent((event) => {
      // Store in notification center
      appendPollNotif({
        poll_id: event.poll_id,
        title: event.title,
        course_id: event.course_id,
        ends_at: event.ends_at,
        receivedAt: Date.now(),
        read: false,
      })
      // Show banner (replaces any existing banner)
      setActiveBanner(event)
    })

    return () => {
      unsub()
      pollWebSocket.destroy()
    }
  }, [user?.role])

  return (
    <AnimatePresence>
      {activeBanner && (
        <PollNotificationBanner
          key={activeBanner.poll_id}
          event={activeBanner}
          onDismiss={dismissRef.current}
        />
      )}
    </AnimatePresence>
  )
}

// ── SyncError Banner (syncStatus==='error' only) ──────────────────────────────
function SyncErrorBanner() {
  const { syncStatus, setSyncStatus } = useSyncStore()
  if (syncStatus !== 'error') return null
  return (
    <div role="alert" className="w-full bg-amber-50 border-b border-amber-200 px-4 py-2 text-sm text-amber-800 flex items-center justify-between">
      <span>同步失败，数据可能不是最新</span>
      <button
        onClick={() => setSyncStatus('idle')}
        className="underline text-amber-900 hover:text-amber-700 text-xs"
      >
        重试
      </button>
    </div>
  )
}

// ── Layout ────────────────────────────────────────────────────────────────────
export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-screen overflow-hidden">
      <StoreMounter />
      <JwtRefresher />
      <SideNav />
      <div className="flex flex-1 flex-col overflow-hidden">
        <TopBar />
        <OfflineBanner />
        <SyncStatusBanner />
        <CrossDeviceSyncBanner />
        <SyncErrorBanner />
        <PollNotificationListener />
        <main className="flex-1 overflow-auto p-4 bg-gray-50">
          <ErrorBoundary>{children}</ErrorBoundary>
        </main>
      </div>
    </div>
  )
}

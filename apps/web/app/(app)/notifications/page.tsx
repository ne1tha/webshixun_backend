'use client'

/**
 * Student Notification Inbox  /notifications
 *
 * Shows:
 * 1. Course announcements across all enrolled courses (read/unread state)
 * 2. Grading notifications (submission status = graded/returned, pulled from submissions)
 * 3. Teacher intervention alerts (from localStorage — set by teacher dashboard on triggerIntervention)
 *
 * Design:
 * - Grouped by type: 公告 / 批改结果 / 教师通知
 * - Unread badge with total count
 * - Mark-as-read on item click (announcements via API, others via localStorage)
 * - Pull-to-refresh pattern with manual refresh button
 *
 * Motion: tween for system-initiated, spring for user tap
 * WCAG: aria-live for new badge count, role=status on unread count
 * No mock data
 */

import { useEffect, useReducer, useCallback, useState } from 'react'
import Link from 'next/link'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import { useUserStore } from '@/lib/store'
import { lmsApi } from '@/lib/api/lms'
import { communityApi } from '@/lib/api/community'
import type { Announcement, Course, Submission, Task } from '@/lib/types/lms'
import type { PollNotifRecord } from '@/lib/types/poll-notif'
import { POLL_NOTIF_STORAGE_KEY, POLL_NOTIF_READ_STORAGE_KEY } from '@/lib/types/poll-notif'
import { EmptyState } from '@/lib/components/EmptyState'
import { formatRelative, formatDueDate } from '@/lib/utils/date'

// ── Poll notification localStorage helpers ────────────────────────────────────
const POLL_NOTIF_READ_KEY = POLL_NOTIF_READ_STORAGE_KEY

function readPollNotifRecords(): PollNotifRecord[] {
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

const TWEEN = { type: 'tween', ease: [0, 0, 0.2, 1], duration: 0.22 } as const
const SPRING = { type: 'spring', stiffness: 360, damping: 30 } as const

const INTERVENTION_KEY = 'edu_platform:teacher:notified_at'

// ── Intervention alert record (written by teacher dashboard) ───────────────────
interface InterventionRecord {
  notifiedAt: number
  interventionId: string
}

function readInterventionAlerts(): Array<{ studentId: string; notifiedAt: number; interventionId: string }> {
  try {
    const raw = localStorage.getItem(INTERVENTION_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as Record<string, InterventionRecord>
    return Object.entries(parsed).map(([studentId, val]) => ({
      studentId,
      notifiedAt: val.notifiedAt,
      interventionId: val.interventionId,
    }))
  } catch {
    return []
  }
}

interface ModRequestRecord {
  id: string
  resourceId: string
  resourceTitle: string
  comment: string
  createdAt: number
  studentId: string
}

function readModificationRequests(userId: string, readIds: Set<string>): ModificationRequestedNotif[] {
  try {
    const raw = localStorage.getItem(MOD_REQUESTS_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as ModRequestRecord[]
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((r) => r.studentId === userId)
      .map((r) => ({
        kind: 'resource_modification_requested' as const,
        id: r.id,
        resourceId: r.resourceId,
        resourceTitle: r.resourceTitle,
        comment: r.comment,
        createdAt: r.createdAt,
        read: readIds.has(r.id),
      }))
  } catch {
    return []
  }
}

// ── Notification item types ────────────────────────────────────────────────────
interface AnnouncementNotif {
  kind: 'announcement'
  id: string
  courseId: string
  courseName: string
  title: string
  bodyMd: string
  pinned: boolean
  createdAt: string
  readAt: string | null
}

interface GradingNotif {
  kind: 'grading'
  id: string
  taskId: string
  taskTitle: string
  score: number | null
  submittedAt: string
  read: boolean
}

interface InterventionNotif {
  kind: 'intervention'
  id: string
  notifiedAt: number
  read: boolean
}

interface ModificationRequestedNotif {
  kind: 'resource_modification_requested'
  id: string
  resourceId: string
  resourceTitle: string
  comment: string
  createdAt: number
  read: boolean
}

interface PollStartedNotif {
  kind: 'poll_started'
  id: string
  pollId: string
  title: string
  courseId: string
  endsAt: string | null
  receivedAt: number
  read: boolean
}

interface ResourceApprovedNotif {
  kind: 'resource_approved'
  id: string
  resourceId: string
  resourceTitle: string
  reviewedAt: string
  read: boolean
}

interface ResourceRejectedNotif {
  kind: 'resource_rejected'
  id: string
  resourceId: string
  resourceTitle: string
  reason: string | null
  reviewedAt: string
  read: boolean
}

type NotifItem = AnnouncementNotif | GradingNotif | InterventionNotif | ModificationRequestedNotif | PollStartedNotif | ResourceApprovedNotif | ResourceRejectedNotif

// localStorage keys
const GRADING_READ_KEY = 'edu_platform:student:grading_read_ids'
const INTERVENTION_READ_KEY = 'edu_platform:student:intervention_read_ids'
const MOD_REQUEST_READ_KEY = 'edu_platform:student:mod_request_read_ids'
const MOD_REQUESTS_KEY = 'edu_platform:student:mod_requests'
const RESOURCE_APPROVED_READ_KEY = 'edu_platform:student:resource_approved_read_ids'
const RESOURCE_REJECTED_READ_KEY = 'edu_platform:student:resource_rejected_read_ids'

function readLocalReadIds(key: string): Set<string> {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return new Set()
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return new Set()
    return new Set(parsed as string[])
  } catch {
    return new Set()
  }
}

function addLocalReadId(key: string, id: string): void {
  try {
    const ids = readLocalReadIds(key)
    ids.add(id)
    localStorage.setItem(key, JSON.stringify([...ids]))
  } catch {
    // localStorage unavailable
  }
}

// ── State ──────────────────────────────────────────────────────────────────────
interface PageState {
  phase: 'loading' | 'ready' | 'error'
  items: NotifItem[]
  gradingReadIds: Set<string>
  interventionReadIds: Set<string>
  modRequestReadIds: Set<string>
  pollReadIds: Set<string>
  resourceApprovedReadIds: Set<string>
  resourceRejectedReadIds: Set<string>
  error: string | null
  refreshing: boolean
  clearing: boolean
}

type PageAction =
  | { type: 'LOADED'; items: NotifItem[]; gradingReadIds: Set<string>; interventionReadIds: Set<string>; modRequestReadIds: Set<string>; pollReadIds: Set<string>; resourceApprovedReadIds: Set<string>; resourceRejectedReadIds: Set<string> }
  | { type: 'ERROR'; message: string }
  | { type: 'REFRESHING'; value: boolean }
  | { type: 'MARK_ANNOUNCEMENT_READ'; announcementId: string }
  | { type: 'UNMARK_ANNOUNCEMENT_READ'; announcementId: string }
  | { type: 'MARK_GRADING_READ'; id: string }
  | { type: 'MARK_INTERVENTION_READ'; id: string }
  | { type: 'MARK_MOD_REQUEST_READ'; id: string }
  | { type: 'MARK_POLL_READ'; id: string }
  | { type: 'MARK_RESOURCE_APPROVED_READ'; id: string }
  | { type: 'MARK_RESOURCE_REJECTED_READ'; id: string }
  | { type: 'CLEAR_ALL' }
  | { type: 'RESTORE_ALL'; snapshot: Pick<PageState, 'items' | 'gradingReadIds' | 'interventionReadIds' | 'modRequestReadIds' | 'pollReadIds' | 'resourceApprovedReadIds' | 'resourceRejectedReadIds'> }
  | { type: 'CLEARING'; value: boolean }

const INITIAL: PageState = {
  phase: 'loading',
  items: [],
  gradingReadIds: new Set(),
  interventionReadIds: new Set(),
  modRequestReadIds: new Set(),
  pollReadIds: new Set(),
  resourceApprovedReadIds: new Set(),
  resourceRejectedReadIds: new Set(),
  error: null,
  refreshing: false,
  clearing: false,
}

function reducer(state: PageState, action: PageAction): PageState {
  switch (action.type) {
    case 'LOADED':
      return {
        ...state,
        phase: 'ready',
        items: action.items,
        gradingReadIds: action.gradingReadIds,
        interventionReadIds: action.interventionReadIds,
        modRequestReadIds: action.modRequestReadIds,
        pollReadIds: action.pollReadIds,
        resourceApprovedReadIds: action.resourceApprovedReadIds,
        resourceRejectedReadIds: action.resourceRejectedReadIds,
        refreshing: false,
        error: null,
      }
    case 'ERROR':
      return { ...state, phase: 'error', error: action.message, refreshing: false }
    case 'REFRESHING':
      return { ...state, refreshing: action.value }
    case 'MARK_ANNOUNCEMENT_READ':
      return {
        ...state,
        items: state.items.map((item) =>
          item.kind === 'announcement' && item.id === action.announcementId
            ? { ...item, readAt: new Date().toISOString() }
            : item
        ),
      }
    case 'UNMARK_ANNOUNCEMENT_READ':
      return {
        ...state,
        items: state.items.map((item) =>
          item.kind === 'announcement' && item.id === action.announcementId
            ? { ...item, readAt: null }
            : item
        ),
      }
    case 'RESTORE_ALL':
      return {
        ...state,
        items: action.snapshot.items,
        gradingReadIds: action.snapshot.gradingReadIds,
        interventionReadIds: action.snapshot.interventionReadIds,
        modRequestReadIds: action.snapshot.modRequestReadIds,
        pollReadIds: action.snapshot.pollReadIds,
        resourceApprovedReadIds: action.snapshot.resourceApprovedReadIds,
        resourceRejectedReadIds: action.snapshot.resourceRejectedReadIds,
        clearing: false,
      }
    case 'MARK_GRADING_READ': {
      const next = new Set(state.gradingReadIds)
      next.add(action.id)
      return { ...state, gradingReadIds: next }
    }
    case 'MARK_INTERVENTION_READ': {
      const next = new Set(state.interventionReadIds)
      next.add(action.id)
      return { ...state, interventionReadIds: next }
    }
    case 'MARK_MOD_REQUEST_READ': {
      const next = new Set(state.modRequestReadIds)
      next.add(action.id)
      return { ...state, modRequestReadIds: next }
    }
    case 'MARK_POLL_READ': {
      const next = new Set(state.pollReadIds)
      next.add(action.id)
      return { ...state, pollReadIds: next }
    }
    case 'MARK_RESOURCE_APPROVED_READ': {
      const next = new Set(state.resourceApprovedReadIds)
      next.add(action.id)
      return { ...state, resourceApprovedReadIds: next }
    }
    case 'MARK_RESOURCE_REJECTED_READ': {
      const next = new Set(state.resourceRejectedReadIds)
      next.add(action.id)
      return { ...state, resourceRejectedReadIds: next }
    }
    case 'CLEAR_ALL':
      return {
        ...state,
        items: [],
        gradingReadIds: new Set(),
        interventionReadIds: new Set(),
        modRequestReadIds: new Set(),
        pollReadIds: new Set(),
        resourceApprovedReadIds: new Set(),
        resourceRejectedReadIds: new Set(),
        clearing: false,
      }
    case 'CLEARING':
      return { ...state, clearing: action.value }
    default:
      return state
  }
}

// ── Helpers ────────────────────────────────────────────────────────────────────
function isUnread(item: NotifItem, gradingRead: Set<string>, interventionRead: Set<string>, modRequestRead: Set<string>, pollRead: Set<string>, resourceApprovedRead: Set<string>, resourceRejectedRead: Set<string>): boolean {
  switch (item.kind) {
    case 'announcement': return item.readAt === null
    case 'grading': return !gradingRead.has(item.id)
    case 'intervention': return !interventionRead.has(item.id)
    case 'resource_modification_requested': return !modRequestRead.has(item.id)
    case 'poll_started': return !pollRead.has(item.id)
    case 'resource_approved': return !resourceApprovedRead.has(item.id)
    case 'resource_rejected': return !resourceRejectedRead.has(item.id)
  }
}

// ── Item renderers ─────────────────────────────────────────────────────────────
function AnnouncementItem({
  item,
  unread,
  onRead,
}: {
  item: AnnouncementNotif
  unread: boolean
  onRead: () => void
}) {
  const prefersReduced = useReducedMotion()
  return (
    <motion.div
      layout
      transition={prefersReduced ? { duration: 0 } : TWEEN}
      className={`rounded-lg border overflow-hidden cursor-pointer transition-colors ${
        unread ? 'border-gray-200 bg-gray-50 hover:bg-gray-100' : 'border-gray-200 bg-white hover:bg-gray-50'
      }`}
      onClick={onRead}
      role="article"
      aria-label={`课程公告：${item.title}${unread ? '（未读）' : ''}`}
    >
      <div className="flex items-stretch">
        {/* left color stripe: gray for announcement */}
        <div className="w-1 bg-gray-400 shrink-0" aria-hidden="true" />
        <div className="flex items-start gap-3 flex-1 min-w-0 p-4">
          {/* megaphone icon */}
          <div className="flex items-center justify-center h-8 w-8 rounded-full bg-gray-100 shrink-0 mt-0.5" aria-hidden="true">
            <svg className="h-4 w-4 text-gray-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M11 5.882V19.24a1.76 1.76 0 01-3.417.592l-2.147-6.15M18 13a3 3 0 100-6M5.436 13.683A4.001 4.001 0 017 6h1.832c4.1 0 7.625-1.234 9.168-3v14c-1.543-1.766-5.067-3-9.168-3H7a3.988 3.988 0 01-1.564-.317z" />
            </svg>
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap mb-1">
              <span className="text-xs font-medium text-gray-600 bg-gray-100 px-1.5 py-0.5 rounded">
                {item.courseName}
              </span>
              {item.pinned && (
                <span className="text-xs text-gray-500 bg-gray-100 px-1.5 py-0.5 rounded">置顶</span>
              )}
            </div>
            <p className="text-sm font-medium text-gray-800 truncate" title={item.title}>{item.title}</p>
            <p className="text-xs text-gray-500 mt-0.5 line-clamp-2">{item.bodyMd}</p>
          </div>
          <div className="flex flex-col items-end gap-1 shrink-0">
            {unread && <span className="h-2 w-2 rounded-full bg-orange-500" aria-label="未读" />}
            <span className="text-xs text-gray-400">{formatRelative(item.createdAt)}</span>
          </div>
        </div>
      </div>
    </motion.div>
  )
}

function GradingItem({
  item,
  unread,
  onRead,
}: {
  item: GradingNotif
  unread: boolean
  onRead: () => void
}) {
  const prefersReduced = useReducedMotion()
  return (
    <motion.div
      layout
      transition={prefersReduced ? { duration: 0 } : TWEEN}
      className={`rounded-lg border overflow-hidden transition-colors ${
        unread ? 'border-gray-200 bg-orange-50 hover:bg-orange-100' : 'border-gray-200 bg-white hover:bg-gray-50'
      }`}
      role="article"
      aria-label={`批改结果：${item.taskTitle}${unread ? '（未读）' : ''}`}
    >
      <div className="flex items-stretch">
        {/* left color stripe: orange for grade_posted */}
        <div className="w-1 bg-orange-400 shrink-0" aria-hidden="true" />
        <div className="flex items-center gap-3 flex-1 min-w-0 p-4">
          {/* star icon */}
          <div className="flex items-center justify-center h-8 w-8 rounded-full bg-orange-100 shrink-0" aria-hidden="true">
            <svg className="h-4 w-4 text-orange-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.197-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z" />
            </svg>
          </div>
          <div className="flex-1 min-w-0">
            <Link
              href={`/tasks/${item.taskId}`}
              onClick={onRead}
              className="text-sm font-medium text-gray-800 hover:text-orange-700 hover:underline truncate block"
              title={`《${item.taskTitle}》批改结果已出${item.score !== null ? '：' + String(item.score) + '分' : ''}`}
            >
              {`《${item.taskTitle}》批改结果已出`}
            </Link>
            <p className="text-xs text-gray-500 mt-0.5">点击查看详细批改反馈</p>
          </div>
          <div className="flex flex-col items-end gap-1 shrink-0">
            {unread && <span className="h-2 w-2 rounded-full bg-orange-500" aria-label="未读" />}
            <span className="text-xs text-gray-400">{formatRelative(item.submittedAt)}</span>
          </div>
        </div>
      </div>
    </motion.div>
  )
}

function InterventionItem({
  item,
  unread,
  onRead,
}: {
  item: InterventionNotif
  unread: boolean
  onRead: () => void
}) {
  const prefersReduced = useReducedMotion()
  return (
    <motion.div
      layout
      transition={prefersReduced ? { duration: 0 } : TWEEN}
      className={`rounded-lg border overflow-hidden transition-colors ${
        unread ? 'border-gray-200 bg-amber-50 hover:bg-amber-100' : 'border-gray-200 bg-white hover:bg-gray-50'
      }`}
      onClick={onRead}
      role="article"
      aria-label={`教师通知${unread ? '（未读）' : ''}`}
    >
      <div className="flex items-stretch">
        {/* left color stripe: amber for intervention */}
        <div className="w-1 bg-amber-400 shrink-0" aria-hidden="true" />
        <div className="flex items-center gap-3 flex-1 min-w-0 p-4">
          <div className="flex items-center justify-center h-8 w-8 rounded-full bg-amber-100 shrink-0" aria-hidden="true">
            <svg className="h-4 w-4 text-amber-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-gray-800">教师已标记您为关注学生</p>
            <p className="text-xs text-gray-500 mt-0.5">老师注意到你最近的学习情况，可以联系老师或继续完成学习任务。</p>
          </div>
          <div className="flex flex-col items-end gap-1 shrink-0">
            {unread && <span className="h-2 w-2 rounded-full bg-orange-500" aria-label="未读" />}
            <span className="text-xs text-gray-400">{formatRelative(item.notifiedAt)}</span>
          </div>
        </div>
      </div>
    </motion.div>
  )
}

function ModificationRequestedItem({
  item,
  unread,
  onRead,
}: {
  item: ModificationRequestedNotif
  unread: boolean
  onRead: () => void
}) {
  const prefersReduced = useReducedMotion()
  return (
    <motion.div
      layout
      transition={prefersReduced ? { duration: 0 } : TWEEN}
      className={`rounded-lg border overflow-hidden transition-colors cursor-pointer ${
        unread ? 'border-gray-200 bg-amber-50 hover:bg-amber-100' : 'border-gray-200 bg-white hover:bg-gray-50'
      }`}
      onClick={onRead}
      role="article"
      aria-label={`资源修改请求：${item.resourceTitle}${unread ? '（未读）' : ''}`}
    >
      <div className="flex items-stretch">
        {/* left color stripe: amber for modification requested */}
        <div className="w-1 bg-amber-400 shrink-0" aria-hidden="true" />
        <div className="flex items-start gap-3 flex-1 min-w-0 p-4">
          <div className="flex items-center justify-center h-8 w-8 rounded-full bg-amber-100 shrink-0 mt-0.5" aria-hidden="true">
            {/* pencil icon */}
            <svg className="h-4 w-4 text-amber-700" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
            </svg>
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-gray-800 truncate" title={`《${item.resourceTitle}》需要修改：${item.comment}`}>
              《{item.resourceTitle}》需要修改：{item.comment}
            </p>
            <Link
              href="/resources"
              onClick={(e) => { e.stopPropagation(); onRead() }}
              className="mt-1 inline-block text-xs text-orange-600 hover:underline"
            >
              前往重新上传
            </Link>
          </div>
          <div className="flex flex-col items-end gap-1 shrink-0">
            {unread && <span className="h-2 w-2 rounded-full bg-orange-500" aria-label="未读" />}
            <span className="text-xs text-gray-400">{formatRelative(item.createdAt)}</span>
          </div>
        </div>
      </div>
    </motion.div>
  )
}

// ── Poll started item ──────────────────────────────────────────────────────────
function PollStartedItem({
  item,
  unread,
  onRead,
}: {
  item: PollStartedNotif
  unread: boolean
  onRead: () => void
}) {
  const prefersReduced = useReducedMotion()
  return (
    <motion.div
      layout
      transition={prefersReduced ? { duration: 0 } : TWEEN}
      className={`rounded-lg border overflow-hidden transition-colors ${
        unread ? 'border-gray-200 bg-blue-50 hover:bg-blue-100' : 'border-gray-200 bg-white hover:bg-gray-50'
      }`}
      role="article"
      aria-label={`课堂投票：${item.title}${unread ? '（未读）' : ''}`}
    >
      <div className="flex items-stretch">
        {/* left color stripe: blue for poll */}
        <div className="w-1 bg-blue-500 shrink-0" aria-hidden="true" />
        <div className="flex items-start gap-3 flex-1 min-w-0 p-4">
          <div className="flex items-center justify-center h-8 w-8 rounded-full bg-blue-100 shrink-0 mt-0.5" aria-hidden="true">
            {/* chart/bar icon */}
            <svg className="h-4 w-4 text-blue-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
            </svg>
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-xs text-gray-500 mb-0.5">新投票</p>
            <Link
              href={`/poll/${encodeURIComponent(item.pollId)}`}
              onClick={onRead}
              className="text-sm font-medium text-gray-800 hover:text-orange-700 hover:underline truncate block"
              title={item.title}
            >
              {item.title}
            </Link>
            {item.endsAt && (
              <p className="text-xs text-gray-500 mt-0.5">
                截止：{formatDueDate(item.endsAt).text}
              </p>
            )}
          </div>
          <div className="flex flex-col items-end gap-1 shrink-0">
            {unread && <span className="h-2 w-2 rounded-full bg-orange-500" aria-label="未读" />}
            <span className="text-xs text-gray-400">{formatRelative(item.receivedAt)}</span>
          </div>
        </div>
      </div>
    </motion.div>
  )
}

// ── Resource approved item ────────────────────────────────────────────────────
function ResourceApprovedItem({
  item,
  unread,
  onRead,
}: {
  item: ResourceApprovedNotif
  unread: boolean
  onRead: () => void
}) {
  const prefersReduced = useReducedMotion()
  return (
    <motion.div
      layout
      transition={prefersReduced ? { duration: 0 } : TWEEN}
      className={`rounded-lg border overflow-hidden transition-colors cursor-pointer ${
        unread ? 'border-gray-200 bg-green-50 hover:bg-green-100' : 'border-gray-200 bg-white hover:bg-gray-50'
      }`}
      onClick={onRead}
      role="article"
      aria-label={`资源审核通过：${item.resourceTitle}${unread ? '（未读）' : ''}`}
    >
      <div className="flex items-stretch">
        {/* left color stripe: green for approved */}
        <div className="w-1 bg-green-500 shrink-0" aria-hidden="true" />
        <div className="flex items-start gap-3 flex-1 min-w-0 p-4">
          <div className="flex items-center justify-center h-8 w-8 rounded-full bg-green-100 shrink-0 mt-0.5" aria-hidden="true">
            {/* checkCircle icon */}
            <svg className="h-4 w-4 text-green-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-gray-800 truncate" title={`您的资源《${item.resourceTitle}》已通过审核`}>
              您的资源《{item.resourceTitle}》已通过审核
            </p>
            <Link
              href="/resources"
              onClick={(e) => { e.stopPropagation(); onRead() }}
              className="mt-1 inline-block text-xs text-orange-600 hover:underline"
            >
              查看资源
            </Link>
          </div>
          <div className="flex flex-col items-end gap-1 shrink-0">
            {unread && <span className="h-2 w-2 rounded-full bg-orange-500" aria-label="未读" />}
            <span className="text-xs text-gray-400">{formatRelative(item.reviewedAt)}</span>
          </div>
        </div>
      </div>
    </motion.div>
  )
}

// ── Resource rejected item ────────────────────────────────────────────────────
function ResourceRejectedItem({
  item,
  unread,
  onRead,
}: {
  item: ResourceRejectedNotif
  unread: boolean
  onRead: () => void
}) {
  const prefersReduced = useReducedMotion()
  return (
    <motion.div
      layout
      transition={prefersReduced ? { duration: 0 } : TWEEN}
      className={`rounded-lg border overflow-hidden transition-colors cursor-pointer ${
        unread ? 'border-gray-200 bg-red-50 hover:bg-red-100' : 'border-gray-200 bg-white hover:bg-gray-50'
      }`}
      onClick={onRead}
      role="article"
      aria-label={`资源未通过审核：${item.resourceTitle}${unread ? '（未读）' : ''}`}
    >
      <div className="flex items-stretch">
        {/* left color stripe: red for rejected */}
        <div className="w-1 bg-red-500 shrink-0" aria-hidden="true" />
        <div className="flex items-start gap-3 flex-1 min-w-0 p-4">
          <div className="flex items-center justify-center h-8 w-8 rounded-full bg-red-100 shrink-0 mt-0.5" aria-hidden="true">
            {/* xCircle icon */}
            <svg className="h-4 w-4 text-red-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M10 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2m7-2a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-gray-800 truncate" title={`您的资源《${item.resourceTitle}》未通过${item.reason ? `，原因：${item.reason}` : ''}`}>
              您的资源《{item.resourceTitle}》未通过{item.reason ? `，原因：${item.reason}` : ''}
            </p>
            <Link
              href="/resources"
              onClick={(e) => { e.stopPropagation(); onRead() }}
              className="mt-1 inline-block text-xs text-orange-600 hover:underline"
            >
              重新提交
            </Link>
          </div>
          <div className="flex flex-col items-end gap-1 shrink-0">
            {unread && <span className="h-2 w-2 rounded-full bg-orange-500" aria-label="未读" />}
            <span className="text-xs text-gray-400">{formatRelative(item.reviewedAt)}</span>
          </div>
        </div>
      </div>
    </motion.div>
  )
}

// ── Main page ──────────────────────────────────────────────────────────────────
export default function NotificationsPage() {
  const user = useUserStore((s) => s.user)
  const prefersReduced = useReducedMotion()
  const [state, dispatch] = useReducer(reducer, INITIAL)
  const [inlineError, setInlineError] = useState<string | null>(null)

  function showInlineError(msg: string) {
    setInlineError(msg)
    setTimeout(() => setInlineError(null), 4000)
  }

  const load = useCallback(async (userId: string) => {
    dispatch({ type: 'REFRESHING', value: true })
    try {
      const [courses, gradingRead, interventionRead, modRequestRead, pollRead, resourceApprovedRead, resourceRejectedRead] = await Promise.all([
        lmsApi.getCourses(),
        Promise.resolve(readLocalReadIds(GRADING_READ_KEY)),
        Promise.resolve(readLocalReadIds(INTERVENTION_READ_KEY)),
        Promise.resolve(readLocalReadIds(MOD_REQUEST_READ_KEY)),
        Promise.resolve(readLocalReadIds(POLL_NOTIF_READ_KEY)),
        Promise.resolve(readLocalReadIds(RESOURCE_APPROVED_READ_KEY)),
        Promise.resolve(readLocalReadIds(RESOURCE_REJECTED_READ_KEY)),
      ])

      // 1. Announcements across all enrolled courses
      const announcementItems: AnnouncementNotif[] = []
      await Promise.all(
        courses.map(async (course: Course) => {
          try {
            const { announcements } = await lmsApi.listAnnouncements(course.id, { limit: 20 })
            for (const a of announcements) {
              announcementItems.push({
                kind: 'announcement',
                id: a.announcement_id,
                courseId: a.course_id,
                courseName: course.name,
                title: a.title,
                bodyMd: a.body_md,
                pinned: a.pinned,
                createdAt: a.created_at,
                readAt: a.read_at,
              })
            }
          } catch {
            // skip this course silently
          }
        })
      )

      // 2. Graded submissions (pull from task submissions for primary course)
      const gradingItems: GradingNotif[] = []
      if (courses.length > 0) {
        const primaryCourse = courses[0]!
        try {
          const tasks = await lmsApi.getTasks(primaryCourse.id)
          await Promise.all(
            tasks.map(async (task: Task) => {
              try {
                const { submissions } = await lmsApi.getSubmissions(task.id)
                const myGraded = submissions.filter(
                  (s: Submission) => s.student_id === userId && (s.status === 'graded' || s.status === 'returned')
                )
                for (const sub of myGraded) {
                  gradingItems.push({
                    kind: 'grading',
                    id: sub.submission_id,
                    taskId: task.id,
                    taskTitle: task.title,
                    score: sub.ai_score,
                    submittedAt: sub.submitted_at,
                    read: gradingRead.has(sub.submission_id),
                  })
                }
              } catch {
                // skip
              }
            })
          )
        } catch {
          // skip
        }
      }

      // 3. Intervention alerts from localStorage
      const interventionRecords = readInterventionAlerts()
      const interventionItems: InterventionNotif[] = interventionRecords
        .filter((r) => r.studentId === userId)
        .map((r) => ({
          kind: 'intervention' as const,
          id: r.interventionId,
          notifiedAt: r.notifiedAt,
          read: interventionRead.has(r.interventionId),
        }))

      // 4. Modification request notifications from localStorage
      const modRequestItems: ModificationRequestedNotif[] = readModificationRequests(userId, modRequestRead)

      // 5. Poll started notifications from localStorage (written by PollNotificationListener)
      const pollItems: PollStartedNotif[] = readPollNotifRecords().map((r) => ({
        kind: 'poll_started' as const,
        id: r.poll_id,
        pollId: r.poll_id,
        title: r.title,
        courseId: r.course_id,
        endsAt: r.ends_at,
        receivedAt: r.receivedAt,
        read: pollRead.has(r.poll_id),
      }))

      // 6. Resource approval/rejection notifications (fetch student's own resources reviewed within 14 days)
      const resourceApprovedItems: ResourceApprovedNotif[] = []
      const resourceRejectedItems: ResourceRejectedNotif[] = []
      const fourteenDaysAgo = Date.now() - 14 * 24 * 3_600_000
      try {
        const [approvedRes, rejectedRes] = await Promise.all([
          communityApi.listResources({ status: 'approved' }),
          communityApi.listResources({ status: 'rejected' }),
        ])
        for (const r of approvedRes.items) {
          if (r.contributor_id !== userId) continue
          if (!r.reviewed_at) continue
          if (new Date(r.reviewed_at).getTime() < fourteenDaysAgo) continue
          resourceApprovedItems.push({
            kind: 'resource_approved',
            id: `resource_approved_${r.resource_id}`,
            resourceId: r.resource_id,
            resourceTitle: r.title,
            reviewedAt: r.reviewed_at,
            read: resourceApprovedRead.has(`resource_approved_${r.resource_id}`),
          })
        }
        for (const r of rejectedRes.items) {
          if (r.contributor_id !== userId) continue
          if (!r.reviewed_at) continue
          if (new Date(r.reviewed_at).getTime() < fourteenDaysAgo) continue
          resourceRejectedItems.push({
            kind: 'resource_rejected',
            id: `resource_rejected_${r.resource_id}`,
            resourceId: r.resource_id,
            resourceTitle: r.title,
            reason: r.review_feedback,
            reviewedAt: r.reviewed_at,
            read: resourceRejectedRead.has(`resource_rejected_${r.resource_id}`),
          })
        }
      } catch {
        // community service unavailable — skip silently
      }

      // Merge and sort by time desc
      const allItems: NotifItem[] = [
        ...announcementItems,
        ...gradingItems,
        ...interventionItems,
        ...modRequestItems,
        ...pollItems,
        ...resourceApprovedItems,
        ...resourceRejectedItems,
      ].sort((a, b) => {
        function itemTime(item: NotifItem): number {
          if (item.kind === 'announcement') return new Date(item.createdAt).getTime()
          if (item.kind === 'grading') return new Date(item.submittedAt).getTime()
          if (item.kind === 'intervention') return item.notifiedAt
          if (item.kind === 'poll_started') return item.receivedAt
          if (item.kind === 'resource_approved') return new Date(item.reviewedAt).getTime()
          if (item.kind === 'resource_rejected') return new Date(item.reviewedAt).getTime()
          return item.createdAt
        }
        return itemTime(b) - itemTime(a)
      })

      dispatch({ type: 'LOADED', items: allItems, gradingReadIds: gradingRead, interventionReadIds: interventionRead, modRequestReadIds: modRequestRead, pollReadIds: pollRead, resourceApprovedReadIds: resourceApprovedRead, resourceRejectedReadIds: resourceRejectedRead })
    } catch (e) {
      dispatch({ type: 'ERROR', message: e instanceof Error ? e.message : '加载失败' })
    }
  }, [])

  useEffect(() => {
    if (user?.id) void load(user.id)
  }, [user?.id, load])

  const handleAnnouncementRead = useCallback(async (announcementId: string) => {
    dispatch({ type: 'MARK_ANNOUNCEMENT_READ', announcementId })
    try {
      await lmsApi.markAnnouncementRead(announcementId)
    } catch {
      // Rollback: restore the unread state the user saw before clicking
      dispatch({ type: 'UNMARK_ANNOUNCEMENT_READ', announcementId })
      showInlineError('标记已读失败，请重试')
    }
  }, [])

  const handleGradingRead = useCallback((id: string) => {
    addLocalReadId(GRADING_READ_KEY, id)
    dispatch({ type: 'MARK_GRADING_READ', id })
  }, [])

  const handleInterventionRead = useCallback((id: string) => {
    addLocalReadId(INTERVENTION_READ_KEY, id)
    dispatch({ type: 'MARK_INTERVENTION_READ', id })
  }, [])

  const handleModRequestRead = useCallback((id: string) => {
    addLocalReadId(MOD_REQUEST_READ_KEY, id)
    dispatch({ type: 'MARK_MOD_REQUEST_READ', id })
  }, [])

  const handlePollRead = useCallback((id: string) => {
    addLocalReadId(POLL_NOTIF_READ_KEY, id)
    dispatch({ type: 'MARK_POLL_READ', id })
  }, [])

  const handleResourceApprovedRead = useCallback((id: string) => {
    addLocalReadId(RESOURCE_APPROVED_READ_KEY, id)
    dispatch({ type: 'MARK_RESOURCE_APPROVED_READ', id })
  }, [])

  const handleResourceRejectedRead = useCallback((id: string) => {
    addLocalReadId(RESOURCE_REJECTED_READ_KEY, id)
    dispatch({ type: 'MARK_RESOURCE_REJECTED_READ', id })
  }, [])

  const handleClearAll = useCallback(async () => {
    if (!window.confirm('确认清空所有通知？此操作不可撤销。')) return
    // Take a snapshot before clearing so we can restore on failure
    const snapshot = {
      items: state.items,
      gradingReadIds: state.gradingReadIds,
      interventionReadIds: state.interventionReadIds,
      modRequestReadIds: state.modRequestReadIds,
      pollReadIds: state.pollReadIds,
      resourceApprovedReadIds: state.resourceApprovedReadIds,
      resourceRejectedReadIds: state.resourceRejectedReadIds,
    }
    // Optimistic: clear immediately
    dispatch({ type: 'CLEAR_ALL' })
    dispatch({ type: 'CLEARING', value: true })
    // Clear localStorage read-id caches
    try {
      localStorage.removeItem(GRADING_READ_KEY)
      localStorage.removeItem(INTERVENTION_READ_KEY)
      localStorage.removeItem(MOD_REQUEST_READ_KEY)
      localStorage.removeItem(POLL_NOTIF_READ_KEY)
      localStorage.removeItem(RESOURCE_APPROVED_READ_KEY)
      localStorage.removeItem(RESOURCE_REJECTED_READ_KEY)
    } catch {
      // localStorage unavailable
    }
    try {
      await lmsApi.clearAllNotifications()
      dispatch({ type: 'CLEARING', value: false })
    } catch {
      // Server call failed — restore the snapshot so the user doesn't lose their data
      dispatch({ type: 'RESTORE_ALL', snapshot })
      showInlineError('清空失败，通知已恢复，请重试')
    }
  }, [state])

  if (state.phase === 'loading') {
    return (
      <section>
        <h1 className="mb-6 text-2xl font-bold text-gray-900">通知</h1>
        <div className="space-y-3 animate-pulse">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-20 rounded-lg bg-gray-100" />
          ))}
        </div>
      </section>
    )
  }

  if (state.phase === 'error') {
    return (
      <section>
        <h1 className="mb-6 text-2xl font-bold text-gray-900">通知</h1>
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4">
          <p className="text-sm text-red-700">{state.error}</p>
          <button
            type="button"
            onClick={() => user?.id && void load(user.id)}
            className="mt-2 text-xs text-orange-600 hover:underline"
          >
            重试
          </button>
        </div>
      </section>
    )
  }

  const { items, gradingReadIds, interventionReadIds, modRequestReadIds, pollReadIds, resourceApprovedReadIds, resourceRejectedReadIds, refreshing, clearing } = state

  const unreadCount = items.filter((item) => isUnread(item, gradingReadIds, interventionReadIds, modRequestReadIds, pollReadIds, resourceApprovedReadIds, resourceRejectedReadIds)).length

  return (
    <section>
      {/* Inline error toast for mutation failures */}
      <AnimatePresence>
        {inlineError && (
          <motion.div
            role="alert"
            aria-live="assertive"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ type: 'tween', duration: 0.18 }}
            className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700"
          >
            {inlineError}
          </motion.div>
        )}
      </AnimatePresence>
      <div className="mb-6 flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-bold text-gray-900">通知</h1>
          {unreadCount > 0 && (
            <span
              role="status"
              aria-live="polite"
              aria-label={`${unreadCount} 条未读通知`}
              className="inline-flex items-center justify-center rounded-full bg-orange-600 px-2.5 py-0.5 text-xs font-bold text-white min-w-[1.5rem]"
            >
              {unreadCount}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {items.length > 0 && (
            <button
              type="button"
              onClick={() => void handleClearAll()}
              disabled={clearing || refreshing}
              className="text-xs text-neutral-400 hover:text-neutral-600 disabled:opacity-50 transition-colors px-2 py-1.5"
              aria-label="清空所有通知"
            >
              {clearing ? '清空中…' : '全部清空'}
            </button>
          )}
          <motion.button
            type="button"
            onClick={() => user?.id && void load(user.id)}
            disabled={refreshing}
            whileTap={{ scale: 0.95 }}
            transition={SPRING}
            className="flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-600 hover:bg-gray-50 disabled:opacity-50 transition-colors"
          >
            <svg
              className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`}
              fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}
              aria-hidden="true"
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
            </svg>
            刷新
          </motion.button>
        </div>
      </div>

      {items.length === 0 ? (
        <EmptyState
          variant="no-notifications"
          action={{ label: '浏览课程', href: '/courses' }}
        />
      ) : (
        <div className="space-y-3">
          <AnimatePresence mode="popLayout">
            {items.map((item) => {
              const unread = isUnread(item, gradingReadIds, interventionReadIds, modRequestReadIds, pollReadIds, resourceApprovedReadIds, resourceRejectedReadIds)
              if (item.kind === 'announcement') {
                return (
                  <AnnouncementItem
                    key={item.id}
                    item={item}
                    unread={unread}
                    onRead={() => handleAnnouncementRead(item.id)}
                  />
                )
              }
              if (item.kind === 'grading') {
                return (
                  <GradingItem
                    key={item.id}
                    item={item}
                    unread={unread}
                    onRead={() => handleGradingRead(item.id)}
                  />
                )
              }
              if (item.kind === 'resource_modification_requested') {
                return (
                  <ModificationRequestedItem
                    key={item.id}
                    item={item}
                    unread={unread}
                    onRead={() => handleModRequestRead(item.id)}
                  />
                )
              }
              if (item.kind === 'poll_started') {
                return (
                  <PollStartedItem
                    key={item.id}
                    item={item}
                    unread={unread}
                    onRead={() => handlePollRead(item.id)}
                  />
                )
              }
              if (item.kind === 'resource_approved') {
                return (
                  <ResourceApprovedItem
                    key={item.id}
                    item={item}
                    unread={unread}
                    onRead={() => handleResourceApprovedRead(item.id)}
                  />
                )
              }
              if (item.kind === 'resource_rejected') {
                return (
                  <ResourceRejectedItem
                    key={item.id}
                    item={item}
                    unread={unread}
                    onRead={() => handleResourceRejectedRead(item.id)}
                  />
                )
              }
              return (
                <InterventionItem
                  key={item.id}
                  item={item}
                  unread={unread}
                  onRead={() => handleInterventionRead(item.id)}
                />
              )
            })}
          </AnimatePresence>
        </div>
      )}

      <div className="pb-8" />
    </section>
  )
}

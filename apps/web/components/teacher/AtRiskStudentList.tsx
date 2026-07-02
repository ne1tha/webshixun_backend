'use client'

import Link from 'next/link'
import { useState, useCallback, useEffect } from 'react'
import { formatStudentName } from '@/lib/utils'
import {
  AtRiskInterventionInline,
  InterventionTriggerLink,
  type InterventionSuggestion,
} from '@/components/ai/TeacherAiSuggestions'

interface AtRiskStudent {
  student_id: string
  risk_level: 'high' | 'medium'
  warning_reasons: string[]
}

interface Props {
  students: AtRiskStudent[]
  courseId: string
  onNotify?: (studentId: string) => Promise<void>
  /**
   * Optional direct-notification handler (separate from intervention-based notify).
   * When provided, a "直接通知" button is shown next to "发送通知".
   * POST /api/lms/notifications — sends a concise teacher-to-student alert immediately.
   */
  onDirectNotify?: (studentId: string) => Promise<void>
  /**
   * Increment this counter from the parent to force AtRiskStudentList to
   * re-read the notifiedAt records from localStorage.
   * Use case: NotifyPanelButton in the score drill-down panel writes to localStorage
   * via the same handleNotify callback; the list needs to resync after that.
   */
  externalNotifyTrigger?: number
  /**
   * Optional pre-fetched student name map (student_id → display name).
   * When provided, real names are shown instead of UUID fallbacks.
   * Built from getCourseStudents in the parent and passed down to avoid
   * duplicate fetches. Absence is gracefully handled (UUID fallback).
   */
  nameMap?: Map<string, string>
  /**
   * Whether the name map is still being fetched.
   * When true, each student row shows an animate-pulse skeleton for the name
   * instead of a raw UUID abbreviation, preventing a flash-of-UUID experience
   * on slow connections.
   */
  namesLoading?: boolean
  /**
   * Map of student_id → direct notify state.
   * Used to show the "已通知" checkmark for 3 seconds after direct notification.
   */
  directNotifyMap?: Map<string, 'idle' | 'loading' | 'done' | 'error'>
}

const RISK_LABEL: Record<string, string> = {
  high: '高风险',
  medium: '中风险',
}

const RISK_COLOR: Record<string, string> = {
  high: 'bg-red-100 text-red-700',
  medium: 'bg-yellow-100 text-yellow-700',
}

type NotifyState = 'idle' | 'loading' | 'success' | 'error'

/** LocalStorage key for per-student last notification timestamp + intervention ID */
const NOTIFIED_AT_KEY = 'edu_platform:teacher:notified_at'

interface NotificationRecord {
  notifiedAt: number
  interventionId?: string | undefined
}

function loadNotifiedAt(): Record<string, NotificationRecord> {
  try {
    const raw = localStorage.getItem(NOTIFIED_AT_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, number | NotificationRecord>
    // Migrate legacy format (plain timestamp) to new format
    return Object.fromEntries(
      Object.entries(parsed).map(([k, v]) => [
        k,
        typeof v === 'number' ? { notifiedAt: v } : v,
      ])
    )
  } catch {
    return {}
  }
}

function saveNotifiedAt(record: Record<string, NotificationRecord>): void {
  try {
    localStorage.setItem(NOTIFIED_AT_KEY, JSON.stringify(record))
  } catch {
    // localStorage may be unavailable (SSR guard / private mode); silently ignore
  }
}

/** Formats a timestamp into a human-readable relative string (e.g. "3 分钟前") */
function formatRelative(ts: number): string {
  const diffMs = Date.now() - ts
  const diffMin = Math.floor(diffMs / 60_000)
  if (diffMin < 1) return '刚刚'
  if (diffMin < 60) return `${diffMin} 分钟前`
  const diffHr = Math.floor(diffMin / 60)
  if (diffHr < 24) return `${diffHr} 小时前`
  const diffDay = Math.floor(diffHr / 24)
  return `${diffDay} 天前`
}

/**
 * Avatar initials: use first 4 hex chars (same as display name) as a 2-char monogram.
 * Shows the first 2 chars to keep the avatar compact.
 */
function avatarInitials(studentId: string): string {
  const clean = studentId.replace(/-/g, '')
  return clean.slice(0, 2).toUpperCase()
}

function BellIcon() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-4 w-4"
      aria-hidden="true"
    >
      <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
      <path d="M13.73 21a2 2 0 0 1-3.46 0" />
    </svg>
  )
}

function CheckIcon() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-4 w-4"
      aria-hidden="true"
    >
      <polyline points="20 6 9 17 4 12" />
    </svg>
  )
}

function ErrorIcon() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-4 w-4"
      aria-hidden="true"
    >
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  )
}

function NotifyButton({
  studentId,
  onNotify,
  onSuccess,
  alreadyNotified,
}: {
  studentId: string
  onNotify: (id: string) => Promise<void>
  onSuccess?: () => void
  /** Whether this student has a prior notification record in localStorage */
  alreadyNotified?: boolean
}) {
  const [state, setState] = useState<NotifyState>('idle')

  const handleClick = useCallback(async () => {
    if (state !== 'idle') return
    setState('loading')
    try {
      await onNotify(studentId)
      setState('success')
      onSuccess?.()
    } catch {
      setState('error')
    } finally {
      setTimeout(() => setState('idle'), 2000)
    }
  }, [onNotify, onSuccess, state, studentId])

  const label =
    state === 'loading' ? '发送中…' :
    state === 'success' ? '已发送' :
    state === 'error' ? '发送失败' :
    alreadyNotified ? '再次通知' :
    '发送通知'

  const colorClass =
    state === 'success' ? 'text-green-600 border-green-300 bg-green-50' :
    state === 'error' ? 'text-red-600 border-red-300 bg-red-50' :
    alreadyNotified ? 'text-gray-600 border-gray-300 bg-gray-50 hover:bg-gray-100' :
    'text-orange-600 border-orange-200 bg-white hover:bg-orange-50'

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={state !== 'idle'}
      aria-label={label}
      className={`shrink-0 flex items-center gap-1.5 rounded border px-2 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed ${colorClass}`}
    >
      {state === 'loading' && (
        <span
          className="h-4 w-4 rounded-full border-2 border-current border-t-transparent animate-spin"
          aria-hidden="true"
        />
      )}
      {state === 'success' && <CheckIcon />}
      {state === 'error' && <ErrorIcon />}
      {state === 'idle' && <BellIcon />}
      <span>{label}</span>
    </button>
  )
}

export default function AtRiskStudentList({ students, courseId, onNotify, onDirectNotify, externalNotifyTrigger, nameMap, namesLoading, directNotifyMap }: Props) {
  // Track last notification records in localStorage, keyed by student_id.
  const [notifiedAt, setNotifiedAt] = useState<Record<string, NotificationRecord>>({})
  // §4.4 per-student inline intervention panel
  const [openInterventionId, setOpenInterventionId] = useState<string | null>(null)
  const [interventionSuggestions, setInterventionSuggestions] = useState<Record<string, InterventionSuggestion[]>>({})

  function openIntervention(studentId: string) {
    setOpenInterventionId((prev) => prev === studentId ? null : studentId)
    if (!interventionSuggestions[studentId]) {
      const student = students.find((s) => s.student_id === studentId)
      const reasons = student?.warning_reasons ?? []
      setInterventionSuggestions((prev) => ({
        ...prev,
        [studentId]: [
          { text: `该学生存在${reasons.join('、') || '行为异常'}迹象。建议在本周课堂上主动提问，了解其学习困难所在。` },
          { text: '可以考虑安排一对一答疑时间，或将其加入协作小组，由掌握度较高的同学帮助讲解。' },
        ],
      }))
    }
  }
  // (e.g. NotifyPanelButton in the score drill-down panel).
  useEffect(() => {
    setNotifiedAt(loadNotifiedAt())
  }, [externalNotifyTrigger])

  const handleNotifySuccess = useCallback((studentId: string, interventionId?: string | undefined) => {
    setNotifiedAt((prev) => {
      const record: NotificationRecord = { notifiedAt: Date.now(), interventionId }
      const next: Record<string, NotificationRecord> = { ...prev, [studentId]: record }
      saveNotifiedAt(next)
      return next
    })
  }, [])

  if (students.length === 0) {
    return (
      <div className="rounded-lg border bg-white p-5 shadow-sm text-sm text-gray-600">
        <p className="font-medium text-gray-800 mb-1">所有学生状态正常</p>
        <p className="text-gray-500 mb-2">
          当学生满足以下任一条件时将出现在此列表：连续3天未登录、任务提交延迟率超过50%，或AI 答疑求助次数异常偏高。
        </p>
        <p className="text-gray-400 text-xs mb-3">
          示例：如某学生连续5天未提交任务，系统会在此显示「提交延迟」警告，并标记为中风险。
        </p>
        <Link href="/teacher/resources/review" className="text-orange-600 hover:underline">
          前往社区内容审核队列
        </Link>
      </div>
    )
  }

  return (
    <ul className="flex flex-col gap-2">
      {students.map((s) => {
        const resolvedName = nameMap?.get(s.student_id)
        const displayName = formatStudentName(s.student_id, resolvedName)
        const notifRecord = notifiedAt[s.student_id]
        const lastNotifiedTs = notifRecord?.notifiedAt

        return (
          <li key={s.student_id} className="rounded-lg border bg-white shadow-sm overflow-hidden">
            <div className="flex items-center justify-between p-4 gap-2">
            <div className="flex items-center gap-3 min-w-0">
              <div className="relative shrink-0">
                <div
                  aria-hidden="true"
                  className="h-9 w-9 rounded bg-orange-100 flex items-center justify-center text-orange-700 font-semibold text-sm"
                >
                  {avatarInitials(s.student_id)}
                </div>
                {/* 已通知徽章 */}
                {lastNotifiedTs != null && (
                  <span
                    aria-label="已通知"
                    className="absolute -top-1 -right-1 h-3.5 w-3.5 rounded-full bg-green-500 border-2 border-white flex items-center justify-center"
                    title={`已通知：${formatRelative(lastNotifiedTs)}`}
                  />
                )}
              </div>
              <div className="min-w-0">
                {/* Name: skeleton while fetching, real name or readable abbreviation once loaded */}
                {namesLoading ? (
                  <div className="h-4 w-24 rounded bg-gray-200 animate-pulse mb-1" aria-label="加载姓名中" />
                ) : (
                  <p className="text-sm font-medium text-gray-900 truncate" title={displayName}>{displayName}</p>
                )}
                <p className="text-xs mt-0.5 text-gray-400">
                  {lastNotifiedTs != null
                    ? `上次通知：${formatRelative(lastNotifiedTs)}`
                    : '从未通知'}
                </p>
                <div className="mt-1 flex flex-wrap gap-1">
                  <span className={`rounded px-2 py-0.5 text-xs font-medium ${RISK_COLOR[s.risk_level] ?? 'bg-gray-100 text-gray-700'}`}>
                    {RISK_LABEL[s.risk_level] ?? '未知'}
                  </span>
                  {s.warning_reasons.map((r) => (
                    <span key={r} className="rounded bg-gray-100 px-2 py-0.5 text-xs text-gray-600">{r}</span>
                  ))}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {onNotify && (
                <NotifyButton
                  studentId={s.student_id}
                  onNotify={onNotify}
                  onSuccess={() => handleNotifySuccess(s.student_id)}
                  alreadyNotified={lastNotifiedTs != null}
                />
              )}
              {/* 直接通知 button: sends immediate alert via /notifications endpoint */}
              {onDirectNotify && (() => {
                const dnState = directNotifyMap?.get(s.student_id) ?? 'idle'
                return (
                  <button
                    type="button"
                    onClick={() => void onDirectNotify(s.student_id)}
                    disabled={dnState === 'loading' || dnState === 'done'}
                    aria-label={dnState === 'done' ? '已通知' : `直接通知 ${displayName}`}
                    className={`shrink-0 flex items-center gap-1 rounded border px-2 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed ${
                      dnState === 'done'
                        ? 'text-green-700 border-green-300 bg-green-50'
                        : dnState === 'error'
                        ? 'text-red-600 border-red-300 bg-red-50'
                        : 'text-blue-600 border-blue-200 bg-white hover:bg-blue-50'
                    }`}
                  >
                    {dnState === 'loading' && (
                      <span className="h-3.5 w-3.5 rounded-full border-2 border-current border-t-transparent animate-spin" aria-hidden="true" />
                    )}
                    {dnState === 'done' && (
                      <svg className="h-3.5 w-3.5 text-green-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden="true">
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                    )}
                    {dnState === 'done' ? '已通知' : '直接通知'}
                  </button>
                )
              })()}
              <Link
                href={`/teacher/students/${s.student_id}`}
                className="shrink-0 text-sm text-orange-600 hover:underline"
              >
                查看学习轨迹
              </Link>
              {/* §4.4 干预建议触发链接 */}
              <InterventionTriggerLink onOpen={() => openIntervention(s.student_id)} />
            </div>
            </div>
            {/* §4.4 inline 干预建议展开区 */}
            <AtRiskInterventionInline
              open={openInterventionId === s.student_id}
              studentName={displayName}
              studentId={s.student_id}
              suggestions={interventionSuggestions[s.student_id] ?? []}
              onClose={() => setOpenInterventionId(null)}
              onMessageClick={(id) => {
                // Delegate to parent compose modal (if wired), fallback to no-op
                void id
              }}
            />
          </li>
        )
      })}
    </ul>
  )
}

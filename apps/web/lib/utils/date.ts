/**
 * Unified date/time formatting utilities for python-data-nexus.
 *
 * Strategy by context:
 *  - Notifications / activity feeds / discussion posts → formatRelative   (relative: "3 分钟前")
 *  - Submission timestamps / intervention logs         → formatRelative   (< 7 days) else formatAbsolute
 *  - Reports / exports / audit records                 → formatAbsolute   (full precision)
 *  - Deadlines / due dates                             → formatDueDate    (urgency-aware text + flag)
 *  - Content metadata (created/published/reviewed)     → formatDateShort  (compact: "6月28日")
 *  - Announcements                                     → formatDateShort with time ("6月28日 14:32")
 *
 * All functions accept ISO-8601 strings or epoch-ms numbers. They never throw:
 * malformed input returns the raw string or "–".
 *
 * No external dependencies — uses only Intl.RelativeTimeFormat and Intl.DateTimeFormat.
 */

const LOCALE = 'zh-CN'

/** Reusable formatters (created once, not per-call) */
const fmtAbsDate = new Intl.DateTimeFormat(LOCALE, {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

const fmtAbsDateTime = new Intl.DateTimeFormat(LOCALE, {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

const fmtShortDate = new Intl.DateTimeFormat(LOCALE, {
  month: 'long',
  day: 'numeric',
})

const fmtShortDateTime = new Intl.DateTimeFormat(LOCALE, {
  month: 'long',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

const fmtRel = new Intl.RelativeTimeFormat(LOCALE, { numeric: 'auto' })

// ─── helpers ──────────────────────────────────────────────────────────────────

function toDate(input: string | number): Date | null {
  try {
    const d = typeof input === 'number' ? new Date(input) : new Date(input)
    return isNaN(d.getTime()) ? null : d
  } catch {
    return null
  }
}

// ─── public API ───────────────────────────────────────────────────────────────

/**
 * Relative time — best for notifications, discussion posts, activity feeds.
 *
 * < 1 min   → "刚刚"
 * < 60 min  → "3 分钟前"
 * < 24 h    → "5 小时前"
 * < 7 days  → "3 天前"
 * ≥ 7 days  → "6月28日" (short absolute date, time-distance no longer meaningful)
 *
 * @param input ISO-8601 string or epoch-ms
 */
export function formatRelative(input: string | number): string {
  const d = toDate(input)
  if (!d) return typeof input === 'string' ? input : '–'

  const diffMs = Date.now() - d.getTime()
  const diffMins = Math.floor(diffMs / 60_000)

  if (diffMins < 1) return '刚刚'
  if (diffMins < 60) return fmtRel.format(-diffMins, 'minute')

  const diffHours = Math.floor(diffMins / 60)
  if (diffHours < 24) return fmtRel.format(-diffHours, 'hour')

  const diffDays = Math.floor(diffHours / 24)
  if (diffDays < 7) return fmtRel.format(-diffDays, 'day')

  // Older than a week: show compact date
  return fmtShortDate.format(d)
}

/**
 * Absolute date — best for data exports, audit records, reports.
 * Always shows full date; optionally adds time.
 *
 * Examples:
 *   formatAbsolute('2026-06-28T14:32:00Z')       → "2026/06/28"
 *   formatAbsolute('2026-06-28T14:32:00Z', true)  → "2026/06/28 14:32"
 *
 * @param input ISO-8601 string or epoch-ms
 * @param includeTime whether to append HH:MM (default false)
 */
export function formatAbsolute(input: string | number, includeTime = false): string {
  const d = toDate(input)
  if (!d) return typeof input === 'string' ? input : '–'
  return includeTime ? fmtAbsDateTime.format(d) : fmtAbsDate.format(d)
}

/**
 * Short date (or date+time) — best for content metadata, announcements,
 * submission lists where "month/day [time]" is enough context.
 *
 * Examples:
 *   formatDateShort('2026-06-28T14:32:00Z')       → "6月28日"
 *   formatDateShort('2026-06-28T14:32:00Z', true)  → "6月28日 14:32"
 *
 * @param input ISO-8601 string or epoch-ms
 * @param includeTime whether to append HH:MM (default false)
 */
export function formatDateShort(input: string | number, includeTime = false): string {
  const d = toDate(input)
  if (!d) return typeof input === 'string' ? input : '–'
  return includeTime ? fmtShortDateTime.format(d) : fmtShortDate.format(d)
}

/**
 * Due-date display — best for task lists, dashboards.
 * Returns a text string plus an `urgent` flag (true when ≤ 48 h remaining).
 *
 * Overdue       → { text: "已逾期 3 天",   urgent: true  }
 * Today         → { text: "今日截止",       urgent: true  }
 * Tomorrow      → { text: "明日截止",       urgent: true  }
 * ≤ 48 h        → { text: "38 小时后截止",  urgent: true  }
 * ≤ 7 days      → { text: "5 天后截止",     urgent: false }
 * > 7 days      → { text: "7月15日",        urgent: false }
 *
 * @param input ISO-8601 string or epoch-ms
 */
export function formatDueDate(input: string | number): { text: string; urgent: boolean } {
  const d = toDate(input)
  if (!d) return { text: '–', urgent: false }

  const diffMs = d.getTime() - Date.now()
  const diffH = diffMs / 3_600_000
  const diffDays = Math.ceil(diffMs / 86_400_000)

  if (diffMs < 0) {
    const overdueDays = Math.abs(Math.ceil(diffMs / 86_400_000))
    return { text: `已逾期 ${overdueDays} 天`, urgent: true }
  }
  if (diffDays === 0) return { text: '今日截止', urgent: true }
  if (diffDays === 1) return { text: '明日截止', urgent: true }
  if (diffH < 48) return { text: `${Math.round(diffH)} 小时后截止`, urgent: true }
  if (diffDays <= 7) return { text: `${diffDays} 天后截止`, urgent: false }

  // Far future: show compact date so user can calendar it
  return { text: fmtShortDate.format(d), urgent: false }
}

/**
 * Submission timestamp — shows relative if within 7 days, absolute otherwise.
 * Best for submission lists, grading pages, intervention logs.
 *
 * Examples:
 *   < 7 days  → "3 天前"
 *   ≥ 7 days  → "6月28日 14:32"
 *
 * @param input ISO-8601 string or epoch-ms
 */
export function formatSubmissionTime(input: string | number): string {
  const d = toDate(input)
  if (!d) return typeof input === 'string' ? input : '–'

  const diffMs = Date.now() - d.getTime()
  const diffDays = diffMs / 86_400_000

  if (diffDays < 7) return formatRelative(input)
  return formatDateShort(input, true)
}

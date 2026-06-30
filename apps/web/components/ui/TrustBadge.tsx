/**
 * TrustBadge — renders a labelled pill badge for resource trust_level.
 *
 * trust_level semantic (platform-api.yaml §TrustLevel; lightrag-kg-api.yaml lines 14-16):
 *   3 = teacher          — highest RAG weight, fully curated
 *   2 = student_approved — community-reviewed, in RAG index
 *   1 = student_pending  — awaiting review, not yet in RAG
 *
 * Visual distinction (web.md §12; Perplexity pattern from §3 路B):
 *   Level 3 (teacher)   : brand-orange pill + shield icon
 *   Level 2 (approved)  : green pill + checkmark icon
 *   Level 1 (pending)   : amber pill + clock icon
 */

interface TrustBadgeProps {
  trustLevel: 1 | 2 | 3
}

// Shield icon — teacher authority
function IconShield() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 12 12"
      width="10"
      height="10"
      fill="currentColor"
      className="shrink-0"
    >
      <path d="M6 1L1.5 3v3.5C1.5 9.5 3.5 11.4 6 12c2.5-.6 4.5-2.5 4.5-5.5V3L6 1z" />
    </svg>
  )
}

// Checkmark icon — approved content
function IconCheck() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 12 12"
      width="10"
      height="10"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0"
    >
      <polyline points="2,6.5 5,9.5 10,3" />
    </svg>
  )
}

// Clock icon — pending review
function IconClock() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 12 12"
      width="10"
      height="10"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      className="shrink-0"
    >
      <circle cx="6" cy="6" r="4.5" />
      <polyline points="6,3.5 6,6.5 8,7.5" />
    </svg>
  )
}

const CONFIG = {
  /**
   * trust_level=3: teacher-curated content.
   * Highest RAG weight. Shown with brand-orange + shield.
   */
  3: {
    label: '教师资源',
    className: 'bg-[var(--color-brand-100,#fff7ed)] text-[var(--color-brand-800,#9a3412)]',
    Icon: IconShield,
  },
  /**
   * trust_level=2: student content that passed teacher review.
   * In RAG index. Shown with green + checkmark.
   */
  2: {
    label: '已审核',
    className: 'bg-green-100 text-green-800',
    Icon: IconCheck,
  },
  /**
   * trust_level=1: student content awaiting review.
   * Not yet in RAG index. Shown with amber + clock.
   */
  1: {
    label: '待审核',
    className: 'bg-amber-100 text-amber-800',
    Icon: IconClock,
  },
} as const

export function TrustBadge({ trustLevel }: TrustBadgeProps) {
  const { label, className, Icon } = CONFIG[trustLevel]
  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium rounded-[var(--radius,4px)] ${className}`}
      aria-label={`内容类型：${label}`}
    >
      <Icon />
      {label}
    </span>
  )
}

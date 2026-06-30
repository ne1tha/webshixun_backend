import { motion, useReducedMotion } from 'framer-motion'
import { TrustBadge } from '@/components/ui/TrustBadge'

/**
 * Source — maps from the WS `done` event's references[] payload.
 *
 * trust_level semantics (platform-api.yaml §TrustLevel):
 *   3 = teacher content           (highest RAG weight)
 *   2 = student_approved content  (community-reviewed)
 *   1 = student_pending content   (awaiting review)
 *
 * Backend sends sources sorted by final_score (vector × 0.7 + log(1+trust) × 0.3).
 * Frontend re-sorts by trust_level descending so teacher content always leads,
 * giving students an unambiguous authority hierarchy (web.md §12 row /qa;
 * platform-api.yaml §TrustLevel; NodeDrawer.tsx pattern).
 *
 * Visual differentiation per trust level (web.md §3 路B Perplexity pattern):
 *   Level 3 (teacher)         : orange left border — highest authority
 *   Level 2 (student_approved): green left border  — community-reviewed
 *   Level 1 (student_pending) : amber left border  — pending review
 */
export interface Source {
  title: string
  summary: string
  url: string
  /** 3=teacher · 2=student_approved · 1=student_pending */
  trust_level: 1 | 2 | 3
}

interface Props {
  sources: Source[]
}

/** Left border colour class keyed by trust_level */
const BORDER_CLASS: Record<1 | 2 | 3, string> = {
  3: 'border-l-[var(--color-brand-500,#f97316)]',
  2: 'border-l-green-500',
  1: 'border-l-amber-400',
}

/** Hover ring colour class keyed by trust_level */
const RING_CLASS: Record<1 | 2 | 3, string> = {
  3: 'focus:ring-orange-500',
  2: 'focus:ring-green-500',
  1: 'focus:ring-amber-400',
}

export function SourceCard({ sources }: Props) {
  const shouldReduceMotion = useReducedMotion()

  // Empty state: no sources means the AI answered from its training knowledge,
  // not from course materials. Users need to know this to calibrate trust.
  if (sources.length === 0) {
    return (
      <div
        className="mt-2 flex items-start gap-2 rounded border border-dashed border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-400"
        role="note"
        aria-label="此回答未引用课程资料"
      >
        {/* Info icon */}
        <svg
          className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gray-300"
          viewBox="0 0 16 16"
          fill="none"
          aria-hidden="true"
        >
          <circle cx="8" cy="8" r="7" stroke="currentColor" strokeWidth="1.5" />
          <path d="M8 7v4M8 5.5v.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
        <span>
          此回答基于通用知识，未引用课程材料。如需课程依据，可在课程资源中查阅相关章节。
        </span>
      </div>
    )
  }

  // Re-sort by trust_level descending so teacher content (3) always leads.
  // Use slice() to avoid mutating the prop array.
  const sorted = sources.slice().sort((a, b) => b.trust_level - a.trust_level)

  return (
    <div
      className="mt-2 flex flex-col gap-1.5"
      aria-label="参考来源"
      role="list"
    >
      {sorted.map((s, i) => (
        <motion.a
          key={`${s.url}-${i}`}
          href={s.url}
          target="_blank"
          rel="noopener noreferrer"
          role="listitem"
          initial={{ opacity: 0, y: shouldReduceMotion ? 0 : 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={
            shouldReduceMotion
              ? { duration: 0 }
              : { duration: 0.2, ease: 'easeOut', delay: i * 0.06 }
          }
          className={[
            'block rounded border border-l-4 border-gray-200 bg-gray-50 px-3 py-2 text-sm',
            'hover:bg-gray-100 focus:outline-none focus:ring-2',
            BORDER_CLASS[s.trust_level],
            RING_CLASS[s.trust_level],
          ].join(' ')}
          aria-label={`来源：${s.title}`}
        >
          <div className="flex items-center gap-2 mb-0.5 min-w-0">
            <span className="font-medium text-gray-900 truncate flex-1 min-w-0" title={s.title}>{s.title}</span>
            <TrustBadge trustLevel={s.trust_level} />
          </div>
          {s.summary && (
            <p className="text-gray-500 line-clamp-2 text-xs leading-relaxed">
              {s.summary.slice(0, 120)}
            </p>
          )}
        </motion.a>
      ))}
    </div>
  )
}

import Link from 'next/link'

// ── SVG illustrations (stroke-only, 80x80, orange accent #D97000) ──────────────

function BookSvg() {
  return (
    <svg
      width="80"
      height="80"
      viewBox="0 0 80 80"
      fill="none"
      aria-hidden="true"
      xmlns="http://www.w3.org/2000/svg"
    >
      {/* Open book outline */}
      <path
        d="M40 20 C40 20 28 16 16 20 L16 60 C28 56 40 60 40 60 C40 60 52 56 64 60 L64 20 C52 16 40 20 40 20Z"
        stroke="#D97000"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <line
        x1="40" y1="20"
        x2="40" y2="60"
        stroke="#D97000"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      {/* Left page lines */}
      <line x1="22" y1="30" x2="36" y2="28" stroke="#D97000" strokeWidth="1.5" strokeLinecap="round" opacity="0.5" />
      <line x1="22" y1="37" x2="36" y2="35" stroke="#D97000" strokeWidth="1.5" strokeLinecap="round" opacity="0.5" />
      <line x1="22" y1="44" x2="36" y2="42" stroke="#D97000" strokeWidth="1.5" strokeLinecap="round" opacity="0.5" />
      {/* Right page lines */}
      <line x1="44" y1="28" x2="58" y2="30" stroke="#D97000" strokeWidth="1.5" strokeLinecap="round" opacity="0.5" />
      <line x1="44" y1="35" x2="58" y2="37" stroke="#D97000" strokeWidth="1.5" strokeLinecap="round" opacity="0.5" />
      <line x1="44" y1="42" x2="58" y2="44" stroke="#D97000" strokeWidth="1.5" strokeLinecap="round" opacity="0.5" />
    </svg>
  )
}

function CheckboxSvg() {
  return (
    <svg
      width="80"
      height="80"
      viewBox="0 0 80 80"
      fill="none"
      aria-hidden="true"
      xmlns="http://www.w3.org/2000/svg"
    >
      {/* Checkbox outline */}
      <rect
        x="18" y="18"
        width="44" height="44"
        rx="6"
        stroke="#D97000"
        strokeWidth="2.5"
      />
      {/* Faint dashed internal lines — suggests empty list */}
      <line x1="28" y1="34" x2="52" y2="34" stroke="#D97000" strokeWidth="1.5" strokeLinecap="round" strokeDasharray="4 3" opacity="0.35" />
      <line x1="28" y1="42" x2="48" y2="42" stroke="#D97000" strokeWidth="1.5" strokeLinecap="round" strokeDasharray="4 3" opacity="0.35" />
      <line x1="28" y1="50" x2="44" y2="50" stroke="#D97000" strokeWidth="1.5" strokeLinecap="round" strokeDasharray="4 3" opacity="0.35" />
    </svg>
  )
}

function BellSvg() {
  return (
    <svg
      width="80"
      height="80"
      viewBox="0 0 80 80"
      fill="none"
      aria-hidden="true"
      xmlns="http://www.w3.org/2000/svg"
    >
      {/* Bell body */}
      <path
        d="M40 14 C29 14 22 22 22 32 L22 52 L58 52 L58 32 C58 22 51 14 40 14Z"
        stroke="#D97000"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Bell bottom arc */}
      <path
        d="M22 52 C22 52 18 56 40 56 C62 56 58 52 58 52"
        stroke="#D97000"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      {/* Clapper */}
      <line x1="40" y1="56" x2="40" y2="62" stroke="#D97000" strokeWidth="2.5" strokeLinecap="round" />
      <circle cx="40" cy="64" r="2.5" stroke="#D97000" strokeWidth="2" />
      {/* Zzz */}
      <text x="50" y="26" fontSize="11" fill="#D97000" opacity="0.7" fontFamily="ui-monospace, monospace">z</text>
      <text x="55" y="20" fontSize="9" fill="#D97000" opacity="0.5" fontFamily="ui-monospace, monospace">z</text>
      <text x="59" y="15" fontSize="7" fill="#D97000" opacity="0.35" fontFamily="ui-monospace, monospace">z</text>
    </svg>
  )
}

function FolderSvg() {
  return (
    <svg
      width="80"
      height="80"
      viewBox="0 0 80 80"
      fill="none"
      aria-hidden="true"
      xmlns="http://www.w3.org/2000/svg"
    >
      {/* Folder tab */}
      <path
        d="M16 30 L16 60 C16 62.2 17.8 64 20 64 L60 64 C62.2 64 64 62.2 64 60 L64 30 Z"
        stroke="#D97000"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Folder top */}
      <path
        d="M16 30 L16 26 C16 23.8 17.8 22 20 22 L34 22 L38 28 L60 28 C62.2 28 64 29.8 64 32 L64 30 Z"
        stroke="#D97000"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Empty interior hint */}
      <line x1="28" y1="44" x2="52" y2="44" stroke="#D97000" strokeWidth="1.5" strokeLinecap="round" strokeDasharray="4 3" opacity="0.3" />
      <line x1="28" y1="52" x2="46" y2="52" stroke="#D97000" strokeWidth="1.5" strokeLinecap="round" strokeDasharray="4 3" opacity="0.3" />
    </svg>
  )
}

function MagnifyingGlassSvg() {
  return (
    <svg
      width="80"
      height="80"
      viewBox="0 0 80 80"
      fill="none"
      aria-hidden="true"
      xmlns="http://www.w3.org/2000/svg"
    >
      {/* Magnifying glass circle */}
      <circle
        cx="34"
        cy="34"
        r="18"
        stroke="#D97000"
        strokeWidth="2.5"
      />
      {/* Handle */}
      <line
        x1="47" y1="47"
        x2="62" y2="62"
        stroke="#D97000"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      {/* X inside glass */}
      <line x1="27" y1="27" x2="41" y2="41" stroke="#D97000" strokeWidth="2.5" strokeLinecap="round" />
      <line x1="41" y1="27" x2="27" y2="41" stroke="#D97000" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  )
}

const ILLUSTRATIONS: Record<EmptyStateVariant, React.FC> = {
  'no-courses': BookSvg,
  'no-tasks': CheckboxSvg,
  'no-notifications': BellSvg,
  'no-resources': FolderSvg,
  'no-results': MagnifyingGlassSvg,
}

// ── Default copy — "为何为空 + 具体下一步" per educational-ux ────────────────────

const DEFAULTS: Record<EmptyStateVariant, { title: string; description: string }> = {
  'no-courses': {
    title: '还没有课程',
    description: '找到感兴趣的课程并加入，学习记录会在这里汇总。',
  },
  'no-tasks': {
    title: '还没有任务',
    description: '加入课程后，教师发布的任务会出现在这里。',
  },
  'no-notifications': {
    title: '没有新通知',
    description: '课程公告、批改结果和教师消息会在这里汇总，新消息到达时自动更新。',
  },
  'no-resources': {
    title: '还没有资源',
    description: '上传学习资源后，经教师审核通过即可上架。',
  },
  'no-results': {
    title: '没有匹配结果',
    description: '换个关键词试试，或清除筛选条件查看全部内容。',
  },
}

// ── Types ──────────────────────────────────────────────────────────────────────

export type EmptyStateVariant =
  | 'no-courses'
  | 'no-tasks'
  | 'no-notifications'
  | 'no-resources'
  | 'no-results'

export interface EmptyStateProps {
  variant: EmptyStateVariant
  title?: string
  description?: string
  action?: { label: string; href: string }
  /** Extra className on the root wrapper */
  className?: string
}

// ── Component ──────────────────────────────────────────────────────────────────

export function EmptyState({
  variant,
  title,
  description,
  action,
  className = '',
}: EmptyStateProps) {
  const Illustration = ILLUSTRATIONS[variant]
  const defaults = DEFAULTS[variant]
  const resolvedTitle = title ?? defaults.title
  const resolvedDesc = description ?? defaults.description

  return (
    <div
      className={`flex flex-col items-center justify-center gap-4 rounded-lg border border-dashed border-gray-200 bg-white px-6 py-12 text-center ${className}`}
      role="status"
      aria-label={resolvedTitle}
    >
      {/* SVG illustration */}
      <div aria-hidden="true">
        <Illustration />
      </div>

      {/* Text section */}
      <div className="space-y-1 max-w-xs">
        <p className="text-sm font-medium text-gray-700">{resolvedTitle}</p>
        <p className="text-xs text-gray-400 leading-relaxed">{resolvedDesc}</p>
      </div>

      {/* Optional CTA */}
      {action && (
        <Link
          href={action.href}
          className="mt-1 rounded-md bg-[#D97000] px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-orange-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97000] focus-visible:ring-offset-2"
        >
          {action.label}
        </Link>
      )}
    </div>
  )
}

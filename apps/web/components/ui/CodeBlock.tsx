'use client'

/**
 * CodeBlock — Syntax-highlighted code block with copy button
 *
 * Wraps <pre><code> with a positioned copy button in the top-right corner.
 * Design constraints:
 * - Copy button visible on all devices (no hover-only)
 * - 1.5s checkmark feedback (green ✓)
 * - Accessible: aria-label, keyboard navigation
 */

import { CopyButton } from './CopyButton'

interface CodeBlockProps {
  children: string
  language?: string
  className?: string
}

export function CodeBlock({ children, language, className = '' }: CodeBlockProps) {
  return (
    <div className={`relative group ${className}`}>
      <pre className="overflow-x-auto rounded-lg bg-neutral-900 p-4 text-sm text-neutral-100">
        <code className={language ? `language-${language}` : ''}>{children}</code>
      </pre>
      <div className="absolute top-2 right-2">
        <CopyButton text={children} label="复制代码" iconSize={16} />
      </div>
    </div>
  )
}

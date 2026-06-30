'use client'

/**
 * SandboxEditor — a plain Monaco editor with no anti-copilot hooks.
 *
 * Use this ONLY for pure-frontend sandboxes that have no real task context
 * (e.g. the onboarding sandbox, demos, public playground).
 *
 * For real task editing with AC session tracking, use MonacoEditorWrapper instead.
 */

import dynamic from 'next/dynamic'

const Editor = dynamic(
  () => import('@monaco-editor/react').then((m) => m.default),
  {
    ssr: false,
    loading: () => (
      <div className="animate-pulse bg-neutral-100 h-full w-full rounded" />
    ),
  }
)

interface Props {
  value: string
  onChange: (val: string) => void
  language?: string
  height?: string | number
}

/**
 * Minimal Monaco editor without any anti-copilot, session, or phase coupling.
 * Suggestions are enabled (onboarding is not an assessment context).
 */
export default function SandboxEditor({
  value,
  onChange,
  language = 'python',
  height = '100%',
}: Props) {
  return (
    <Editor
      height={height}
      language={language}
      value={value}
      onChange={(v) => onChange(v ?? '')}
      options={{
        minimap: { enabled: false },
        fontSize: 14,
        lineNumbers: 'on',
        scrollBeyondLastLine: false,
        // Suggestions are intentionally left on — this is a sandbox,
        // not an independent-phase assessment.
        suggestOnTriggerCharacters: true,
        quickSuggestions: true,
      }}
    />
  )
}

'use client'

import dynamic from 'next/dynamic'
import type { editor } from 'monaco-editor'

const Editor = dynamic(
  () => import('@monaco-editor/react').then((m) => m.default),
  { ssr: false, loading: () => <div className="animate-pulse bg-neutral-100 h-full w-full rounded" /> }
)

interface Props {
  value: string
  onChange: (val: string) => void
  language?: string
  phase: 'independent' | 'guided' | 'ai_assisted'
  sessionId: string
  studentId: string
  /** When true, editor is read-only (used for diff/history view mode) */
  readOnly?: boolean
}

function reportPaste(sessionId: string, studentId: string) {
  // No-op for sandbox/onboarding contexts that have no real AC session.
  // The convention is to pass sessionId="onboarding" or "" to suppress reporting.
  if (!sessionId || sessionId === 'onboarding') return
  // Fire-and-forget; errors are non-fatal (e.g. 404 if session expired)
  fetch(`/api/lms/anti-copilot/${sessionId}/paste-event`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ student_id: studentId }),
  }).catch(() => {
    // suppress — paste tracking is optional; session may have expired
  })
}

export default function MonacoEditorWrapper({ value, onChange, language = 'python', phase, sessionId, studentId, readOnly = false }: Props) {
  const independent = phase === 'independent'

  function handleMount(ed: editor.IStandaloneCodeEditor) {
    if (independent && !readOnly) {
      ed.updateOptions({ suggestOnTriggerCharacters: false, quickSuggestions: false })
    }

    if (!readOnly) {
      ed.onDidPaste(() => {
        reportPaste(sessionId, studentId)
      })
    }
  }

  return (
    <Editor
      height="100%"
      language={language}
      value={value}
      onChange={(v) => { if (!readOnly) onChange(v ?? '') }}
      onMount={handleMount}
      options={{
        minimap: { enabled: false },
        fontSize: 14,
        lineNumbers: 'on',
        scrollBeyondLastLine: false,
        readOnly,
        domReadOnly: readOnly,
        suggestOnTriggerCharacters: !independent && !readOnly,
        quickSuggestions: !independent && !readOnly,
        ...(readOnly ? { renderLineHighlight: 'none' as const } : {}),
      }}
    />
  )
}

'use client'

/**
 * MonacoDiffEditorWrapper — read-only diff editor for comparing two code strings.
 *
 * Wraps @monaco-editor/react DiffEditor in a client component.
 * Both sides are read-only. Language defaults to "python".
 */

import { DiffEditor } from '@monaco-editor/react'

interface Props {
  original: string
  modified: string
  language?: string
}

export default function MonacoDiffEditorWrapper({ original, modified, language = 'python' }: Props) {
  return (
    <DiffEditor
      original={original}
      modified={modified}
      language={language}
      options={{
        readOnly: true,
        renderSideBySide: true,
        scrollBeyondLastLine: false,
        minimap: { enabled: false },
        fontSize: 13,
        lineNumbers: 'on',
        wordWrap: 'on',
        diffAlgorithm: 'advanced',
      }}
      theme="vs"
      height="100%"
      width="100%"
    />
  )
}

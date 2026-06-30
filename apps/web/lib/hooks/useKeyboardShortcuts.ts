'use client'

import { useEffect, useCallback } from 'react'

// ─── Types ────────────────────────────────────────────────────────────────────

export interface KeyboardShortcutHandlers {
  /** Open GlobalSearchModal (Ctrl+K / Cmd+K) */
  onOpenSearch?: () => void
  /** Open ShortcutsModal (?) */
  onOpenShortcuts?: () => void
  /** Close any open modal (Escape) */
  onEscape?: () => void
  /** Submit task form (Ctrl+Enter) — task editor only */
  onSubmitTask?: () => void
  /** Run code (Ctrl+R) — task editor only */
  onRunCode?: () => void
}

// Tags that count as "user is typing" — shortcuts are suppressed
const TYPING_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT'])

function isTyping(target: EventTarget | null): boolean {
  if (!target) return false
  const el = target as HTMLElement
  return (
    TYPING_TAGS.has(el.tagName) ||
    el.isContentEditable ||
    // Monaco editor container
    el.classList.contains('monaco-editor') ||
    el.closest('.monaco-editor') !== null
  )
}

// ─── Hook ─────────────────────────────────────────────────────────────────────

/**
 * useKeyboardShortcuts
 *
 * Registers document-level keyboard shortcuts. Each handler is optional;
 * only the ones provided are wired up.
 *
 * Global shortcuts (Ctrl+K, ?, Escape) ignore events from input/textarea/Monaco.
 * Editor shortcuts (Ctrl+Enter, Ctrl+R) are always registered when provided —
 * callers on task pages already guard for non-editor contexts.
 */
export function useKeyboardShortcuts(handlers: KeyboardShortcutHandlers): void {
  const {
    onOpenSearch,
    onOpenShortcuts,
    onEscape,
    onSubmitTask,
    onRunCode,
  } = handlers

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      const typing = isTyping(e.target)

      // ── Ctrl+K / Cmd+K: open global search ────────────────────────────────
      if ((e.ctrlKey || e.metaKey) && e.key === 'k' && onOpenSearch) {
        e.preventDefault()
        onOpenSearch()
        return
      }

      // ── Ctrl+Enter: submit task ────────────────────────────────────────────
      // Allowed even when typing (editor shortcut)
      if (e.ctrlKey && e.key === 'Enter' && onSubmitTask) {
        e.preventDefault()
        onSubmitTask()
        return
      }

      // ── Ctrl+R: run code ───────────────────────────────────────────────────
      // Allowed even when typing (editor shortcut)
      if (e.ctrlKey && (e.key === 'r' || e.key === 'R') && onRunCode) {
        e.preventDefault()
        onRunCode()
        return
      }

      // Remaining shortcuts are suppressed when the user is typing
      if (typing) return

      // ── Escape: close any open modal ───────────────────────────────────────
      if (e.key === 'Escape' && onEscape) {
        onEscape()
        return
      }

      // ── ?: open shortcuts modal ────────────────────────────────────────────
      if (e.key === '?' && !e.ctrlKey && !e.metaKey && onOpenShortcuts) {
        onOpenShortcuts()
        return
      }
    },
    [onOpenSearch, onOpenShortcuts, onEscape, onSubmitTask, onRunCode],
  )

  useEffect(() => {
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [handleKeyDown])
}

'use client'

import { useEffect } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'

// ─── Shortcut data ────────────────────────────────────────────────────────────

export const SHORTCUT_SECTIONS = [
  {
    id: 'global',
    title: '全局',
    shortcuts: [
      { keys: ['Ctrl', 'K'], label: '全局搜索' },
      { keys: ['?'], label: '打开快捷键帮助' },
      { keys: ['Esc'], label: '关闭弹窗' },
    ],
  },
  {
    id: 'task-editor',
    title: '任务编辑',
    shortcuts: [
      { keys: ['Ctrl', 'Enter'], label: '提交任务' },
      { keys: ['Ctrl', 'R'], label: '运行代码' },
      { keys: ['Ctrl', '/'], label: '跳转 AI 问答（带代码）' },
      { keys: ['Ctrl', 'S'], label: '保存草稿（编辑器内）' },
    ],
  },
  {
    id: 'knowledge-graph',
    title: '知识图谱',
    shortcuts: [
      { keys: ['↑', '↓', '←', '→'], label: '平移画布' },
      { keys: ['+', '-'], label: '缩放画布' },
      { keys: ['0'], label: '重置视图' },
      { keys: ['Enter'], label: '展开选中节点' },
    ],
  },
] as const

// ─── Component ────────────────────────────────────────────────────────────────

interface Props {
  open: boolean
  onClose: () => void
}

export function ShortcutsModal({ open, onClose }: Props) {
  const prefersReduced = useReducedMotion()

  // Close on Escape — supplements the global hook for contexts where the hook
  // is not registered (e.g. standalone modal usage).
  useEffect(() => {
    if (!open) return
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [open, onClose])

  // Open is gesture-initiated (user pressed ?) → spring
  // Close is user-dismissed (Esc / backdrop click) → tween (system-consistent exit)
  const springEnter = prefersReduced
    ? { duration: 0 }
    : { type: 'spring' as const, stiffness: 320, damping: 30, mass: 0.8 }
  const tweenExit = prefersReduced
    ? { duration: 0 }
    : { duration: 0.13, ease: 'easeIn' as const }

  const overlayVariants = {
    hidden: { opacity: 0 },
    visible: { opacity: 1, transition: { duration: prefersReduced ? 0 : 0.15 } },
    exit: { opacity: 0, transition: { duration: prefersReduced ? 0 : 0.1 } },
  }

  const panelVariants = {
    hidden: {
      opacity: 0,
      scale: prefersReduced ? 1 : 0.95,
      y: prefersReduced ? 0 : 8,
    },
    visible: {
      opacity: 1,
      scale: 1,
      y: 0,
      transition: springEnter,
    },
    exit: {
      opacity: 0,
      scale: prefersReduced ? 1 : 0.97,
      y: prefersReduced ? 0 : 6,
      transition: tweenExit,
    },
  }

  return (
    <AnimatePresence>
      {open && (
        <>
          {/* Backdrop */}
          <motion.div
            key="shortcuts-backdrop"
            variants={overlayVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
            className="fixed inset-0 z-[80] bg-black/40"
            onClick={onClose}
            aria-hidden="true"
          />

          {/* Panel */}
          <motion.div
            key="shortcuts-panel"
            role="dialog"
            aria-label="键盘快捷键"
            aria-modal="true"
            variants={panelVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
            className="fixed left-1/2 top-1/2 z-[90] w-full max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl border bg-white shadow-2xl"
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b px-5 py-4">
              <h2 className="text-base font-semibold text-gray-800">键盘快捷键</h2>
              <button
                onClick={onClose}
                aria-label="关闭快捷键面板"
                className="flex h-7 w-7 items-center justify-center rounded text-gray-400 hover:bg-gray-100 hover:text-gray-600 transition-colors"
              >
                <svg
                  className="h-4 w-4"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                  aria-hidden="true"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            {/* Shortcut sections */}
            <div className="max-h-[60vh] overflow-y-auto px-5 py-4 space-y-5">
              {SHORTCUT_SECTIONS.map((section) => (
                <section key={section.id} aria-labelledby={`shortcuts-section-${section.id}`}>
                  <h3
                    id={`shortcuts-section-${section.id}`}
                    className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-gray-400"
                  >
                    {section.title}
                  </h3>
                  <ul className="space-y-1.5">
                    {section.shortcuts.map((s) => (
                      <li key={s.label} className="flex items-center justify-between gap-4">
                        <span className="text-sm text-gray-700">{s.label}</span>
                        <span className="flex shrink-0 items-center gap-1">
                          {s.keys.map((k, i) => (
                            <span key={i} className="flex items-center gap-1">
                              {i > 0 && (
                                <span className="text-[10px] text-gray-300" aria-hidden="true">+</span>
                              )}
                              <kbd className="inline-flex items-center justify-center rounded border border-gray-200 bg-gray-50 px-1.5 py-0.5 text-xs font-medium text-gray-500 min-w-[1.5rem]">
                                {k}
                              </kbd>
                            </span>
                          ))}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>

            {/* Footer */}
            <div className="flex items-center justify-between border-t px-5 py-3">
              <span className="text-xs text-gray-400">
                按{' '}
                <kbd className="rounded border border-gray-200 bg-gray-50 px-1 py-0.5 text-[10px] font-medium text-gray-500">
                  ?
                </kbd>{' '}
                随时打开此面板
              </span>
              <a
                href="/shortcuts"
                className="text-xs text-orange-600 hover:text-orange-700 hover:underline"
                onClick={onClose}
              >
                查看完整参考 →
              </a>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  )
}
